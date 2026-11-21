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
    where i.sale_id = _id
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