-- Store BOQ source metadata on project work and make each file import idempotent.
create table if not exists public.boq_imports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  file_hash text not null,
  file_name text not null,
  imported_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, file_hash),
  check (file_hash ~ '^[0-9a-f]{64}$')
);

alter table public.works
  add column if not exists quantity numeric(14,3) check (quantity is null or quantity > 0),
  add column if not exists unit text,
  add column if not exists boq_import_id uuid references public.boq_imports(id) on delete set null,
  add column if not exists boq_item_key text;

create unique index if not exists works_boq_item_once
  on public.works (boq_import_id, boq_item_key)
  where boq_import_id is not null and boq_item_key is not null;

alter table public.boq_imports enable row level security;
grant select on public.boq_imports to authenticated;
drop policy if exists "members read BOQ imports" on public.boq_imports;
create policy "members read BOQ imports" on public.boq_imports
  for select to authenticated using (public.is_member(auth.uid()));

-- Confirmation runs in one transaction: either the import and all work/stages
-- are created, or none are. Replaying the same file hash safely returns duplicate.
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
  v_category_name text;
  v_category_id uuid;
  v_contractor_id uuid;
  v_work_id uuid;
  v_description text;
  v_quantity numeric(14,3);
  v_unit text;
  v_amount numeric(14,2);
  v_item_key text;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]) then
    raise exception 'Only Admins and Project Managers can import a BOQ';
  end if;
  if not exists (select 1 from public.projects where id = _project_id) then
    raise exception 'Project not found';
  end if;
  if _file_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid file fingerprint'; end if;
  if jsonb_typeof(_items) is distinct from 'array' then
    raise exception 'BOQ items must be provided as a list';
  end if;
  if jsonb_array_length(_items) = 0 then raise exception 'Add at least one BOQ item before confirming'; end if;

  insert into public.boq_imports (project_id, file_hash, file_name, imported_by)
  values (_project_id, _file_hash, coalesce(nullif(trim(_file_name), ''), 'BOQ file'), auth.uid())
  on conflict (project_id, file_hash) do nothing
  returning id into v_import_id;

  if v_import_id is null then
    select id into v_import_id from public.boq_imports
    where project_id = _project_id and file_hash = _file_hash;
    select count(*) into v_count from public.works where boq_import_id = v_import_id;
    return jsonb_build_object('status', 'duplicate', 'import_id', v_import_id, 'work_count', v_count);
  end if;

  for v_item in select value from jsonb_array_elements(_items)
  loop
    v_description := nullif(trim(v_item->>'description'), '');
    v_category_name := nullif(trim(v_item->>'category_name'), '');
    v_contractor_id := nullif(v_item->>'contractor_id', '')::uuid;
    v_quantity := nullif(v_item->>'quantity', '')::numeric;
    v_unit := nullif(trim(v_item->>'unit'), '');
    v_amount := nullif(v_item->>'amount', '')::numeric;
    v_item_key := nullif(trim(v_item->>'item_key'), '');

    if v_description is null then raise exception 'Every BOQ item needs a description'; end if;
    if v_category_name is null then raise exception 'Every BOQ item needs a category'; end if;
    if v_contractor_id is null or not exists (select 1 from public.contractors where id = v_contractor_id and active) then
      raise exception 'Select an active contractor for every BOQ item';
    end if;
    if v_quantity is null or v_quantity <= 0 then raise exception 'Every BOQ item needs a quantity greater than zero'; end if;
    if v_amount is null or v_amount <= 0 then raise exception 'Every BOQ item needs an amount greater than zero'; end if;
    if v_item_key is null then raise exception 'BOQ item key is missing'; end if;

    select id into v_category_id from public.work_categories
      where lower(name) = lower(v_category_name) order by created_at limit 1;
    if v_category_id is null then
      insert into public.work_categories (name) values (v_category_name) on conflict (name) do nothing;
      select id into v_category_id from public.work_categories where name = v_category_name;
    end if;

    insert into public.works (project_id, category_id, contractor_id, title, contract_amount, quantity, unit, boq_import_id, boq_item_key, notes)
    values (_project_id, v_category_id, v_contractor_id, v_description, v_amount, v_quantity, v_unit, v_import_id, v_item_key,
      'Imported from BOQ: ' || coalesce(nullif(trim(_file_name), ''), 'BOQ file'))
    returning id into v_work_id;

    -- Keep the current stage/checklist payment workflow intact, starting with
    -- one full-value BOQ stage that a manager can split into milestones later.
    insert into public.stages (work_id, seq, name, amount_type, amount_value)
    values (v_work_id, 1, 'BOQ line amount', 'fixed', v_amount);

    insert into public.checklist_items (stage_id, seq, label, mandatory)
    select s.id, checklist.seq, checklist.label, true
    from public.stages s
    cross join (values
      (1, 'Material delivered'),
      (2, 'Work completed'),
      (3, 'Measurement verified'),
      (4, 'Supervisor approved')
    ) as checklist(seq, label)
    where s.work_id = v_work_id and s.seq = 1;

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('status', 'created', 'import_id', v_import_id, 'work_count', v_count);
end;
$$;

revoke execute on function public.confirm_boq_import(uuid, text, text, jsonb) from public, anon;
grant execute on function public.confirm_boq_import(uuid, text, text, jsonb) to authenticated;
