-- Stage payments, work payments and advances now share one balance. Before this,
-- a payment recorded for the whole work (or an advance) did not reduce what a
-- stage showed as ready to pay, so the same work could be paid twice.
-- Run after 20261221090000. Safe to run again.

-- A stage covers the full quantity of its work unless it has its own target. A
-- stored copy went out of date when the work quantity was edited, so leave the
-- column empty and read the quantity from the work. No page sets a target yet.
drop trigger if exists stages_set_target_quantity on public.stages;
drop function if exists public.stages_set_target_quantity();
alter table public.stages disable trigger log_activity;
update public.stages set target_quantity = null where target_quantity is not null;
alter table public.stages enable trigger log_activity;

-- One row per stage. The sum of ready_to_pay for a work is always what the work
-- has earned minus everything paid for it.
create or replace view public.stage_progress_totals with (security_invoker = false) as
with whole_work as (
  -- Updates entered for the whole work count towards every stage.
  select w.id as work_id,
    least(1, greatest(0, coalesce(max(l.completed_quantity) / nullif(w.quantity, 0), max(l.progress_percent) / 100, 0))) as reported_share,
    least(1, greatest(0, coalesce(max(l.completed_quantity) filter (where l.verified) / nullif(w.quantity, 0),
      max(l.progress_percent) filter (where l.verified) / 100, 0))) as verified_share
  from public.works w
  left join public.work_progress_logs l on l.work_id = w.id and l.stage_id is null
  group by w.id
), progress as (
  select l.stage_id,
    max(l.completed_quantity) as reported_quantity,
    max(l.completed_quantity) filter (where l.verified) as verified_quantity,
    max(l.progress_percent) filter (where l.verified) as verified_percent
  from public.work_progress_logs l where l.stage_id is not null group by l.stage_id
), own as (
  select p.stage_id, sum(p.amount) as paid from public.payments p where p.stage_id is not null group by p.stage_id
), base as (
  select s.id as stage_id, s.work_id, s.seq, s.amount, s.is_advance,
    coalesce(s.target_quantity, w.quantity)::numeric(14,3) as target_quantity,
    greatest(coalesce(progress.reported_quantity, 0), round(coalesce(s.target_quantity, w.quantity, 0) * whole_work.reported_share, 3)) as reported_quantity,
    greatest(coalesce(progress.verified_quantity, 0), round(coalesce(s.target_quantity, w.quantity, 0) * whole_work.verified_share, 3)) as verified_quantity,
    greatest(coalesce(progress.verified_percent, 0) / 100, whole_work.verified_share) as verified_share,
    coalesce(own.paid, 0) as own_paid
  from public.stages s
  join public.works w on w.id = s.work_id
  join whole_work on whole_work.work_id = s.work_id
  left join progress on progress.stage_id = s.id
  left join own on own.stage_id = s.id
), shared as (
  select base.*, least(1, greatest(0, case when target_quantity > 0 then verified_quantity / target_quantity else verified_share end)) as share
  from base
), earned as (
  -- An advance stage is due before any work is done.
  select shared.*, round(case when is_advance then amount else amount * share end, 2) as earned_amount from shared
), pool as (
  -- Money not tied to a stage, plus anything paid to a stage beyond its work.
  select e.work_id, sum(greatest(0, e.own_paid - e.earned_amount))
    + coalesce((select sum(p.amount) from public.payments p where p.work_id = e.work_id and p.stage_id is null), 0) as amount
  from earned e group by e.work_id
), due as (
  select e.*, greatest(0, e.earned_amount - e.own_paid) as own_due,
    coalesce(sum(greatest(0, e.earned_amount - e.own_paid)) over (
      partition by e.work_id order by e.seq, e.stage_id rows between unbounded preceding and 1 preceding), 0) as due_before
  from earned e
), settled as (
  -- Spend that money on the stages in order.
  select due.*, least(own_paid, earned_amount) + least(own_due, greatest(0, pool.amount - due_before)) as paid_amount
  from due join pool on pool.work_id = due.work_id
)
select stage_id, work_id, target_quantity, reported_quantity, verified_quantity,
  round(share * 100, 2) as progress_percent,
  amount, earned_amount, paid_amount,
  earned_amount - paid_amount as ready_to_pay
