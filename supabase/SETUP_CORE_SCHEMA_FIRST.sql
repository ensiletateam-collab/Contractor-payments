
do $$ begin
  create type public.app_role as enum ('admin','project_manager','supervisor','accounts','ceo');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.stage_status as enum ('pending','eligible','approved','paid','rejected');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.amount_type as enum ('fixed','percent');
exception when duplicate_object then null; end $$;

-- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role app_role not null,
  unique (user_id, role)
);
grant select, insert, delete on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id and r.role = _role
  )
$$;
create or replace function public.has_any_role(_user_id uuid, _roles app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id and r.role = any(_roles)
  )
$$;
create or replace function public.is_member(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id
  )
$$;

create or replace function public.protect_profile_active_status()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.active is distinct from old.active and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the server can change employee account status';
  end if;
  return new;
end $$;
drop trigger if exists protect_profile_active_status on public.profiles;
create trigger protect_profile_active_status before update of active on public.profiles
for each row execute function public.protect_profile_active_status();

drop policy if exists "members read profiles" on public.profiles;
create policy "members read profiles" on public.profiles for select to authenticated using (public.is_member(auth.uid()) or id = auth.uid());
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid());
create policy "read roles" on public.user_roles for select to authenticated using (public.is_member(auth.uid()));
create policy "admin add roles" on public.user_roles for insert to authenticated with check (public.has_role(auth.uid(),'admin'));
create policy "admin remove roles" on public.user_roles for delete to authenticated using (public.has_role(auth.uid(),'admin'));

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- master data
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  client_name text,
  location text,
  status text not null default 'active',
  start_date date,
  end_date date,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.work_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);
create table public.contractors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  trade text,
  phone text,
  email text,
  gstin text,
  pan text,
  bank_name text,
  bank_account text,
  ifsc text,
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.works (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  category_id uuid references public.work_categories(id),
  contractor_id uuid not null references public.contractors(id),
  title text not null,
  contract_amount numeric(14,2) not null check (contract_amount >= 0),
  sequential boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);
create table public.stages (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  seq int not null,
  name text not null,
  amount_type amount_type not null default 'fixed',
  amount_value numeric(14,2) not null check (amount_value >= 0),
  amount numeric(14,2) not null default 0,
  status stage_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (work_id, seq)
);
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.stages(id) on delete cascade,
  seq int not null default 0,
  label text not null,
  mandatory boolean not null default true,
  completed boolean not null default false,
  completed_by uuid,
  completed_at timestamptz,
  verified boolean not null default false,
  verified_by uuid,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.stages(id),
  work_id uuid not null references public.works(id),
  contractor_id uuid not null references public.contractors(id),
  project_id uuid not null references public.projects(id),
  amount numeric(14,2) not null,
  paid_on date not null default current_date,
  mode text not null default 'bank_transfer',
  reference text,
  notes text,
  paid_by uuid not null,
  created_at timestamptz not null default now()
);
create table public.stage_events (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.stages(id) on delete cascade,
  action text not null,
  from_status stage_status,
  to_status stage_status,
  note text,
  actor uuid,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.projects, public.work_categories, public.contractors, public.works to authenticated;
grant select, insert, update, delete on public.stages, public.checklist_items to authenticated;
grant select on public.payments, public.stage_events to authenticated;
grant all on public.projects, public.work_categories, public.contractors, public.works, public.stages, public.checklist_items, public.payments, public.stage_events to service_role;

alter table public.projects enable row level security;
alter table public.work_categories enable row level security;
alter table public.contractors enable row level security;
alter table public.works enable row level security;
alter table public.stages enable row level security;
alter table public.checklist_items enable row level security;
alter table public.payments enable row level security;
alter table public.stage_events enable row level security;

-- read for all members
create policy "members read" on public.projects for select to authenticated using (public.is_member(auth.uid()));
create policy "members read" on public.work_categories for select to authenticated using (public.is_member(auth.uid()));
create policy "members read" on public.contractors for select to authenticated using (public.is_member(auth.uid()));
create policy "members read" on public.works for select to authenticated using (public.is_member(auth.uid()));
create policy "members read" on public.stages for select to authenticated using (public.is_member(auth.uid()));
create policy "members read" on public.checklist_items for select to authenticated using (public.is_member(auth.uid()));
create policy "members read" on public.payments for select to authenticated using (public.is_member(auth.uid()));
create policy "members read" on public.stage_events for select to authenticated using (public.is_member(auth.uid()));

-- admin/pm manage setup data
create policy "managers write" on public.projects for all to authenticated using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[])) with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));
create policy "managers write" on public.work_categories for all to authenticated using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[])) with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));
create policy "managers write" on public.contractors for all to authenticated using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[])) with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));
create policy "managers write" on public.works for all to authenticated using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[])) with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));
create policy "managers write" on public.stages for all to authenticated using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[])) with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));
create policy "managers write" on public.checklist_items for all to authenticated using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[])) with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));

