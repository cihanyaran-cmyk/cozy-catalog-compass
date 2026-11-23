ALTER TABLE public.production_lines ADD COLUMN procurement_quantity integer NOT NULL DEFAULT 1;
UPDATE public.production_lines l SET procurement_quantity=i.quantity FROM public.sale_items i WHERE i.id=l.sale_item_id;
ALTER TABLE public.production_lines ADD CONSTRAINT procurement_quantity_positive CHECK(procurement_quantity>0);
CREATE FUNCTION public.sale_shortages(_sale uuid) RETURNS TABLE(sale_item_id uuid,quantity integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 WITH demand AS (
 SELECT i.id,coalesce(c.component_id,i.product_id) pid,i.quantity,coalesce(c.quantity,1) factor,i.quantity*coalesce(c.quantity,1) needed
 FROM sale_items i JOIN products p ON p.id=i.product_id LEFT JOIN product_set_items c ON p.is_set AND c.set_id=p.id WHERE i.sale_id=_sale
 ), allocated AS (
 SELECT d.*,coalesce(sum(d.needed) OVER(PARTITION BY d.pid ORDER BY d.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) earlier,
 greatest(0,coalesce(st.quantity,0)+coalesce((SELECT sum(m.quantity) FROM stock_movements m WHERE m.ref_type='sale' AND m.ref_id=_sale AND m.product_id=d.pid AND m.movement_type='sale'),0)) available
 FROM demand d JOIN sales s ON s.id=_sale LEFT JOIN stock st ON st.product_id=d.pid AND st.warehouse_id=s.warehouse_id
 ) SELECT a.id,max(least(a.quantity,ceil(greatest(0,a.needed-greatest(0,a.available-a.earlier))::numeric/a.factor)))::integer FROM allocated a GROUP BY a.id HAVING max(greatest(0,a.needed-greatest(0,a.available-a.earlier)))>0;
$$;
REVOKE ALL ON FUNCTION public.sale_shortages(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sale_shortages(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.convert_production(_sale uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s sales; g record; pid uuid; oid uuid;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL OR s.status IN ('cancelled','delivered') THEN RAISE EXCEPTION 'Açık müşteri belgesi gerekli'; END IF;
 IF s.warehouse_id IS NULL OR s.customer_id IS NULL THEN RAISE EXCEPTION 'Müşteri ve depo gerekli'; END IF;
 INSERT INTO sale_workflows(sale_id) VALUES(_sale) ON CONFLICT DO NOTHING;
 FOR g IN SELECT l.supplier_id,max(l.deadline) deadline FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale AND l.production_id IS NULL GROUP BY l.supplier_id LOOP
  IF NOT EXISTS(SELECT 1 FROM suppliers WHERE id=g.supplier_id AND active) THEN RAISE EXCEPTION 'Aktif tedarikçi seçin'; END IF;
  SELECT id,purchase_id INTO oid,pid FROM production_orders WHERE sale_id=_sale AND supplier_id=g.supplier_id FOR UPDATE;
  IF oid IS NOT NULL THEN RAISE EXCEPTION 'Bu tedarikçinin siparişi zaten açılmış'; END IF;
  INSERT INTO purchase_orders(supplier_id,warehouse_id,status,expected_date,notes,created_by,supplier_approval_required) VALUES(g.supplier_id,s.warehouse_id,'ordered',g.deadline,'Müşteri belgesi #'||s.doc_no,auth.uid(),s.supplier_approval_required) RETURNING id INTO pid;
  INSERT INTO purchase_items(purchase_id,product_id,quantity,unit_cost) SELECT pid,i.product_id,l.procurement_quantity,l.unit_cost FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale AND l.supplier_id=g.supplier_id AND l.production_id IS NULL;
  INSERT INTO production_orders(sale_id,supplier_id,purchase_id,state) VALUES(_sale,g.supplier_id,pid,CASE WHEN s.supplier_approval_required THEN 'requested' ELSE 'accepted' END) RETURNING id INTO oid;
  UPDATE production_lines l SET production_id=oid FROM sale_items i WHERE i.id=l.sale_item_id AND i.sale_id=_sale AND l.supplier_id=g.supplier_id AND l.production_id IS NULL;
 END LOOP;
END $$;
CREATE FUNCTION public.ensure_sale_procurement(_sale uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s sales; r record;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL OR s.status IN ('cancelled','delivered') THEN RAISE EXCEPTION 'Açık müşteri belgesi gerekli'; END IF;
 IF EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_sale) THEN RETURN; END IF;
 PERFORM 1 FROM stock WHERE warehouse_id=s.warehouse_id ORDER BY product_id FOR UPDATE;
 FOR r IN SELECT sh.*,i.product_id,i.description,p.supplier_id,p.purchase_price,p.name FROM sale_shortages(_sale) sh JOIN sale_items i ON i.id=sh.sale_item_id JOIN products p ON p.id=i.product_id LOOP
  IF s.warehouse_id IS NULL THEN RAISE EXCEPTION 'Eksik stok tedariki için depo seçin'; END IF;
  IF r.supplier_id IS NULL OR NOT EXISTS(SELECT 1 FROM suppliers WHERE id=r.supplier_id AND active) THEN RAISE EXCEPTION '% için ürün kartında aktif tedarikçi seçin',r.name; END IF;
  INSERT INTO production_lines(sale_item_id,supplier_id,unit_cost,deadline,specifications,procurement_quantity) VALUES(r.sale_item_id,r.supplier_id,r.purchase_price,coalesce(s.delivery_date,s.due_date,(now() AT TIME ZONE 'Europe/Istanbul')::date),coalesce(r.description,''),r.quantity) ON CONFLICT(sale_item_id) DO UPDATE SET procurement_quantity=EXCLUDED.procurement_quantity;
 END LOOP;
 PERFORM convert_production(_sale);
 IF s.status='completed' AND s.actual_delivery_date IS NULL AND EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_sale) THEN UPDATE sales SET status='received' WHERE id=_sale; UPDATE sale_items SET delivered_qty=0 WHERE sale_id=_sale; END IF;
END $$;
REVOKE ALL ON FUNCTION public.ensure_sale_procurement(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ensure_sale_procurement(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.prepare_production(_sale uuid,_lines jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s sales; l jsonb; oldline production_lines; po production_orders; target uuid;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL OR s.status IN ('cancelled','delivered','shipped') THEN RAISE EXCEPTION 'Açık müşteri belgesi gerekli'; END IF;
 IF jsonb_typeof(_lines)<>'array' OR jsonb_array_length(_lines) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Geçersiz ürünler'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(_lines) LOOP
  IF NOT EXISTS(SELECT 1 FROM sale_items WHERE id=(l->>'sale_item_id')::uuid AND sale_id=_sale) THEN RAISE EXCEPTION 'Ürün bu belgeye ait değil'; END IF;
  target:=(l->>'supplier_id')::uuid;
  IF NOT EXISTS(SELECT 1 FROM suppliers WHERE id=target AND active) THEN RAISE EXCEPTION 'Aktif tedarikçi seçin'; END IF;
  SELECT * INTO oldline FROM production_lines WHERE sale_item_id=(l->>'sale_item_id')::uuid FOR UPDATE;
  IF oldline.production_id IS NOT NULL THEN
   SELECT * INTO po FROM production_orders WHERE id=oldline.production_id FOR UPDATE;
   IF po.state NOT IN ('requested','accepted') OR po.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'Tedarikçi onayından sonra sipariş kilitli'; END IF;
   IF target<>po.supplier_id THEN
    IF EXISTS(SELECT 1 FROM production_lines pl WHERE pl.production_id=po.id AND pl.sale_item_id<>oldline.sale_item_id) THEN RAISE EXCEPTION 'Birden fazla ürün içeren siparişte tedarikçi değişimi için ayrı alış açın'; END IF;
    UPDATE production_orders SET supplier_id=target WHERE id=po.id;
    UPDATE purchase_orders SET supplier_id=target WHERE id=po.purchase_id;
    UPDATE workflow_links SET revoked_at=now() WHERE production_id=po.id AND revoked_at IS NULL;
   END IF;
  END IF;
  INSERT INTO production_lines(sale_item_id,supplier_id,unit_cost,deadline,specifications,procurement_quantity) VALUES((l->>'sale_item_id')::uuid,target,(l->>'unit_cost')::numeric,(l->>'deadline')::date,left(coalesce(l->>'specifications',''),4000),coalesce((SELECT quantity FROM sale_shortages(_sale) WHERE sale_item_id=(l->>'sale_item_id')::uuid),1)) ON CONFLICT(sale_item_id) DO UPDATE SET supplier_id=EXCLUDED.supplier_id,unit_cost=EXCLUDED.unit_cost,deadline=EXCLUDED.deadline,specifications=EXCLUDED.specifications;
  IF oldline.production_id IS NOT NULL THEN
   UPDATE purchase_items SET unit_cost=(l->>'unit_cost')::numeric WHERE purchase_id=po.purchase_id AND product_id=(SELECT product_id FROM sale_items WHERE id=oldline.sale_item_id);
   UPDATE purchase_orders SET expected_date=(SELECT max(deadline) FROM production_lines WHERE production_id=po.id) WHERE id=po.purchase_id;
  END IF;
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.confirm_sale(_id uuid,_as text DEFAULT 'sale') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s sales; it record; procurement boolean;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 IF _as NOT IN ('order','sale') THEN RAISE EXCEPTION 'Geçersiz belge türü'; END IF;
 SELECT * INTO s FROM sales WHERE id=_id FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Belge bulunamadı'; END IF;
 IF s.confirmed_at IS NULL AND s.customer_approval_required AND NOT EXISTS(SELECT 1 FROM sale_workflows WHERE sale_id=_id AND customer_approved_at IS NOT NULL) THEN RAISE EXCEPTION 'Müşteri onayı gerekli'; END IF;
 PERFORM ensure_sale_procurement(_id);
 IF s.confirmed_at IS NOT NULL THEN UPDATE sales SET doc_type='sale' WHERE id=_id AND _as='sale'; RETURN; END IF;
 IF s.customer_id IS NULL OR s.warehouse_id IS NULL THEN RAISE EXCEPTION 'Müşteri ve depo seçin'; END IF;
 IF NOT EXISTS(SELECT 1 FROM sale_items WHERE sale_id=_id) THEN RAISE EXCEPTION 'Belgede ürün yok'; END IF;
 procurement:=EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_id);
 IF NOT procurement THEN
  FOR it IN SELECT coalesce(c.component_id,i.product_id) pid,sum(i.quantity*coalesce(c.quantity,1))::integer qty FROM sale_items i JOIN products p ON p.id=i.product_id LEFT JOIN product_set_items c ON p.is_set AND c.set_id=p.id WHERE i.sale_id=_id GROUP BY coalesce(c.component_id,i.product_id) LOOP
   INSERT INTO stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note) VALUES(it.pid,s.warehouse_id,'sale',it.qty,'sale',_id,'Belge #'||s.doc_no);
  END LOOP;
 END IF;
 INSERT INTO customer_ledger(customer_id,entry_type,amount,description,sale_id) VALUES(s.customer_id,'debit',s.total,'Müşteri belgesi #'||s.doc_no,_id);
 UPDATE sales SET doc_type=_as,confirmed_at=now(),status=CASE WHEN procurement OR _as='order' OR s.delivery_date IS NOT NULL OR s.assembly_required THEN 'received' ELSE 'completed' END WHERE id=_id;
 IF NOT procurement AND _as='sale' AND s.delivery_date IS NULL AND NOT s.assembly_required THEN UPDATE sale_items SET delivered_qty=quantity WHERE sale_id=_id; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.receive_purchase(_id uuid,_invoice text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p purchase_orders;
BEGIN
 IF NOT can_any(ARRAY['sales','accounting','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO p FROM purchase_orders WHERE id=_id FOR UPDATE;
 IF p.id IS NULL THEN RAISE EXCEPTION 'Alış bulunamadı'; END IF;
 IF NOT can_any(ARRAY['accounting','warehouse']::app_role[]) AND NOT EXISTS(SELECT 1 FROM production_orders WHERE purchase_id=_id) THEN RAISE EXCEPTION 'Mal kabul yetkiniz yok'; END IF;
 IF p.status='received' THEN RETURN; END IF;
 IF p.status NOT IN ('draft','ordered') THEN RAISE EXCEPTION 'Bu alış işlenemez'; END IF;
 IF NOT EXISTS(SELECT 1 FROM purchase_items WHERE purchase_id=_id) THEN RAISE EXCEPTION 'Alışta ürün yok'; END IF;
 INSERT INTO stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note,created_by)
 SELECT CASE WHEN pr.is_set AND EXISTS(SELECT 1 FROM production_orders WHERE purchase_id=_id) THEN coalesce(c.component_id,i.product_id) ELSE i.product_id END,p.warehouse_id,'in',i.quantity*coalesce(c.quantity,1),'purchase',_id,'Mal kabul — Alış #'||p.doc_no,auth.uid()
 FROM purchase_items i JOIN products pr ON pr.id=i.product_id LEFT JOIN product_set_items c ON pr.is_set AND c.set_id=pr.id AND EXISTS(SELECT 1 FROM production_orders WHERE purchase_id=_id) WHERE i.purchase_id=_id;
 UPDATE products pr SET purchase_price=i.unit_cost FROM purchase_items i WHERE i.purchase_id=_id AND pr.id=i.product_id AND i.unit_cost>0;
 UPDATE suppliers SET balance=balance+p.total WHERE id=p.supplier_id;
 UPDATE purchase_orders SET status='received',received_at=now(),invoice_no=coalesce(nullif(_invoice,''),invoice_no) WHERE id=_id;
END $$;
CREATE OR REPLACE FUNCTION public.store_workflow_action(_sale uuid,_action text,_body text DEFAULT '') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s sales; o record; it record; issued integer;
BEGIN
 IF NOT can_any(ARRAY['sales','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Sipariş bulunamadı'; END IF;
 IF _action='message' THEN
  IF length(trim(_body)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Mesaj 1-2000 karakter olmalı'; END IF;
  INSERT INTO workflow_messages(sale_id,author,body,created_by) VALUES(_sale,'store',trim(_body),auth.uid());
 ELSIF _action='shipment' THEN
  IF s.confirmed_at IS NULL OR s.status='cancelled' THEN RAISE EXCEPTION 'Önce müşteri belgesini sipariş veya satış olarak onaylayın'; END IF;
  IF EXISTS(SELECT 1 FROM sale_workflows WHERE sale_id=_sale AND stock_issued_at IS NOT NULL) THEN RETURN; END IF;
  IF NOT EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_sale) THEN RAISE EXCEPTION 'Tedarikçi siparişi bulunamadı'; END IF;
  IF EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_sale AND state='rejected') THEN RAISE EXCEPTION 'Reddedilen tedarikçi siparişi sevk edilemez'; END IF;
  FOR o IN SELECT * FROM production_orders WHERE sale_id=_sale ORDER BY id FOR UPDATE LOOP
   IF o.state<>'received' THEN UPDATE production_orders SET state='ready' WHERE id=o.id; PERFORM receive_purchase(o.purchase_id,''); END IF;
  END LOOP;
  FOR it IN SELECT coalesce(c.component_id,i.product_id) pid,sum(i.quantity*coalesce(c.quantity,1))::integer qty FROM sale_items i JOIN products p ON p.id=i.product_id LEFT JOIN product_set_items c ON p.is_set AND c.set_id=p.id WHERE i.sale_id=_sale GROUP BY coalesce(c.component_id,i.product_id) LOOP
   SELECT coalesce(sum(quantity),0)::integer INTO issued FROM stock_movements WHERE ref_type='sale' AND ref_id=_sale AND movement_type='sale' AND product_id=it.pid;
   IF it.qty>issued THEN
    PERFORM 1 FROM stock WHERE product_id=it.pid AND warehouse_id=s.warehouse_id AND quantity>=it.qty-issued FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Sevkiyat için depoda yeterli stok yok'; END IF;
    INSERT INTO stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note) VALUES(it.pid,s.warehouse_id,'sale',it.qty-issued,'sale',_sale,'Müşteri sevkiyatı #'||s.doc_no);
   END IF;
  END LOOP;
  UPDATE sale_workflows SET shipment_approved_at=now(),stock_issued_at=now() WHERE sale_id=_sale;
 ELSE RAISE EXCEPTION 'Geçersiz işlem'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.set_order_status(_id uuid,_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT can_any(ARRAY['sales','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 IF _status NOT IN ('received','approved','production','ready','in_warehouse','shipped','delivered') THEN RAISE EXCEPTION 'Geçersiz durum'; END IF;
 PERFORM 1 FROM sales WHERE id=_id AND confirmed_at IS NOT NULL AND archived_at IS NULL AND status<>'cancelled' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Açık sipariş bulunamadı'; END IF;
 IF _status IN ('shipped','delivered') AND EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_id) THEN PERFORM store_workflow_action(_id,'shipment'); END IF;
 UPDATE sales SET status=_status,actual_delivery_date=CASE WHEN _status='delivered' THEN coalesce(actual_delivery_date,(now() AT TIME ZONE 'Europe/Istanbul')::date) ELSE actual_delivery_date END WHERE id=_id;
 IF _status='delivered' THEN UPDATE sale_items SET delivered_qty=quantity WHERE sale_id=_id; END IF;
END $$;
CREATE FUNCTION public.save_sale_document(_header jsonb,_items jsonb,_as text,_payments jsonb DEFAULT '[]') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE sid uuid; h sales; payment jsonb;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 IF _as NOT IN ('quote','order','sale') OR jsonb_typeof(_items)<>'array' OR jsonb_array_length(_items) NOT BETWEEN 1 AND 100 OR jsonb_typeof(_payments)<>'array' THEN RAISE EXCEPTION 'Geçersiz belge'; END IF;
 INSERT INTO sales(customer_id,warehouse_id,sale_kind,doc_type,discount,shipping_fee,assembly_fee,customer_approval_required,supplier_approval_required,delivery_date,due_date,notes,assembly_required,created_by) VALUES((_header->>'customer_id')::uuid,(_header->>'warehouse_id')::uuid,coalesce(_header->>'sale_kind','retail'),'quote',coalesce((_header->>'discount')::numeric,0),coalesce((_header->>'shipping_fee')::numeric,0),coalesce((_header->>'assembly_fee')::numeric,0),coalesce((_header->>'customer_approval_required')::boolean,true),coalesce((_header->>'supplier_approval_required')::boolean,true),nullif(_header->>'delivery_date','')::date,nullif(_header->>'due_date','')::date,_header->>'notes',coalesce((_header->>'assembly_required')::boolean,false),auth.uid()) RETURNING id INTO sid;
 INSERT INTO sale_items(sale_id,product_id,quantity,unit_price,discount_pct,vat_rate,description) SELECT sid,(value->>'product_id')::uuid,(value->>'quantity')::integer,(value->>'unit_price')::numeric,coalesce((value->>'discount_pct')::numeric,0),coalesce((value->>'vat_rate')::numeric,0),value->>'description' FROM jsonb_array_elements(_items);
 PERFORM ensure_sale_procurement(sid);
 IF _as<>'quote' THEN
  PERFORM confirm_sale(sid,_as);
  SELECT * INTO h FROM sales WHERE id=sid;
  IF (SELECT coalesce(sum((value->>'amount')::numeric),0) FROM jsonb_array_elements(_payments))>h.total THEN RAISE EXCEPTION 'Ödeme toplamı belge tutarını aşamaz'; END IF;
  FOR payment IN SELECT value FROM jsonb_array_elements(_payments) LOOP
   IF (payment->>'amount')::numeric>0 THEN INSERT INTO payments(customer_id,sale_id,method,amount,note,created_by) VALUES(h.customer_id,sid,payment->>'method',(payment->>'amount')::numeric,CASE WHEN _as='order' THEN 'Kapora' ELSE NULL END,auth.uid()); END IF;
  END LOOP;
 END IF;
 RETURN sid;
END $$;
REVOKE ALL ON FUNCTION public.save_sale_document(jsonb,jsonb,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_sale_document(jsonb,jsonb,text,jsonb) TO authenticated;