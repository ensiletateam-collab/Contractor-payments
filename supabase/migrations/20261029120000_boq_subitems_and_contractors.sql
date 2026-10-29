-- BOQ breakups create one payable Work Item per sub-item. Direct payment lines
-- continue to create one payable Work Item for the main line.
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
  v_quantity numeric(14,3);
  v_unit text;
  v_amount numeric(14,2);
  v_item_key text;
  v_count integer := 0;
  v_sub_items jsonb;
  v_file_name text := coalesce(nullif(trim(_file_name), ''), 'BOQ file');
begin
  if auth.uid() is null or not public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]) then
    raise exception 'Only Admins and Project Managers can import a BOQ';
  end if;
  if not exists (select 1 from public.projects where id = _project_id) then raise exception 'Project not found'; end if;
  if _file_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid file fingerprint'; end if;
  if jsonb_typeof(_items) is distinct from 'array' then raise exception 'BOQ items must be provided as a list'; end if;
  if jsonb_array_length(_items) = 0 then raise exception 'Add at least one BOQ item before confirming'; end if;

  insert into public.boq_imports (project_id, file_hash, file_name, imported_by)
  values (_project_id, _file_hash, v_file_name, auth.uid())
  on conflict (project_id, file_hash) do nothing
  returning id into v_import_id;

  if v_import_id is null then
    select id into v_import_id from public.boq_imports where project_id = _project_id and file_hash = _file_hash;
    select count(*) into v_count from public.works where boq_import_id = v_import_id;
    return jsonb_build_object('status', 'duplicate', 'import_id', v_import_id, 'work_count', v_count);
  end if;

  for v_item in select value from jsonb_array_elements(_items)
  loop
    v_description := nullif(trim(v_item->>'description'), '');
    v_parent_description := v_description;
    v_category_name := nullif(trim(v_item->>'category_name'), '');
    v_item_key := nullif(trim(v_item->>'item_key'), '');
    v_sub_items := case when jsonb_typeof(v_item->'sub_items') = 'array' then v_item->'sub_items' else '[]'::jsonb end;

    if v_description is null or v_category_name is null or v_item_key is null then
      raise exception 'Every BOQ item needs a description, category, and item key';
    end if;

    select id into v_category_id from public.work_categories where lower(name) = lower(v_category_name) order by created_at limit 1;
    if v_category_id is null then
      insert into public.work_categories (name) values (v_category_name) on conflict (name) do nothing;
      select id into v_category_id from public.work_categories where lower(name) = lower(v_category_name) order by created_at limit 1;
    end if;

    if jsonb_array_length(v_sub_items) = 0 then
      v_contractor_id := nullif(v_item->>'contractor_id', '')::uuid;
      v_quantity := nullif(v_item->>'quantity', '')::numeric;
      v_unit := nullif(trim(v_item->>'unit'), '');
      v_amount := nullif(v_item->>'amount', '')::numeric;
      if v_contractor_id is null or not exists (select 1 from public.contractors where id = v_contractor_id and active) then raise exception 'Select an active contractor for every payable BOQ line'; end if;
      if v_quantity is null or v_quantity <= 0 or v_amount is null or v_amount <= 0 or v_unit is null then raise exception 'Every payable BOQ line needs a positive quantity, unit, and amount'; end if;

      insert into public.works (project_id, category_id, contractor_id, title, contract_amount, quantity, unit, boq_import_id, boq_item_key, notes)
      values (_project_id, v_category_id, v_contractor_id, v_description, v_amount, v_quantity, v_unit, v_import_id, v_item_key, 'Imported from BOQ: ' || v_file_name)
      returning id into v_work_id;
      v_count := v_count + 1;
      insert into public.stages (work_id, seq, name, amount_type, amount_value)
      values (v_work_id, 1, 'BOQ line amount', 'fixed', v_amount) returning id into v_stage_id;
      insert into public.checklist_items (stage_id, seq, label, mandatory) values
        (v_stage_id, 1, 'Material delivered', true), (v_stage_id, 2, 'Work completed', true),
        (v_stage_id, 3, 'Measurement verified', true), (v_stage_id, 4, 'Supervisor approved', true);
    else
      for v_sub_item in select value from jsonb_array_elements(v_sub_items)
      loop
        v_contractor_id := nullif(v_sub_item->>'contractor_id', '')::uuid;
        v_quantity := nullif(v_sub_item->>'quantity', '')::numeric;
        v_unit := nullif(trim(v_sub_item->>'unit'), '');
        v_amount := nullif(v_sub_item->>'amount', '')::numeric;
        v_description := nullif(trim(v_sub_item->>'description'), '');
        v_item_key := nullif(trim(v_sub_item->>'item_key'), '');
        if v_description is null or v_item_key is null then raise exception 'Every BOQ sub-item needs a description and item key'; end if;
        if v_contractor_id is null or not exists (select 1 from public.contractors where id = v_contractor_id and active) then raise exception 'Select an active contractor for every BOQ sub-item'; end if;
        if v_quantity is null or v_quantity <= 0 or v_amount is null or v_amount <= 0 or v_unit is null then raise exception 'Every BOQ sub-item needs a positive quantity, unit, and amount'; end if;

        insert into public.works (project_id, category_id, contractor_id, title, contract_amount, quantity, unit, boq_import_id, boq_item_key, notes)
        values (_project_id, v_category_id, v_contractor_id, v_description, v_amount, v_quantity, v_unit, v_import_id, v_item_key, 'BOQ parent: ' || v_parent_description || ' · ' || v_file_name)
        returning id into v_work_id;
        v_count := v_count + 1;
        insert into public.stages (work_id, seq, name, amount_type, amount_value)
        values (v_work_id, 1, 'BOQ line amount', 'fixed', v_amount) returning id into v_stage_id;
        insert into public.checklist_items (stage_id, seq, label, mandatory) values
          (v_stage_id, 1, 'Material delivered', true), (v_stage_id, 2, 'Work completed', true),
          (v_stage_id, 3, 'Measurement verified', true), (v_stage_id, 4, 'Supervisor approved', true);
      end loop;
    end if;
  end loop;

  return jsonb_build_object('status', 'created', 'import_id', v_import_id, 'work_count', v_count);
end;
$$;

grant execute on function public.confirm_boq_import(uuid, text, text, jsonb) to authenticated;
