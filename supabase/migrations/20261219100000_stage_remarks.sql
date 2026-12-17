-- Remarks under each stage, kept with the other stage events. Every department
-- can write them. Safe to run again.

create or replace function public.add_stage_remark(_stage_id uuid, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare s record; v_note text := trim(_note);
begin
  select st.name, w.id as work_id, w.title, p.name as project_name into s
  from public.stages st join public.works w on w.id = st.work_id join public.projects p on p.id = w.project_id
  where st.id = _stage_id;
  if not found then raise exception 'Stage not found'; end if;
  -- Same people who can open the work: supervisors only on assigned projects.
  if not (public.can_record_progress(s.work_id)
    or (public.is_member(auth.uid()) and not public.is_site_supervisor(auth.uid()))) then raise exception 'You are not assigned to this project'; end if;
  if coalesce(v_note, '') = '' then raise exception 'Enter a remark'; end if;
  if length(v_note) > 1000 then raise exception 'Keep the remark under 1000 characters'; end if;
  insert into public.stage_events(stage_id, action, note, actor) values (_stage_id, 'remark', v_note, auth.uid());
  perform public.add_activity(auth.uid(), 'stage', 'remark',
    'Remark on ' || s.name || ' of ' || s.title || ': ' || v_note, s.project_name, s.work_id);
end $$;

-- People can remove their own remarks; Super Admins can remove any.
create or replace function public.delete_stage_remark(_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e record;
begin
  delete from public.stage_events
  where id = _event_id and action = 'remark' and (actor = auth.uid() or public.is_super_admin(auth.uid()))
  returning * into e;
  if not found then raise exception 'You can only delete your own remarks'; end if;
  perform public.add_activity(auth.uid(), 'stage', 'deleted', 'Deleted remark on ' || s.name || ' of ' || w.title || ': ' || e.note, p.name, w.id)
  from public.stages s join public.works w on w.id = s.work_id join public.projects p on p.id = w.project_id
  where s.id = e.stage_id;
end $$;

revoke execute on function public.add_stage_remark(uuid, text), public.delete_stage_remark(uuid) from public, anon;
grant execute on function public.add_stage_remark(uuid, text), public.delete_stage_remark(uuid) to authenticated;

-- Remarks write their own activity entry, including the text.
drop trigger if exists log_activity on public.stage_events;
create trigger log_activity after insert on public.stage_events
for each row when (new.action <> 'remark') execute function public.log_activity();

notify pgrst, 'reload schema';
