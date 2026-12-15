-- 1. Work-level payments with advances and automatic earned / pending amounts.
-- 2. Activity log for Super Admins.
-- 3. Access views become strictly read-only and members-only.

------------------------------------------------------------------------------
-- 1. Payments
------------------------------------------------------------------------------
alter table public.payments alter column stage_id drop not null;
alter table public.payments
  add column if not exists payment_type text not null default 'progress';
alter table public.payments drop constraint if exists payments_payment_type_check;
alter table public.payments add constraint payments_payment_type_check
  check (payment_type in ('progress', 'advance'));
create index if not exists payments_work_idx on public.payments(work_id);

-- Single source for every calculated amount. Earned is the contract amount in
-- proportion to the latest verified quantity (or percent when a work has no
-- quantity). Advances count as paid, so later work adjusts against them.
-- Internal only: it is not filtered by user, so it must never be granted.
create or replace view public.work_payment_totals with (security_invoker = false) as
select w.id as work_id,
  reported.completed_quantity as reported_quantity,
  coalesce(verified.completed_quantity, 0) as verified_quantity,
  round(w.contract_amount * least(1, greatest(0, case
    when w.quantity > 0 and verified.completed_quantity is not null
      then verified.completed_quantity / w.quantity
    else coalesce(verified.progress_percent, 0) / 100
  end)), 2) as earned_amount,
  coalesce(pay.paid, 0) as paid_amount,
  coalesce(pay.advance, 0) as advance_amount,
  pay.last_paid_on
from public.works w
left join lateral (
  select l.completed_quantity from public.work_progress_logs l
  where l.work_id = w.id order by l.progress_date desc, l.created_at desc limit 1
) reported on true
left join lateral (
  select l.completed_quantity, l.progress_percent from public.work_progress_logs l
  where l.work_id = w.id and l.verified order by l.progress_date desc, l.created_at desc limit 1
) verified on true
left join lateral (
  select sum(p.amount) as paid,
    sum(p.amount) filter (where p.payment_type = 'advance') as advance,
    max(p.paid_on) as last_paid_on
  from public.payments p where p.work_id = w.id
) pay on true;
revoke all on public.work_payment_totals from public, anon, authenticated;