from settled;
revoke all on public.stage_progress_totals from public, anon, authenticated;

-- A work earns what its stages earn. Any part of the contract without a stage
-- (or the whole contract, if there are none) follows the whole-work updates.
create or replace view public.work_payment_totals with (security_invoker = false) as
select w.id as work_id,
  logs.reported::numeric(14,3) as reported_quantity,
  coalesce(logs.verified, 0)::numeric as verified_quantity,
  round(stage.earned + greatest(0, w.contract_amount - stage.amount) * least(1, greatest(0,
    coalesce(logs.whole_verified / nullif(w.quantity, 0), logs.whole_percent / 100, 0))), 2) as earned_amount,
  coalesce(pay.paid, 0) as paid_amount,
  coalesce(pay.advance, 0) as advance_amount,
  pay.last_paid_on
from public.works w
left join lateral (
  select coalesce(sum(sp.earned_amount), 0) as earned, coalesce(sum(sp.amount), 0) as amount
  from public.stage_progress_totals sp where sp.work_id = w.id
) stage on true
left join lateral (
  select max(l.completed_quantity) as reported,
    max(l.completed_quantity) filter (where l.verified) as verified,
    max(l.completed_quantity) filter (where l.verified and l.stage_id is null) as whole_verified,
    max(l.progress_percent) filter (where l.verified and l.stage_id is null) as whole_percent
  from public.work_progress_logs l where l.work_id = w.id
) logs on true
left join lateral (
  select sum(p.amount) as paid,
    sum(p.amount) filter (where p.payment_type = 'advance') as advance,
    max(p.paid_on) as last_paid_on
  from public.payments p where p.work_id = w.id
) pay on true;
revoke all on public.work_payment_totals from public, anon, authenticated;

