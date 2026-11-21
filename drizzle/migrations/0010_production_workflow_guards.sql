CREATE FUNCTION public.create_customer_workflow_link(_sale uuid,_hash text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN PERFORM public.create_workflow_link(_sale,NULL,_hash); END $$;
REVOKE ALL ON FUNCTION public.create_customer_workflow_link(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_customer_workflow_link(uuid,text) TO authenticated;
CREATE FUNCTION public.guard_workflow_sale() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=OLD.id AND customer_approved_at IS NOT NULL) AND current_user IN ('authenticated','anon') AND (NEW.total IS DISTINCT FROM OLD.total OR NEW.discount IS DISTINCT FROM OLD.discount OR NEW.shipping_fee IS DISTINCT FROM OLD.shipping_fee OR NEW.assembly_fee IS DISTINCT FROM OLD.assembly_fee OR NEW.customer_id IS DISTINCT FROM OLD.customer_id) THEN RAISE EXCEPTION 'Müşteri onayından sonra teklif tutarı değiştirilemez'; END IF;
 IF EXISTS(SELECT 1 FROM public.production_orders WHERE sale_id=OLD.id) THEN
  IF NEW.status='cancelled' AND OLD.status<>'cancelled' THEN RAISE EXCEPTION 'Üretim siparişi normal satış iptaliyle iptal edilemez'; END IF;
  IF NEW.status IN ('shipped','delivered','completed') AND NOT EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=OLD.id AND stock_issued_at IS NOT NULL) THEN RAISE EXCEPTION 'Üretim siparişinde önce mal kabulü ve sevkiyat onayı gerekli'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_workflow_sale BEFORE UPDATE ON public.sales FOR EACH ROW EXECUTE FUNCTION public.guard_workflow_sale();
CREATE FUNCTION public.guard_approved_quote_items() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF current_user IN ('authenticated','anon') AND EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=coalesce(NEW.sale_id,OLD.sale_id) AND customer_approved_at IS NOT NULL) THEN
  IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Müşteri onayından sonra teklif ürünleri kilitli'; END IF;
  IF NEW.product_id IS DISTINCT FROM OLD.product_id OR NEW.quantity IS DISTINCT FROM OLD.quantity OR NEW.unit_price IS DISTINCT FROM OLD.unit_price OR NEW.discount_pct IS DISTINCT FROM OLD.discount_pct OR NEW.description IS DISTINCT FROM OLD.description OR NEW.vat_rate IS DISTINCT FROM OLD.vat_rate THEN RAISE EXCEPTION 'Müşteri onayından sonra teklif ürünleri kilitli'; END IF;
 END IF;
 RETURN coalesce(NEW,OLD);
END $$;
CREATE TRIGGER guard_approved_quote_items BEFORE INSERT OR UPDATE OR DELETE ON public.sale_items FOR EACH ROW EXECUTE FUNCTION public.guard_approved_quote_items();
CREATE FUNCTION public.guard_production_delivery() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.production_orders WHERE sale_id=NEW.sale_id) AND NOT EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=NEW.sale_id AND stock_issued_at IS NOT NULL) THEN RAISE EXCEPTION 'Önce sevkiyat onayı gerekli'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_production_delivery BEFORE INSERT ON public.deliveries FOR EACH ROW EXECUTE FUNCTION public.guard_production_delivery();