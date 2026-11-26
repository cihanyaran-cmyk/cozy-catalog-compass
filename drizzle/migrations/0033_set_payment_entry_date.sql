CREATE OR REPLACE FUNCTION public.set_payment_entry_date(_kind text, _id uuid, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c timestamptz; ts timestamptz;
BEGIN
 IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Yetki gerekli'; END IF;
 IF _date IS NULL OR _date > current_date + 1 THEN RAISE EXCEPTION 'Geçerli bir tarih girin'; END IF;
 IF _kind='payment' THEN SELECT created_at INTO c FROM public.payments WHERE id=_id AND created_by=auth.uid() FOR UPDATE;
 ELSIF _kind='supplier_payment' THEN SELECT created_at INTO c FROM public.supplier_payments WHERE id=_id AND created_by=auth.uid() FOR UPDATE;
 ELSE RAISE EXCEPTION 'Geçersiz tür'; END IF;
 IF c IS NULL THEN RAISE EXCEPTION 'Kayıt bulunamadı'; END IF;
 IF c < now() - interval '10 minutes' AND NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
 ts := (_date + (c AT TIME ZONE 'Europe/Istanbul')::time) AT TIME ZONE 'Europe/Istanbul';
 IF _kind='payment' THEN
  UPDATE public.payments SET created_at=ts WHERE id=_id;
  UPDATE public.customer_ledger SET created_at=ts WHERE payment_id=_id;
 ELSE
  UPDATE public.supplier_payments SET created_at=ts WHERE id=_id;
 END IF;
 UPDATE public.cash_movements SET created_at=ts WHERE ref_type=_kind AND ref_id=_id;
END $$;
REVOKE ALL ON FUNCTION public.set_payment_entry_date(text,uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_payment_entry_date(text,uuid,date) TO authenticated;