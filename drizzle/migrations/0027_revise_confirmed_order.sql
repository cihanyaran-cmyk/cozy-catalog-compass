CREATE OR REPLACE FUNCTION public.sale_issued_qty(_sale uuid, _pid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
 SELECT (coalesce(sum(CASE WHEN movement_type='sale' THEN quantity ELSE -quantity END),0))::integer FROM stock_movements WHERE ref_type='sale' AND ref_id=_sale AND product_id=_pid AND movement_type IN ('sale','return');
$$;

CREATE OR REPLACE FUNCTION public.sale_shortages(_sale uuid)
 RETURNS TABLE(sale_item_id uuid, quantity integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 WITH demand AS (
 SELECT i.id,coalesce(c.component_id,i.product_id) pid,i.quantity,coalesce(c.quantity,1) factor,i.quantity*coalesce(c.quantity,1) needed
 FROM sale_items i JOIN products p ON p.id=i.product_id LEFT JOIN product_set_items c ON p.is_set AND c.set_id=p.id WHERE i.sale_id=_sale
 ), allocated AS (
 SELECT d.*,coalesce(sum(d.needed) OVER(PARTITION BY d.pid ORDER BY d.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) earlier,
 greatest(0,coalesce(st.quantity,0)+public.sale_issued_qty(_sale,d.pid)) available
 FROM demand d JOIN sales s ON s.id=_sale LEFT JOIN stock st ON st.product_id=d.pid AND st.warehouse_id=s.warehouse_id
 ) SELECT a.id,max(least(a.quantity,ceil(greatest(0,a.needed-greatest(0,a.available-a.earlier))::numeric/a.factor)))::integer FROM allocated a GROUP BY a.id HAVING max(greatest(0,a.needed-greatest(0,a.available-a.earlier)))>0;
$function$;

CREATE OR REPLACE FUNCTION public.ship_sale_items(_sale uuid, _items jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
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
  issued:=public.sale_issued_qty(_sale,r.pid);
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
END $function$;

CREATE OR REPLACE FUNCTION public.revise_order(_id uuid, _header jsonb, _items jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s sales; nt sales; e jsonb; it sale_items; l production_lines; q integer; keep uuid[] := '{}'; nid uuid; was_issued boolean; r record; issued integer; delta numeric; placed boolean;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM sales WHERE id=_id FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL OR s.confirmed_at IS NULL OR s.status IN ('cancelled','delivered','completed') THEN RAISE EXCEPTION 'Yalnızca teslim edilmemiş onaylı belgeler düzenlenebilir'; END IF;
 IF jsonb_typeof(_items)<>'array' OR jsonb_array_length(_items) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Belgede en az bir ürün olmalı'; END IF;
 PERFORM 1 FROM stock WHERE warehouse_id=s.warehouse_id ORDER BY product_id FOR UPDATE;
 was_issued := NOT EXISTS(SELECT 1 FROM production_orders WHERE sale_id=_id) AND NOT EXISTS(SELECT 1 FROM production_lines pl JOIN sale_items i ON i.id=pl.sale_item_id WHERE i.sale_id=_id);

 FOR e IN SELECT value FROM jsonb_array_elements(_items) LOOP
  q := (e->>'quantity')::integer;
  IF q IS NULL OR q<1 THEN RAISE EXCEPTION 'Adet en az 1 olmalı'; END IF;
  IF coalesce((e->>'unit_price')::numeric,-1)<0 THEN RAISE EXCEPTION 'Fiyat geçersiz'; END IF;
  IF nullif(e->>'id','') IS NOT NULL THEN
   SELECT * INTO it FROM sale_items WHERE id=(e->>'id')::uuid AND sale_id=_id FOR UPDATE;
   IF it.id IS NULL THEN RAISE EXCEPTION 'Ürün bu belgeye ait değil'; END IF;
   SELECT * INTO l FROM production_lines WHERE sale_item_id=it.id;
   placed := l.id IS NOT NULL AND l.production_id IS NOT NULL;
   IF q < it.delivered_qty THEN RAISE EXCEPTION 'Adet teslim edilen miktardan az olamaz'; END IF;
   IF (e->>'product_id')::uuid IS DISTINCT FROM it.product_id AND (it.delivered_qty>0 OR placed OR (NOT was_issued AND it.shipped_qty>0)) THEN RAISE EXCEPTION 'Sevk/teslim edilmiş veya tedarikçiye sipariş verilmiş ürün değiştirilemez'; END IF;
   IF placed AND q<>it.quantity THEN RAISE EXCEPTION 'Tedarikçiye sipariş verilmiş ürünün adedi değiştirilemez'; END IF;
   IF NOT was_issued AND q<it.shipped_qty THEN RAISE EXCEPTION 'Adet sevk edilen miktardan az olamaz'; END IF;
   IF l.id IS NOT NULL AND l.production_id IS NULL THEN DELETE FROM production_lines WHERE id=l.id; END IF;
   UPDATE sale_items SET product_id=(e->>'product_id')::uuid, quantity=q, unit_price=(e->>'unit_price')::numeric,
     discount_pct=coalesce((e->>'discount_pct')::numeric,0), vat_rate=coalesce((e->>'vat_rate')::numeric,0), description=e->>'description',
     shipped_qty=least(shipped_qty,q) WHERE id=it.id;
   keep := keep || it.id;
  ELSE
   INSERT INTO sale_items(sale_id,product_id,quantity,unit_price,discount_pct,vat_rate,description)
   VALUES(_id,(e->>'product_id')::uuid,q,(e->>'unit_price')::numeric,coalesce((e->>'discount_pct')::numeric,0),coalesce((e->>'vat_rate')::numeric,0),e->>'description') RETURNING id INTO nid;
   keep := keep || nid;
  END IF;
 END LOOP;

 FOR it IN SELECT * FROM sale_items WHERE sale_id=_id AND NOT (id = ANY(keep)) LOOP
  IF it.delivered_qty>0 OR EXISTS(SELECT 1 FROM production_lines WHERE sale_item_id=it.id AND production_id IS NOT NULL) OR (NOT was_issued AND it.shipped_qty>0) THEN
   RAISE EXCEPTION 'Sevk/teslim edilmiş veya tedarikçiye sipariş verilmiş ürün silinemez'; END IF;
  DELETE FROM production_lines WHERE sale_item_id=it.id;
  DELETE FROM sale_items WHERE id=it.id;
 END LOOP;

 UPDATE sales SET delivery_date=nullif(_header->>'delivery_date','')::date, due_date=nullif(_header->>'due_date','')::date,
   notes=_header->>'notes', discount=coalesce((_header->>'discount')::numeric,0), shipping_fee=coalesce((_header->>'shipping_fee')::numeric,0),
   assembly_fee=coalesce((_header->>'assembly_fee')::numeric,0) WHERE id=_id;

 -- shortages for new/changed lines (stock already issued for this document counts as available)
 IF was_issued THEN UPDATE sale_items SET shipped_qty=0 WHERE sale_id=_id; END IF;
 FOR r IN SELECT sh.*,i.description,p.supplier_id,p.purchase_price,p.name FROM sale_shortages(_id) sh JOIN sale_items i ON i.id=sh.sale_item_id JOIN products p ON p.id=i.product_id
   WHERE NOT EXISTS(SELECT 1 FROM production_lines x WHERE x.sale_item_id=sh.sale_item_id) LOOP
  IF r.supplier_id IS NULL OR NOT EXISTS(SELECT 1 FROM suppliers WHERE id=r.supplier_id AND active) THEN RAISE EXCEPTION '% için depoda stok yok; ürün kartında aktif tedarikçi seçin',r.name; END IF;
  INSERT INTO production_lines(sale_item_id,supplier_id,unit_cost,deadline,specifications,procurement_quantity)
  VALUES(r.sale_item_id,r.supplier_id,r.purchase_price,coalesce(s.delivery_date,s.due_date,(now() AT TIME ZONE 'Europe/Istanbul')::date),coalesce(r.description,''),r.quantity);
 END LOOP;
 IF was_issued THEN
  UPDATE sale_items i SET shipped_qty = i.quantity - coalesce((SELECT procurement_quantity FROM production_lines x WHERE x.sale_item_id=i.id),0) WHERE i.sale_id=_id;
 END IF;

 -- reconcile stock issued for this document with shipped quantities
 FOR r IN SELECT pid, sum(qty)::integer qty FROM (
   SELECT coalesce(c.component_id,i.product_id) pid, i.shipped_qty*coalesce(c.quantity,1) qty FROM sale_items i JOIN products p ON p.id=i.product_id LEFT JOIN product_set_items c ON p.is_set AND c.set_id=p.id WHERE i.sale_id=_id
   UNION ALL SELECT DISTINCT product_id, 0 FROM stock_movements WHERE ref_type='sale' AND ref_id=_id) z GROUP BY pid LOOP
  issued := public.sale_issued_qty(_id, r.pid);
  IF r.qty>issued THEN
   PERFORM 1 FROM stock WHERE product_id=r.pid AND warehouse_id=s.warehouse_id AND quantity>=r.qty-issued;
   IF NOT FOUND THEN RAISE EXCEPTION 'Depoda yeterli stok yok'; END IF;
   INSERT INTO stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note) VALUES(r.pid,s.warehouse_id,'sale',r.qty-issued,'sale',_id,'Belge düzeltmesi #'||s.doc_no);
  ELSIF r.qty<issued THEN
   INSERT INTO stock_movements(product_id,warehouse_id,movement_type,quantity,ref_type,ref_id,note) VALUES(r.pid,s.warehouse_id,'return',issued-r.qty,'sale',_id,'Belge düzeltmesi #'||s.doc_no);
  END IF;
 END LOOP;

 IF NOT s.manual_procurement AND EXISTS(SELECT 1 FROM production_lines x JOIN sale_items i ON i.id=x.sale_item_id WHERE i.sale_id=_id AND x.production_id IS NULL) THEN PERFORM convert_production(_id); END IF;
 IF s.status='shipped' AND EXISTS(SELECT 1 FROM sale_items WHERE sale_id=_id AND shipped_qty<quantity) THEN UPDATE sales SET status='received' WHERE id=_id; END IF;

 SELECT * INTO nt FROM sales WHERE id=_id;
 IF nt.total < nt.paid THEN RAISE EXCEPTION 'Yeni tutar (%) tahsil edilen tutardan az olamaz', nt.total; END IF;
 delta := nt.total - s.total;
 IF delta<>0 THEN
  INSERT INTO customer_ledger(customer_id,entry_type,amount,description,sale_id)
  VALUES(s.customer_id, CASE WHEN delta>0 THEN 'debit' ELSE 'credit' END, abs(delta), 'Belge düzeltmesi #'||s.doc_no, _id);
 END IF;
END $function$;

REVOKE ALL ON FUNCTION public.revise_order(uuid,jsonb,jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.revise_order(uuid,jsonb,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sale_issued_qty(uuid,uuid) TO authenticated;