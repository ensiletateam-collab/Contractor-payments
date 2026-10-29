alter table public.works
  add column if not exists boq_parent_item_key text,
  add column if not exists boq_parent_title text,
  add column if not exists boq_parent_quantity numeric(14,3),
  add column if not exists boq_parent_unit text,
  add column if not exists boq_active boolean not null default true;

-- Backfill hierarchy metadata for the currently saved confirmed draft.
update public.works w
set boq_parent_item_key = parent.item->>'id',
    boq_parent_title = parent.item->>'description',
    boq_parent_quantity = nullif(parent.item->>'quantity', '')::numeric,
    boq_parent_unit = nullif(parent.item->>'unit', '')
from public.boq_import_drafts d
cross join lateral jsonb_array_elements(d.items) as parent(item)
cross join lateral jsonb_array_elements(coalesce(parent.item->'subItems', '[]'::jsonb)) as child(item)
where d.project_id = w.project_id
  and child.item->>'id' = w.boq_item_key
  and w.boq_import_id is not null;

update public.works w
set boq_parent_item_key = parent.item->>'id',
    boq_parent_title = parent.item->>'description',
    boq_parent_quantity = nullif(parent.item->>'quantity', '')::numeric,
    boq_parent_unit = nullif(parent.item->>'unit', '')
from public.boq_import_drafts d
cross join lateral jsonb_array_elements(d.items) as parent(item)
where d.project_id = w.project_id
  and parent.item->>'id' = w.boq_item_key
  and jsonb_array_length(coalesce(parent.item->'subItems', '[]'::jsonb)) = 0
  and w.boq_import_id is not null;

