ALTER TABLE public.customers ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE public.suppliers ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE public.sales ADD COLUMN customer_approval_required boolean NOT NULL DEFAULT true, ADD COLUMN supplier_approval_required boolean NOT NULL DEFAULT true, ADD COLUMN archived_at timestamptz;
ALTER TABLE public.purchase_orders ADD COLUMN archived_at timestamptz;
CREATE TABLE public.finance_transfers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text NOT NULL CHECK(source_kind IN ('cash','customer','supplier')),source_id uuid NOT NULL,target_kind text NOT NULL CHECK(target_kind IN ('cash','customer','supplier')),target_id uuid NOT NULL,amount numeric(14,2) NOT NULL CHECK(amount>0),description text NOT NULL CHECK(length(trim(description)) BETWEEN 3 AND 500),created_by uuid NOT NULL DEFAULT auth.uid(),created_at timestamptz NOT NULL DEFAULT now(),CHECK(source_kind<>target_kind OR source_id<>target_id));
GRANT SELECT ON public.finance_transfers TO authenticated; GRANT ALL ON public.finance_transfers TO service_role;
ALTER TABLE public.finance_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON public.finance_transfers FOR SELECT TO authenticated USING(public.is_staff(auth.uid()));
CREATE TRIGGER audit_finance_transfers AFTER INSERT ON public.finance_transfers FOR EACH ROW EXECUTE FUNCTION public.log_change();
CREATE FUNCTION public.post_finance_transfer(_source_kind text,_source_id uuid,_target_kind text,_target_id uuid,_amount numeric,_description text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE tid uuid; endpoint record; note text; ref text;
BEGIN
 IF NOT public.can_any(ARRAY['accounting']::app_role[]) THEN RAISE EXCEPTION 'Muhasebe yetkisi gerekli'; END IF;
 IF _amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2) OR _amount::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Geçerli bir tutar girin'; END IF;
 IF _source_kind NOT IN ('cash','customer','supplier') OR _target_kind NOT IN ('cash','customer','supplier') OR _source_kind IS NULL OR _target_kind IS NULL THEN RAISE EXCEPTION 'Geçersiz hesap türü'; END IF;
 IF _source_kind=_target_kind AND _source_id=_target_id THEN RAISE EXCEPTION 'Kaynak ve hedef aynı olamaz'; END IF;
 IF length(trim(coalesce(_description,''))) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Açıklama 3-500 karakter olmalı'; END IF;
 FOR endpoint IN SELECT _source_kind AS kind,_source_id AS id UNION ALL SELECT _target_kind,_target_id ORDER BY kind,id LOOP
  IF endpoint.kind='cash' THEN PERFORM 1 FROM public.cash_accounts WHERE id=endpoint.id AND active FOR UPDATE;
  ELSIF endpoint.kind='customer' THEN PERFORM 1 FROM public.customers WHERE id=endpoint.id AND active FOR UPDATE;
  ELSE PERFORM 1 FROM public.suppliers WHERE id=endpoint.id AND active FOR UPDATE; END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hesap bulunamadı veya pasif'; END IF;
 END LOOP;
 INSERT INTO public.finance_transfers(source_kind,source_id,target_kind,target_id,amount,description) VALUES(_source_kind,_source_id,_target_kind,_target_id,_amount,trim(_description)) RETURNING id INTO tid;
 note:='Virman '||tid||' — '||trim(_description); ref:=CASE WHEN _source_kind='cash' AND _target_kind='cash' THEN 'virman_internal' ELSE 'virman' END;
 IF _source_kind='cash' THEN INSERT INTO public.cash_movements(account_id,direction,amount,category,description,ref_type,ref_id,created_by) VALUES(_source_id,'out',_amount,'Virman',note,ref,tid,auth.uid());
 ELSIF _source_kind='customer' THEN INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,created_by) VALUES(_source_id,'credit',_amount,note,auth.uid());
 ELSE INSERT INTO public.supplier_balance_adjustments(supplier_id,direction,amount,description,created_by) VALUES(_source_id,'increase',_amount,left(note,500),auth.uid()); END IF;
 IF _target_kind='cash' THEN INSERT INTO public.cash_movements(account_id,direction,amount,category,description,ref_type,ref_id,created_by) VALUES(_target_id,'in',_amount,'Virman',note,ref,tid,auth.uid());
 ELSIF _target_kind='customer' THEN INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,created_by) VALUES(_target_id,'debit',_amount,note,auth.uid());
 ELSE INSERT INTO public.supplier_balance_adjustments(supplier_id,direction,amount,description,created_by) VALUES(_target_id,'decrease',_amount,left(note,500),auth.uid()); END IF;
 RETURN tid;
