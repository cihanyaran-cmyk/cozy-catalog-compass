CREATE TABLE public.sale_workflows (
 sale_id uuid PRIMARY KEY REFERENCES public.sales(id) ON DELETE CASCADE,
 customer_approved_at timestamptz, shipment_approved_at timestamptz, stock_issued_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.sale_workflows TO authenticated;
GRANT ALL ON public.sale_workflows TO service_role;
ALTER TABLE public.sale_workflows ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON public.sale_workflows FOR SELECT TO authenticated USING(public.is_staff(auth.uid()));
CREATE TABLE public.production_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sale_id uuid NOT NULL REFERENCES public.sales(id),
 supplier_id uuid NOT NULL REFERENCES public.suppliers(id), purchase_id uuid NOT NULL UNIQUE REFERENCES public.purchase_orders(id),
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','accepted','rejected','ready','received')),
 response_note text, accepted_at timestamptz, ready_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(sale_id,supplier_id)
);
GRANT SELECT ON public.production_orders TO authenticated;
GRANT ALL ON public.production_orders TO service_role;
ALTER TABLE public.production_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON public.production_orders FOR SELECT TO authenticated USING(public.is_staff(auth.uid()));
CREATE TABLE public.production_lines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sale_item_id uuid NOT NULL UNIQUE REFERENCES public.sale_items(id) ON DELETE CASCADE,
 supplier_id uuid NOT NULL REFERENCES public.suppliers(id), unit_cost numeric NOT NULL CHECK(unit_cost >= 0),
 deadline date NOT NULL, specifications text NOT NULL DEFAULT '',
 production_id uuid REFERENCES public.production_orders(id), created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.production_lines TO authenticated;
GRANT ALL ON public.production_lines TO service_role;
ALTER TABLE public.production_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON public.production_lines FOR SELECT TO authenticated USING(public.is_staff(auth.uid()));
CREATE TABLE public.workflow_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text NOT NULL UNIQUE,
 sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE, production_id uuid REFERENCES public.production_orders(id),
 audience text NOT NULL CHECK(audience IN ('customer','supplier')),
 expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((audience='customer' AND production_id IS NULL) OR (audience='supplier' AND production_id IS NOT NULL))
);
GRANT ALL ON public.workflow_links TO service_role;
ALTER TABLE public.workflow_links ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.workflow_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sale_id uuid NOT NULL REFERENCES public.sales(id),
 author text NOT NULL CHECK(author IN ('customer','store')), body text NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.workflow_messages TO authenticated;