create table if not exists public.work_progress_logs (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  progress_date date not null default current_date,
  progress_percent numeric(5,2) not null check (progress_percent between 0 and 100),
  notes text not null check (length(trim(notes)) > 0),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists work_progress_logs_work_date_idx
  on public.work_progress_logs (work_id, progress_date desc, created_at desc);
alter table public.work_progress_logs enable row level security;
grant select, insert on public.work_progress_logs to authenticated;
grant all on public.work_progress_logs to service_role;
drop policy if exists "members read work progress" on public.work_progress_logs;
create policy "members read work progress" on public.work_progress_logs
  for select to authenticated using (public.is_member(auth.uid()));
drop policy if exists "supervisors record work progress" on public.work_progress_logs;
create policy "supervisors record work progress" on public.work_progress_logs
  for insert to authenticated with check (
    public.has_any_role(auth.uid(), array['admin','project_manager','supervisor']::app_role[])
    and created_by = auth.uid()
  );

-- Sync by project plus stable BOQ item key, so a revised file updates the same
-- Work Item and keeps its stages, checklist, event log, and payment references.
create or replace function public.confirm_boq_import(
  _project_id uuid,
  _file_hash text,
  _file_name text,
  _items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_import_id uuid;
  v_item jsonb;
  v_sub_item jsonb;
  v_category_name text;
  v_category_id uuid;
  v_contractor_id uuid;
  v_work_id uuid;
  v_stage_id uuid;
  v_description text;
  v_parent_description text;
  v_parent_key text;
  v_quantity numeric(14,3);
  v_unit text;
  v_amount numeric(14,2);
  v_item_key text;
  v_count integer := 0;
  v_sub_items jsonb;
  v_file_name text := coalesce(nullif(trim(_file_name), ''), 'BOQ file');
  v_is_update boolean;
  v_old_amount numeric(14,2);
  v_stage_status stage_status;
begin
  if auth.uid() is null or not public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]) then
    raise exception 'Only Admins and Project Managers can import a BOQ';
  end if;
  if not exists (select 1 from public.projects where id = _project_id) then raise exception 'Project not found'; end if;
  if _file_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid file fingerprint'; end if;
  if jsonb_typeof(_items) is distinct from 'array' then raise exception 'BOQ items must be provided as a list'; end if;
  if jsonb_array_length(_items) = 0 then raise exception 'Add at least one BOQ item before confirming'; end if;

  perform 1 from public.projects where id = _project_id for update;

  insert into public.boq_imports (project_id, file_hash, file_name, imported_by)
  values (_project_id, _file_hash, v_file_name, auth.uid())
  on conflict (project_id, file_hash) do update set file_name = excluded.file_name
  returning id into v_import_id;

  -- Items omitted by a revision leave the active BOQ view, but their work,
  -- stage, payment, and progress records remain available as history.
  update public.works set boq_active = false
    where project_id = _project_id and boq_import_id is not null;

  for v_item in select value from jsonb_array_elements(_items)
  loop
    v_parent_description := nullif(trim(v_item->>'description'), '');
    v_parent_key := nullif(trim(v_item->>'item_key'), '');
    v_category_name := nullif(trim(v_item->>'category_name'), '');
    v_sub_items := case when jsonb_typeof(v_item->'sub_items') = 'array' then v_item->'sub_items' else '[]'::jsonb end;
    if v_parent_description is null or v_parent_key is null or v_category_name is null then
      raise exception 'Every BOQ item needs a description, category, and item key';
    end if;
    select id into v_category_id from public.work_categories where lower(name) = lower(v_category_name) order by created_at limit 1;
    if v_category_id is null then
      insert into public.work_categories (name) values (v_category_name) on conflict (name) do nothing;
      select id into v_category_id from public.work_categories where lower(name) = lower(v_category_name) order by created_at limit 1;
    end if;

    if jsonb_array_length(v_sub_items) = 0 then
      v_description := v_parent_description;
      v_item_key := v_parent_key;
      v_contractor_id := nullif(v_item->>'contractor_id', '')::uuid;
      v_quantity := nullif(v_item->>'quantity', '')::numeric;
      v_unit := nullif(trim(v_item->>'unit'), '');
      v_amount := coalesce(nullif(v_item->>'amount', '')::numeric, 0);
      if v_contractor_id is null or not exists (select 1 from public.contractors where id = v_contractor_id and active) then raise exception 'Select an active contractor for every payable BOQ line'; end if;
      if (v_quantity is not null and v_quantity <= 0) or v_amount < 0 or (v_amount > 0 and v_unit is null) then raise exception 'BOQ quantity, unit, or amount is invalid'; end if;
      perform public.sync_boq_work(_project_id, v_category_id, v_contractor_id, v_description, v_quantity, v_unit, v_amount, v_import_id, v_item_key, v_parent_key, v_parent_description, v_quantity, v_unit, v_file_name);
      v_count := v_count + 1;
    else
      for v_sub_item in select value from jsonb_array_elements(v_sub_items)
      loop
        v_description := nullif(trim(v_sub_item->>'description'), '');
        v_item_key := nullif(trim(v_sub_item->>'item_key'), '');
        v_contractor_id := nullif(v_sub_item->>'contractor_id', '')::uuid;
        v_quantity := nullif(v_sub_item->>'quantity', '')::numeric;
        v_unit := nullif(trim(v_sub_item->>'unit'), '');
        v_amount := nullif(v_sub_item->>'amount', '')::numeric;
        if v_description is null or v_item_key is null then raise exception 'Every BOQ sub-item needs a description and item key'; end if;
        if v_contractor_id is null or not exists (select 1 from public.contractors where id = v_contractor_id and active) then raise exception 'Select an active contractor for every BOQ sub-item'; end if;
        if v_quantity is null or v_quantity <= 0 or v_amount is null or v_amount <= 0 or v_unit is null then raise exception 'Every BOQ sub-item needs a positive quantity, unit, and amount'; end if;
        perform public.sync_boq_work(_project_id, v_category_id, v_contractor_id, v_description, v_quantity, v_unit, v_amount, v_import_id, v_item_key, v_parent_key, v_parent_description, nullif(v_item->>'quantity', '')::numeric, nullif(trim(v_item->>'unit'), ''), v_file_name);
        v_count := v_count + 1;
      end loop;
    end if;
  end loop;
  return jsonb_build_object('status', 'synced', 'import_id', v_import_id, 'work_count', v_count);
