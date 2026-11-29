CREATE POLICY "allow_update_supplier_adjustments" ON public.supplier_balance_adjustments FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "allow_delete_supplier_adjustments" ON public.supplier_balance_adjustments FOR DELETE TO authenticated USING (true);