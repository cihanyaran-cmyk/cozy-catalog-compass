ALTER TABLE public.purchase_orders ADD COLUMN supplier_approval_required boolean NOT NULL DEFAULT false, ADD COLUMN supplier_approved_at timestamptz;
CREATE FUNCTION public.set_purchase_approval(_purchase uuid,_required boolean,_approve boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE p public.purchase_orders; BEGIN
 IF NOT public.can_any(ARRAY['accounting','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO p FROM public.purchase_orders WHERE id=_purchase FOR UPDATE;
 IF p.id IS NULL OR p.status NOT IN ('draft','ordered') OR p.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Yalnızca açık alış siparişinde onay tercihi değişir'; END IF;
 IF EXISTS(SELECT 1 FROM public.production_orders WHERE purchase_id=_purchase) THEN RAISE EXCEPTION 'Üretim siparişinde üretim onayını kullanın'; END IF;
 UPDATE public.purchase_orders SET supplier_approval_required=_required,supplier_approved_at=CASE WHEN _approve AND _required THEN now() WHEN NOT _required THEN NULL ELSE supplier_approved_at END WHERE id=_purchase;
END $$;
REVOKE ALL ON FUNCTION public.set_purchase_approval(uuid,boolean,boolean) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.set_purchase_approval(uuid,boolean,boolean) TO authenticated;
CREATE FUNCTION public.guard_manual_purchase_approval() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.status='received' AND OLD.status<>'received' AND NEW.supplier_approval_required AND NEW.supplier_approved_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.production_orders WHERE purchase_id=NEW.id) THEN RAISE EXCEPTION 'Tedarikçi onayı gerekli; alınan onayı kaydedin veya onay tercihini kapatın'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_manual_purchase_approval BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.guard_manual_purchase_approval();