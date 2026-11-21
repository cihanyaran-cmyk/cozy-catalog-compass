create or replace function public.can_any(_roles app_role[]) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and (role = 'admin' or role = any(_roles)))
$$;

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null, contact_name text, phone text, email text, address text, tax_no text, notes text,
  balance numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);
create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches(id) on delete set null,
  name text not null, address text,
  created_at timestamptz not null default now()
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  barcode text unique,
  name text not null,
  brand text, model text,
  category_id uuid references public.categories(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  color text, fabric text, dimensions text,
  purchase_price numeric(14,2) not null default 0,
  sale_price numeric(14,2) not null default 0,
  vat_rate numeric(5,2) not null default 20,
  min_stock integer not null default 0,
  image_url text,
  is_set boolean not null default false,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);
create table public.product_set_items (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.products(id) on delete cascade,
  component_id uuid not null references public.products(id) on delete restrict,
  quantity integer not null default 1 check (quantity > 0),
  unique (set_id, component_id)
);
create table public.stock (
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  quantity integer not null default 0,
  primary key (product_id, warehouse_id)
);
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  movement_type text not null check (movement_type in ('in','out','transfer_in','transfer_out','adjust','sale','return')),
  quantity integer not null,
  ref_type text, ref_id uuid,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.suppliers, public.categories, public.warehouses, public.products, public.product_set_items to authenticated;
grant select on public.stock to authenticated;
grant select, insert on public.stock_movements to authenticated;
grant all on public.suppliers, public.categories, public.warehouses, public.products, public.product_set_items, public.stock, public.stock_movements to service_role;

alter table public.suppliers enable row level security;
alter table public.categories enable row level security;
alter table public.warehouses enable row level security;
alter table public.products enable row level security;
alter table public.product_set_items enable row level security;
alter table public.stock enable row level security;
alter table public.stock_movements enable row level security;

create policy "staff read" on public.suppliers for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.suppliers for all to authenticated using (public.can_any(array['accounting','warehouse']::app_role[])) with check (public.can_any(array['accounting','warehouse']::app_role[]));
create policy "staff read" on public.categories for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.categories for all to authenticated using (public.can_any(array['warehouse']::app_role[])) with check (public.can_any(array['warehouse']::app_role[]));
create policy "staff read" on public.warehouses for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.warehouses for all to authenticated using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));
create policy "staff read" on public.products for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.products for all to authenticated using (public.can_any(array['warehouse']::app_role[])) with check (public.can_any(array['warehouse']::app_role[]));
create policy "staff read" on public.product_set_items for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.product_set_items for all to authenticated using (public.can_any(array['warehouse']::app_role[])) with check (public.can_any(array['warehouse']::app_role[]));
create policy "staff read" on public.stock for select to authenticated using (public.is_staff(auth.uid()));
create policy "staff read" on public.stock_movements for select to authenticated using (public.is_staff(auth.uid()));
create policy "insert" on public.stock_movements for insert to authenticated with check (public.can_any(array['warehouse','sales']::app_role[]));

create or replace function public.apply_stock_movement() returns trigger language plpgsql security definer set search_path = public as $$
declare delta integer;
begin
  delta := case when NEW.movement_type in ('out','transfer_out','sale') then -abs(NEW.quantity)
                when NEW.movement_type = 'adjust' then NEW.quantity
                else abs(NEW.quantity) end;
  insert into public.stock(product_id, warehouse_id, quantity) values (NEW.product_id, NEW.warehouse_id, delta)
  on conflict (product_id, warehouse_id) do update set quantity = public.stock.quantity + delta;
  return NEW;
end $$;
create trigger stock_movement_apply after insert on public.stock_movements for each row execute function public.apply_stock_movement();

create or replace function public.transfer_stock(_product uuid, _from uuid, _to uuid, _qty integer, _note text)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if _qty <= 0 then raise exception 'Miktar sıfırdan büyük olmalı'; end if;
  if _from = _to then raise exception 'Kaynak ve hedef depo aynı olamaz'; end if;
  insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, note) values (_product, _from, 'transfer_out', _qty, _note);
  insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, note) values (_product, _to, 'transfer_in', _qty, _note);
end $$;
grant execute on function public.transfer_stock(uuid,uuid,uuid,integer,text) to authenticated;

create trigger audit_products after insert or update or delete on public.products for each row execute function public.log_change();
create trigger audit_suppliers after insert or update or delete on public.suppliers for each row execute function public.log_change();
create trigger audit_warehouses after insert or update or delete on public.warehouses for each row execute function public.log_change();

insert into public.warehouses(name, branch_id) select 'Ana Depo', id from public.branches order by created_at limit 1;
insert into public.categories(name) values ('Koltuk Takımı'),('Yatak Odası'),('Yemek Odası'),('Genç Odası'),('Yatak & Baza'),('Aksesuar');