END $$;
REVOKE ALL ON FUNCTION public.post_finance_transfer(text,uuid,text,uuid,numeric,text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.post_finance_transfer(text,uuid,text,uuid,numeric,text) TO authenticated;
CREATE FUNCTION public.archive_document(_kind text,_id uuid,_archive boolean DEFAULT true) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF _kind='sale' THEN
  IF NOT public.can_any(ARRAY['sales','accounting']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
  UPDATE public.sales SET archived_at=CASE WHEN _archive THEN now() ELSE NULL END WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Belge bulunamadı'; END IF;
  IF _archive THEN UPDATE public.workflow_links SET revoked_at=now() WHERE sale_id=_id AND revoked_at IS NULL; END IF;
 ELSIF _kind='purchase' THEN
  IF NOT public.can_any(ARRAY['accounting','warehouse']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
  UPDATE public.purchase_orders SET archived_at=CASE WHEN _archive THEN now() ELSE NULL END WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Belge bulunamadı'; END IF;
  IF _archive THEN UPDATE public.workflow_links SET revoked_at=now() WHERE production_id IN (SELECT id FROM public.production_orders WHERE purchase_id=_id) AND revoked_at IS NULL; END IF;
 ELSE RAISE EXCEPTION 'Geçersiz belge'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.archive_document(text,uuid,boolean) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.archive_document(text,uuid,boolean) TO authenticated;
CREATE FUNCTION public.set_approval_requirement(_sale uuid,_audience text,_required boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE s public.sales; BEGIN
 IF NOT public.can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM public.sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.confirmed_at IS NOT NULL OR s.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Onay tercihi yalnızca açık teklifte değişir'; END IF;
 IF _audience='customer' THEN UPDATE public.sales SET customer_approval_required=_required WHERE id=_sale;
 ELSIF _audience='supplier' THEN UPDATE public.sales SET supplier_approval_required=_required WHERE id=_sale;
 ELSE RAISE EXCEPTION 'Geçersiz onay türü'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_approval_requirement(uuid,text,boolean) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.set_approval_requirement(uuid,text,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.prepare_production(_sale uuid, _lines jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE s public.sales; l jsonb; BEGIN
 IF NOT public.can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM public.sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.doc_type<>'quote' OR s.confirmed_at IS NOT NULL OR s.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Yalnızca açık teklif düzenlenebilir'; END IF;
 IF s.customer_approval_required AND NOT EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=_sale AND customer_approved_at IS NOT NULL) THEN RAISE EXCEPTION 'Önce müşteri onayı gerekli'; END IF;
 IF jsonb_typeof(_lines)<>'array' OR jsonb_array_length(_lines)>100 OR jsonb_array_length(_lines)=0 THEN RAISE EXCEPTION 'Geçersiz ürünler'; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(_lines) LOOP
  IF NOT EXISTS(SELECT 1 FROM public.sale_items WHERE id=(l->>'sale_item_id')::uuid AND sale_id=_sale) THEN RAISE EXCEPTION 'Ürün bu teklife ait değil'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=(l->>'supplier_id')::uuid AND active) THEN RAISE EXCEPTION 'Aktif tedarikçi seçin'; END IF;
  INSERT INTO public.production_lines(sale_item_id,supplier_id,unit_cost,deadline,specifications) VALUES((l->>'sale_item_id')::uuid,(l->>'supplier_id')::uuid,(l->>'unit_cost')::numeric,(l->>'deadline')::date,left(coalesce(l->>'specifications',''),4000)) ON CONFLICT(sale_item_id) DO UPDATE SET supplier_id=EXCLUDED.supplier_id,unit_cost=EXCLUDED.unit_cost,deadline=EXCLUDED.deadline,specifications=EXCLUDED.specifications;
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.convert_production(_sale uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE s public.sales; g record; pid uuid; oid uuid; BEGIN
 IF NOT public.can_any(ARRAY['sales']::app_role[]) THEN RAISE EXCEPTION 'Yetkiniz yok'; END IF;
 SELECT * INTO s FROM public.sales WHERE id=_sale FOR UPDATE;
 IF s.id IS NULL OR s.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Teklif bulunamadı'; END IF;
 IF EXISTS(SELECT 1 FROM public.production_orders WHERE sale_id=_sale) THEN RETURN; END IF;
 IF s.doc_type<>'quote' OR s.confirmed_at IS NOT NULL OR s.warehouse_id IS NULL OR s.customer_id IS NULL THEN RAISE EXCEPTION 'Geçerli teklif, müşteri ve depo gerekli'; END IF;
 IF s.customer_approval_required AND NOT EXISTS(SELECT 1 FROM public.sale_workflows WHERE sale_id=_sale AND customer_approved_at IS NOT NULL) THEN RAISE EXCEPTION 'Müşteri onayı gerekli'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sale_items WHERE sale_id=_sale) OR EXISTS(SELECT 1 FROM public.sale_items i LEFT JOIN public.production_lines l ON l.sale_item_id=i.id WHERE i.sale_id=_sale AND l.id IS NULL) THEN RAISE EXCEPTION 'Her ürün için tedarikçi, alış fiyatı ve termin girin'; END IF;
 INSERT INTO public.sale_workflows(sale_id) VALUES(_sale) ON CONFLICT DO NOTHING;
 FOR g IN SELECT l.supplier_id,max(l.deadline) AS deadline FROM public.production_lines l JOIN public.sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale GROUP BY l.supplier_id LOOP
  IF NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=g.supplier_id AND active) THEN RAISE EXCEPTION 'Aktif tedarikçi seçin'; END IF;
  INSERT INTO public.purchase_orders(supplier_id,warehouse_id,status,expected_date,notes,created_by) VALUES(g.supplier_id,s.warehouse_id,'ordered',g.deadline,'Müşteri siparişi #'||s.doc_no,auth.uid()) RETURNING id INTO pid;
  INSERT INTO public.purchase_items(purchase_id,product_id,quantity,unit_cost) SELECT pid,i.product_id,i.quantity,l.unit_cost FROM public.production_lines l JOIN public.sale_items i ON i.id=l.sale_item_id WHERE i.sale_id=_sale AND l.supplier_id=g.supplier_id;
  INSERT INTO public.production_orders(sale_id,supplier_id,purchase_id,state) VALUES(_sale,g.supplier_id,pid,CASE WHEN s.supplier_approval_required THEN 'requested' ELSE 'accepted' END) RETURNING id INTO oid;
  UPDATE public.production_lines l SET production_id=oid FROM public.sale_items i WHERE i.id=l.sale_item_id AND i.sale_id=_sale AND l.supplier_id=g.supplier_id;
 END LOOP;
 INSERT INTO public.customer_ledger(customer_id,entry_type,amount,description,sale_id) VALUES(s.customer_id,'debit',s.total,'Üretim siparişi #'||s.doc_no,_sale);
 UPDATE public.sales SET doc_type='order',confirmed_at=now(),status='received' WHERE id=_sale;
END $$;
CREATE POLICY product_images_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='product-images' AND public.is_staff(auth.uid()));
CREATE POLICY product_images_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='product-images' AND public.can_any(ARRAY['warehouse']::public.app_role[]) AND (storage.foldername(name))[1]=auth.uid()::text);
CREATE POLICY product_images_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='product-images' AND public.can_any(ARRAY['warehouse']::public.app_role[]) AND (storage.foldername(name))[1]=auth.uid()::text);