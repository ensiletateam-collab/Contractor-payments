-- Stage-level quantity progress and stage-level payment allocation.
-- Existing work-level progress and payment history remain valid. New site
-- updates can optionally point to a stage and are treated as cumulative.

alter table public.stages
  add column if not exists target_quantity numeric(14,3);

update public.stages s
set target_quantity = w.quantity
from public.works w
where w.id = s.work_id
  and s.target_quantity is null;

alter table public.stages drop constraint if exists stages_target_quantity_check;
alter table public.stages add constraint stages_target_quantity_check
  check (target_quantity is null or target_quantity >= 0);

alter table public.work_progress_logs
  add column if not exists stage_id uuid references public.stages(id) on delete cascade;
create index if not exists work_progress_logs_stage_idx
  on public.work_progress_logs(stage_id, progress_date desc, created_at desc);

-- New stages default to the work quantity, while still allowing a stage to
-- have its own target quantity when the PO defines one.
create or replace function public.stages_set_target_quantity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.target_quantity is null then
    select quantity into new.target_quantity from public.works where id = new.work_id;
  end if;
  return new;
end $$;
drop trigger if exists stages_set_target_quantity on public.stages;
create trigger stages_set_target_quantity
before insert or update of work_id, target_quantity on public.stages
for each row execute function public.stages_set_target_quantity();

-- One row per stage. Quantity is cumulative: max(200, 300) is 300 completed.
-- This view is internal and is never granted to authenticated clients directly.
create or replace view public.stage_progress_totals with (security_invoker = false) as
with progress as (
  select l.stage_id,
    max(l.completed_quantity) filter (where l.completed_quantity is not null) as reported_quantity,
    max(l.completed_quantity) filter (where l.verified and l.completed_quantity is not null) as verified_quantity,
    max(l.progress_percent) filter (where l.verified) as verified_percent
  from public.work_progress_logs l
  where l.stage_id is not null
  group by l.stage_id
), payments as (
  select p.stage_id, coalesce(sum(p.amount), 0) as paid_amount
  from public.payments p
  where p.stage_id is not null
  group by p.stage_id
), base as (
  select s.id as stage_id, s.work_id, s.amount, s.is_advance,
    coalesce(s.target_quantity, w.quantity) as target_quantity,
    coalesce(progress.reported_quantity, 0) as reported_quantity,
    coalesce(progress.verified_quantity, 0) as verified_quantity,
    coalesce(progress.verified_percent, 0) as verified_percent,
    coalesce(payments.paid_amount, 0) as paid_amount
  from public.stages s
  join public.works w on w.id = s.work_id
  left join progress on progress.stage_id = s.id
  left join payments on payments.stage_id = s.id
), calculated as (
  select base.*,
    round(case
      when base.is_advance then base.amount
      when coalesce(base.target_quantity, 0) > 0 then base.amount * least(1, greatest(0, base.verified_quantity / base.target_quantity))
      else base.amount * least(1, greatest(0, base.verified_percent / 100))
    end, 2) as earned_amount
  from base
)
select stage_id, work_id, target_quantity, reported_quantity, verified_quantity,
  round(case when coalesce(target_quantity, 0) > 0 then least(100, greatest(0, verified_quantity / target_quantity * 100)) else verified_percent end, 2) as progress_percent,
  amount, earned_amount, paid_amount,
  greatest(0, earned_amount - paid_amount) as ready_to_pay
from calculated;
revoke all on public.stage_progress_totals from public, anon, authenticated;

