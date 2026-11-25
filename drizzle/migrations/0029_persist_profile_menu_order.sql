ALTER TABLE public.profiles ADD COLUMN nav_order text[];
COMMENT ON COLUMN public.profiles.nav_order IS 'Personal navigation order; null uses the default menu order.';