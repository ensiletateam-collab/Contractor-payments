-- Keep project setup available to admins and project managers, while reserving
-- project deletion for admins and CEOs.
drop policy if exists "managers write" on public.projects;

create policy "managers insert projects"
  on public.projects for insert to authenticated
  with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));

create policy "managers update projects"
  on public.projects for update to authenticated
  using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]))
  with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));

create policy "admin and ceo delete projects"
  on public.projects for delete to authenticated
  using (public.has_any_role(auth.uid(), array['admin','ceo']::app_role[]));
