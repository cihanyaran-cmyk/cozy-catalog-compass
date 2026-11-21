CREATE TABLE public.messaging_settings (id boolean PRIMARY KEY DEFAULT true CHECK(id=true), whatsapp_phone text NOT NULL CHECK(whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.messaging_settings TO authenticated;
GRANT ALL ON public.messaging_settings TO service_role;
ALTER TABLE public.messaging_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY admin_read ON public.messaging_settings FOR SELECT TO authenticated USING(public.has_role(auth.uid(),'admin'));
CREATE POLICY admin_insert ON public.messaging_settings FOR INSERT TO authenticated WITH CHECK(public.has_role(auth.uid(),'admin'));
CREATE POLICY admin_update ON public.messaging_settings FOR UPDATE TO authenticated USING(public.has_role(auth.uid(),'admin')) WITH CHECK(public.has_role(auth.uid(),'admin'));
CREATE TRIGGER audit_messaging_settings AFTER INSERT OR UPDATE OR DELETE ON public.messaging_settings FOR EACH ROW EXECUTE FUNCTION public.log_change();