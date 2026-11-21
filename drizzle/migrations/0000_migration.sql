create type public.app_role as enum ('admin','sales','warehouse','accounting');

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  phone text,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.branches to authenticated;
grant all on public.branches to service_role;
alter table public.branches enable row level security;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  phone text,
  branch_id uuid references public.branches(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role app_role not null,
  unique (user_id, role)
);
grant select, insert, delete on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create or replace function public.is_staff(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id)
$$;

create policy "staff read branches" on public.branches for select to authenticated using (public.is_staff(auth.uid()));
create policy "admin manage branches" on public.branches for all to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

create policy "staff read profiles" on public.profiles for select to authenticated using (public.is_staff(auth.uid()) or id = auth.uid());
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid() or public.has_role(auth.uid(),'admin'));

create policy "read own or admin roles" on public.user_roles for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "admin insert roles" on public.user_roles for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "admin delete roles" on public.user_roles for delete to authenticated using (public.has_role(auth.uid(),'admin'));

create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid(),
  action text not null,
  table_name text not null,
  record_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
grant select on public.audit_log to authenticated;
grant all on public.audit_log to service_role;
alter table public.audit_log enable row level security;
create policy "admin read audit" on public.audit_log for select to authenticated using (public.has_role(auth.uid(),'admin'));

create or replace function public.log_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(user_id, action, table_name, record_id, details)
  values (auth.uid(), TG_OP, TG_TABLE_NAME,
    coalesce((case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end)->>'id',''),
    case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end);
  return coalesce(NEW, OLD);
end $$;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), new.email);
  if not exists (select 1 from public.user_roles where role='admin') then
    insert into public.user_roles(user_id, role) values (new.id, 'admin');
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create table public.customer_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.customer_groups to authenticated;
grant all on public.customer_groups to service_role;
alter table public.customer_groups enable row level security;
create policy "staff all groups" on public.customer_groups for all to authenticated using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches(id) on delete set null,
  group_id uuid references public.customer_groups(id) on delete set null,
  full_name text not null,
  phone text,
  email text,
  address text,
  city text,
  tax_no text,
  notes text,
  balance numeric(14,2) not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.customers to authenticated;
grant all on public.customers to service_role;
alter table public.customers enable row level security;
create policy "staff read customers" on public.customers for select to authenticated using (public.is_staff(auth.uid()));
create policy "sales write customers" on public.customers for insert to authenticated with check (public.has_role(auth.uid(),'admin') or public.has_role(auth.uid(),'sales') or public.has_role(auth.uid(),'accounting'));
create policy "sales update customers" on public.customers for update to authenticated using (public.has_role(auth.uid(),'admin') or public.has_role(auth.uid(),'sales') or public.has_role(auth.uid(),'accounting'));
create policy "admin delete customers" on public.customers for delete to authenticated using (public.has_role(auth.uid(),'admin'));
create trigger audit_customers after insert or update or delete on public.customers for each row execute function public.log_change();
create trigger audit_branches after insert or update or delete on public.branches for each row execute function public.log_change();

insert into public.branches(name) values ('Merkez Mağaza');
insert into public.customer_groups(name) values ('Perakende'),('Toptan'),('Kurumsal');