create or replace function public.refresh_work_statuses(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  w record; t record; s record;
  v_covered numeric; v_running numeric := 0; v_count integer := 0; v_workflow text;
begin
  select * into w from public.works where id = _work_id;
  if not found then return; end if;
  select * into t from public.work_payment_totals where work_id = _work_id;

  update public.works set
    work_progress_status = case
      when not exists (select 1 from public.work_progress_logs where work_id = _work_id) then 'not_started'
      when w.quantity > 0 and t.reported_quantity >= w.quantity then 'completed'
      when t.reported_quantity > 0 then 'partially_completed'
      else 'in_progress'
    end,
    payment_status = case
      when w.contract_amount > 0 and t.paid_amount >= w.contract_amount then 'fully_paid'
      when t.paid_amount > 0 then 'partially_paid'
      when t.earned_amount > 0 then 'ready_to_pay'
      else 'pending_verification'
    end
  where id = _work_id;

  -- Close stages in order once verified work and payments both cover them.
  v_covered := least(t.earned_amount, t.paid_amount);
  if v_covered <= 0 then return; end if;
  v_workflow := coalesce(current_setting('app.workflow', true), '');
  for s in select * from public.stages where work_id = _work_id order by seq loop
    v_running := v_running + s.amount;
    v_count := v_count + 1;
    -- One paisa per stage absorbs rounding of percentage stages.
    exit when s.status = 'rejected' or v_running > v_covered + v_count * 0.01;
    if s.status <> 'paid' and s.amount > 0 then
      perform set_config('app.workflow', 'on', true);
      update public.stages set status = 'paid' where id = s.id;
      insert into public.stage_events(stage_id, action, from_status, to_status, note, actor)
      values (s.id, 'paid', s.status, 'paid', 'Covered by recorded payments', auth.uid());
      perform set_config('app.workflow', v_workflow, true);
    end if;
  end loop;
end $$;
revoke execute on function public.refresh_work_statuses(uuid) from public, anon, authenticated;

create or replace function public.record_work_payment(
  _work_id uuid, _amount numeric, _paid_on date, _mode text,
  _reference text, _notes text, _payment_type text default 'progress'
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  w record; t record; v_amount numeric := round(_amount, 2); v_ready numeric; v_balance numeric; v_id uuid;
begin
  if not (public.is_accountant(auth.uid()) or public.is_super_admin(auth.uid())) then
    raise exception 'Only Accountants can record payments';
  end if;
  -- Lock the work so two payments at once cannot both pass the limit checks.
  select * into w from public.works where id = _work_id for update;
  if not found then raise exception 'Work not found'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter an amount greater than zero'; end if;
  if _payment_type is null or _payment_type not in ('progress', 'advance') then
    raise exception 'Choose a work payment or an advance';
  end if;

  select * into t from public.work_payment_totals where work_id = _work_id;
  v_balance := w.contract_amount - t.paid_amount;
  v_ready := greatest(0, t.earned_amount - t.paid_amount);
  if v_amount > v_balance then
    raise exception 'Amount is more than the contract balance of %', greatest(0, v_balance);
  end if;
  if _payment_type = 'progress' and v_amount > v_ready then
    raise exception 'Only % is earned and unpaid. Record the payment as an advance to pay more', v_ready;
  end if;

  insert into public.payments(work_id, contractor_id, project_id, amount, paid_on, mode, reference, notes, paid_by, payment_type)
  values (_work_id, w.contractor_id, w.project_id, v_amount, coalesce(_paid_on, current_date),
    coalesce(nullif(_mode, ''), 'bank_transfer'), nullif(trim(_reference), ''), nullif(trim(_notes), ''), auth.uid(), _payment_type)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.record_work_payment(uuid, numeric, date, text, text, text, text) from public, anon;
grant execute on function public.record_work_payment(uuid, numeric, date, text, text, text, text) to authenticated;

-- Kept for pages that are still open in a browser during the update.
create or replace function public.record_payment(_stage_id uuid, _paid_on date, _mode text, _reference text, _notes text, _amount numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_work_id uuid; v_ready numeric;
begin
  select s.work_id, greatest(0, t.earned_amount - t.paid_amount) into v_work_id, v_ready
  from public.stages s join public.work_payment_totals t on t.work_id = s.work_id where s.id = _stage_id;
  if v_work_id is null then raise exception 'Stage not found'; end if;
  return public.record_work_payment(v_work_id, coalesce(_amount, v_ready), _paid_on, _mode, _reference, _notes, 'progress');
end $$;

create or replace view public.works_financial_view with (security_invoker = false) as
select w.id, w.project_id, w.category_id, w.contractor_id, w.title, w.contract_amount, w.po_rate,
  w.po_document_path, w.quantity, w.unit, w.sequential, w.notes, w.created_at, w.boq_import_id,
  w.boq_item_key, w.boq_parent_item_key, w.boq_parent_title, w.boq_parent_quantity, w.boq_parent_unit,
  w.boq_active, w.work_progress_status, w.payment_status, p.name as project_name,
  c.name as contractor_name, wc.name as category_name,
  coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'seq',s.seq,'name',s.name,'amount',s.amount,'status',s.status) order by s.seq)
    from public.stages s where s.work_id = w.id), '[]'::jsonb) as stages,
  t.reported_quantity, t.verified_quantity, t.earned_amount, t.paid_amount, t.advance_amount, t.last_paid_on
from public.works w
join public.projects p on p.id = w.project_id
join public.contractors c on c.id = w.contractor_id
join public.work_payment_totals t on t.work_id = w.id
left join public.work_categories wc on wc.id = w.category_id
where public.can_see_financials(auth.uid());

