DO $$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.confirm_sale(uuid,text)'::regprocedure) INTO definition;
 definition:=replace(definition,'if s.id is null then raise exception ''Belge bulunamadı''; end if;', 'if s.id is null or s.archived_at is not null then raise exception ''Belge bulunamadı''; end if;
  if s.confirmed_at is null and s.customer_approval_required and not exists(select 1 from public.sale_workflows where sale_id=_id and customer_approved_at is not null) then raise exception ''Müşteri onayı gerekli; önce teklifi müşteriye onaylatın veya onay tercihini kapatın''; end if;');
 EXECUTE definition;
END $$;
CREATE FUNCTION public.set_supplier_order_approval(_production uuid,_required boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE p public.production_orders; BEGIN
 IF NOT public.can_any(ARRAY['sales','accounting','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO p FROM public.production_orders WHERE id=_production FOR UPDATE;
 IF p.id IS NULL THEN RAISE EXCEPTION 'Sipariş bulunamadı'; END IF;
 IF NOT _required AND p.state='requested' THEN UPDATE public.production_orders SET state='accepted',response_note='Mağaza tercihi: tedarikçi onayı istenmiyor' WHERE id=p.id;
 ELSIF _required AND p.state='accepted' AND p.accepted_at IS NULL THEN UPDATE public.production_orders SET state='requested',response_note=NULL WHERE id=p.id;
 ELSE RAISE EXCEPTION 'Gerçek onay veya üretim başladıktan sonra tercih değiştirilemez'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_supplier_order_approval(uuid,boolean) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.set_supplier_order_approval(uuid,boolean) TO authenticated;