-- stage amount + protect workflow fields
create or replace function public.stages_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_contract numeric;
begin
  select contract_amount into v_contract from public.works where id = new.work_id;
  if new.amount_type = 'percent' then
    if new.amount_value > 100 then raise exception 'Percentage cannot exceed 100'; end if;
    new.amount := round(v_contract * new.amount_value / 100, 2);
  else
    new.amount := new.amount_value;
  end if;
  if coalesce(current_setting('app.workflow', true),'') <> 'on' then
    if tg_op = 'INSERT' then
      new.status := 'pending';
    elsif new.status is distinct from old.status then
      raise exception 'Stage status can only change through the approval workflow';
    elsif old.status in ('approved','paid') and (new.amount is distinct from old.amount) then
      raise exception 'Cannot change amount of an approved or paid stage';
    end if;
  end if;
  return new;
end $$;
create trigger stages_before_write before insert or update on public.stages for each row execute function public.stages_before_write();

create or replace function public.stages_total_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_total numeric; v_contract numeric; v_work uuid;
begin
  v_work := coalesce(new.work_id, old.work_id);
  select contract_amount into v_contract from public.works where id = v_work;
  select coalesce(sum(amount),0) into v_total from public.stages where work_id = v_work;
  if v_total > v_contract then raise exception 'Total of stage amounts (%) exceeds contract amount (%)', v_total, v_contract; end if;
  return null;
end $$;
create trigger stages_total_check after insert or update on public.stages for each row execute function public.stages_total_check();

-- recalculating stage amounts when contract amount changes
create or replace function public.works_after_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.contract_amount is distinct from old.contract_amount then
    if exists (select 1 from public.stages where work_id = new.id and status in ('approved','paid') and amount_type='percent') then
      raise exception 'Cannot change contract amount: percentage stages already approved/paid';
    end if;
    update public.stages set amount_value = amount_value where work_id = new.id;
  end if;
  return new;
end $$;
create trigger works_after_update after update on public.works for each row execute function public.works_after_update();

-- protect checklist progress fields from direct edits
create or replace function public.checklist_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status stage_status;
begin
  if coalesce(current_setting('app.workflow', true),'') <> 'on' then
    if tg_op = 'INSERT' then
      new.completed := false; new.verified := false;
      new.completed_by := null; new.completed_at := null; new.verified_by := null; new.verified_at := null;
    else
      if new.completed is distinct from old.completed or new.verified is distinct from old.verified
         or new.completed_by is distinct from old.completed_by or new.verified_by is distinct from old.verified_by then
        raise exception 'Checklist progress can only change through the verification workflow';
      end if;
    end if;
    select status into v_status from public.stages where id = coalesce(new.stage_id, old.stage_id);
    if v_status in ('approved','paid') then raise exception 'Checklist of an approved/paid stage cannot be edited'; end if;
  end if;
  return new;
end $$;
create trigger checklist_before_write before insert or update on public.checklist_items for each row execute function public.checklist_before_write();