create or replace view public.payments_access_view with (security_invoker = false) as
select pay.id, pay.stage_id, pay.work_id, pay.contractor_id, pay.project_id, pay.amount,
  pay.paid_on, pay.mode, pay.reference, pay.notes, pay.paid_by, pay.created_at,
  p.name as project_name, w.title as work_title, c.name as contractor_name, pay.payment_type
from public.payments pay
join public.projects p on p.id = pay.project_id
join public.works w on w.id = pay.work_id
join public.contractors c on c.id = pay.contractor_id
where public.can_see_financials(auth.uid());

-- Recalculate existing works with the rules above.
do $$ declare v_work uuid; begin
  for v_work in select id from public.works loop
    perform public.refresh_work_statuses(v_work);
  end loop;
end $$;

------------------------------------------------------------------------------
-- 2. Activity log
------------------------------------------------------------------------------
-- Names are copied and ids have no foreign keys, so history survives deletions.
create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_name text,
  actor_role text,
  entity text not null,
  action text not null,
  summary text not null,
  project_name text,
  work_id uuid,
  details jsonb not null default '{}'::jsonb
);
create index if not exists activity_log_created_idx on public.activity_log(created_at desc);
alter table public.activity_log enable row level security;
revoke all on public.activity_log from public, anon, authenticated;
grant select on public.activity_log to authenticated;
grant all on public.activity_log to service_role;
drop policy if exists "super admins read activity" on public.activity_log;
create policy "super admins read activity" on public.activity_log
  for select to authenticated using (public.is_super_admin(auth.uid()));

create or replace function public.add_activity(
  _actor uuid, _entity text, _action text, _summary text,
  _project_name text default null, _work_id uuid default null,
  _details jsonb default '{}'::jsonb, _at timestamptz default now()
)
returns void language sql security definer set search_path = public as $$
  insert into public.activity_log(created_at, actor_id, actor_name, actor_role, entity, action, summary, project_name, work_id, details)
  values (_at, _actor,
    (select coalesce(nullif(full_name, ''), email) from public.profiles where id = _actor),
    (select case
        when bool_or(role::text in ('super_admin', 'admin')) then 'super_admin'
        when bool_or(role::text in ('head_operations', 'project_manager', 'ceo')) then 'head_operations'
        when bool_or(role::text in ('accountant', 'accounts')) then 'accountant'
        when bool_or(role::text = 'purchaser') then 'purchaser'
        when bool_or(role::text in ('site_supervisor', 'supervisor')) then 'site_supervisor'
        else min(role::text) end
      from public.user_roles where user_id = _actor),
    _entity, _action, _summary, _project_name, _work_id, coalesce(_details, '{}'::jsonb))
