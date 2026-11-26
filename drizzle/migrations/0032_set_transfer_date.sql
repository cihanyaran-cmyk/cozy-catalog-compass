CREATE OR REPLACE FUNCTION public.set_transfer_date(_id uuid, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.finance_transfers; ts timestamptz; pfx text;
BEGIN
 IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
 IF _date IS NULL OR _date > current_date + 1 THEN RAISE EXCEPTION 'Geçerli bir tarih girin'; END IF;
 SELECT * INTO t FROM public.finance_transfers WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR t.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Virman bulunamadı'; END IF;
 ts := (_date + (t.created_at AT TIME ZONE 'Europe/Istanbul')::time) AT TIME ZONE 'Europe/Istanbul';
 pfx := 'Virman '||t.id||'%';
 UPDATE public.finance_transfers SET created_at=ts WHERE id=t.id;
 UPDATE public.cash_movements SET created_at=ts WHERE ref_id=t.id AND ref_type IN ('virman','virman_internal');
 UPDATE public.customer_ledger SET created_at=ts WHERE description LIKE pfx;
 UPDATE public.supplier_balance_adjustments SET created_at=ts WHERE description LIKE pfx;
END $$;
REVOKE ALL ON FUNCTION public.set_transfer_date(uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_transfer_date(uuid,date) TO authenticated;