CREATE TABLE public.supplier_balance_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('increase','decrease')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  description text NOT NULL CHECK (char_length(description) BETWEEN 3 AND 500),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.supplier_balance_adjustments TO authenticated;
GRANT ALL ON public.supplier_balance_adjustments TO service_role;
ALTER TABLE public.supplier_balance_adjustments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read" ON public.supplier_balance_adjustments FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "accounting insert" ON public.supplier_balance_adjustments FOR INSERT TO authenticated WITH CHECK (public.can_any(array['accounting']::app_role[]) AND created_by = auth.uid());
CREATE OR REPLACE FUNCTION public.apply_supplier_adjustment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.suppliers SET balance = balance + CASE WHEN NEW.direction = 'increase' THEN NEW.amount ELSE -NEW.amount END WHERE id = NEW.supplier_id;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.apply_supplier_adjustment() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER apply_supplier_adjustment AFTER INSERT ON public.supplier_balance_adjustments FOR EACH ROW EXECUTE FUNCTION public.apply_supplier_adjustment();
CREATE TRIGGER audit_supplier_balance_adjustments AFTER INSERT OR UPDATE OR DELETE ON public.supplier_balance_adjustments FOR EACH ROW EXECUTE FUNCTION public.log_change();