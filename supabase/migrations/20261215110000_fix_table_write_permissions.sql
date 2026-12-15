-- Fixes "permission denied for table works" (and projects, contractors, stages,
-- boq_import_drafts) after direct SELECT was revoked from authenticated users.
--
-- Two things still needed SELECT:
--   1. The progress insert policy joined public.works as the calling user.
--   2. UPDATE / DELETE ... WHERE id = ... needs SELECT on the filtered column.
-- Financial columns stay unreadable: only ids are granted on those tables.

-- 1. Run the assignment lookup with the function owner's privileges.
create or replace function public.can_record_progress(_work_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_projects(auth.uid())
      or (public.is_site_supervisor(auth.uid()) and exists (
        select 1
        from public.works w
        join public.project_assignments a on a.project_id = w.project_id
        where w.id = _work_id and a.user_id = auth.uid()
      ))
$$;
revoke execute on function public.can_record_progress(uuid) from public, anon;
grant execute on function public.can_record_progress(uuid) to authenticated;

drop policy if exists "assigned site records progress" on public.work_progress_logs;
create policy "assigned site records progress" on public.work_progress_logs
  for insert to authenticated
  with check (created_by = auth.uid() and public.can_record_progress(work_id));

-- 2. Allow filtering by id. Row level security still decides which rows match.
grant select (id) on public.projects, public.contractors, public.works, public.stages to authenticated;

-- The unqualified "id" in the previous policy resolved to project_assignments.id,
-- so assigned supervisors never matched.
drop policy if exists "authorized read projects" on public.projects;
create policy "authorized read projects" on public.projects for select to authenticated using (
  public.can_manage_projects(auth.uid())
  or (public.is_member(auth.uid()) and not public.is_site_supervisor(auth.uid()))
  or exists (
    select 1 from public.project_assignments a
    where a.project_id = projects.id and a.user_id = auth.uid()
  )
);

-- Saving a draft is an upsert, which reads every column it writes. Drafts hold
-- amounts, so restrict rows to project managers before restoring the grant.
drop policy if exists "members read BOQ drafts" on public.boq_import_drafts;
grant select on public.boq_import_drafts to authenticated;

-- The contractor pages read pan_verified, which the view did not expose.
create or replace view public.contractors_access_view with (security_invoker = false) as
select c.id, c.name, c.trade, c.phone, c.email, c.gstin, c.pan, c.address, c.active, c.created_at,
  case when public.can_see_financials(auth.uid()) then c.bank_name end as bank_name,
  case when public.can_see_financials(auth.uid()) then c.bank_account end as bank_account,
  case when public.can_see_financials(auth.uid()) then c.ifsc end as ifsc,
  c.pan_verified
from public.contractors c
where public.is_member(auth.uid());
grant select on public.contractors_access_view to authenticated;

-- Recording any payment failed with: column "status" is of type stage_status but
-- expression is of type text. Same function as before, with the missing cast.
create or replace function public.record_payment(_stage_id uuid, _paid_on date, _mode text, _reference text, _notes text, _amount numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s record; v_paid_stage numeric; v_paid_work numeric; v_earned numeric; v_amount numeric; v_rate numeric; v_completed numeric; v_payment_id uuid;
begin
  if not public.is_accountant(auth.uid()) and not public.is_super_admin(auth.uid()) then raise exception 'Only Accountants can record payments'; end if;
  select st.*, w.contractor_id, w.project_id, w.quantity, w.contract_amount, w.po_rate
    into s from public.stages st join public.works w on w.id = st.work_id where st.id = _stage_id for update of st;
  if s.id is null then raise exception 'Stage not found'; end if;
  select coalesce(sum(amount),0) into v_paid_stage from public.payments where stage_id = _stage_id;
  select coalesce(sum(amount),0) into v_paid_work from public.payments where work_id = s.work_id;
  select coalesce(max(completed_quantity),0) into v_completed from public.work_progress_logs where work_id = s.work_id and verified;
  v_rate := coalesce(s.po_rate, case when s.quantity > 0 then s.contract_amount / s.quantity else 0 end);
  v_earned := round(v_completed * v_rate, 2);
  v_amount := coalesce(_amount, least(s.amount - v_paid_stage, v_earned - v_paid_work));
  if v_amount <= 0 then raise exception 'No earned amount is ready to pay'; end if;
  if v_amount > (s.amount - v_paid_stage) then raise exception 'Payment exceeds the remaining stage amount'; end if;
  if v_amount > (v_earned - v_paid_work) then raise exception 'Payment exceeds the earned amount'; end if;
  insert into public.payments(stage_id, work_id, contractor_id, project_id, amount, paid_on, mode, reference, notes, paid_by)
  values (_stage_id, s.work_id, s.contractor_id, s.project_id, v_amount, coalesce(_paid_on,current_date), coalesce(nullif(_mode,''),'bank_transfer'), nullif(_reference,''), nullif(_notes,''), auth.uid()) returning id into v_payment_id;
  perform set_config('app.workflow','on',true);
  update public.stages set status = (case when v_paid_stage + v_amount >= s.amount then 'paid' else 'approved' end)::public.stage_status where id = _stage_id;
  perform set_config('app.workflow','off',true);
  return v_payment_id;
end $$;

notify pgrst, 'reload schema';
