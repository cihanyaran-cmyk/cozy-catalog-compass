CREATE OR REPLACE FUNCTION public.revise_payment(_kind text, _id uuid, _amount numeric, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.payments; sp public.supplier_payments; delta numeric; ts timestamptz;
BEGIN
 IF NOT public.can_any(ARRAY['accounting','sales']::public.app_role[]) THEN RAISE EXCEPTION 'Yetki gerekli'; END IF;
 IF _amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2) OR _date IS NULL THEN RAISE EXCEPTION 'Tarih ve tutarı kontrol edin'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-revision',0));
 IF _kind='customer' THEN
  SELECT * INTO p FROM public.payments WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR p.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Tahsilat bulunamadı'; END IF;
  ts := (_date + (p.created_at AT TIME ZONE 'Europe/Istanbul')::time) AT TIME ZONE 'Europe/Istanbul';
  delta := _amount - p.amount;
  IF delta<>0 THEN
   INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,sale_id,payment_id,created_by)
   VALUES(p.customer_id,CASE WHEN delta>0 THEN 'credit' ELSE 'debit' END,abs(delta),'Tahsilat düzeltmesi',p.sale_id,p.id,auth.uid());
   IF p.sale_id IS NOT NULL THEN UPDATE public.sales SET paid=paid+delta WHERE id=p.sale_id; END IF;
  END IF;
  UPDATE public.payments SET amount=_amount, created_at=ts WHERE id=p.id;
  UPDATE public.customer_ledger SET created_at=ts WHERE payment_id=p.id;
  UPDATE public.cash_movements SET amount=_amount, created_at=ts WHERE ref_type='payment' AND ref_id=p.id AND cancelled_at IS NULL;
 ELSIF _kind='supplier' THEN
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
  SELECT * INTO sp FROM public.supplier_payments WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR sp.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Ödeme bulunamadı'; END IF;
  ts := (_date + (sp.created_at AT TIME ZONE 'Europe/Istanbul')::time) AT TIME ZONE 'Europe/Istanbul';
  delta := _amount - sp.amount;
  IF delta<>0 THEN UPDATE public.suppliers SET balance=balance-delta WHERE id=sp.supplier_id; END IF;
  UPDATE public.supplier_payments SET amount=_amount, created_at=ts WHERE id=sp.id;
  UPDATE public.cash_movements SET amount=_amount, created_at=ts WHERE ref_type='supplier_payment' AND ref_id=sp.id AND cancelled_at IS NULL;
 ELSE RAISE EXCEPTION 'Geçersiz tür'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.revise_payment(text,uuid,numeric,date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.revise_payment(text,uuid,numeric,date) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_cash_movement_date(_id uuid, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.cash_movements; ts timestamptz;
BEGIN
 IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
 IF _date IS NULL THEN RAISE EXCEPTION 'Tarih gerekli'; END IF;
 SELECT * INTO m FROM public.cash_movements WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR m.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Hareket bulunamadı'; END IF;
 ts := (_date + (m.created_at AT TIME ZONE 'Europe/Istanbul')::time) AT TIME ZONE 'Europe/Istanbul';
 UPDATE public.cash_movements SET created_at=ts WHERE id=m.id OR (m.ref_type IN ('virman','virman_internal') AND ref_id=m.ref_id AND ref_type IN ('virman','virman_internal'));
 IF m.ref_type='payment' THEN UPDATE public.payments SET created_at=ts WHERE id=m.ref_id; UPDATE public.customer_ledger SET created_at=ts WHERE payment_id=m.ref_id;
 ELSIF m.ref_type='supplier_payment' THEN UPDATE public.supplier_payments SET created_at=ts WHERE id=m.ref_id;
 ELSIF m.ref_type IN ('virman','virman_internal') THEN UPDATE public.finance_transfers SET created_at=ts WHERE id=m.ref_id; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_cash_movement_date(uuid,date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_cash_movement_date(uuid,date) TO authenticated;