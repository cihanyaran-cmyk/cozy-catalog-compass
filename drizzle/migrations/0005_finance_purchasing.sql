create table public.cash_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'cash' check (kind in ('cash','bank')),
  balance numeric not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.cash_accounts(id),
  direction text not null check (direction in ('in','out')),
  amount numeric not null check (amount > 0),
  category text not null default 'Diğer',
  description text,
  ref_type text, ref_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.installments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  customer_id uuid not null references public.customers(id),
  due_date date not null,
  amount numeric not null check (amount > 0),
  paid boolean not null default false,
  created_at timestamptz not null default now()
);
create sequence public.purchase_doc_seq start 5000;
create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  doc_no integer not null default nextval('public.purchase_doc_seq'),
  supplier_id uuid not null references public.suppliers(id),
  warehouse_id uuid not null references public.warehouses(id),
  status text not null default 'draft' check (status in ('draft','ordered','received','cancelled')),
  invoice_no text,
  total numeric not null default 0,
  expected_date date,
  notes text,
  received_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity integer not null check (quantity > 0),
  unit_cost numeric not null default 0
);
create table public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id),
  account_id uuid not null references public.cash_accounts(id),
  amount numeric not null check (amount > 0),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.payments add column account_id uuid references public.cash_accounts(id);

grant select, insert, update, delete on public.cash_accounts, public.cash_movements, public.installments, public.purchase_orders, public.purchase_items, public.supplier_payments to authenticated;
grant all on public.cash_accounts, public.cash_movements, public.installments, public.purchase_orders, public.purchase_items, public.supplier_payments to service_role;
grant usage on sequence public.purchase_doc_seq to authenticated;

alter table public.cash_accounts enable row level security;
alter table public.cash_movements enable row level security;
alter table public.installments enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_items enable row level security;
alter table public.supplier_payments enable row level security;

create policy "staff read" on public.cash_accounts for select to authenticated using (public.is_staff(auth.uid()));
create policy "acc write" on public.cash_accounts for insert to authenticated with check (public.can_any(array['accounting']::app_role[]));
create policy "acc update" on public.cash_accounts for update to authenticated using (public.can_any(array['accounting']::app_role[]));
create policy "staff read" on public.cash_movements for select to authenticated using (public.is_staff(auth.uid()));
create policy "acc write" on public.cash_movements for insert to authenticated with check (public.can_any(array['accounting']::app_role[]));
create policy "staff read" on public.installments for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.installments for insert to authenticated with check (public.can_any(array['sales','accounting']::app_role[]));
create policy "update" on public.installments for update to authenticated using (public.can_any(array['sales','accounting']::app_role[]));
create policy "delete" on public.installments for delete to authenticated using (public.can_any(array['sales','accounting']::app_role[]) and not paid);
create policy "staff read" on public.purchase_orders for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.purchase_orders for insert to authenticated with check (public.can_any(array['accounting','warehouse']::app_role[]));
create policy "update open" on public.purchase_orders for update to authenticated using (public.can_any(array['accounting','warehouse']::app_role[]) and status in ('draft','ordered'));
create policy "delete draft" on public.purchase_orders for delete to authenticated using (public.can_any(array['accounting','warehouse']::app_role[]) and status = 'draft');
create policy "staff read" on public.purchase_items for select to authenticated using (public.is_staff(auth.uid()));
create policy "edit open" on public.purchase_items for all to authenticated
  using (public.can_any(array['accounting','warehouse']::app_role[]) and exists (select 1 from public.purchase_orders p where p.id = purchase_id and p.status in ('draft','ordered')))
  with check (public.can_any(array['accounting','warehouse']::app_role[]) and exists (select 1 from public.purchase_orders p where p.id = purchase_id and p.status in ('draft','ordered')));
create policy "staff read" on public.supplier_payments for select to authenticated using (public.is_staff(auth.uid()));
create policy "acc write" on public.supplier_payments for insert to authenticated with check (public.can_any(array['accounting']::app_role[]));

create or replace function public.apply_cash_movement() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.cash_accounts set balance = balance + case when NEW.direction='in' then NEW.amount else -NEW.amount end where id = NEW.account_id;
  return NEW;
end $$;
create trigger cash_movement_apply after insert on public.cash_movements for each row execute function public.apply_cash_movement();

create or replace function public.payment_to_cash() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if NEW.account_id is not null then
    insert into public.cash_movements(account_id, direction, amount, category, description, ref_type, ref_id, created_by)
    values (NEW.account_id, 'in', NEW.amount, 'Tahsilat',
      'Müşteri tahsilatı — ' || coalesce((select full_name from public.customers where id = NEW.customer_id), ''), 'payment', NEW.id, NEW.created_by);
  end if;
  return NEW;
end $$;
create trigger payment_cash after insert on public.payments for each row execute function public.payment_to_cash();

create or replace function public.apply_supplier_payment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.suppliers set balance = balance - NEW.amount where id = NEW.supplier_id;
  insert into public.cash_movements(account_id, direction, amount, category, description, ref_type, ref_id, created_by)
  values (NEW.account_id, 'out', NEW.amount, 'Tedarikçi ödemesi',
    'Ödeme — ' || coalesce((select name from public.suppliers where id = NEW.supplier_id), ''), 'supplier_payment', NEW.id, NEW.created_by);
  return NEW;
end $$;
create trigger supplier_payment_apply after insert on public.supplier_payments for each row execute function public.apply_supplier_payment();

create or replace function public.recalc_purchase() returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(NEW.purchase_id, OLD.purchase_id);
begin
  update public.purchase_orders set total = (select coalesce(sum(quantity*unit_cost),0) from public.purchase_items where purchase_id = pid) where id = pid;
  return null;
end $$;
create trigger purchase_items_total after insert or update or delete on public.purchase_items for each row execute function public.recalc_purchase();

create or replace function public.receive_purchase(_id uuid, _invoice text) returns void language plpgsql security definer set search_path = public as $$
declare p public.purchase_orders;
begin
  if not public.can_any(array['accounting','warehouse']::app_role[]) then raise exception 'Yetkiniz yok'; end if;
  select * into p from public.purchase_orders where id = _id for update;
  if p.id is null then raise exception 'Alış bulunamadı'; end if;
  if p.status not in ('draft','ordered') then raise exception 'Bu alış zaten işlenmiş'; end if;
  if not exists (select 1 from public.purchase_items where purchase_id = _id) then raise exception 'Alışta ürün yok'; end if;
  insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, ref_type, ref_id, note, created_by)
  select product_id, p.warehouse_id, 'in', quantity, 'purchase', _id, 'Mal kabul — Alış #' || p.doc_no, auth.uid()
  from public.purchase_items where purchase_id = _id;
  update public.products pr set purchase_price = i.unit_cost from public.purchase_items i where i.purchase_id = _id and pr.id = i.product_id and i.unit_cost > 0;
  update public.suppliers set balance = balance + p.total where id = p.supplier_id;
  update public.purchase_orders set status = 'received', received_at = now(), invoice_no = coalesce(nullif(_invoice,''), invoice_no) where id = _id;
end $$;
grant execute on function public.receive_purchase(uuid, text) to authenticated;

create trigger audit_cash_accounts after insert or update or delete on public.cash_accounts for each row execute function public.log_change();
create trigger audit_cash_movements after insert on public.cash_movements for each row execute function public.log_change();
create trigger audit_installments after insert or update or delete on public.installments for each row execute function public.log_change();
create trigger audit_purchase_orders after insert or update or delete on public.purchase_orders for each row execute function public.log_change();
create trigger audit_supplier_payments after insert on public.supplier_payments for each row execute function public.log_change();
