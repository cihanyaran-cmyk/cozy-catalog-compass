DROP POLICY IF EXISTS "allow_update_supplier_adjustments" ON public.supplier_balance_adjustments;
DROP POLICY IF EXISTS "allow_delete_supplier_adjustments" ON public.supplier_balance_adjustments;
CREATE POLICY "accounting update adjustments" ON public.supplier_balance_adjustments FOR UPDATE TO authenticated
  USING (public.can_any(ARRAY['accounting'::app_role]) OR public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.can_any(ARRAY['accounting'::app_role]) OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "accounting delete adjustments" ON public.supplier_balance_adjustments FOR DELETE TO authenticated
  USING (public.can_any(ARRAY['accounting'::app_role]) OR public.has_role(auth.uid(),'admin'));
DROP POLICY IF EXISTS "allow_update_purchase_orders" ON public.purchase_orders;
CREATE POLICY "staff update purchase orders" ON public.purchase_orders FOR UPDATE TO authenticated
  USING (public.can_any(ARRAY['accounting'::app_role,'warehouse'::app_role]) OR public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.can_any(ARRAY['accounting'::app_role,'warehouse'::app_role]) OR public.has_role(auth.uid(),'admin'));