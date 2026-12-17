-- Head of Operations follows all activity, as Super Admins already do.
drop policy if exists "super admins read activity" on public.activity_log;
drop policy if exists "managers read activity" on public.activity_log;
create policy "managers read activity" on public.activity_log
  for select to authenticated using (public.can_manage_projects(auth.uid()));