GRANT ALL ON public.workflow_messages TO service_role;
ALTER TABLE public.workflow_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON public.workflow_messages FOR SELECT TO authenticated USING(public.is_staff(auth.uid()));
CREATE TABLE public.delivery_feedback (
 sale_id uuid PRIMARY KEY REFERENCES public.sales(id), rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
 comment text NOT NULL DEFAULT '' CHECK(length(comment)<=2000), created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.delivery_feedback TO authenticated;
GRANT ALL ON public.delivery_feedback TO service_role;
ALTER TABLE public.delivery_feedback ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON public.delivery_feedback FOR SELECT TO authenticated USING(public.is_staff(auth.uid()));
CREATE INDEX production_lines_deadline ON public.production_lines(deadline);
CREATE INDEX workflow_messages_sale ON public.workflow_messages(sale_id,created_at);
CREATE TRIGGER audit_sale_workflows AFTER INSERT OR UPDATE OR DELETE ON public.sale_workflows FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE TRIGGER audit_production_orders AFTER INSERT OR UPDATE OR DELETE ON public.production_orders FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE TRIGGER audit_production_lines AFTER INSERT OR UPDATE OR DELETE ON public.production_lines FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE TRIGGER audit_workflow_messages AFTER INSERT OR UPDATE OR DELETE ON public.workflow_messages FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE TRIGGER audit_delivery_feedback AFTER INSERT OR UPDATE OR DELETE ON public.delivery_feedback FOR EACH ROW EXECUTE FUNCTION public.log_change();

CREATE FUNCTION public.prepare_production(_sale uuid, _lines jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.sales; l jsonb;
BEGIN
 IF NOT public.can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM public.sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.doc_type<>'quote' OR s.confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'Yalnızca teklif düzenlenebilir'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=_sale AND customer_approved_at IS NOT NULL) THEN RAISE EXCEPTION 'Önce müşteri onayı gerekli'; END IF;
 IF jsonb_typeof(_lines)<>'array' OR jsonb_array_length(_lines)>100 OR jsonb_array_length(_lines)=0 THEN RAISE EXCEPTION 'Geçersiz ürünler'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(_lines) LOOP
  IF NOT EXISTS(SELECT 1 FROM public.sale_items WHERE id=(l->>'sale_item_id')::uuid AND sale_id=_sale) THEN RAISE EXCEPTION 'Ürün bu teklife ait değil'; END IF;
  INSERT INTO public.production_lines(sale_item_id,supplier_id,unit_cost,deadline,specifications)
  VALUES((l->>'sale_item_id')::uuid,(l->>'supplier_id')::uuid,(l->>'unit_cost')::numeric,(l->>'deadline')::date,left(coalesce(l->>'specifications',''),4000))
  ON CONFLICT(sale_item_id) DO UPDATE SET supplier_id=EXCLUDED.supplier_id,unit_cost=EXCLUDED.unit_cost,deadline=EXCLUDED.deadline,specifications=EXCLUDED.specifications;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.prepare_production(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.prepare_production(uuid,jsonb) TO authenticated;

CREATE FUNCTION public.convert_production(_sale uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.sales; g record; pid uuid; oid uuid;
BEGIN
 IF NOT public.can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM public.sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL THEN RAISE EXCEPTION 'Teklif bulunamadı'; END IF;
 IF EXISTS(SELECT 1 FROM public.production_orders WHERE sale_id=_sale) THEN RETURN; END IF;
 IF s.doc_type<>'quote' OR s.confirmed_at IS NOT NULL OR s.warehouse_id IS NULL OR s.customer_id IS NULL THEN RAISE EXCEPTION 'Geçerli teklif, müşteri ve depo gerekli'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=_sale AND customer_approved_at IS NOT NULL) THEN RAISE EXCEPTION 'Müşteri onayı gerekli'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sale_items WHERE sale_id=_sale) OR EXISTS(SELECT 1 FROM public.sale_items i LEFT JOIN public.production_lines l ON l.sale_item_id=i.id WHERE i.sale_id=_sale AND l.id IS NULL) THEN RAISE EXCEPTION 'Her ürün için tedarikçi, alış fiyatı ve termin girin'; END IF;
 FOR g IN SELECT l.supplier_id,max(l.deadline) AS deadline FROM public.production_lines l JOIN public.sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale GROUP BY l.supplier_id LOOP
  INSERT INTO public.purchase_orders(supplier_id,warehouse_id,status,expected_date,notes,created_by)
  VALUES(g.supplier_id,s.warehouse_id,'ordered',g.deadline,'Müşteri siparişi #'||s.doc_no,auth.uid()) RETURNING id INTO pid;
  INSERT INTO public.purchase_items(purchase_id,product_id,quantity,unit_cost)
  SELECT pid,i.product_id,i.quantity,l.unit_cost FROM public.production_lines l JOIN public.sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale AND l.supplier_id=g.supplier_id;
  INSERT INTO public.production_orders(sale_id,supplier_id,purchase_id) VALUES(_sale,g.supplier_id,pid) RETURNING id INTO oid;
  UPDATE public.production_lines l SET production_id=oid FROM public.sale_items i WHERE i.id=l.sale_item_id AND i.sale_id=_sale AND l.supplier_id=g.supplier_id;
 END LOOP;
 INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,sale_id) VALUES(s.customer_id,'debit',s.total,'Üretim siparişi #'||s.doc_no,_sale);
 UPDATE public.sales SET doc_type='order',confirmed_at=now(),status='received' WHERE id=_sale;
