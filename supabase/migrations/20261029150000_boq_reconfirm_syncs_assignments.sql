-- Reconfirming an already imported file must sync edits to its assignments.
-- sync_boq_work upserts by project and stable BOQ item key, preserving the
-- existing work, payment stages, progress, and payment history.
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
  v_description text;
  v_parent_description text;
  v_parent_key text;
  v_quantity numeric(14,3);
  v_unit text;
  v_amount numeric(14,2);
  v_item_key text;
  v_count integer := 0;
  v_sub_items jsonb;
  v_draft_items jsonb;
  v_total_expected integer;
  v_submitted_count integer;
  v_file_name text := coalesce(nullif(trim(_file_name), ''), 'BOQ file');
begin
  if auth.uid() is null or not public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]) then
    raise exception 'Only Admins and Project Managers can import a BOQ';
  end if;
  if not exists (select 1 from public.projects where id = _project_id) then
    raise exception 'Project not found';
  end if;
  if _file_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid file fingerprint';
  end if;
  if jsonb_typeof(_items) is distinct from 'array' then
    raise exception 'BOQ items must be provided as a list';
  end if;
  if jsonb_array_length(_items) = 0 then
    raise exception 'Add at least one BOQ item before confirming';
  end if;

  -- Serialize confirmations for this project so revisions cannot archive or
  -- overwrite one another midway through a sync.
  perform 1 from public.projects where id = _project_id for update;

  -- The draft is saved by the client before this RPC. Compare it with the
  -- ready subset being submitted so a partial confirmation leaves other
  -- existing work active until all BOQ lines have been reviewed.
  select items into v_draft_items
  from public.boq_import_drafts where project_id = _project_id;

  select coalesce(sum(
    case
      when jsonb_typeof(item->'subItems') = 'array' and jsonb_array_length(item->'subItems') > 0
        then jsonb_array_length(item->'subItems')
      else 1
    end
  ), 0)::integer
  into v_total_expected
  from jsonb_array_elements(coalesce(v_draft_items, '[]'::jsonb)) as draft(item);

  select coalesce(sum(
    case
      when jsonb_typeof(item->'sub_items') = 'array' and jsonb_array_length(item->'sub_items') > 0
        then jsonb_array_length(item->'sub_items')
      else 1
    end
  ), 0)::integer
  into v_submitted_count
  from jsonb_array_elements(_items) as submitted(item);

  if v_total_expected = 0 then v_total_expected := v_submitted_count; end if;

  insert into public.boq_imports (project_id, file_hash, file_name, imported_by)
  values (_project_id, _file_hash, v_file_name, auth.uid())
  on conflict (project_id, file_hash) do update set file_name = excluded.file_name
  returning id into v_import_id;

  -- Only archive omitted rows after the complete draft has been submitted.
  -- Partial confirmations must not hide previously confirmed work.
  if v_submitted_count >= v_total_expected then
    update public.works set boq_active = false
    where project_id = _project_id and boq_import_id is not null;
  end if;

  for v_item in select value from jsonb_array_elements(_items)
  loop
    v_parent_description := nullif(trim(v_item->>'description'), '');
    v_parent_key := nullif(trim(v_item->>'item_key'), '');
    v_category_name := nullif(trim(v_item->>'category_name'), '');
    v_sub_items := case
      when jsonb_typeof(v_item->'sub_items') = 'array' then v_item->'sub_items'
      else '[]'::jsonb
    end;

    if v_parent_description is null or v_parent_key is null or v_category_name is null then
      raise exception 'Every BOQ item needs a description, category, and item key';
    end if;

    select id into v_category_id
    from public.work_categories
    where lower(name) = lower(v_category_name)
    order by created_at
    limit 1;
    if v_category_id is null then
      insert into public.work_categories (name) values (v_category_name)
      on conflict (name) do nothing;
      select id into v_category_id
      from public.work_categories
      where lower(name) = lower(v_category_name)
      order by created_at
      limit 1;
    end if;

    if jsonb_array_length(v_sub_items) = 0 then
      v_description := v_parent_description;
      v_item_key := v_parent_key;
      v_contractor_id := nullif(v_item->>'contractor_id', '')::uuid;
      v_quantity := nullif(v_item->>'quantity', '')::numeric;
      v_unit := nullif(trim(v_item->>'unit'), '');
      v_amount := coalesce(nullif(v_item->>'amount', '')::numeric, 0);

      if v_contractor_id is null or not exists (
        select 1 from public.contractors where id = v_contractor_id and active
      ) then
        raise exception 'Select an active contractor for every payable BOQ line';
      end if;
      if (v_quantity is not null and v_quantity <= 0) or v_amount < 0 or (v_amount > 0 and v_unit is null) then
        raise exception 'BOQ quantity, unit, or amount is invalid';
      end if;

      perform public.sync_boq_work(
        _project_id, v_category_id, v_contractor_id, v_description, v_quantity, v_unit,
        v_amount, v_import_id, v_item_key, v_parent_key, v_parent_description,
        v_quantity, v_unit, v_file_name
      );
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

        if v_description is null or v_item_key is null then
          raise exception 'Every BOQ sub-item needs a description and item key';
        end if;
        if v_contractor_id is null or not exists (
          select 1 from public.contractors where id = v_contractor_id and active
        ) then
          raise exception 'Select an active contractor for every BOQ sub-item';
        end if;
        if v_quantity is null or v_quantity <= 0 or v_amount is null or v_amount <= 0 or v_unit is null then
          raise exception 'Every BOQ sub-item needs a positive quantity, unit, and amount';
        end if;

        perform public.sync_boq_work(
          _project_id, v_category_id, v_contractor_id, v_description, v_quantity, v_unit,
          v_amount, v_import_id, v_item_key, v_parent_key, v_parent_description,
          nullif(v_item->>'quantity', '')::numeric, nullif(trim(v_item->>'unit'), ''), v_file_name
        );
        v_count := v_count + 1;
      end loop;
    end if;
  end loop;

  return jsonb_build_object('status', 'synced', 'import_id', v_import_id, 'work_count', v_count);
end;
$$;

grant execute on function public.confirm_boq_import(uuid, text, text, jsonb) to authenticated;
