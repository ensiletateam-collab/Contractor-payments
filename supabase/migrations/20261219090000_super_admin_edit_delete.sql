-- Super Admins can correct or delete works, payments and site progress updates.

-- As before, except that a Super Admin edit may change the contract amount of a
-- work whose percentage stages are already approved or paid.
create or replace function public.works_after_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.contract_amount is distinct from old.contract_amount then
    if coalesce(current_setting('app.workflow', true), '') <> 'on'
      and exists (select 1 from public.stages where work_id = new.id and status in ('approved', 'paid') and amount_type = 'percent') then
      raise exception 'Cannot change contract amount: percentage stages already approved/paid';
    end if;
    update public.stages set amount_value = amount_value where work_id = new.id;
  end if;
  return new;
end $$;

-- refresh_work_statuses only closes stages. After a correction, first reopen
-- paid stages that payments and verified work no longer cover.
create or replace function public.resettle_work(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record; s record; v_running numeric := 0; v_count integer := 0; v_back public.stage_status;
begin
  select * into t from public.work_payment_totals where work_id = _work_id;
  for s in select * from public.stages where work_id = _work_id order by seq loop
    v_running := v_running + s.amount;
    v_count := v_count + 1;
    if s.status = 'paid' and v_running > v_count * 0.01
      + (case when s.is_advance then t.paid_amount else least(t.earned_amount, t.paid_amount) end) then
      select from_status into v_back from public.stage_events
      where stage_id = s.id and action = 'paid' order by created_at desc limit 1;
      if v_back is null or v_back = 'paid' then v_back := 'pending'; end if;
      perform set_config('app.workflow', 'on', true);
      update public.stages set status = v_back where id = s.id;
      insert into public.stage_events(stage_id, action, from_status, to_status, note, actor)
      values (s.id, 'status_reset', 'paid', v_back, 'Reopened after a correction', auth.uid());
      perform set_config('app.workflow', 'off', true);
    end if;
  end loop;
  perform public.refresh_work_statuses(_work_id);
end $$;
revoke execute on function public.resettle_work(uuid) from public, anon, authenticated;

create or replace function public.require_super_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin(auth.uid()) then raise exception 'Only a Super Admin can do this'; end if;
end $$;
revoke execute on function public.require_super_admin() from public, anon, authenticated;

create or replace function public.admin_update_work(
  _work_id uuid, _title text, _category_id uuid, _contractor_id uuid,
  _quantity numeric, _unit text, _contract_amount numeric
)
returns void language plpgsql security definer set search_path = public as $$
declare w record; t record; v_amount numeric := round(_contract_amount, 2); v_done numeric;
begin
  perform public.require_super_admin();
  select * into w from public.works where id = _work_id for update;
  if not found then raise exception 'Work not found'; end if;
  select * into t from public.work_payment_totals where work_id = _work_id;
  v_done := greatest(t.reported_quantity, t.verified_quantity);
  if nullif(trim(_title), '') is null or nullif(trim(_unit), '') is null then raise exception 'Work name and unit are required'; end if;
  if coalesce(_quantity, 0) <= 0 or coalesce(v_amount, 0) <= 0 then raise exception 'Quantity and amount must be greater than zero'; end if;
  if v_amount < t.paid_amount then raise exception '% is already paid. The amount cannot be lower', t.paid_amount; end if;
  if _quantity < v_done then
    raise exception '% % is already reported as completed. Correct the progress update first', trim_scale(v_done), w.unit;
  end if;
  if _contractor_id is distinct from w.contractor_id and t.paid_amount > 0 then
    raise exception 'Payments are already recorded for this contractor. Delete them before changing the contractor';
  end if;

  perform set_config('app.workflow', 'on', true);
  update public.works set title = trim(_title), category_id = _category_id, contractor_id = _contractor_id,
    quantity = _quantity, unit = trim(_unit), contract_amount = v_amount, po_rate = round(v_amount / _quantity, 2)
  where id = _work_id;
  perform set_config('app.workflow', 'off', true);
  if _quantity is distinct from w.quantity then
    update public.work_progress_logs
    set progress_percent = least(100, round(completed_quantity / _quantity * 100, 2))
    where work_id = _work_id and completed_quantity is not null;
  end if;
  perform public.resettle_work(_work_id);
end $$;

create or replace function public.force_delete_work(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.require_super_admin();
  delete from public.payments where work_id = _work_id;
  delete from public.works where id = _work_id;
  if not found then raise exception 'Work not found'; end if;
end $$;

create or replace function public.admin_update_payment(
  _payment_id uuid, _amount numeric, _paid_on date, _mode text,
  _reference text, _notes text, _payment_type text
)
returns void language plpgsql security definer set search_path = public as $$
declare p record; t record; v_contract numeric; v_amount numeric := round(_amount, 2); v_paid numeric;
begin
  perform public.require_super_admin();
  -- Lock the work first, as record_work_payment does.
  select w.contract_amount into v_contract from public.works w
  where w.id = (select work_id from public.payments where id = _payment_id) for update;
  select * into p from public.payments where id = _payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  select * into t from public.work_payment_totals where work_id = p.work_id;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter an amount greater than zero'; end if;
  if _payment_type is null or _payment_type not in ('progress', 'advance') then raise exception 'Choose a work payment or an advance'; end if;
  v_paid := t.paid_amount - p.amount + v_amount;
  -- Corrections that lower a payment are always allowed.
  if v_amount > p.amount and v_paid > v_contract then
    raise exception 'Total paid would be more than the contract amount of %', v_contract;
  end if;
  if _payment_type = 'progress' and (v_amount > p.amount or p.payment_type <> 'progress') and v_paid > t.earned_amount then
    raise exception 'This is more than the verified work. Choose Advance instead';
  end if;
  update public.payments set amount = v_amount, paid_on = coalesce(_paid_on, paid_on), mode = coalesce(nullif(_mode, ''), mode),
    reference = nullif(trim(_reference), ''), notes = nullif(trim(_notes), ''), payment_type = _payment_type
  where id = _payment_id;
  perform public.resettle_work(p.work_id);
end $$;

create or replace function public.admin_delete_payment(_payment_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_work uuid;
begin
  perform public.require_super_admin();
  delete from public.payments where id = _payment_id returning work_id into v_work;
  if v_work is null then raise exception 'Payment not found'; end if;
  perform public.resettle_work(v_work);
end $$;

create or replace function public.admin_update_progress(_log_id uuid, _quantity numeric, _date date, _notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v_work uuid; v_total numeric;
begin
  perform public.require_super_admin();
  select l.work_id, w.quantity into v_work, v_total
  from public.work_progress_logs l join public.works w on w.id = l.work_id where l.id = _log_id;
  if not found then raise exception 'Progress update not found'; end if;
  if _quantity is null or _quantity < 0 then raise exception 'Enter the completed quantity'; end if;
  if _quantity > v_total then raise exception 'Completed quantity cannot be more than the total of %', trim_scale(v_total); end if;
  if nullif(trim(_notes), '') is null then raise exception 'Remarks are required'; end if;
  update public.work_progress_logs set completed_quantity = _quantity, notes = trim(_notes),
    progress_date = coalesce(_date, progress_date),
    progress_percent = case when v_total > 0 then round(_quantity / v_total * 100, 2) else progress_percent end
  where id = _log_id;
  perform public.resettle_work(v_work);
end $$;

create or replace function public.admin_delete_progress(_log_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l record; w record;
begin
  perform public.require_super_admin();
  delete from public.work_progress_logs where id = _log_id returning * into l;
  if not found then raise exception 'Progress update not found'; end if;
  select wk.title, wk.unit, p.name as project_name into w
  from public.works wk join public.projects p on p.id = wk.project_id where wk.id = l.work_id;
  -- The activity trigger skips deleted progress, so record it here.
  perform public.add_activity(auth.uid(), 'progress', 'deleted',
    'Deleted update of ' || coalesce(trim_scale(l.completed_quantity) || ' ' || coalesce(w.unit, ''), l.progress_percent || '%') || ' completed for ' || w.title,
    w.project_name, l.work_id);
  perform public.resettle_work(l.work_id);
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'admin_update_work(uuid, text, uuid, uuid, numeric, text, numeric)', 'force_delete_work(uuid)',
    'admin_update_payment(uuid, numeric, date, text, text, text, text)', 'admin_delete_payment(uuid)',
    'admin_update_progress(uuid, numeric, date, text)', 'admin_delete_progress(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
