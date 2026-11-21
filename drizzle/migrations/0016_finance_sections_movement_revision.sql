ALTER TABLE public.cash_accounts DROP CONSTRAINT cash_accounts_kind_check;
ALTER TABLE public.cash_accounts ADD CONSTRAINT cash_accounts_kind_check CHECK(kind IN ('cash','bank','check','note'));
ALTER TABLE public.cash_movements ADD COLUMN supplier_id uuid REFERENCES public.suppliers(id), ADD COLUMN due_date date, ADD COLUMN document_no text, ADD COLUMN cancelled_at timestamptz;
ALTER TABLE public.payments ADD COLUMN cancelled_at timestamptz;
ALTER TABLE public.supplier_payments ADD COLUMN cancelled_at timestamptz;
ALTER TABLE public.finance_transfers ADD COLUMN cancelled_at timestamptz;
CREATE TABLE public.expense_categories(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL UNIQUE CHECK(length(trim(name)) BETWEEN 1 AND 80),created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,INSERT ON public.expense_categories TO authenticated; GRANT ALL ON public.expense_categories TO service_role;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY category_read ON public.expense_categories FOR SELECT TO authenticated USING(public.is_staff(auth.uid()));
CREATE POLICY category_write ON public.expense_categories FOR INSERT TO authenticated WITH CHECK(public.can_any(ARRAY['accounting']::public.app_role[]));
CREATE TRIGGER audit_expense_categories AFTER INSERT ON public.expense_categories FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE OR REPLACE FUNCTION public.apply_cash_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF TG_OP='UPDATE' THEN UPDATE public.cash_accounts SET balance=balance-CASE WHEN OLD.cancelled_at IS NOT NULL THEN 0 WHEN OLD.direction='in' THEN OLD.amount ELSE -OLD.amount END WHERE id=OLD.account_id; END IF;
 UPDATE public.cash_accounts SET balance=balance+CASE WHEN NEW.cancelled_at IS NOT NULL THEN 0 WHEN NEW.direction='in' THEN NEW.amount ELSE -NEW.amount END WHERE id=NEW.account_id;
 RETURN NEW; END $$;
CREATE TRIGGER cash_movement_revision AFTER UPDATE ON public.cash_movements FOR EACH ROW EXECUTE FUNCTION public.apply_cash_movement();
CREATE TRIGGER audit_cash_revision AFTER UPDATE ON public.cash_movements FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE TRIGGER audit_payment_revision AFTER UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE TRIGGER audit_supplier_payment_revision AFTER UPDATE ON public.supplier_payments FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE TRIGGER audit_transfer_revision AFTER UPDATE ON public.finance_transfers FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE FUNCTION public.revise_cash_movement(_id uuid,_account uuid,_direction text,_amount numeric,_category text,_description text,_supplier uuid DEFAULT NULL,_due date DEFAULT NULL,_document text DEFAULT NULL,_cancel boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.cash_movements; p public.payments; sp public.supplier_payments; t public.finance_transfers; delta numeric; target_amount numeric; endpoint record;
BEGIN
 IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
 -- Serialize revisions of linked virman records, including either cash side.
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-revision',0));
 SELECT * INTO m FROM public.cash_movements WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR m.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Hareket bulunamadı veya silinmiş'; END IF;
 IF NOT _cancel AND (_amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2) OR _amount::text IN ('NaN','Infinity','-Infinity') OR _direction IS NULL OR _direction NOT IN ('in','out') OR length(trim(coalesce(_category,''))) NOT BETWEEN 1 AND 80) THEN RAISE EXCEPTION 'Hesap, tür, kategori ve tutarı kontrol edin'; END IF;
 IF NOT _cancel THEN
 PERFORM 1 FROM public.cash_accounts WHERE id=_account AND (active OR id=m.account_id); IF NOT FOUND THEN RAISE EXCEPTION 'Hesap bulunamadı veya pasif'; END IF;
 END IF;
 IF m.ref_type IS NOT NULL AND m.ref_type NOT IN ('payment','supplier_payment','virman','virman_internal') THEN RAISE EXCEPTION 'Bu hareket bağlı belgeden düzeltilmelidir'; END IF;
 IF m.ref_type IS NOT NULL AND NOT _cancel AND (_account IS DISTINCT FROM m.account_id OR _direction IS DISTINCT FROM m.direction OR _supplier IS DISTINCT FROM m.supplier_id) THEN RAISE EXCEPTION 'Bağlı hareketin hesabı, yönü ve tedarikçisi değiştirilemez'; END IF;
 target_amount:=CASE WHEN _cancel THEN 0 ELSE _amount END; delta:=target_amount-m.amount;
 IF m.ref_type='payment' THEN
 SELECT * INTO p FROM public.payments WHERE id=m.ref_id FOR UPDATE; IF NOT FOUND OR p.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Tahsilat bulunamadı'; END IF;
 IF delta<>0 THEN INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,sale_id,payment_id,created_by) VALUES(p.customer_id,CASE WHEN delta>0 THEN 'credit' ELSE 'debit' END,abs(delta),'Tahsilat düzeltmesi — '||coalesce(_description,''),p.sale_id,p.id,auth.uid()); UPDATE public.sales SET paid=paid+delta WHERE id=p.sale_id; END IF;
 UPDATE public.payments SET amount=CASE WHEN _cancel THEN amount ELSE _amount END,note=_description,cancelled_at=CASE WHEN _cancel THEN now() ELSE NULL END WHERE id=p.id;
 ELSIF m.ref_type='supplier_payment' THEN
 SELECT * INTO sp FROM public.supplier_payments WHERE id=m.ref_id FOR UPDATE; IF NOT FOUND OR sp.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Ödeme bulunamadı'; END IF;
 UPDATE public.suppliers SET balance=balance-delta WHERE id=sp.supplier_id;
 UPDATE public.supplier_payments SET amount=CASE WHEN _cancel THEN amount ELSE _amount END,note=_description,cancelled_at=CASE WHEN _cancel THEN now() ELSE NULL END WHERE id=sp.id;
 ELSIF m.ref_type IN ('virman','virman_internal') THEN
 SELECT * INTO t FROM public.finance_transfers WHERE id=m.ref_id FOR UPDATE; IF NOT FOUND OR t.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Virman bulunamadı'; END IF;
 FOR endpoint IN SELECT t.source_kind AS kind,t.source_id AS id,true AS source UNION ALL SELECT t.target_kind,t.target_id,false LOOP
 IF delta<>0 AND endpoint.kind='customer' THEN INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,created_by) VALUES(endpoint.id,CASE WHEN endpoint.source=(delta>0) THEN 'credit' ELSE 'debit' END,abs(delta),'Virman düzeltmesi — '||coalesce(_description,''),auth.uid());
 ELSIF delta<>0 AND endpoint.kind='supplier' THEN INSERT INTO public.supplier_balance_adjustments(supplier_id,direction,amount,description,created_by) VALUES(endpoint.id,CASE WHEN endpoint.source=(delta>0) THEN 'increase' ELSE 'decrease' END,abs(delta),left('Virman düzeltmesi — '||coalesce(_description,''),500),auth.uid()); END IF;
 END LOOP;
 UPDATE public.finance_transfers SET amount=CASE WHEN _cancel THEN amount ELSE _amount END,description=coalesce(nullif(trim(_description),''),description),cancelled_at=CASE WHEN _cancel THEN now() ELSE NULL END WHERE id=t.id;
 UPDATE public.cash_movements SET amount=CASE WHEN _cancel THEN amount ELSE _amount END,description=_description,cancelled_at=CASE WHEN _cancel THEN now() ELSE NULL END WHERE ref_id=t.id AND ref_type IN ('virman','virman_internal'); RETURN;
 END IF;
 UPDATE public.cash_movements SET account_id=CASE WHEN _cancel THEN account_id ELSE _account END,direction=CASE WHEN _cancel THEN direction ELSE _direction END,amount=CASE WHEN _cancel THEN amount ELSE _amount END,category=CASE WHEN _cancel THEN category ELSE trim(_category) END,description=_description,supplier_id=CASE WHEN m.ref_type IS NULL THEN _supplier ELSE supplier_id END,due_date=_due,document_no=_document,cancelled_at=CASE WHEN _cancel THEN now() ELSE NULL END WHERE id=m.id;
END $$;
REVOKE ALL ON FUNCTION public.revise_cash_movement(uuid,uuid,text,numeric,text,text,uuid,date,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.revise_cash_movement(uuid,uuid,text,numeric,text,text,uuid,date,text,boolean) TO authenticated;