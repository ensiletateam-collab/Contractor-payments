-- Site supervisors report completed work on their assigned projects. Only Head
-- of Operations (and Super Admins) can verify it.

create or replace function public.set_item_completed(_item_id uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare i record;
begin
  select c.stage_id, c.label, c.verified, s.status, s.work_id into i
  from public.checklist_items c join public.stages s on s.id = c.stage_id where c.id = _item_id;
  if not found then raise exception 'Item not found'; end if;
  -- Head of Operations, or a supervisor assigned to the project.
  if not public.can_record_progress(i.work_id) then raise exception 'You are not assigned to this project'; end if;
  if i.status in ('approved', 'paid') then raise exception 'Stage already approved'; end if;
  if not public.stage_is_open(i.stage_id) then raise exception 'Stage is locked until the previous stage is verified'; end if;
  if i.verified and not _value and not public.can_manage_projects(auth.uid()) then
    raise exception 'Verified work can only be reopened by Head of Operations';
  end if;
  perform set_config('app.workflow', 'on', true);
  update public.checklist_items set completed = _value,
    completed_by = case when _value then auth.uid() end, completed_at = case when _value then now() end,
    verified = case when _value then verified else false end,
    verified_by = case when _value then verified_by end, verified_at = case when _value then verified_at end
  where id = _item_id;
  insert into public.stage_events (stage_id, action, note, actor)
    values (i.stage_id, case when _value then 'item_completed' else 'item_uncompleted' end, i.label, auth.uid());
  perform set_config('app.workflow', 'off', true);
  perform public.recompute_stage(i.stage_id);
end $$;

create or replace function public.set_item_verified(_item_id uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare i record;
begin
  if not public.can_manage_projects(auth.uid()) then raise exception 'Only Head of Operations can verify work'; end if;
  select c.stage_id, c.label, c.completed, s.status into i
  from public.checklist_items c join public.stages s on s.id = c.stage_id where c.id = _item_id;
  if not found then raise exception 'Item not found'; end if;
  if i.status in ('approved', 'paid') then raise exception 'Stage already approved'; end if;
  if not public.stage_is_open(i.stage_id) then raise exception 'Stage is locked until the previous stage is verified'; end if;
  if _value and not i.completed then raise exception 'Item must be completed before verification'; end if;
  perform set_config('app.workflow', 'on', true);
  update public.checklist_items set verified = _value,
    verified_by = case when _value then auth.uid() end, verified_at = case when _value then now() end
  where id = _item_id;
  insert into public.stage_events (stage_id, action, note, actor)
    values (i.stage_id, case when _value then 'item_verified' else 'item_unverified' end, i.label, auth.uid());
  perform set_config('app.workflow', 'off', true);
  perform public.recompute_stage(i.stage_id);
end $$;

-- Accountants could verify quantities before.
create or replace function public.verify_work_progress(_log_id uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_work_id uuid;
begin
  if not public.can_manage_projects(auth.uid()) then raise exception 'Only Head of Operations can verify work'; end if;
  update public.work_progress_logs set verified = _value,
    verified_by = case when _value then auth.uid() end, verified_at = case when _value then now() end
  where id = _log_id returning work_id into v_work_id;
  if v_work_id is null then raise exception 'Progress update not found'; end if;
  perform public.refresh_work_statuses(v_work_id);
end $$;
revoke execute on function public.verify_work_progress(uuid, boolean) from public, anon;

-- A new progress entry must not arrive already verified.
drop policy if exists "assigned site records progress" on public.work_progress_logs;
create policy "assigned site records progress" on public.work_progress_logs
  for insert to authenticated
  with check (created_by = auth.uid() and not verified and verified_by is null and verified_at is null
    and public.can_record_progress(work_id));

notify pgrst, 'reload schema';
