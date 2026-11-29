CREATE OR REPLACE FUNCTION public.guard_production_purchase()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
BEGIN
 IF TG_OP = 'UPDATE' AND NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN RETURN NEW; END IF;
 IF current_user IN ('authenticated','anon') AND EXISTS(SELECT 1 FROM public.production_orders WHERE purchase_id=OLD.id) THEN RAISE EXCEPTION 'Üretim siparişi yalnızca üretim akışıyla değiştirilebilir'; END IF;
 IF TG_OP = 'UPDATE' AND NEW.status='received' AND EXISTS(SELECT 1 FROM public.production_orders WHERE purchase_id=OLD.id AND state<>'ready') THEN RAISE EXCEPTION 'Tedarikçi önce ürün hazır onayı vermeli'; END IF;
 RETURN COALESCE(NEW, OLD);
END $function$;