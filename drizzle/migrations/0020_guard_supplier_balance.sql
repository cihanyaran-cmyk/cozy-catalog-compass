CREATE OR REPLACE FUNCTION public.guard_supplier_balance()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if TG_OP = 'INSERT' then new.balance := 0;
  elsif new.balance is distinct from old.balance then raise exception 'Bakiye elle değiştirilemez; bakiye hareketi girin'; end if;
  return new;
end $$;
DROP TRIGGER IF EXISTS guard_suppliers_balance ON public.suppliers;
CREATE TRIGGER guard_suppliers_balance BEFORE INSERT OR UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_balance();