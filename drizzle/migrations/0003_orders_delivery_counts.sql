alter table public.sales add column actual_delivery_date date, add column assigned_to uuid references public.profiles(id) on delete set null,
  add column assembly_required boolean not null default false, add column assembly_done boolean not null default false, add column delivery_address text;
alter table public.sale_items add column delivered_qty integer not null default 0;

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  status text not null,
  changed_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  sale_item_id uuid not null references public.sale_items(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  note text,
  delivered_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  status text not null default 'open' check (status in ('open','closed')),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create table public.stock_count_lines (
  id uuid primary key default gen_random_uuid(),
  count_id uuid not null references public.stock_counts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  expected integer not null default 0,
  counted integer,
  unique (count_id, product_id)
);
grant select, insert on public.order_status_history, public.deliveries to authenticated;
grant select, insert, update on public.stock_counts, public.stock_count_lines to authenticated;
grant all on public.order_status_history, public.deliveries, public.stock_counts, public.stock_count_lines to service_role;
alter table public.order_status_history enable row level security;
alter table public.deliveries enable row level security;
alter table public.stock_counts enable row level security;
alter table public.stock_count_lines enable row level security;
create policy "staff read" on public.order_status_history for select to authenticated using (public.is_staff(auth.uid()));
create policy "staff read" on public.deliveries for select to authenticated using (public.is_staff(auth.uid()));
create policy "deliver" on public.deliveries for insert to authenticated with check (public.can_any(array['warehouse','sales']::app_role[]));
create policy "staff read" on public.stock_counts for select to authenticated using (public.is_staff(auth.uid()));
create policy "wh write" on public.stock_counts for insert to authenticated with check (public.can_any(array['warehouse']::app_role[]));
create policy "wh update" on public.stock_counts for update to authenticated using (public.can_any(array['warehouse']::app_role[]) and status = 'open');
create policy "staff read" on public.stock_count_lines for select to authenticated using (public.is_staff(auth.uid()));
create policy "wh write" on public.stock_count_lines for insert to authenticated with check (public.can_any(array['warehouse']::app_role[]));
create policy "wh update" on public.stock_count_lines for update to authenticated using (public.can_any(array['warehouse']::app_role[]) and exists (select 1 from public.stock_counts c where c.id = count_id and c.status='open'));

create or replace function public.track_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if TG_OP = 'INSERT' or NEW.status is distinct from OLD.status then
    insert into public.order_status_history(sale_id, status) values (NEW.id, NEW.status);
  end if;
  return NEW;
end $$;
create trigger sales_status_history after insert or update of status on public.sales for each row execute function public.track_status();

create or replace function public.apply_delivery() returns trigger language plpgsql security definer set search_path = public as $$
declare it public.sale_items; s public.sales;
begin
  select * into it from public.sale_items where id = NEW.sale_item_id for update;
  if it.sale_id <> NEW.sale_id then raise exception 'Kalem bu siparişe ait değil'; end if;
  select * into s from public.sales where id = NEW.sale_id;
  if s.confirmed_at is null then raise exception 'Onaylanmamış belge teslim edilemez'; end if;
  if s.status = 'cancelled' then raise exception 'İptal edilmiş sipariş'; end if;
  if it.delivered_qty + NEW.quantity > it.quantity then raise exception 'Teslim miktarı sipariş miktarını aşıyor'; end if;
  update public.sale_items set delivered_qty = delivered_qty + NEW.quantity where id = it.id;
  if not exists (select 1 from public.sale_items where sale_id = NEW.sale_id and delivered_qty < quantity) then
    update public.sales set status = 'delivered', actual_delivery_date = (now() at time zone 'Europe/Istanbul')::date where id = NEW.sale_id;
  else
    update public.sales set status = 'shipped' where id = NEW.sale_id and status not in ('shipped');
  end if;
  return NEW;
end $$;
create trigger delivery_apply after insert on public.deliveries for each row execute function public.apply_delivery();

create or replace function public.set_order_status(_id uuid, _status text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_any(array['sales','warehouse']::app_role[]) then raise exception 'Yetkiniz yok'; end if;
  if _status not in ('received','approved','production','ready','in_warehouse','shipped','delivered') then raise exception 'Geçersiz durum'; end if;
  update public.sales set status = _status,
    actual_delivery_date = case when _status='delivered' then coalesce(actual_delivery_date, (now() at time zone 'Europe/Istanbul')::date) else actual_delivery_date end
  where id = _id and confirmed_at is not null and status <> 'cancelled';
  if _status = 'delivered' then update public.sale_items set delivered_qty = quantity where sale_id = _id; end if;
end $$;
grant execute on function public.set_order_status(uuid, text) to authenticated;

create or replace function public.cancel_order(_id uuid, _reason text) returns void language plpgsql security definer set search_path = public as $$
declare s public.sales; m record;
begin
  if not public.can_any(array['sales']::app_role[]) then raise exception 'Yetkiniz yok'; end if;
  select * into s from public.sales where id = _id for update;
  if s.confirmed_at is null or s.status = 'cancelled' then raise exception 'Bu belge iptal edilemez'; end if;
  if exists (select 1 from public.sale_items where sale_id = _id and delivered_qty > 0) then raise exception 'Teslimatı başlamış sipariş iptal edilemez; iade kullanın'; end if;
  for m in select product_id, warehouse_id, quantity from public.stock_movements where ref_type='sale' and ref_id=_id and movement_type='sale' loop
    insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, ref_type, ref_id, note)
    values (m.product_id, m.warehouse_id, 'return', m.quantity, 'cancel', _id, 'İptal — Belge #' || s.doc_no);
  end loop;
  insert into public.customer_ledger(customer_id, entry_type, amount, description, sale_id)
  values (s.customer_id, 'credit', s.total, 'İptal — Belge #' || s.doc_no || coalesce(' (' || nullif(_reason,'') || ')', ''), _id);
  update public.sales set status = 'cancelled' where id = _id;
end $$;
grant execute on function public.cancel_order(uuid, text) to authenticated;

create or replace function public.start_stock_count(_warehouse uuid, _note text) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if not public.can_any(array['warehouse']::app_role[]) then raise exception 'Yetkiniz yok'; end if;
  insert into public.stock_counts(warehouse_id, note) values (_warehouse, _note) returning id into cid;
  insert into public.stock_count_lines(count_id, product_id, expected)
  select cid, p.id, coalesce(s.quantity, 0) from public.products p
  left join public.stock s on s.product_id = p.id and s.warehouse_id = _warehouse
  where not p.is_set and p.active;
  return cid;
end $$;
grant execute on function public.start_stock_count(uuid, text) to authenticated;

create or replace function public.close_stock_count(_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c public.stock_counts; l record; cur integer;
begin
  if not public.can_any(array['warehouse']::app_role[]) then raise exception 'Yetkiniz yok'; end if;
  select * into c from public.stock_counts where id = _id for update;
  if c.status <> 'open' then raise exception 'Sayım zaten kapalı'; end if;
  for l in select * from public.stock_count_lines where count_id = _id and counted is not null loop
    select coalesce((select quantity from public.stock where product_id = l.product_id and warehouse_id = c.warehouse_id), 0) into cur;
    if l.counted <> cur then
      insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, ref_type, ref_id, note)
      values (l.product_id, c.warehouse_id, 'adjust', l.counted - cur, 'count', _id, 'Sayım farkı');
    end if;
  end loop;
  update public.stock_counts set status = 'closed', closed_at = now() where id = _id;
end $$;
grant execute on function public.close_stock_count(uuid) to authenticated;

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
    from public.sale_items i join public.products p on p.id = i.product_id
    left join public.product_set_items c on p.is_set and c.set_id = p.id
  loop
    insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, ref_type, ref_id, note)
    values (it.pid, s.warehouse_id, 'sale', it.qty, 'sale', _id, 'Belge #' || s.doc_no);
  end loop;
  insert into public.customer_ledger(customer_id, entry_type, amount, description, sale_id)
  values (s.customer_id, 'debit', s.total, case when _as='order' then 'Sipariş' else 'Satış' end || ' — Belge #' || s.doc_no, _id);
  update public.sales set doc_type = _as, confirmed_at = now(),
    status = case when _as='order' or s.delivery_date is not null or s.assembly_required then 'received' else 'completed' end
  where id = _id;
  if _as = 'sale' and s.delivery_date is null and not s.assembly_required then
    update public.sale_items set delivered_qty = quantity where sale_id = _id;
  end if;
end $$;