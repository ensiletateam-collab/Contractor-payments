-- Admins and project managers can add/update contractors, but only admins can delete them.
drop policy if exists "managers write" on public.contractors;

create policy "managers insert contractors"
  on public.contractors for insert to authenticated
  with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));

create policy "managers update contractors"
  on public.contractors for update to authenticated
  using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]))
  with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));

create policy "admins delete contractors"
  on public.contractors for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));
