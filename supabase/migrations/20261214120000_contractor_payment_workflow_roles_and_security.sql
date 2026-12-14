-- Contractor Payment workflow update.
-- This migration is additive: existing works, projects, progress and payment
-- records remain in place. Legacy roles are kept as aliases for compatibility.

-- Treat the new role names as aliases of the legacy roles used by the
-- existing workflow functions and policies.
create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id and (
      r.role = _role
      or (_role = 'admin' and r.role = 'super_admin')
      or (_role = 'project_manager' and r.role = 'head_operations')
      or (_role = 'accounts' and r.role = 'accountant')
      or (_role = 'supervisor' and r.role = 'site_supervisor')
    )
  )
$$;

create or replace function public.has_any_role(_user_id uuid, _roles app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id and (
      r.role = any(_roles)
      or (r.role = 'super_admin' and 'admin' = any(_roles))
      or (r.role = 'head_operations' and 'project_manager' = any(_roles))
      or (r.role = 'accountant' and 'accounts' = any(_roles))
      or (r.role = 'site_supervisor' and 'supervisor' = any(_roles))
    )
  )
$$;

create or replace function public.is_super_admin(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(_user_id, array['admin','super_admin']::app_role[])
$$;

create or replace function public.is_head_operations(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(_user_id, array['project_manager','head_operations','ceo']::app_role[])
$$;

create or replace function public.is_purchaser(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(_user_id, array['purchaser']::app_role[])
$$;

create or replace function public.is_accountant(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(_user_id, array['accounts','accountant']::app_role[])
$$;

create or replace function public.is_site_supervisor(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(_user_id, array['supervisor','site_supervisor']::app_role[])
$$;

create or replace function public.can_see_financials(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin(_user_id)
      or public.is_head_operations(_user_id)
      or public.is_purchaser(_user_id)
      or public.is_accountant(_user_id)
$$;

create or replace function public.can_manage_projects(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin(_user_id) or public.is_head_operations(_user_id)
$$;

create or replace function public.can_manage_works(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_projects(_user_id) or public.is_purchaser(_user_id)
$$;

create table if not exists public.project_assignments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  assigned_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);
create index if not exists project_assignments_user_idx on public.project_assignments(user_id, project_id);
alter table public.project_assignments enable row level security;
grant select, insert, delete on public.project_assignments to authenticated;
drop policy if exists "members read project assignments" on public.project_assignments;
create policy "members read project assignments" on public.project_assignments
  for select to authenticated using (
    public.can_manage_projects(auth.uid()) or user_id = auth.uid()
  );
drop policy if exists "managers manage project assignments" on public.project_assignments;
create policy "managers manage project assignments" on public.project_assignments
  for all to authenticated
  using (public.can_manage_projects(auth.uid()))
  with check (public.can_manage_projects(auth.uid()) and assigned_by = auth.uid());

alter table public.works
  add column if not exists po_rate numeric(14,2),
  add column if not exists po_document_path text,
  add column if not exists work_progress_status text not null default 'not_started',
  add column if not exists payment_status text not null default 'pending_verification';

alter table public.work_progress_logs
  add column if not exists completed_quantity numeric(14,3),
  add column if not exists photo_paths text[] not null default '{}',
  add column if not exists verified boolean not null default false,
  add column if not exists verified_by uuid,
  add column if not exists verified_at timestamptz;

update public.work_progress_logs l
set completed_quantity = round(w.quantity * l.progress_percent / 100, 3)
from public.works w
where w.id = l.work_id and l.completed_quantity is null and w.quantity is not null;

update public.works
set po_rate = case when quantity is not null and quantity > 0 then round(contract_amount / quantity, 2) else null end
where po_rate is null;

create or replace function public.works_set_po_rate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.po_rate is null and new.quantity is not null and new.quantity > 0 then
    new.po_rate := round(new.contract_amount / new.quantity, 2);
  end if;
  return new;
end $$;
drop trigger if exists works_set_po_rate on public.works;
create trigger works_set_po_rate before insert or update of quantity, contract_amount, po_rate on public.works
for each row execute function public.works_set_po_rate();

alter table public.works drop constraint if exists works_progress_status_check;
alter table public.works add constraint works_progress_status_check
  check (work_progress_status in ('not_started','in_progress','partially_completed','completed','on_hold'));
alter table public.works drop constraint if exists works_payment_status_check;
alter table public.works add constraint works_payment_status_check
  check (payment_status in ('pending_verification','ready_to_pay','partially_paid','fully_paid','on_hold'));

create or replace function public.refresh_work_statuses(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_total numeric;
  v_completed numeric;
  v_rate numeric;
  v_earned numeric;
  v_paid numeric;
  v_progress text;
  v_payment text;
begin
  select quantity, coalesce(po_rate, case when quantity > 0 then contract_amount / quantity else 0 end)
    into v_total, v_rate from public.works where id = _work_id;
  select coalesce(max(completed_quantity), 0) into v_completed
    from public.work_progress_logs where work_id = _work_id;
  v_earned := round(coalesce(v_completed, 0) * coalesce(v_rate, 0), 2);
  select coalesce(sum(amount), 0) into v_paid from public.payments where work_id = _work_id;
  v_progress := case
    when not exists (select 1 from public.work_progress_logs where work_id = _work_id) then 'not_started'
    when coalesce(v_total, 0) > 0 and v_completed >= v_total then 'completed'
    when v_completed > 0 then 'partially_completed'
    else 'in_progress'
  end;
  v_payment := case
    when not exists (select 1 from public.work_progress_logs where work_id = _work_id and verified) then 'pending_verification'
    when v_paid >= v_earned and v_earned > 0 then 'fully_paid'
    when v_paid > 0 then 'partially_paid'
    else 'ready_to_pay'
  end;
  update public.works set work_progress_status = v_progress, payment_status = v_payment where id = _work_id;
end $$;

do $$ declare v_work uuid; begin
  for v_work in select id from public.works loop
    perform public.refresh_work_statuses(v_work);
  end loop;
end $$;

create or replace function public.work_progress_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.refresh_work_statuses(coalesce(new.work_id, old.work_id));
  return new;
end $$;
drop trigger if exists work_progress_after_change on public.work_progress_logs;
create trigger work_progress_after_change after insert or update on public.work_progress_logs
for each row execute function public.work_progress_after_change();

create or replace function public.payments_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.refresh_work_statuses(coalesce(new.work_id, old.work_id));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists payments_after_change on public.payments;
create trigger payments_after_change after insert or update or delete on public.payments
for each row execute function public.payments_after_change();

create or replace function public.create_contractor_work(
  _project_id uuid, _category_id uuid, _contractor_id uuid, _title text,
  _quantity numeric, _unit text, _rate numeric, _po_document_path text,
  _sequential boolean default true, _stage_count integer default 4
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_work_id uuid; v_amount numeric; v_base numeric; v_i integer;
begin
  if not public.can_manage_works(auth.uid()) then raise exception 'Not allowed to create contractor work'; end if;
  if _quantity <= 0 or _rate < 0 or nullif(trim(_unit), '') is null then raise exception 'Quantity, unit and rate are required'; end if;
  if not exists (select 1 from public.projects where id = _project_id) then raise exception 'Project not found'; end if;
  if not exists (select 1 from public.contractors where id = _contractor_id and active) then raise exception 'Contractor not found'; end if;
  v_amount := round(_quantity * _rate, 2);
  insert into public.works(project_id, category_id, contractor_id, title, contract_amount, quantity, unit, po_rate, po_document_path, sequential)
  values (_project_id, _category_id, _contractor_id, _title, v_amount, _quantity, trim(_unit), _rate, nullif(trim(_po_document_path), ''), coalesce(_sequential, true))
  returning id into v_work_id;
  if coalesce(_stage_count, 0) > 0 and v_amount > 0 then
    v_base := floor((100 / _stage_count) * 100) / 100;
    for v_i in 1.._stage_count loop
      insert into public.stages(work_id, seq, name, amount_type, amount_value)
      values (v_work_id, v_i, 'Stage ' || v_i, 'percent', case when v_i = _stage_count then 100 - (v_base * (_stage_count - 1)) else v_base end);
    end loop;
  end if;
  return v_work_id;
end $$;
revoke execute on function public.create_contractor_work(uuid,uuid,uuid,text,numeric,text,numeric,text,boolean,integer) from public, anon;
grant execute on function public.create_contractor_work(uuid,uuid,uuid,text,numeric,text,numeric,text,boolean,integer) to authenticated;

drop function if exists public.record_payment(uuid, date, text, text, text);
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
  update public.stages set status = case when v_paid_stage + v_amount >= s.amount then 'paid' else 'approved' end where id = _stage_id;
  perform set_config('app.workflow','off',true);
  return v_payment_id;
end $$;
revoke execute on function public.record_payment(uuid,date,text,text,text,numeric) from public, anon;
grant execute on function public.record_payment(uuid,date,text,text,text,numeric) to authenticated;

create or replace function public.verify_work_progress(_log_id uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_work_id uuid;
begin
  if not public.is_super_admin(auth.uid()) and not public.is_head_operations(auth.uid()) and not public.is_accountant(auth.uid()) then raise exception 'Not allowed'; end if;
  select work_id into v_work_id from public.work_progress_logs where id = _log_id;
  if v_work_id is null then raise exception 'Progress update not found'; end if;
  update public.work_progress_logs set verified = _value, verified_by = case when _value then auth.uid() else null end, verified_at = case when _value then now() else null end where id = _log_id;
  perform public.refresh_work_statuses(v_work_id);
end $$;
grant execute on function public.verify_work_progress(uuid,boolean) to authenticated;

-- Assignment-aware and role-aware read views. Direct reads from the financial
-- base tables are revoked below, so PostgREST cannot bypass these projections.
create or replace view public.projects_access_view as
select p.* from public.projects p
where public.can_manage_projects(auth.uid())
   or not public.is_site_supervisor(auth.uid())
   or exists (select 1 from public.project_assignments a where a.project_id = p.id and a.user_id = auth.uid());

create or replace view public.contractors_access_view as
select c.id, c.name, c.trade, c.phone, c.email, c.gstin, c.pan, c.address, c.active, c.created_at,
  case when public.can_see_financials(auth.uid()) then c.bank_name end as bank_name,
  case when public.can_see_financials(auth.uid()) then c.bank_account end as bank_account,
  case when public.can_see_financials(auth.uid()) then c.ifsc end as ifsc
from public.contractors c
where public.is_member(auth.uid());

create or replace view public.works_site_view as
select w.id, w.project_id, w.category_id, w.contractor_id, w.title, w.quantity, w.unit,
  w.sequential, w.notes, w.created_at, w.boq_import_id, w.boq_item_key, w.boq_parent_item_key,
  w.boq_parent_title, w.boq_parent_quantity, w.boq_parent_unit, w.boq_active,
  w.work_progress_status, p.name as project_name, c.name as contractor_name, wc.name as category_name,
  coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'seq',s.seq,'name',s.name,'status',s.status) order by s.seq)
    from public.stages s where s.work_id = w.id), '[]'::jsonb) as stages
from public.works w
join public.projects p on p.id = w.project_id
join public.contractors c on c.id = w.contractor_id
left join public.work_categories wc on wc.id = w.category_id
where public.is_member(auth.uid()) and (not public.is_site_supervisor(auth.uid()) or exists (select 1 from public.project_assignments a where a.project_id = w.project_id and a.user_id = auth.uid()));

create or replace view public.works_financial_view as
select w.id, w.project_id, w.category_id, w.contractor_id, w.title, w.contract_amount, w.po_rate,
  w.po_document_path, w.quantity, w.unit, w.sequential, w.notes, w.created_at, w.boq_import_id,
  w.boq_item_key, w.boq_parent_item_key, w.boq_parent_title, w.boq_parent_quantity, w.boq_parent_unit,
  w.boq_active, w.work_progress_status, w.payment_status, p.name as project_name,
  c.name as contractor_name, wc.name as category_name,
  coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'seq',s.seq,'name',s.name,'amount',s.amount,'status',s.status) order by s.seq)
    from public.stages s where s.work_id = w.id), '[]'::jsonb) as stages
from public.works w
join public.projects p on p.id = w.project_id
join public.contractors c on c.id = w.contractor_id
left join public.work_categories wc on wc.id = w.category_id
where public.can_see_financials(auth.uid());

create or replace view public.work_stage_access_view as
select s.id, s.work_id, s.seq, s.name,
  case when public.can_see_financials(auth.uid()) then s.amount_type::text end as amount_type,
  case when public.can_see_financials(auth.uid()) then s.amount_value end as amount_value,
  case when public.can_see_financials(auth.uid()) then s.amount end as amount,
  s.status, s.created_at
from public.stages s join public.works w on w.id = s.work_id
where public.is_member(auth.uid()) and (not public.is_site_supervisor(auth.uid()) or exists (select 1 from public.project_assignments a where a.project_id = w.project_id and a.user_id = auth.uid()));

create or replace view public.work_progress_access_view as
select l.id, l.work_id, l.progress_date, l.progress_percent, l.completed_quantity, l.notes,
  l.photo_paths, l.created_by, l.created_at, l.verified, l.verified_by, l.verified_at
from public.work_progress_logs l join public.works w on w.id = l.work_id
where public.is_member(auth.uid()) and (not public.is_site_supervisor(auth.uid()) or exists (select 1 from public.project_assignments a where a.project_id = w.project_id and a.user_id = auth.uid()));

create or replace view public.payments_access_view as
select pay.id, pay.stage_id, pay.work_id, pay.contractor_id, pay.project_id, pay.amount,
  pay.paid_on, pay.mode, pay.reference, pay.notes, pay.paid_by, pay.created_at,
  p.name as project_name, w.title as work_title, c.name as contractor_name
from public.payments pay
join public.projects p on p.id = pay.project_id
join public.works w on w.id = pay.work_id
join public.contractors c on c.id = pay.contractor_id
where public.can_see_financials(auth.uid());

create or replace view public.boq_imports_access_view as
select b.* from public.boq_imports b where public.can_see_financials(auth.uid());
create or replace view public.boq_import_drafts_access_view as
select d.* from public.boq_import_drafts d where public.can_see_financials(auth.uid());

grant select on public.projects_access_view, public.contractors_access_view, public.works_site_view,
  public.works_financial_view, public.work_stage_access_view, public.work_progress_access_view,
  public.payments_access_view, public.boq_imports_access_view, public.boq_import_drafts_access_view to authenticated;

-- No authenticated client can select financial base-table columns (or bypass
-- the assignment filters). Writes continue through RLS and secured RPCs.
revoke select on public.projects, public.contractors, public.works, public.stages, public.payments, public.work_progress_logs from authenticated;
revoke select on public.boq_imports, public.boq_import_drafts from authenticated;
grant select on public.checklist_items, public.stage_events to authenticated;

drop policy if exists "members read" on public.projects;
drop policy if exists "members read" on public.works;
drop policy if exists "members read" on public.stages;
drop policy if exists "members read" on public.payments;
drop policy if exists "members read work progress" on public.work_progress_logs;

drop policy if exists "managers write" on public.projects;
drop policy if exists "managers insert projects" on public.projects;
drop policy if exists "managers update projects" on public.projects;
create policy "authorized read projects" on public.projects for select to authenticated using (
  public.can_manage_projects(auth.uid()) or not public.is_site_supervisor(auth.uid()) or exists (select 1 from public.project_assignments a where a.project_id = id and a.user_id = auth.uid())
);
create policy "head operations manage projects" on public.projects for insert to authenticated with check (public.can_manage_projects(auth.uid()));
create policy "head operations update projects" on public.projects for update to authenticated using (public.can_manage_projects(auth.uid())) with check (public.can_manage_projects(auth.uid()));

drop policy if exists "supervisors record work progress" on public.work_progress_logs;
create policy "assigned site records progress" on public.work_progress_logs for insert to authenticated with check (
  created_by = auth.uid() and (
    public.is_super_admin(auth.uid()) or public.is_head_operations(auth.uid()) or
    (public.is_site_supervisor(auth.uid()) and exists (select 1 from public.project_assignments a join public.works w on w.project_id = a.project_id where w.id = work_id and a.user_id = auth.uid()))
  )
);

drop policy if exists "managers write" on public.works;
create policy "authorized manage works" on public.works for all to authenticated
using (public.can_manage_works(auth.uid())) with check (public.can_manage_works(auth.uid()));
drop policy if exists "managers write" on public.stages;
create policy "authorized manage stages" on public.stages for all to authenticated
using (public.can_manage_works(auth.uid())) with check (public.can_manage_works(auth.uid()));
drop policy if exists "managers write" on public.checklist_items;
create policy "authorized manage checklist" on public.checklist_items for all to authenticated
using (public.can_manage_works(auth.uid())) with check (public.can_manage_works(auth.uid()));
drop policy if exists "managers manage BOQ drafts" on public.boq_import_drafts;
create policy "authorized manage BOQ drafts" on public.boq_import_drafts for all to authenticated
using (public.can_manage_projects(auth.uid())) with check (public.can_manage_projects(auth.uid()));

-- Storage object metadata is also role-protected. The UI stores only the path
-- in works.po_document_path / work_progress_logs.photo_paths.
insert into storage.buckets (id, name, public) values ('contractor-po-documents', 'contractor-po-documents', false)
on conflict (id) do nothing;
drop policy if exists "authorized contractor documents read" on storage.objects;
create policy "authorized contractor documents read" on storage.objects for select to authenticated using (
  bucket_id = 'contractor-po-documents' and (
    public.can_see_financials(auth.uid())
    or (name like 'progress/%' and public.is_site_supervisor(auth.uid()))
  )
);
drop policy if exists "authorized contractor documents upload" on storage.objects;
create policy "authorized contractor documents upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'contractor-po-documents' and (
    public.can_manage_works(auth.uid())
    or (name like 'progress/%' and public.is_site_supervisor(auth.uid()))
  )
);