end;
$$;

create or replace function public.sync_boq_work(
  _project_id uuid, _category_id uuid, _contractor_id uuid, _title text,
  _quantity numeric, _unit text, _amount numeric, _import_id uuid,
  _item_key text, _parent_key text, _parent_title text, _parent_quantity numeric, _parent_unit text, _file_name text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_work_id uuid;
  v_stage_id uuid;
  v_old_amount numeric(14,2);
  v_target_amount numeric(14,2);
  v_target_quantity numeric(14,3);
  v_target_unit text;
  v_target_parent_quantity numeric(14,3);
  v_target_parent_unit text;
  v_stage_status stage_status;
  v_is_update boolean;
begin
  select id, contract_amount, quantity, unit, boq_parent_quantity, boq_parent_unit
    into v_work_id, v_old_amount, v_target_quantity, v_target_unit, v_target_parent_quantity, v_target_parent_unit from public.works
    where project_id = _project_id and boq_item_key = _item_key
    order by created_at limit 1 for update;
  v_is_update := v_work_id is not null;
  v_target_amount := _amount;
  if v_is_update then
    -- An unpriced revision must not erase a price already confirmed earlier.
    if v_target_amount = 0 and v_old_amount > 0 then v_target_amount := v_old_amount; end if;
    v_target_quantity := coalesce(_quantity, v_target_quantity);
    v_target_unit := coalesce(_unit, v_target_unit);
    v_target_parent_quantity := coalesce(_parent_quantity, v_target_parent_quantity);
    v_target_parent_unit := coalesce(_parent_unit, v_target_parent_unit);
    if (v_old_amount is distinct from v_target_amount or exists (select 1 from public.works where id = v_work_id and contractor_id is distinct from _contractor_id))
      and exists (select 1 from public.payments where work_id = v_work_id) then
      raise exception 'Cannot change amount or contractor for BOQ item % because it has payment history', _title;
    end if;
    select id, status into v_stage_id, v_stage_status from public.stages where work_id = v_work_id order by seq limit 1 for update;
    if v_stage_id is not null and v_old_amount is distinct from v_target_amount and v_stage_status <> 'pending' then
      raise exception 'Cannot change amount for BOQ item % after progress has advanced; its history is preserved', _title;
    end if;
    update public.works set category_id = _category_id, contractor_id = _contractor_id, title = _title,
      contract_amount = v_target_amount, quantity = v_target_quantity, unit = v_target_unit, boq_import_id = _import_id,
      boq_item_key = _item_key, boq_parent_item_key = _parent_key, boq_parent_title = _parent_title,
      boq_parent_quantity = v_target_parent_quantity, boq_parent_unit = v_target_parent_unit,
      boq_active = true, notes = 'Imported from BOQ: ' || _file_name where id = v_work_id;
    if v_stage_id is not null and v_old_amount is distinct from v_target_amount then
      update public.stages set amount_value = v_target_amount where id = v_stage_id and amount_type = 'fixed';
    end if;
  else
    insert into public.works (project_id, category_id, contractor_id, title, contract_amount, quantity, unit, boq_import_id, boq_item_key, boq_parent_item_key, boq_parent_title, boq_parent_quantity, boq_parent_unit, boq_active, notes)
    values (_project_id, _category_id, _contractor_id, _title, _amount, _quantity, _unit, _import_id, _item_key, _parent_key, _parent_title, _parent_quantity, _parent_unit, true, 'Imported from BOQ: ' || _file_name)
    returning id into v_work_id;
  end if;
end;
$$;

revoke execute on function public.sync_boq_work(uuid, uuid, uuid, text, numeric, text, numeric, uuid, text, text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.confirm_boq_import(uuid, text, text, jsonb) to authenticated;

