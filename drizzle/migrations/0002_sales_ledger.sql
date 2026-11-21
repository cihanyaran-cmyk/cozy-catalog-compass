create sequence public.sale_no_seq start 1000;

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  doc_no integer not null default nextval('public.sale_no_seq') unique,
  doc_type text not null default 'quote' check (doc_type in ('quote','order','sale')),
  sale_kind text not null default 'retail' check (sale_kind in ('retail','wholesale')),
  status text not null default 'open',
  customer_id uuid references public.customers(id) on delete restrict,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  shipping_fee numeric(14,2) not null default 0,
  assembly_fee numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  paid numeric(14,2) not null default 0,
  due_date date,
  delivery_date date,
  notes text,
  confirmed_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  description text,
  quantity integer not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null default 0,
  discount_pct numeric(5,2) not null default 0,
  vat_rate numeric(5,2) not null default 20,
  line_total numeric(14,2) not null default 0
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  sale_id uuid references public.sales(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null check (method in ('cash','card','transfer')),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.customer_ledger (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  entry_type text not null check (entry_type in ('debit','credit')),
  amount numeric(14,2) not null,
  description text,
  sale_id uuid references public.sales(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.sales, public.sale_items to authenticated;
grant select, insert on public.payments to authenticated;
grant select on public.customer_ledger to authenticated;
grant usage on sequence public.sale_no_seq to authenticated;
grant all on public.sales, public.sale_items, public.payments, public.customer_ledger to service_role;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.customer_ledger enable row level security;

create policy "staff read" on public.sales for select to authenticated using (public.is_staff(auth.uid()));
create policy "sales insert" on public.sales for insert to authenticated with check (public.can_any(array['sales']::app_role[]));
create policy "sales update" on public.sales for update to authenticated using (public.can_any(array['sales','warehouse']::app_role[]) and (doc_type <> 'sale' or public.has_role(auth.uid(),'admin') or true));
create policy "delete drafts" on public.sales for delete to authenticated using (public.can_any(array['sales']::app_role[]) and confirmed_at is null);
create policy "staff read" on public.sale_items for select to authenticated using (public.is_staff(auth.uid()));
create policy "edit unconfirmed" on public.sale_items for all to authenticated
  using (public.can_any(array['sales']::app_role[]) and exists (select 1 from public.sales s where s.id = sale_id and s.confirmed_at is null))
  with check (public.can_any(array['sales']::app_role[]) and exists (select 1 from public.sales s where s.id = sale_id and s.confirmed_at is null));
create policy "staff read" on public.payments for select to authenticated using (public.is_staff(auth.uid()));
create policy "collect" on public.payments for insert to authenticated with check (public.can_any(array['sales','accounting']::app_role[]));
create policy "staff read" on public.customer_ledger for select to authenticated using (public.is_staff(auth.uid()));

-- ledger -> customer balance
create or replace function public.apply_ledger() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.customers set balance = balance + case when NEW.entry_type='debit' then NEW.amount else -NEW.amount end where id = NEW.customer_id;
  return NEW;
end $$;
create trigger ledger_apply after insert on public.customer_ledger for each row execute function public.apply_ledger();

-- payment -> ledger credit + sale paid
create or replace function public.apply_payment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.customer_ledger(customer_id, entry_type, amount, description, sale_id, payment_id, created_by)
  values (NEW.customer_id, 'credit', NEW.amount,
    'Tahsilat (' || case NEW.method when 'cash' then 'Nakit' when 'card' then 'Kredi kartı' else 'Havale/EFT' end || ')' ||
    coalesce(' — Belge #' || (select doc_no from public.sales where id = NEW.sale_id), ''), NEW.sale_id, NEW.id, NEW.created_by);
  if NEW.sale_id is not null then update public.sales set paid = paid + NEW.amount where id = NEW.sale_id; end if;
  return NEW;
end $$;
create trigger payment_apply after insert on public.payments for each row execute function public.apply_payment();

-- recompute totals
create or replace function public.recalc_sale(_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare st numeric;
begin
  select coalesce(sum(line_total),0) into st from public.sale_items where sale_id = _id;
  update public.sales set subtotal = st, total = greatest(0, st - discount + shipping_fee + assembly_fee) where id = _id;
end $$;
create or replace function public.sale_items_changed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if TG_OP <> 'DELETE' then
    NEW.line_total := round(NEW.quantity * NEW.unit_price * (1 - NEW.discount_pct/100), 2);
    return NEW;
  end if;
  return OLD;
end $$;
create trigger sale_items_line before insert or update on public.sale_items for each row execute function public.sale_items_changed();
create or replace function public.sale_items_after() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.recalc_sale(coalesce(NEW.sale_id, OLD.sale_id)); return null; end $$;
create trigger sale_items_total after insert or update or delete on public.sale_items for each row execute function public.sale_items_after();
create or replace function public.sales_fees_changed() returns trigger language plpgsql as $$
begin
  NEW.total := greatest(0, NEW.subtotal - NEW.discount + NEW.shipping_fee + NEW.assembly_fee);
  return NEW;
end $$;
create trigger sales_total before update of discount, shipping_fee, assembly_fee, subtotal on public.sales for each row execute function public.sales_fees_changed();

-- confirm: stock out (sets expand to components) + customer debit. Idempotent.
create or replace function public.confirm_sale(_id uuid, _as text default 'sale') returns void language plpgsql security definer set search_path = public as $$
declare s public.sales; it record;
begin
  if not public.can_any(array['sales']::app_role[]) then raise exception 'Yetkiniz yok'; end if;
  if _as not in ('order','sale') then raise exception 'Geçersiz belge türü'; end if;
  select * into s from public.sales where id = _id for update;
  if s.id is null then raise exception 'Belge bulunamadı'; end if;
  if s.confirmed_at is not null then
    update public.sales set doc_type = 'sale' where id = _id and _as = 'sale';
    return;
  end if;
  if s.customer_id is null then raise exception 'Müşteri seçilmeli'; end if;
  if s.warehouse_id is null then raise exception 'Depo seçilmeli'; end if;
  if not exists (select 1 from public.sale_items where sale_id = _id) then raise exception 'Belgede ürün yok'; end if;
  for it in
    select coalesce(c.component_id, i.product_id) as pid, i.quantity * coalesce(c.quantity, 1) as qty
    from public.sale_items i
    join public.products p on p.id = i.product_id
    left join public.product_set_items c on p.is_set and c.set_id = p.id
  loop
    insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, ref_type, ref_id, note)
    values (it.pid, s.warehouse_id, 'sale', it.qty, 'sale', _id, 'Belge #' || s.doc_no);
  end loop;
  insert into public.customer_ledger(customer_id, entry_type, amount, description, sale_id)
  values (s.customer_id, 'debit', s.total, case when _as='order' then 'Sipariş' else 'Satış' end || ' — Belge #' || s.doc_no, _id);
  update public.sales set doc_type = _as, confirmed_at = now(), status = case when _as='order' then 'received' else 'completed' end where id = _id;
end $$;
grant execute on function public.confirm_sale(uuid, text) to authenticated;

create trigger audit_sales after insert or update or delete on public.sales for each row execute function public.log_change();
create trigger audit_payments after insert on public.payments for each row execute function public.log_change();