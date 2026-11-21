create table public.service_records (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'service' check (kind in ('warranty','service','return','exchange')),
  status text not null default 'open' check (status in ('open','in_progress','done','cancelled')),
  customer_id uuid not null references public.customers(id),
  product_id uuid references public.products(id),
  sale_id uuid references public.sales(id),
  warehouse_id uuid references public.warehouses(id),
  quantity integer not null default 1 check (quantity > 0),
  refund_amount numeric not null default 0 check (refund_amount >= 0),
  warranty_until date,
  description text not null,
  resolution text,
  processed_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
grant select, insert, update on public.service_records to authenticated;
grant all on public.service_records to service_role;
alter table public.service_records enable row level security;
create policy "staff read" on public.service_records for select to authenticated using (public.is_staff(auth.uid()));
create policy "write" on public.service_records for insert to authenticated with check (public.can_any(array['sales','warehouse']::app_role[]));
create policy "update" on public.service_records for update to authenticated using (public.can_any(array['sales','warehouse']::app_role[]));

create or replace function public.process_return(_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.service_records;
begin
  if not public.can_any(array['sales','warehouse']::app_role[]) then raise exception 'Yetkiniz yok'; end if;
  select * into r from public.service_records where id = _id for update;
  if r.id is null then raise exception 'Kayıt bulunamadı'; end if;
  if r.kind not in ('return','exchange') then raise exception 'Yalnızca iade/değişim işlenebilir'; end if;
  if r.processed_at is not null then raise exception 'Bu iade zaten işlenmiş'; end if;
  if r.product_id is not null and r.warehouse_id is not null then
    insert into public.stock_movements(product_id, warehouse_id, movement_type, quantity, ref_type, ref_id, note, created_by)
    values (r.product_id, r.warehouse_id, 'return', r.quantity, 'service', r.id, 'Müşteri iadesi', auth.uid());
  end if;
  if r.refund_amount > 0 then
    insert into public.customer_ledger(customer_id, entry_type, amount, description, sale_id, created_by)
    values (r.customer_id, 'credit', r.refund_amount, 'İade' || coalesce(' — Belge #' || (select doc_no from public.sales where id = r.sale_id), ''), r.sale_id, auth.uid());
  end if;
  update public.service_records set processed_at = now(), status = 'done' where id = _id;
end $$;
grant execute on function public.process_return(uuid) to authenticated;
create trigger audit_service_records after insert or update on public.service_records for each row execute function public.log_change();