create or replace function public.can_record_stage_progress(_work_id uuid, _stage_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_record_progress(_work_id)
    and (_stage_id is null or exists (
      select 1 from public.stages s where s.id = _stage_id and s.work_id = _work_id
    ))
$$;
revoke execute on function public.can_record_stage_progress(uuid, uuid) from public, anon;
grant execute on function public.can_record_stage_progress(uuid, uuid) to authenticated;

drop policy if exists "assigned site records progress" on public.work_progress_logs;
create policy "assigned site records progress" on public.work_progress_logs
for insert to authenticated
with check (
  created_by = auth.uid()
  and not verified
  and verified_by is null
  and verified_at is null
  and public.can_record_stage_progress(work_id, stage_id)
);

-- Replace the work total source so stage updates also contribute to the
-- overall dashboard. Since each stage update is cumulative, max is deliberate.
create or replace view public.work_payment_totals with (security_invoker = false) as
select w.id as work_id,
  reported.completed_quantity::numeric(14,3) as reported_quantity,
  coalesce(verified.completed_quantity, 0)::numeric as verified_quantity,
  round(case
    when stage_earned.stage_count > 0 then stage_earned.earned_amount
    else w.contract_amount * least(1, greatest(0, case
      when w.quantity > 0 and verified.completed_quantity is not null
        then verified.completed_quantity / w.quantity
      else coalesce(verified.progress_percent, 0) / 100
    end))
  end, 2) as earned_amount,
  coalesce(pay.paid, 0) as paid_amount,
  coalesce(pay.advance, 0) as advance_amount,
  pay.last_paid_on
from public.works w
left join lateral (
  select count(*) filter (where exists (
      select 1 from public.work_progress_logs l where l.stage_id = s.id
    )) as stage_count,
    coalesce(sum(sp.earned_amount) filter (where exists (
      select 1 from public.work_progress_logs l where l.stage_id = s.id
    )), 0) as earned_amount
  from public.stages s
  join public.stage_progress_totals sp on sp.stage_id = s.id
  where s.work_id = w.id
) stage_earned on true
left join lateral (
  select max(l.completed_quantity) as completed_quantity
  from public.work_progress_logs l where l.work_id = w.id
) reported on true
left join lateral (
  select max(l.completed_quantity) as completed_quantity, max(l.progress_percent) as progress_percent
  from public.work_progress_logs l where l.work_id = w.id and l.verified
) verified on true
left join lateral (
  select sum(p.amount) as paid,
    sum(p.amount) filter (where p.payment_type = 'advance') as advance,
    max(p.paid_on) as last_paid_on
  from public.payments p where p.work_id = w.id
) pay on true;
revoke all on public.work_payment_totals from public, anon, authenticated;

-- Stage payments are now allocated explicitly to their stage. Keep the work
-- totals/statuses in sync, but close a stage only when that stage's own
-- payments cover its amount; another stage's payment must not close it.
create or replace function public.refresh_work_statuses(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  w record; t record; s record; v_stage_paid numeric; v_workflow text;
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

  v_workflow := coalesce(current_setting('app.workflow', true), '');
  for s in select * from public.stages where work_id = _work_id order by seq loop
    select coalesce(sum(p.amount), 0) into v_stage_paid
    from public.payments p where p.stage_id = s.id;
    if s.status <> 'paid' and s.amount > 0 and v_stage_paid >= s.amount then
      perform set_config('app.workflow', 'on', true);
      update public.stages set status = 'paid' where id = s.id;
      insert into public.stage_events(stage_id, action, from_status, to_status, note, actor)
      values (s.id, 'paid', s.status, 'paid', 'Covered by payments allocated to this stage', auth.uid());
      perform set_config('app.workflow', v_workflow, true);
    end if;
  end loop;
end $$;
revoke execute on function public.refresh_work_statuses(uuid) from public, anon, authenticated;

-- A stage update is cumulative. A later entry may increase the quantity, but
-- it may never reduce the stage's already reported quantity. This helper is
-- security-definer so the insert policy does not recursively query its table.
create or replace function public.stage_quantity_not_decreased(_stage_id uuid, _quantity numeric)
returns boolean language sql stable security definer set search_path = public as $$
  select _stage_id is null or _quantity is null or _quantity >= coalesce(
    (select max(completed_quantity) from public.work_progress_logs where stage_id = _stage_id), 0
  )
$$;
revoke execute on function public.stage_quantity_not_decreased(uuid, numeric) from public, anon;
grant execute on function public.stage_quantity_not_decreased(uuid, numeric) to authenticated;

drop policy if exists "assigned site records progress" on public.work_progress_logs;
create policy "assigned site records progress" on public.work_progress_logs
for insert to authenticated
with check (
  created_by = auth.uid()
  and not verified
  and verified_by is null
  and verified_at is null
  and public.can_record_stage_progress(work_id, stage_id)
  and public.stage_quantity_not_decreased(stage_id, completed_quantity)
);

-- Stage-specific payment: only verified quantity creates an amount ready to
-- pay, and every subsequent payment is limited to the remaining stage amount.
create or replace function public.record_stage_payment(
  _stage_id uuid, _amount numeric, _paid_on date, _mode text,
  _reference text, _notes text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; t record; v_paid numeric; v_ready numeric; v_amount numeric; v_id uuid;
begin
  if not (public.is_accountant(auth.uid()) or public.is_super_admin(auth.uid())) then
    raise exception 'Only Accountants and Super Admins can record payments';
  end if;
  select st.*, w.contractor_id, w.project_id into s
  from public.stages st join public.works w on w.id = st.work_id
  where st.id = _stage_id for update of st;
  if not found then raise exception 'Stage not found'; end if;
  select * into t from public.stage_progress_totals where stage_id = _stage_id;
  select coalesce(sum(p.amount), 0) into v_paid from public.payments p where p.stage_id = _stage_id;
  v_ready := greatest(0, t.earned_amount - v_paid);
  v_amount := round(_amount, 2);
  if v_amount is null or v_amount <= 0 then raise exception 'Enter an amount greater than zero'; end if;
  if v_amount > v_ready then raise exception 'Only % is ready to pay for this stage', v_ready; end if;
  insert into public.payments(stage_id, work_id, contractor_id, project_id, amount, paid_on, mode, reference, notes, paid_by, payment_type)
  values (_stage_id, s.work_id, s.contractor_id, s.project_id, v_amount, coalesce(_paid_on, current_date),
    coalesce(nullif(_mode, ''), 'bank_transfer'), nullif(trim(_reference), ''), nullif(trim(_notes), ''), auth.uid(), 'progress')
  returning id into v_id;
  perform public.refresh_work_statuses(s.work_id);
  return v_id;
end $$;
revoke execute on function public.record_stage_payment(uuid, numeric, date, text, text, text) from public, anon;
grant execute on function public.record_stage_payment(uuid, numeric, date, text, text, text) to authenticated;

-- Expose stage progress without exposing financial fields to site roles.
create or replace view public.work_stage_access_view with (security_invoker = false) as
select s.id, s.work_id, s.seq, s.name,
  case when public.can_see_financials(auth.uid()) then s.amount_type::text end as amount_type,
  case when public.can_see_financials(auth.uid()) then s.amount_value end as amount_value,
  case when public.can_see_financials(auth.uid()) then s.amount end as amount,
  s.status, s.created_at,
  case when public.can_see_financials(auth.uid()) then sp.earned_amount end as earned_amount,
  case when public.can_see_financials(auth.uid()) then sp.paid_amount end as paid_amount,
  case when public.can_see_financials(auth.uid()) then sp.ready_to_pay end as ready_to_pay,
  sp.target_quantity, sp.reported_quantity, sp.verified_quantity, sp.progress_percent
from public.stages s
join public.works w on w.id = s.work_id
join public.stage_progress_totals sp on sp.stage_id = s.id
where public.is_member(auth.uid())
  and (not public.is_site_supervisor(auth.uid()) or exists (
    select 1 from public.project_assignments a where a.project_id = w.project_id and a.user_id = auth.uid()
  ));

create or replace view public.work_progress_access_view with (security_invoker = false) as
select l.id, l.work_id, l.progress_date, l.progress_percent, l.completed_quantity,
  l.notes, l.photo_paths, l.created_by, l.created_at, l.verified, l.verified_by, l.verified_at,
  l.stage_id, s.name as stage_name
from public.work_progress_logs l
join public.works w on w.id = l.work_id
left join public.stages s on s.id = l.stage_id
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
    'id', s.id, 'seq', s.seq, 'name', s.name, 'status', s.status,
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
    'status', s.status
  ) order by s.seq) from public.stages s join public.stage_progress_totals sp on sp.stage_id = s.id where s.work_id = w.id), '[]'::jsonb) as stages,
  t.reported_quantity, t.verified_quantity, t.earned_amount, t.paid_amount, t.advance_amount, t.last_paid_on,
  w.po_details
from public.works w
join public.projects p on p.id = w.project_id
join public.contractors c on c.id = w.contractor_id
join public.work_payment_totals t on t.work_id = w.id
left join public.work_categories wc on wc.id = w.category_id
where public.can_see_financials(auth.uid());

grant select on public.work_stage_access_view, public.work_progress_access_view,
  public.works_site_view, public.works_financial_view to authenticated;

notify pgrst, 'reload schema';
