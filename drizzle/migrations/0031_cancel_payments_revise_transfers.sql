CREATE OR REPLACE FUNCTION public.cancel_payment(_kind text, _id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.payments; sp public.supplier_payments;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-revision',0));
 IF _kind='customer' THEN
  IF NOT public.can_any(ARRAY['accounting','sales']::public.app_role[]) THEN RAISE EXCEPTION 'Yetki gerekli'; END IF;
  SELECT * INTO p FROM public.payments WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR p.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Tahsilat bulunamadı'; END IF;
  INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,sale_id,payment_id,created_by)
  VALUES(p.customer_id,'debit',p.amount,'Tahsilat silindi',p.sale_id,p.id,auth.uid());
  IF p.sale_id IS NOT NULL THEN UPDATE public.sales SET paid=paid-p.amount WHERE id=p.sale_id; END IF;
  UPDATE public.payments SET cancelled_at=now() WHERE id=p.id;
  UPDATE public.cash_movements SET cancelled_at=now() WHERE ref_type='payment' AND ref_id=p.id AND cancelled_at IS NULL;
 ELSIF _kind='supplier' THEN
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
  SELECT * INTO sp FROM public.supplier_payments WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR sp.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Ödeme bulunamadı'; END IF;
  UPDATE public.suppliers SET balance=balance+sp.amount WHERE id=sp.supplier_id;
  UPDATE public.supplier_payments SET cancelled_at=now() WHERE id=sp.id;
  UPDATE public.cash_movements SET cancelled_at=now() WHERE ref_type='supplier_payment' AND ref_id=sp.id AND cancelled_at IS NULL;
 ELSE RAISE EXCEPTION 'Geçersiz tür'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.revise_transfer(_id uuid, _amount numeric, _description text, _cancel boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.finance_transfers; delta numeric; endpoint record; note text;
BEGIN
 IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-revision',0));
 SELECT * INTO t FROM public.finance_transfers WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR t.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Virman bulunamadı'; END IF;
 IF NOT _cancel AND (_amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2)) THEN RAISE EXCEPTION 'Geçerli bir tutar girin'; END IF;
 IF NOT _cancel AND length(trim(coalesce(_description,''))) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Açıklama 3-500 karakter olmalı'; END IF;
 delta := CASE WHEN _cancel THEN 0 ELSE _amount END - t.amount;
 note := CASE WHEN _cancel THEN 'Virman silindi — '||t.description ELSE 'Virman düzeltmesi — '||trim(_description) END;
 FOR endpoint IN SELECT t.source_kind AS kind,t.source_id AS id,true AS source UNION ALL SELECT t.target_kind,t.target_id,false LOOP
  IF delta<>0 AND endpoint.kind='customer' THEN
   INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,created_by) VALUES(endpoint.id,CASE WHEN endpoint.source=(delta>0) THEN 'credit' ELSE 'debit' END,abs(delta),left(note,500),auth.uid());
  ELSIF delta<>0 AND endpoint.kind='supplier' THEN
   INSERT INTO public.supplier_balance_adjustments(supplier_id,direction,amount,description,created_by) VALUES(endpoint.id,CASE WHEN endpoint.source=(delta>0) THEN 'increase' ELSE 'decrease' END,abs(delta),left(note,500),auth.uid());
  END IF;
 END LOOP;
 UPDATE public.cash_movements SET amount=CASE WHEN _cancel THEN amount ELSE _amount END,
   description=CASE WHEN _cancel THEN description ELSE 'Virman '||t.id||' — '||trim(_description) END,
   cancelled_at=CASE WHEN _cancel THEN now() ELSE NULL END
 WHERE ref_id=t.id AND ref_type IN ('virman','virman_internal') AND cancelled_at IS NULL;
 UPDATE public.finance_transfers SET amount=CASE WHEN _cancel THEN amount ELSE _amount END,
   description=CASE WHEN _cancel THEN description ELSE trim(_description) END,
   cancelled_at=CASE WHEN _cancel THEN now() ELSE NULL END WHERE id=t.id;
END $$;

REVOKE ALL ON FUNCTION public.cancel_payment(text,uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revise_transfer(uuid,numeric,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_payment(text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revise_transfer(uuid,numeric,text,boolean) TO authenticated;