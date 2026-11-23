ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS manual_procurement boolean NOT NULL DEFAULT false;
ALTER TABLE public.sale_items ADD COLUMN IF NOT EXISTS shipped_qty integer NOT NULL DEFAULT 0;
UPDATE public.sale_items i SET shipped_qty=i.quantity FROM public.sale_workflows w WHERE w.sale_id=i.sale_id AND w.stock_issued_at IS NOT NULL;
UPDATE public.sale_items SET shipped_qty=greatest(shipped_qty,delivered_qty);
ALTER TABLE public.production_orders DROP CONSTRAINT IF EXISTS production_orders_sale_id_supplier_id_key;

CREATE OR REPLACE FUNCTION public.save_sale_document(_header jsonb, _items jsonb, _as text, _payments jsonb DEFAULT '[]'::jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE sid uuid; h sales; payment jsonb;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 IF _as NOT IN ('quote','order','sale') OR jsonb_typeof(_items)<>'array' OR jsonb_array_length(_items) NOT BETWEEN 1 AND 100 OR jsonb_typeof(_payments)<>'array' THEN RAISE EXCEPTION 'Geçersiz belge'; END IF;
 INSERT INTO sales(customer_id,warehouse_id,sale_kind,doc_type,discount,shipping_fee,assembly_fee,customer_approval_required,supplier_approval_required,manual_procurement,delivery_date,due_date,notes,assembly_required,created_by) VALUES((_header->>'customer_id')::uuid,(_header->>'warehouse_id')::uuid,coalesce(_header->>'sale_kind','retail'),'quote',coalesce((_header->>'discount')::numeric,0),coalesce((_header->>'shipping_fee')::numeric,0),coalesce((_header->>'assembly_fee')::numeric,0),coalesce((_header->>'customer_approval_required')::boolean,true),coalesce((_header->>'supplier_approval_required')::boolean,true),coalesce((_header->>'manual_procurement')::boolean,false),nullif(_header->>'delivery_date','')::date,nullif(_header->>'due_date','')::date,_header->>'notes',coalesce((_header->>'assembly_required')::boolean,false),auth.uid()) RETURNING id INTO sid;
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

CREATE OR REPLACE FUNCTION public.ensure_sale_procurement(_sale uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s sales; r record;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL OR s.status IN ('cancelled','delivered') THEN RAISE EXCEPTION 'Açık müşteri belgesi gerekli'; END IF;
 IF EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_sale) THEN RETURN; END IF;
 IF s.manual_procurement AND EXISTS(SELECT 1 FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale) THEN RETURN; END IF;
 PERFORM 1 FROM stock WHERE warehouse_id=s.warehouse_id ORDER BY product_id FOR UPDATE;
 FOR r IN SELECT sh.*,i.product_id,i.description,p.supplier_id,p.purchase_price,p.name FROM sale_shortages(_sale) sh JOIN sale_items i ON i.id=sh.sale_item_id JOIN products p ON p.id=i.product_id LOOP
  IF s.warehouse_id IS NULL THEN RAISE EXCEPTION 'Eksik stok tedariki için depo seçin'; END IF;
  IF r.supplier_id IS NULL OR NOT EXISTS(SELECT 1 FROM suppliers WHERE id=r.supplier_id AND active) THEN RAISE EXCEPTION '% için ürün kartında aktif tedarikçi seçin',r.name; END IF;
  INSERT INTO production_lines(sale_item_id,supplier_id,unit_cost,deadline,specifications,procurement_quantity) VALUES(r.sale_item_id,r.supplier_id,r.purchase_price,coalesce(s.delivery_date,s.due_date,(now() AT TIME ZONE 'Europe/Istanbul')::date),coalesce(r.description,''),r.quantity) ON CONFLICT(sale_item_id) DO UPDATE SET procurement_quantity=EXCLUDED.procurement_quantity;
 END LOOP;
 IF NOT s.manual_procurement THEN PERFORM convert_production(_sale); END IF;
 IF s.status='completed' AND s.actual_delivery_date IS NULL AND EXISTS(SELECT 1 FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale) THEN UPDATE sales SET status='received' WHERE id=_sale; UPDATE sale_items SET delivered_qty=0 WHERE sale_id=_sale; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.confirm_sale(_id uuid, _as text DEFAULT 'sale'::text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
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
 procurement:=EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_id) OR EXISTS(SELECT 1 FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_id);
 IF NOT procurement THEN
  FOR it IN SELECT coalesce(c.component_id,i.product_id) pid,sum(i.quantity*coalesce(c.quantity,1))::integer qty FROM sale_items i JOIN products p ON p.id=i.product_id LEFT JOIN product_set_items c ON p.is_set AND c.set_id=p.id WHERE i.sale_id=_id GROUP BY coalesce(c.component_id,i.product_id) LOOP
   INSERT INTO stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note) VALUES(it.pid,s.warehouse_id,'sale',it.qty,'sale',_id,'Belge #'||s.doc_no);
  END LOOP;
  UPDATE sale_items SET shipped_qty=quantity WHERE sale_id=_id;
 END IF;
 INSERT INTO customer_ledger(customer_id,entry_type,amount,description,sale_id) VALUES(s.customer_id,'debit',s.total,'Müşteri belgesi #'||s.doc_no,_id);
 UPDATE sales SET doc_type=_as,confirmed_at=now(),status=CASE WHEN procurement OR _as='order' OR s.delivery_date IS NOT NULL OR s.assembly_required THEN 'received' ELSE 'completed' END WHERE id=_id;
 IF NOT procurement AND _as='sale' AND s.delivery_date IS NULL AND NOT s.assembly_required THEN UPDATE sale_items SET delivered_qty=quantity WHERE sale_id=_id; END IF;
