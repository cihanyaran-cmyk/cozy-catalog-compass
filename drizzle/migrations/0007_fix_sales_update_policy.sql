drop policy "sales update" on public.sales;
create policy "sales update" on public.sales for update to authenticated
  using (public.can_any(array['sales','warehouse']::app_role[]) and (doc_type <> 'sale' or confirmed_at is null or public.has_role(auth.uid(),'admin')))
  with check (public.can_any(array['sales','warehouse']::app_role[]));