$$;
-- Server-side user management writes its own entries with the service role.
revoke execute on function public.add_activity(uuid, text, text, text, text, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.add_activity(uuid, text, text, text, text, uuid, jsonb, timestamptz) to service_role;

create or replace function public.log_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_changes jsonb := '{}'::jsonb;
  v_action text := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  v_verb text := case tg_op when 'INSERT' then 'Added' when 'UPDATE' then 'Edited' else 'Deleted' end;
  v_entity text; v_summary text; v_work record; v_work_id uuid; v_project text; v_name text;
begin
  if tg_op = 'UPDATE' then
    -- Calculated columns and columns reported through stage events are left out.
    select coalesce(jsonb_object_agg(e.key, jsonb_build_object('old', o -> e.key, 'new', e.value)), '{}'::jsonb)
      into v_changes
    from jsonb_each(n) e
    where e.value is distinct from o -> e.key
      and e.key <> all (array['work_progress_status', 'payment_status', 'po_rate', 'boq_import_id', 'boq_active', 'status_at', 'updated_at'])
      and not (tg_table_name = 'stages' and e.key in ('status', 'amount'));
    if v_changes = '{}'::jsonb and tg_table_name <> 'boq_imports' then return null; end if;
  end if;

  v_work_id := case
    when tg_table_name = 'works' then (r ->> 'id')::uuid
    when tg_table_name = 'stage_events' then (select work_id from public.stages where id = (r ->> 'stage_id')::uuid)
    else (r ->> 'work_id')::uuid end;
  if v_work_id is not null then
    select w.title, w.unit, w.created_at, p.name as project_name into v_work
    from public.works w join public.projects p on p.id = w.project_id where w.id = v_work_id;
    v_project := v_work.project_name;
    v_name := v_work.title;
  end if;
  if v_project is null and r ? 'project_id' then
    select name into v_project from public.projects where id = (r ->> 'project_id')::uuid;
  end if;

  case tg_table_name
    when 'projects' then
      v_entity := 'project'; v_project := r ->> 'name';
      v_summary := v_verb || ' project ' || (r ->> 'name');
    when 'contractors' then
      v_entity := 'contractor'; v_summary := v_verb || ' contractor ' || (r ->> 'name');
    when 'works' then
      -- BOQ lines are covered by one import entry; cascades by the parent's entry.
      if tg_op = 'INSERT' and r ->> 'boq_import_id' is not null then return null; end if;
      if tg_op = 'DELETE' and v_project is null then return null; end if;
      v_entity := 'work'; v_summary := v_verb || ' work ' || (r ->> 'title');
    when 'stages' then
      -- Stages generated together with their work are not separate activities.
      if v_name is null or (tg_op = 'INSERT' and v_work.created_at = now()) then return null; end if;
      v_entity := 'stage'; v_summary := v_verb || ' stage ' || (r ->> 'name') || ' of ' || v_name;
    when 'work_progress_logs' then
      if tg_op = 'DELETE' then return null; end if;
      v_entity := 'progress';
      if v_changes ? 'verified' then
        v_action := case when (n ->> 'verified')::boolean then 'verified' else 'unverified' end;
        v_summary := case when v_action = 'verified' then 'Verified' else 'Removed verification of' end;
      else
        v_summary := case tg_op when 'INSERT' then 'Reported' else 'Edited' end;
      end if;
      v_summary := v_summary || ' ' || coalesce(trim_scale((r ->> 'completed_quantity')::numeric) || ' ' || coalesce(v_work.unit, ''), (r ->> 'progress_percent') || '%')
        || ' completed for ' || coalesce(v_name, 'work');
    when 'payments' then
      v_entity := 'payment';
      v_summary := case tg_op when 'INSERT' then 'Recorded' when 'UPDATE' then 'Edited' else 'Deleted' end
        || case when r ->> 'payment_type' = 'advance' then ' advance of ₹' else ' payment of ₹' end
        || trim(to_char((r ->> 'amount')::numeric, 'FM99999999999990.00')) || ' for ' || coalesce(v_name, 'work');
    when 'project_assignments' then
      v_name := (select coalesce(nullif(full_name, ''), email) from public.profiles where id = (r ->> 'user_id')::uuid);
      if v_name is null or v_project is null then return null; end if;
      v_entity := 'team';
      v_summary := case tg_op when 'DELETE' then 'Removed ' else 'Assigned ' end || v_name
        || case tg_op when 'DELETE' then ' from ' else ' to ' end || v_project;
    when 'boq_imports' then
      if tg_op = 'DELETE' then return null; end if;
      v_entity := 'boq'; v_summary := case tg_op when 'INSERT' then 'Imported' else 'Updated' end || ' BOQ ' || (r ->> 'file_name');
    when 'stage_events' then
      -- Payments have their own entries.
      if r ->> 'action' in ('paid', 'became_eligible', 'status_reset') or v_name is null then return null; end if;
      v_entity := 'stage'; v_action := r ->> 'action';
      v_summary := case v_action
        when 'approved' then 'Approved' when 'rejected' then 'Sent back'
        when 'item_completed' then 'Marked complete' when 'item_uncompleted' then 'Unmarked complete'
        when 'item_verified' then 'Verified condition' when 'item_unverified' then 'Removed verification'
        else replace(v_action, '_', ' ') end
        || case when v_action like 'item%' then ': ' || coalesce(r ->> 'note', '') || ' in ' else ' ' end
        || (select name from public.stages where id = (r ->> 'stage_id')::uuid) || ' of ' || v_name;
    else return null;
  end case;

  perform public.add_activity(auth.uid(), v_entity, v_action, v_summary, v_project, v_work_id,
    case when tg_op = 'UPDATE' then v_changes else '{}'::jsonb end);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['projects', 'contractors', 'works', 'stages', 'work_progress_logs', 'payments', 'project_assignments', 'boq_imports'] loop
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
  end loop;
end $$;
drop trigger if exists log_activity on public.stage_events;
create trigger log_activity after insert on public.stage_events
for each row execute function public.log_activity();

-- Start the log with what was already recorded. Runs only while it is empty.
do $$ begin
  if exists (select 1 from public.activity_log) then return; end if;
  perform public.add_activity(p.created_by, 'project', 'created', 'Added project ' || p.name, p.name, null, '{}'::jsonb, p.created_at)
  from public.projects p;
  perform public.add_activity(b.imported_by, 'boq', 'created', 'Imported BOQ ' || b.file_name, p.name, null, '{}'::jsonb, b.created_at)
  from public.boq_imports b join public.projects p on p.id = b.project_id;
  perform public.add_activity(l.created_by, 'progress', 'created',
    'Reported ' || coalesce(trim_scale(l.completed_quantity) || ' ' || coalesce(w.unit, ''), l.progress_percent || '%') || ' completed for ' || w.title,
    p.name, w.id, '{}'::jsonb, l.created_at)
  from public.work_progress_logs l join public.works w on w.id = l.work_id join public.projects p on p.id = w.project_id;
  perform public.add_activity(l.verified_by, 'progress', 'verified',
    'Verified ' || coalesce(trim_scale(l.completed_quantity) || ' ' || coalesce(w.unit, ''), l.progress_percent || '%') || ' completed for ' || w.title,
    p.name, w.id, '{}'::jsonb, l.verified_at)
  from public.work_progress_logs l join public.works w on w.id = l.work_id join public.projects p on p.id = w.project_id
  where l.verified and l.verified_at is not null;
  perform public.add_activity(y.paid_by, 'payment', 'created',
    'Recorded payment of ₹' || trim(to_char(y.amount, 'FM99999999999990.00')) || ' for ' || w.title,
    p.name, w.id, '{}'::jsonb, y.created_at)
  from public.payments y join public.works w on w.id = y.work_id join public.projects p on p.id = w.project_id;
end $$;

------------------------------------------------------------------------------
-- 3. Access views
------------------------------------------------------------------------------
-- Signed-out visitors and accounts without a role passed the old filter.
create or replace view public.projects_access_view with (security_invoker = false) as
select p.* from public.projects p
where public.is_member(auth.uid()) and (
  public.can_manage_projects(auth.uid())
  or not public.is_site_supervisor(auth.uid())
  or exists (select 1 from public.project_assignments a where a.project_id = p.id and a.user_id = auth.uid())
);

-- Supabase grants every privilege on new views by default. These views run as
-- their owner, so a write through one would skip row level security.
do $$ declare v text; begin
  foreach v in array array['projects_access_view', 'contractors_access_view', 'works_site_view', 'works_financial_view',
    'work_stage_access_view', 'work_progress_access_view', 'payments_access_view', 'boq_imports_access_view', 'boq_import_drafts_access_view'] loop
    execute format('revoke all on public.%I from public, anon, authenticated', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

notify pgrst, 'reload schema';