END $$;
REVOKE ALL ON FUNCTION public.convert_production(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.convert_production(uuid) TO authenticated;

CREATE FUNCTION public.create_workflow_link(_sale uuid,_production uuid,_hash text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.can_any(ARRAY['sales','accounting','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 PERFORM 1 FROM public.sales WHERE id=_sale FOR UPDATE;
 IF NOT FOUND OR length(_hash)<>64 THEN RAISE EXCEPTION 'Geçersiz bağlantı'; END IF;
 IF _production IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.production_orders WHERE id=_production AND sale_id=_sale) THEN RAISE EXCEPTION 'Sipariş bulunamadı'; END IF;
 INSERT INTO public.sale_workflows(sale_id) VALUES(_sale) ON CONFLICT DO NOTHING;
 UPDATE public.workflow_links SET revoked_at=now() WHERE sale_id=_sale AND production_id IS NOT DISTINCT FROM _production AND revoked_at IS NULL;
 INSERT INTO public.workflow_links(token_hash,sale_id,production_id,audience,expires_at) VALUES(_hash,_sale,_production,CASE WHEN _production IS NULL THEN 'customer' ELSE 'supplier' END,now()+interval '180 days');
END $$;
REVOKE ALL ON FUNCTION public.create_workflow_link(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_workflow_link(uuid,uuid,text) TO authenticated;

CREATE FUNCTION public.workflow_portal(_hash text,_action text DEFAULT 'view',_body text DEFAULT '',_rating integer DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE link public.workflow_links; s public.sales; p public.production_orders; result jsonb;
BEGIN
 SELECT * INTO link FROM public.workflow_links WHERE token_hash=_hash AND revoked_at IS NULL AND expires_at>now() FOR UPDATE;
 IF link.id IS NULL THEN RAISE EXCEPTION 'Bağlantı geçersiz veya süresi dolmuş'; END IF;
 SELECT * INTO s FROM public.sales WHERE id=link.sale_id FOR UPDATE;
 IF length(_body)>2000 THEN RAISE EXCEPTION 'Mesaj çok uzun'; END IF;
 IF link.audience='supplier' THEN
  SELECT * INTO p FROM public.production_orders WHERE id=link.production_id FOR UPDATE;
  IF _action='accept' AND p.state='requested' THEN UPDATE public.production_orders SET state='accepted',accepted_at=now(),response_note=_body WHERE id=p.id;
  ELSIF _action='reject' AND p.state='requested' THEN
   IF length(trim(_body))=0 THEN RAISE EXCEPTION 'Ret nedeni gerekli'; END IF;
   UPDATE public.production_orders SET state='rejected',response_note=_body WHERE id=p.id;
   UPDATE public.purchase_orders SET status='cancelled' WHERE id=p.purchase_id;
  ELSIF _action='ready' AND p.state='accepted' THEN UPDATE public.production_orders SET state='ready',ready_at=now(),response_note=_body WHERE id=p.id;
  ELSIF _action<>'view' THEN RAISE EXCEPTION 'Bu işlem artık yapılamaz'; END IF;
  SELECT jsonb_build_object('audience','supplier','number',po.doc_no,'state',pr.state,'note',pr.response_note,'deadline',po.expected_date,'total',po.total,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('name',pd.name,'code',pd.code,'quantity',i.quantity,'unit_cost',l.unit_cost,'deadline',l.deadline,'specifications',l.specifications,'color',pd.color,'fabric',pd.fabric,'dimensions',pd.dimensions,'vat_rate',pd.vat_rate)) FROM public.production_lines l JOIN public.sale_items i ON i.id=l.sale_item_id JOIN public.products pd ON pd.id=i.product_id WHERE l.production_id=pr.id),'[]'::jsonb)) INTO result FROM public.production_orders pr JOIN public.purchase_orders po ON po.id=pr.purchase_id WHERE pr.id=p.id;
 ELSE
  IF _action='approve' THEN
   IF s.doc_type<>'quote' OR s.confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'Teklif artık onaylanamaz'; END IF;
   UPDATE public.sale_workflows SET customer_approved_at=coalesce(customer_approved_at,now()) WHERE sale_id=s.id;
  ELSIF _action='message' THEN
   IF length(trim(_body))=0 THEN RAISE EXCEPTION 'Mesaj boş olamaz'; END IF;
   INSERT INTO public.workflow_messages(sale_id,author,body) VALUES(s.id,'customer',trim(_body));
  ELSIF _action='survey' THEN
   IF s.actual_delivery_date IS NULL OR s.status NOT IN ('delivered','completed') OR (now() AT TIME ZONE 'Europe/Istanbul')::date<s.actual_delivery_date+7 THEN RAISE EXCEPTION 'Anket teslimden 7 gün sonra açılır'; END IF;
   IF _rating NOT BETWEEN 1 AND 5 OR _rating IS NULL THEN RAISE EXCEPTION '1-5 arasında puan seçin'; END IF;
   INSERT INTO public.delivery_feedback(sale_id,rating,comment) VALUES(s.id,_rating,_body) ON CONFLICT(sale_id) DO NOTHING;
  ELSIF _action<>'view' THEN RAISE EXCEPTION 'Geçersiz işlem'; END IF;
  SELECT jsonb_build_object('audience','customer','number',s.doc_no,'state',s.status,'doc_type',s.doc_type,'total',s.total,'deadline',s.delivery_date,'approved',w.customer_approved_at IS NOT NULL,'shipment_approved',w.shipment_approved_at IS NOT NULL,'survey_due',s.actual_delivery_date IS NOT NULL AND s.status IN ('delivered','completed') AND (now() AT TIME ZONE 'Europe/Istanbul')::date>=s.actual_delivery_date+7,'feedback',(SELECT rating FROM public.delivery_feedback WHERE sale_id=s.id),'items',coalesce((SELECT jsonb_agg(jsonb_build_object('name',pd.name,'code',pd.code,'quantity',i.quantity,'unit_cost',i.unit_price,'specifications',i.description)) FROM public.sale_items i JOIN public.products pd ON pd.id=i.product_id WHERE i.sale_id=s.id),'[]'::jsonb),'messages',coalesce((SELECT jsonb_agg(jsonb_build_object('author',m.author,'body',m.body,'created_at',m.created_at) ORDER BY m.created_at) FROM public.workflow_messages m WHERE m.sale_id=s.id),'[]'::jsonb)) INTO result FROM public.sale_workflows w WHERE w.sale_id=s.id;
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.workflow_portal(text,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.workflow_portal(text,text,text,integer) TO service_role;

CREATE FUNCTION public.store_workflow_action(_sale uuid,_action text,_body text DEFAULT '') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.sales; it record;
BEGIN
 IF NOT public.can_any(ARRAY['sales','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM public.sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL THEN RAISE EXCEPTION 'Sipariş bulunamadı'; END IF;
 IF _action='message' THEN
  IF length(trim(_body)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Mesaj 1-2000 karakter olmalı'; END IF;
  INSERT INTO public.workflow_messages(sale_id,author,body,created_by) VALUES(_sale,'store',trim(_body),auth.uid());
 ELSIF _action='shipment' THEN
  IF s.delivery_date IS NULL OR s.status='cancelled' THEN RAISE EXCEPTION 'Sevkiyat için teslim tarihi gerekli'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.production_orders WHERE sale_id=_sale) OR EXISTS(SELECT 1 FROM public.production_orders WHERE sale_id=_sale AND state<>'received') THEN RAISE EXCEPTION 'Önce tüm ürünlerin mal kabulü gerekli'; END IF;
  IF EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=_sale AND stock_issued_at IS NOT NULL) THEN RETURN; END IF;
  FOR it IN SELECT i.product_id AS pid,sum(i.quantity)::integer AS qty FROM public.sale_items i WHERE i.sale_id=_sale GROUP BY i.product_id LOOP
   INSERT INTO public.stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note) VALUES(it.pid,s.warehouse_id,'sale',it.qty,'sale',_sale,'Üretim siparişi sevkiyatı #'||s.doc_no);
  END LOOP;
  UPDATE public.sale_workflows SET shipment_approved_at=now(),stock_issued_at=now() WHERE sale_id=_sale;
 ELSE RAISE EXCEPTION 'Geçersiz işlem'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.store_workflow_action(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.store_workflow_action(uuid,text,text) TO authenticated;

CREATE FUNCTION public.guard_production_purchase() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF current_user IN ('authenticated','anon') AND EXISTS(SELECT 1 FROM public.production_orders WHERE purchase_id=OLD.id) THEN RAISE EXCEPTION 'Üretim siparişi yalnızca üretim akışıyla değiştirilebilir'; END IF;
 IF NEW.status='received' AND EXISTS(SELECT 1 FROM public.production_orders WHERE purchase_id=OLD.id AND state<>'ready') THEN RAISE EXCEPTION 'Tedarikçi önce ürün hazır onayı vermeli'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_production_purchase BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.guard_production_purchase();
CREATE FUNCTION public.sync_production_receipt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.status='received' AND OLD.status<>'received' THEN UPDATE public.production_orders SET state='received' WHERE purchase_id=NEW.id; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sync_production_receipt AFTER UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.sync_production_receipt();
CREATE FUNCTION public.guard_production_items() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF current_user IN ('authenticated','anon') AND EXISTS(SELECT 1 FROM public.production_orders WHERE purchase_id=coalesce(NEW.purchase_id,OLD.purchase_id)) THEN RAISE EXCEPTION 'Üretim siparişinin ürünleri kilitli'; END IF;
 RETURN coalesce(NEW,OLD);
END $$;
CREATE TRIGGER guard_production_items BEFORE INSERT OR UPDATE OR DELETE ON public.purchase_items FOR EACH ROW EXECUTE FUNCTION public.guard_production_items();