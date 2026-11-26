CREATE OR REPLACE FUNCTION public.confirm_sale(_id uuid, _as text DEFAULT 'sale'::text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s sales; it record; procurement boolean;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 IF _as IS NULL OR _as NOT IN ('quote','order','sale') THEN RAISE EXCEPTION 'Geçersiz belge türü'; END IF;
 SELECT * INTO s FROM sales WHERE id=_id FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Belge bulunamadı'; END IF;
 IF s.status='cancelled' THEN RAISE EXCEPTION 'İptal edilmiş belgenin türü değiştirilemez'; END IF;
 -- A posted document only changes its classification; never repost stock, debt or procurement.
 IF s.confirmed_at IS NOT NULL THEN
  UPDATE sales SET doc_type=_as WHERE id=_id;
  RETURN;
 END IF;
 IF _as='quote' THEN UPDATE sales SET doc_type='quote' WHERE id=_id; RETURN; END IF;
 IF s.customer_approval_required AND NOT EXISTS(SELECT 1 FROM sale_workflows WHERE sale_id=_id AND customer_approved_at IS NOT NULL) THEN RAISE EXCEPTION 'Müşteri onayı gerekli'; END IF;
 PERFORM ensure_sale_procurement(_id);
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
END $function$;
REVOKE ALL ON FUNCTION public.confirm_sale(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_sale(uuid,text) TO authenticated, service_role;