-- helpers
create or replace function public.stage_is_open(_stage_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case when not w.sequential then true
    else not exists (
      select 1 from public.stages p where p.work_id = s.work_id and p.seq < s.seq and p.status not in ('eligible','approved','paid')
    ) end
  from public.stages s join public.works w on w.id = s.work_id where s.id = _stage_id
$$;

create or replace function public.stage_conditions_met(_stage_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.checklist_items where stage_id = _stage_id and mandatory)
     and not exists (select 1 from public.checklist_items where stage_id = _stage_id and mandatory and not (completed and verified))
$$;

create or replace function public.recompute_stage(_stage_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_status stage_status; v_new stage_status;
begin
  select status into v_status from public.stages where id = _stage_id;
  if v_status in ('approved','paid') then return; end if;
  v_new := case when public.stage_conditions_met(_stage_id) then 'eligible' else 'pending' end;
  if v_status = 'rejected' and v_new = 'pending' then v_new := 'rejected'; end if;
  if v_new is distinct from v_status then
    perform set_config('app.workflow','on',true);
    update public.stages set status = v_new where id = _stage_id;
    insert into public.stage_events (stage_id, action, from_status, to_status, actor)
      values (_stage_id, case when v_new='eligible' then 'became_eligible' else 'status_reset' end, v_status, v_new, auth.uid());
    perform set_config('app.workflow','off',true);
  end if;
end $$;

-- workflow RPCs
create or replace function public.set_item_completed(_item_id uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_stage uuid;
begin
  if not public.has_any_role(auth.uid(), array['admin','project_manager','supervisor']::app_role[]) then
    raise exception 'Not allowed'; end if;
  select stage_id into v_stage from public.checklist_items where id = _item_id;
  if v_stage is null then raise exception 'Item not found'; end if;
  if (select status from public.stages where id = v_stage) in ('approved','paid') then raise exception 'Stage already approved'; end if;
  if not public.stage_is_open(v_stage) then raise exception 'Stage is locked until the previous stage is completed'; end if;
  perform set_config('app.workflow','on',true);
  update public.checklist_items set completed = _value,
    completed_by = case when _value then auth.uid() end, completed_at = case when _value then now() end,
    verified = case when _value then verified else false end,
    verified_by = case when _value then verified_by end, verified_at = case when _value then verified_at end
  where id = _item_id;
  insert into public.stage_events (stage_id, action, note, actor)
    values (v_stage, case when _value then 'item_completed' else 'item_uncompleted' end, (select label from public.checklist_items where id=_item_id), auth.uid());
  perform set_config('app.workflow','off',true);
  perform public.recompute_stage(v_stage);
end $$;

create or replace function public.set_item_verified(_item_id uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_stage uuid; v_completed boolean;
begin
  if not public.has_any_role(auth.uid(), array['admin','project_manager','supervisor']::app_role[]) then
    raise exception 'Not allowed'; end if;
  select stage_id, completed into v_stage, v_completed from public.checklist_items where id = _item_id;
  if v_stage is null then raise exception 'Item not found'; end if;
  if (select status from public.stages where id = v_stage) in ('approved','paid') then raise exception 'Stage already approved'; end if;
  if not public.stage_is_open(v_stage) then raise exception 'Stage is locked until the previous stage is completed'; end if;
  if _value and not v_completed then raise exception 'Item must be completed before verification'; end if;
  perform set_config('app.workflow','on',true);
  update public.checklist_items set verified = _value,
    verified_by = case when _value then auth.uid() end, verified_at = case when _value then now() end
  where id = _item_id;
  insert into public.stage_events (stage_id, action, note, actor)
    values (v_stage, case when _value then 'item_verified' else 'item_unverified' end, (select label from public.checklist_items where id=_item_id), auth.uid());
  perform set_config('app.workflow','off',true);
  perform public.recompute_stage(v_stage);
end $$;

create or replace function public.approve_stage(_stage_id uuid, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_status stage_status;
begin
  if not public.has_any_role(auth.uid(), array['admin','project_manager','ceo']::app_role[]) then
    raise exception 'Not allowed'; end if;
  select status into v_status from public.stages where id = _stage_id for update;
  if v_status <> 'eligible' or not public.stage_conditions_met(_stage_id) then
    raise exception 'Stage is not eligible: all mandatory conditions must be completed and verified'; end if;
  perform set_config('app.workflow','on',true);
  update public.stages set status = 'approved' where id = _stage_id;
  insert into public.stage_events (stage_id, action, from_status, to_status, note, actor) values (_stage_id,'approved',v_status,'approved',_note,auth.uid());
  perform set_config('app.workflow','off',true);
end $$;

create or replace function public.reject_stage(_stage_id uuid, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_status stage_status;
begin
  if not public.has_any_role(auth.uid(), array['admin','project_manager','ceo','accounts']::app_role[]) then
    raise exception 'Not allowed'; end if;
  select status into v_status from public.stages where id = _stage_id for update;
  if v_status not in ('eligible','approved') then raise exception 'Only eligible or approved stages can be sent back'; end if;
  perform set_config('app.workflow','on',true);
  update public.stages set status = 'rejected' where id = _stage_id;
  update public.checklist_items set verified = false, verified_by = null, verified_at = null where stage_id = _stage_id;
  insert into public.stage_events (stage_id, action, from_status, to_status, note, actor) values (_stage_id,'rejected',v_status,'rejected',_note,auth.uid());
  perform set_config('app.workflow','off',true);
end $$;

create or replace function public.record_payment(_stage_id uuid, _paid_on date, _mode text, _reference text, _notes text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; v_id uuid;
begin
  if not public.has_any_role(auth.uid(), array['admin','accounts']::app_role[]) then
    raise exception 'Only Accounts can record payments'; end if;
  select st.*, w.contractor_id, w.project_id into s from public.stages st join public.works w on w.id = st.work_id where st.id = _stage_id for update of st;
  if s.id is null then raise exception 'Stage not found'; end if;
  if s.status <> 'approved' then raise exception 'Payment locked: stage must be approved first'; end if;
  if not public.stage_conditions_met(_stage_id) then raise exception 'Payment locked: mandatory conditions incomplete'; end if;
  insert into public.payments (stage_id, work_id, contractor_id, project_id, amount, paid_on, mode, reference, notes, paid_by)
    values (_stage_id, s.work_id, s.contractor_id, s.project_id, s.amount, coalesce(_paid_on, current_date), coalesce(_mode,'bank_transfer'), _reference, _notes, auth.uid())
    returning id into v_id;
  perform set_config('app.workflow','on',true);
  update public.stages set status = 'paid' where id = _stage_id;
  insert into public.stage_events (stage_id, action, from_status, to_status, note, actor) values (_stage_id,'paid','approved','paid',coalesce(_reference,_notes),auth.uid());
  perform set_config('app.workflow','off',true);
  return v_id;
end $$;

-- recompute when checklist structure changes (items added/removed/mandatory toggled)
create or replace function public.checklist_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.workflow', true),'') <> 'on' then
    perform public.recompute_stage(coalesce(new.stage_id, old.stage_id));
  end if;
  return null;
end $$;
create trigger checklist_after_change after insert or update or delete on public.checklist_items for each row execute function public.checklist_after_change();

revoke execute on function public.recompute_stage(uuid) from public, anon, authenticated;
revoke execute on function public.set_item_completed(uuid, boolean) from public, anon;
revoke execute on function public.set_item_verified(uuid, boolean) from public, anon;
revoke execute on function public.approve_stage(uuid, text) from public, anon;
revoke execute on function public.reject_stage(uuid, text) from public, anon;
revoke execute on function public.record_payment(uuid, date, text, text, text) from public, anon;
grant execute on function public.set_item_completed(uuid, boolean), public.set_item_verified(uuid, boolean), public.approve_stage(uuid, text), public.reject_stage(uuid, text), public.record_payment(uuid, date, text, text, text) to authenticated;

insert into public.work_categories (name) values ('Carpentry'),('Electrical'),('Plumbing'),('Painting'),('False Ceiling'),('Flooring'),('HVAC'),('Civil');
