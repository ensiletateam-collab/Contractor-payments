-- BOQ work gets its contract value from the imported line, while managers
-- define the payment milestones separately on the work detail page. This
-- avoids creating a full-value default stage that blocks a split schedule.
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
begin
  select id, contract_amount, quantity, unit, boq_parent_quantity, boq_parent_unit
    into v_work_id, v_old_amount, v_target_quantity, v_target_unit, v_target_parent_quantity, v_target_parent_unit
  from public.works
  where project_id = _project_id and boq_item_key = _item_key
  order by created_at
  limit 1
  for update;

  v_target_amount := _amount;
  if v_work_id is not null then
    -- An unpriced revision must not erase a price already confirmed earlier.
    if v_target_amount = 0 and v_old_amount > 0 then v_target_amount := v_old_amount; end if;
    v_target_quantity := coalesce(_quantity, v_target_quantity);
    v_target_unit := coalesce(_unit, v_target_unit);
    v_target_parent_quantity := coalesce(_parent_quantity, v_target_parent_quantity);
    v_target_parent_unit := coalesce(_parent_unit, v_target_parent_unit);

    if (v_old_amount is distinct from v_target_amount or exists (
      select 1 from public.works where id = v_work_id and contractor_id is distinct from _contractor_id
    )) and exists (select 1 from public.payments where work_id = v_work_id) then
      raise exception 'Cannot change amount or contractor for BOQ item % because it has payment history', _title;
    end if;

    select id, status into v_stage_id, v_stage_status
    from public.stages where work_id = v_work_id order by seq limit 1 for update;
    if v_stage_id is not null and v_old_amount is distinct from v_target_amount and v_stage_status <> 'pending' then
      raise exception 'Cannot change amount for BOQ item % after progress has advanced; its history is preserved', _title;
    end if;

    update public.works set
      category_id = _category_id,
      contractor_id = _contractor_id,
      title = _title,
      contract_amount = v_target_amount,
      quantity = v_target_quantity,
      unit = v_target_unit,
      boq_import_id = _import_id,
      boq_item_key = _item_key,
      boq_parent_item_key = _parent_key,
      boq_parent_title = _parent_title,
      boq_parent_quantity = v_target_parent_quantity,
      boq_parent_unit = v_target_parent_unit,
      boq_active = true,
      notes = 'Imported from BOQ: ' || _file_name
    where id = v_work_id;

    if v_stage_id is not null and v_old_amount is distinct from v_target_amount then
      update public.stages set amount_value = v_target_amount where id = v_stage_id and amount_type = 'fixed';
    end if;
  else
    insert into public.works (
      project_id, category_id, contractor_id, title, contract_amount, quantity, unit,
      boq_import_id, boq_item_key, boq_parent_item_key, boq_parent_title,
      boq_parent_quantity, boq_parent_unit, boq_active, notes
    ) values (
      _project_id, _category_id, _contractor_id, _title, _amount, _quantity, _unit,
      _import_id, _item_key, _parent_key, _parent_title,
      _parent_quantity, _parent_unit, true, 'Imported from BOQ: ' || _file_name
    );
  end if;
end;
$$;

revoke execute on function public.sync_boq_work(uuid, uuid, uuid, text, numeric, text, numeric, uuid, text, text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.confirm_boq_import(uuid, text, text, jsonb) to authenticated;
