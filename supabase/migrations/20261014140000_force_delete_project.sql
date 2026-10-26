-- Admins and CEOs can force-delete a project, including its payment history.
create or replace function public.force_delete_project(_project_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_deleted boolean;
begin
  if not public.has_any_role(auth.uid(), array['admin','ceo']::app_role[]) then
    raise exception 'Only Admins and CEOs can force-delete projects';
  end if;

  delete from public.payments where project_id = _project_id;
  delete from public.projects where id = _project_id;
  v_deleted := found;

  if not v_deleted then
    raise exception 'Project not found';
  end if;
end $$;

revoke execute on function public.force_delete_project(uuid) from public, anon;
grant execute on function public.force_delete_project(uuid) to authenticated;