END $$;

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
  INSERT INTO purchase_orders(supplier_id,warehouse_id,status,expected_date,notes,created_by,supplier_approval_required) VALUES(g.supplier_id,s.warehouse_id,'ordered',g.deadline,'Müşteri belgesi #'||s.doc_no,auth.uid(),s.supplier_approval_required) RETURNING id INTO pid;
  INSERT INTO purchase_items(purchase_id,product_id,quantity,unit_cost) SELECT pid,i.product_id,l.procurement_quantity,l.unit_cost FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale AND l.supplier_id=g.supplier_id AND l.production_id IS NULL;
  INSERT INTO production_orders(sale_id,supplier_id,purchase_id,state) VALUES(_sale,g.supplier_id,pid,CASE WHEN s.supplier_approval_required THEN 'requested' ELSE 'accepted' END) RETURNING id INTO oid;
  UPDATE production_lines l SET production_id=oid FROM sale_items i WHERE i.id=l.sale_item_id AND i.sale_id=_sale AND l.supplier_id=g.supplier_id AND l.production_id IS NULL;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.order_production_line(_line uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE l production_lines; it sale_items; s sales; pid uuid; oid uuid;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO l FROM production_lines WHERE id=_line FOR UPDATE;
 IF l.id IS NULL THEN RAISE EXCEPTION 'Tedarik satırı bulunamadı'; END IF;
 IF l.production_id IS NOT NULL THEN RAISE EXCEPTION 'Bu ürün zaten sipariş edildi'; END IF;
 SELECT * INTO it FROM sale_items WHERE id=l.sale_item_id;
 SELECT * INTO s FROM sales WHERE id=it.sale_id FOR UPDATE;
 IF s.archived_at IS NOT NULL OR s.status IN ('cancelled','delivered','shipped') THEN RAISE EXCEPTION 'Açık müşteri belgesi gerekli'; END IF;
 IF s.warehouse_id IS NULL OR s.customer_id IS NULL THEN RAISE EXCEPTION 'Müşteri ve depo gerekli'; END IF;
 IF NOT EXISTS(SELECT 1 FROM suppliers WHERE id=l.supplier_id AND active) THEN RAISE EXCEPTION 'Aktif tedarikçi seçin'; END IF;
 INSERT INTO sale_workflows(sale_id) VALUES(s.id) ON CONFLICT DO NOTHING;
 INSERT INTO purchase_orders(supplier_id,warehouse_id,status,expected_date,notes,created_by,supplier_approval_required) VALUES(l.supplier_id,s.warehouse_id,'ordered',l.deadline,'Müşteri belgesi #'||s.doc_no,auth.uid(),s.supplier_approval_required) RETURNING id INTO pid;
 INSERT INTO purchase_items(purchase_id,product_id,quantity,unit_cost) VALUES(pid,it.product_id,l.procurement_quantity,l.unit_cost);
 INSERT INTO production_orders(sale_id,supplier_id,purchase_id,state) VALUES(s.id,l.supplier_id,pid,CASE WHEN s.supplier_approval_required THEN 'requested' ELSE 'accepted' END) RETURNING id INTO oid;
 UPDATE production_lines SET production_id=oid WHERE id=l.id;
 RETURN oid;
END $$;

CREATE OR REPLACE FUNCTION public.set_manual_procurement(_sale uuid, _manual boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 IF EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_sale) THEN RAISE EXCEPTION 'Tedarikçi siparişi açıldıktan sonra değiştirilemez'; END IF;
 UPDATE sales SET manual_procurement=_manual WHERE id=_sale AND archived_at IS NULL;
 IF NOT _manual AND EXISTS(SELECT 1 FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale) THEN PERFORM convert_production(_sale); END IF;
END $$;

CREATE OR REPLACE FUNCTION public.ship_sale_items(_sale uuid, _items jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s sales; e jsonb; it sale_items; l production_lines; o production_orders; q integer; r record; issued integer;
BEGIN
 IF NOT can_any(ARRAY['sales','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL OR s.confirmed_at IS NULL OR s.status IN ('cancelled','delivered','completed') THEN RAISE EXCEPTION 'Açık onaylı sipariş gerekli'; END IF;
 IF jsonb_typeof(_items)<>'array' OR jsonb_array_length(_items)=0 THEN RAISE EXCEPTION 'Sevk edilecek ürün seçin'; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(_items) LOOP
  q:=(e->>'quantity')::integer;
  SELECT * INTO it FROM sale_items WHERE id=(e->>'sale_item_id')::uuid AND sale_id=_sale FOR UPDATE;
  IF it.id IS NULL THEN RAISE EXCEPTION 'Ürün bu siparişe ait değil'; END IF;
  IF q IS NULL OR q<1 OR it.shipped_qty+q>it.quantity THEN RAISE EXCEPTION 'Sevk miktarı geçersiz'; END IF;
  SELECT * INTO l FROM production_lines WHERE sale_item_id=it.id;
  IF l.id IS NOT NULL THEN
   IF l.production_id IS NULL THEN RAISE EXCEPTION 'Ürün henüz tedarikçiye sipariş edilmedi'; END IF;
   SELECT * INTO o FROM production_orders WHERE id=l.production_id FOR UPDATE;
   IF o.state NOT IN ('ready','received') THEN RAISE EXCEPTION 'Ürün henüz hazır değil'; END IF;
   IF o.state='ready' THEN PERFORM receive_purchase(o.purchase_id,''); UPDATE production_orders SET state='received' WHERE id=o.id; END IF;
  END IF;
  UPDATE sale_items SET shipped_qty=shipped_qty+q WHERE id=it.id;
 END LOOP;
 FOR r IN SELECT coalesce(c.component_id,i.product_id) pid,sum(i.shipped_qty*coalesce(c.quantity,1))::integer qty FROM sale_items i JOIN products p ON p.id=i.product_id LEFT JOIN product_set_items c ON p.is_set AND c.set_id=p.id WHERE i.sale_id=_sale GROUP BY 1 LOOP
  SELECT coalesce(sum(quantity),0)::integer INTO issued FROM stock_movements WHERE ref_type='sale' AND ref_id=_sale AND movement_type='sale' AND product_id=r.pid;
  IF r.qty>issued THEN
   PERFORM 1 FROM stock WHERE product_id=r.pid AND warehouse_id=s.warehouse_id AND quantity>=r.qty-issued FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Sevkiyat için depoda yeterli stok yok'; END IF;
   INSERT INTO stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note) VALUES(r.pid,s.warehouse_id,'sale',r.qty-issued,'sale',_sale,'Kısmi sevkiyat #'||s.doc_no);
  END IF;
 END LOOP;
 INSERT INTO sale_workflows(sale_id) VALUES(_sale) ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM sale_items WHERE sale_id=_sale AND shipped_qty<quantity) THEN
  UPDATE sale_workflows SET shipment_approved_at=coalesce(shipment_approved_at,now()),stock_issued_at=coalesce(stock_issued_at,now()) WHERE sale_id=_sale;
  UPDATE sales SET status='shipped' WHERE id=_sale AND status<>'shipped';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.store_workflow_action(_sale uuid, _action text, _body text DEFAULT ''::text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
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
  IF EXISTS(SELECT 1 FROM production_lines l JOIN sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale AND l.production_id IS NULL) THEN RAISE EXCEPTION 'Tedarikçiye sipariş edilmemiş ürün var'; END IF;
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
  UPDATE sale_items SET shipped_qty=quantity WHERE sale_id=_sale;
  UPDATE sale_workflows SET shipment_approved_at=now(),stock_issued_at=now() WHERE sale_id=_sale;
 ELSE RAISE EXCEPTION 'Geçersiz işlem'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.guard_production_delivery() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.production_lines l JOIN public.sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=NEW.sale_id)
   AND NOT EXISTS(SELECT 1 FROM public.sale_items WHERE id=NEW.sale_item_id AND delivered_qty+NEW.quantity<=shipped_qty) THEN
  RAISE EXCEPTION 'Önce bu ürünü sevk edin';
 END IF;
 RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.order_production_line(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_manual_procurement(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ship_sale_items(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_production_line(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_manual_procurement(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ship_sale_items(uuid, jsonb) TO authenticated;