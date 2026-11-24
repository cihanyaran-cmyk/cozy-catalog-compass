CREATE OR REPLACE FUNCTION public.revise_order_full(_id uuid, _header jsonb, _items jsonb, _payments jsonb DEFAULT '[]'::jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s sales; nc uuid; payment jsonb; addsum numeric;
BEGIN
 IF NOT can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 IF jsonb_typeof(_payments)<>'array' THEN RAISE EXCEPTION 'Geçersiz ödeme'; END IF;
 PERFORM revise_order(_id, _header, _items);
 SELECT * INTO s FROM sales WHERE id=_id FOR UPDATE;
 nc := nullif(_header->>'customer_id','')::uuid;
 IF nc IS NOT NULL AND nc IS DISTINCT FROM s.customer_id THEN
  IF s.paid > 0 THEN RAISE EXCEPTION 'Tahsilat yapılmış belgede müşteri değiştirilemez'; END IF;
  IF NOT EXISTS(SELECT 1 FROM customers WHERE id=nc AND active) THEN RAISE EXCEPTION 'Müşteri bulunamadı'; END IF;
  IF s.total > 0 THEN
   INSERT INTO customer_ledger(customer_id,entry_type,amount,description,sale_id) VALUES(s.customer_id,'credit',s.total,'Belge başka müşteriye aktarıldı #'||s.doc_no,_id);
   INSERT INTO customer_ledger(customer_id,entry_type,amount,description,sale_id) VALUES(nc,'debit',s.total,'Belge aktarımı #'||s.doc_no,_id);
  END IF;
  UPDATE sales SET customer_id=nc WHERE id=_id;
 END IF;
 UPDATE sales SET sale_kind=coalesce(nullif(_header->>'sale_kind',''),sale_kind),
   assembly_required=coalesce((_header->>'assembly_required')::boolean,assembly_required),
   supplier_approval_required=coalesce((_header->>'supplier_approval_required')::boolean,supplier_approval_required),
   manual_procurement=coalesce((_header->>'manual_procurement')::boolean,manual_procurement)
 WHERE id=_id;
 SELECT * INTO s FROM sales WHERE id=_id;
 SELECT coalesce(sum((value->>'amount')::numeric),0) INTO addsum FROM jsonb_array_elements(_payments);
 IF addsum > 0 THEN
  IF s.paid + addsum > s.total + 0.001 THEN RAISE EXCEPTION 'Ödeme toplamı belge tutarını aşamaz'; END IF;
  FOR payment IN SELECT value FROM jsonb_array_elements(_payments) LOOP
   IF (payment->>'amount')::numeric>0 THEN
    IF payment->>'method' NOT IN ('cash','card','transfer') THEN RAISE EXCEPTION 'Geçersiz ödeme yöntemi'; END IF;
    INSERT INTO payments(customer_id,sale_id,method,amount,note,created_by) VALUES(s.customer_id,_id,payment->>'method',(payment->>'amount')::numeric,'Tahsilat',auth.uid());
   END IF;
  END LOOP;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.revise_order_full(uuid,jsonb,jsonb,jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.revise_order_full(uuid,jsonb,jsonb,jsonb) TO authenticated;