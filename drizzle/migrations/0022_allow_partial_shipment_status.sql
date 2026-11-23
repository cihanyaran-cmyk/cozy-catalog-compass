CREATE OR REPLACE FUNCTION public.guard_workflow_sale() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=OLD.id AND customer_approved_at IS NOT NULL) AND current_user IN ('authenticated','anon') AND (NEW.total IS DISTINCT FROM OLD.total OR NEW.discount IS DISTINCT FROM OLD.discount OR NEW.shipping_fee IS DISTINCT FROM OLD.shipping_fee OR NEW.assembly_fee IS DISTINCT FROM OLD.assembly_fee OR NEW.customer_id IS DISTINCT FROM OLD.customer_id) THEN RAISE EXCEPTION 'Müşteri onayından sonra teklif tutarı değiştirilemez'; END IF;
 IF EXISTS(SELECT 1 FROM public.production_orders WHERE sale_id=OLD.id) THEN
  IF NEW.status='cancelled' AND OLD.status<>'cancelled' THEN RAISE EXCEPTION 'Üretim siparişi normal satış iptaliyle iptal edilemez'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=OLD.id AND stock_issued_at IS NOT NULL) THEN
   IF NEW.status='shipped' AND NOT EXISTS(SELECT 1 FROM public.sale_items WHERE sale_id=OLD.id AND shipped_qty>0) THEN RAISE EXCEPTION 'Üretim siparişinde önce mal kabulü ve sevkiyat onayı gerekli'; END IF;
   IF NEW.status IN ('delivered','completed') THEN RAISE EXCEPTION 'Üretim siparişinde önce mal kabulü ve sevkiyat onayı gerekli'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;