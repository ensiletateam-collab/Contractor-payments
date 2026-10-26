-- Admins can force-delete a contractor and its associated work/payment history.
create or replace function public.force_delete_contractor(_contractor_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_deleted boolean;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only Admins can force-delete contractors';
  end if;

  delete from public.payments where contractor_id = _contractor_id;
  delete from public.works where contractor_id = _contractor_id;
  delete from public.contractors where id = _contractor_id;
  v_deleted := found;

  if not v_deleted then
    raise exception 'Contractor not found';
  end if;
end $$;

revoke execute on function public.force_delete_contractor(uuid) from public, anon;
grant execute on function public.force_delete_contractor(uuid) to authenticated;