create or replace function public.refresh_work_statuses(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare w record; t record; s record; v_done boolean; v_workflow text;
begin
  select * into w from public.works where id = _work_id;
  if not found then return; end if;
  select * into t from public.work_payment_totals where work_id = _work_id;
  -- Completed means every stage is completed, not only one of them.
  select bool_and(sp.reported_quantity >= sp.target_quantity) into v_done
  from public.stage_progress_totals sp join public.stages st on st.id = sp.stage_id
  where sp.work_id = _work_id and not st.is_advance;
  v_done := coalesce(v_done, t.reported_quantity >= w.quantity, false) and w.quantity > 0;

  update public.works set
    work_progress_status = case
      when not exists (select 1 from public.work_progress_logs where work_id = _work_id) then 'not_started'
      when v_done then 'completed'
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

  v_workflow := coalesce(current_setting('app.workflow', true), '');
  for s in select st.id, st.status from public.stages st join public.stage_progress_totals sp on sp.stage_id = st.id
    where st.work_id = _work_id and st.status <> 'paid' and st.amount > 0 and sp.paid_amount >= st.amount order by st.seq
  loop
    perform set_config('app.workflow', 'on', true);
    update public.stages set status = 'paid' where id = s.id;
    insert into public.stage_events(stage_id, action, from_status, to_status, note, actor)
    values (s.id, 'paid', s.status, 'paid', 'Covered by recorded payments', auth.uid());
    perform set_config('app.workflow', v_workflow, true);
  end loop;
end $$;
revoke execute on function public.refresh_work_statuses(uuid) from public, anon, authenticated;

-- After a correction, reopen only the stages whose payments no longer cover them.
create or replace function public.resettle_work(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s record; v_back public.stage_status;
begin
  for s in select st.id from public.stages st join public.stage_progress_totals sp on sp.stage_id = st.id
    where st.work_id = _work_id and st.status = 'paid' and sp.paid_amount < st.amount order by st.seq
  loop
    select from_status into v_back from public.stage_events
    where stage_id = s.id and action = 'paid' order by created_at desc limit 1;
    if v_back is null or v_back = 'paid' then v_back := 'pending'; end if;
    perform set_config('app.workflow', 'on', true);
    update public.stages set status = v_back where id = s.id;
    insert into public.stage_events(stage_id, action, from_status, to_status, note, actor)
    values (s.id, 'status_reset', 'paid', v_back, 'Reopened after a correction', auth.uid());
    perform set_config('app.workflow', 'off', true);
  end loop;
  perform public.refresh_work_statuses(_work_id);
end $$;
revoke execute on function public.resettle_work(uuid) from public, anon, authenticated;

create or replace function public.record_stage_payment(
  _stage_id uuid, _amount numeric, _paid_on date, _mode text,
  _reference text, _notes text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare w record; v_ready numeric; v_amount numeric := round(_amount, 2); v_id uuid;
begin
  if not (public.is_accountant(auth.uid()) or public.is_super_admin(auth.uid())) then
    raise exception 'Only Accountants and Super Admins can record payments';
  end if;
  -- Lock the work, as record_work_payment does, so the two cannot overlap.
  select * into w from public.works where id = (select work_id from public.stages where id = _stage_id) for update;
  if not found then raise exception 'Stage not found'; end if;
  select ready_to_pay into v_ready from public.stage_progress_totals where stage_id = _stage_id;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter an amount greater than zero'; end if;
  if v_amount > v_ready then raise exception 'Only % is ready to pay for this stage', v_ready; end if;
  insert into public.payments(stage_id, work_id, contractor_id, project_id, amount, paid_on, mode, reference, notes, paid_by, payment_type)
  values (_stage_id, w.id, w.contractor_id, w.project_id, v_amount, coalesce(_paid_on, current_date),
    coalesce(nullif(_mode, ''), 'bank_transfer'), nullif(trim(_reference), ''), nullif(trim(_notes), ''), auth.uid(), 'progress')
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.record_stage_payment(uuid, numeric, date, text, text, text) from public, anon;
grant execute on function public.record_stage_payment(uuid, numeric, date, text, text, text) to authenticated;

-- Refuse a quantity above the total, with a message people can understand.
create or replace function public.work_progress_check_quantity()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_target numeric; v_reported numeric;
begin
  if new.completed_quantity is null or not public.can_record_progress(new.work_id) then return new; end if;
  select coalesce((select target_quantity from public.stages where id = new.stage_id), w.quantity) into v_target
  from public.works w where w.id = new.work_id;
  if v_target > 0 and new.completed_quantity > v_target then
    raise exception 'Completed quantity cannot be more than the total of %', trim_scale(v_target);
  end if;
  select max(completed_quantity) into v_reported from public.work_progress_logs where stage_id = new.stage_id;
  if new.completed_quantity < v_reported then
    raise exception '% is already reported for this stage. Enter the total completed so far, or ask a Super Admin to correct it', trim_scale(v_reported);
  end if;
  return new;
end $$;
drop trigger if exists work_progress_check_quantity on public.work_progress_logs;
create trigger work_progress_check_quantity before insert on public.work_progress_logs
for each row execute function public.work_progress_check_quantity();

-- As before, with is_advance added so pages can tell advance stages apart.
create or replace view public.work_stage_access_view with (security_invoker = false) as
select s.id, s.work_id, s.seq, s.name,
  case when public.can_see_financials(auth.uid()) then s.amount_type::text end as amount_type,
  case when public.can_see_financials(auth.uid()) then s.amount_value end as amount_value,
  case when public.can_see_financials(auth.uid()) then s.amount end as amount,
  s.status, s.created_at,
  case when public.can_see_financials(auth.uid()) then sp.earned_amount end as earned_amount,
  case when public.can_see_financials(auth.uid()) then sp.paid_amount end as paid_amount,
  case when public.can_see_financials(auth.uid()) then sp.ready_to_pay end as ready_to_pay,
  sp.target_quantity, sp.reported_quantity, sp.verified_quantity, sp.progress_percent,
  s.is_advance
from public.stages s
join public.works w on w.id = s.work_id
join public.stage_progress_totals sp on sp.stage_id = s.id
where public.is_member(auth.uid())
  and (not public.is_site_supervisor(auth.uid()) or exists (
    select 1 from public.project_assignments a where a.project_id = w.project_id and a.user_id = auth.uid()
  ));

create or replace view public.works_site_view with (security_invoker = false) as
select w.id, w.project_id, w.category_id, w.contractor_id, w.title, w.quantity, w.unit,
  w.sequential, w.notes, w.created_at, w.boq_import_id, w.boq_item_key, w.boq_parent_item_key,
  w.boq_parent_title, w.boq_parent_quantity, w.boq_parent_unit, w.boq_active,
  w.work_progress_status, p.name as project_name, c.name as contractor_name, wc.name as category_name,
  coalesce((select jsonb_agg(jsonb_build_object(
    'id', s.id, 'seq', s.seq, 'name', s.name, 'status', s.status, 'is_advance', s.is_advance,
    'target_quantity', sp.target_quantity, 'reported_quantity', sp.reported_quantity,
    'verified_quantity', sp.verified_quantity, 'progress_percent', sp.progress_percent
  ) order by s.seq) from public.stages s join public.stage_progress_totals sp on sp.stage_id = s.id where s.work_id = w.id), '[]'::jsonb) as stages
from public.works w
join public.projects p on p.id = w.project_id
join public.contractors c on c.id = w.contractor_id
left join public.work_categories wc on wc.id = w.category_id
where public.is_member(auth.uid())
  and (not public.is_site_supervisor(auth.uid()) or exists (
    select 1 from public.project_assignments a where a.project_id = w.project_id and a.user_id = auth.uid()
  ));

create or replace view public.works_financial_view with (security_invoker = false) as
select w.id, w.project_id, w.category_id, w.contractor_id, w.title, w.contract_amount, w.po_rate,
  w.po_document_path, w.quantity, w.unit, w.sequential, w.notes, w.created_at, w.boq_import_id,
  w.boq_item_key, w.boq_parent_item_key, w.boq_parent_title, w.boq_parent_quantity, w.boq_parent_unit,
  w.boq_active, w.work_progress_status, w.payment_status, p.name as project_name,
  c.name as contractor_name, wc.name as category_name,
  coalesce((select jsonb_agg(jsonb_build_object(
    'id', s.id, 'seq', s.seq, 'name', s.name, 'amount_type', s.amount_type,
    'amount_value', s.amount_value, 'amount', s.amount, 'earned_amount', sp.earned_amount,
    'paid_amount', sp.paid_amount, 'ready_to_pay', sp.ready_to_pay,
    'target_quantity', sp.target_quantity, 'reported_quantity', sp.reported_quantity,
    'verified_quantity', sp.verified_quantity, 'progress_percent', sp.progress_percent,
    'status', s.status, 'is_advance', s.is_advance
  ) order by s.seq) from public.stages s join public.stage_progress_totals sp on sp.stage_id = s.id where s.work_id = w.id), '[]'::jsonb) as stages,
  t.reported_quantity, t.verified_quantity, t.earned_amount, t.paid_amount, t.advance_amount, t.last_paid_on,
  w.po_details
from public.works w
join public.projects p on p.id = w.project_id
join public.contractors c on c.id = w.contractor_id
join public.work_payment_totals t on t.work_id = w.id
left join public.work_categories wc on wc.id = w.category_id
where public.can_see_financials(auth.uid());

-- Keep these read-only for signed-in users and closed to everyone else.
revoke all on public.work_stage_access_view, public.works_site_view, public.works_financial_view from public, anon, authenticated;
grant select on public.work_stage_access_view, public.works_site_view, public.works_financial_view to authenticated;

-- Recalculate existing works with the rules above.
do $$ declare v_work uuid; begin
  for v_work in select id from public.works loop
    perform public.refresh_work_statuses(v_work);
  end loop;
end $$;

notify pgrst, 'reload schema';
