CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
begin
  insert into public.profiles(id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), new.email);
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ select _user_id = auth.uid() and exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ select _user_id = auth.uid() and exists (select 1 from public.user_roles where user_id = _user_id) $$;

REVOKE EXECUTE ON FUNCTION public.recalc_sale(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_protected_cols()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if TG_TABLE_NAME in ('customers','cash_accounts') then
    if TG_OP = 'INSERT' then new.balance := 0;
    elsif new.balance is distinct from old.balance then raise exception 'Bakiye elle değiştirilemez'; end if;
  elsif TG_TABLE_NAME = 'sales' then
    if TG_OP = 'INSERT' then
      new.confirmed_at := null; new.paid := 0;
      if new.status not in ('draft','pending','open','teklif') then null; end if;
    elsif new.confirmed_at is distinct from old.confirmed_at or new.status is distinct from old.status
       or new.paid is distinct from old.paid or new.total is distinct from old.total
       or new.subtotal is distinct from old.subtotal then
      raise exception 'Bu alanlar yalnızca sistem işlemleriyle değişir';
    end if;
  end if;
  return new;
end $$;

CREATE TRIGGER guard_customers BEFORE INSERT OR UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.guard_protected_cols();
CREATE TRIGGER guard_cash_accounts BEFORE INSERT OR UPDATE ON public.cash_accounts FOR EACH ROW EXECUTE FUNCTION public.guard_protected_cols();
CREATE TRIGGER guard_sales BEFORE UPDATE ON public.sales FOR EACH ROW EXECUTE FUNCTION public.guard_protected_cols();