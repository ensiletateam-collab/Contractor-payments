-- Checklist rows can be deleted as part of a project/work/stage cascade.
-- In that case the stage may already be gone, so status recomputation would
-- try to add a stage event referencing a nonexistent stage.
create or replace function public.checklist_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_stage_id uuid;
begin
  if coalesce(current_setting('app.workflow', true), '') <> 'on' then
    v_stage_id := coalesce(new.stage_id, old.stage_id);
    if exists (select 1 from public.stages where id = v_stage_id) then
      perform public.recompute_stage(v_stage_id);
    end if;
  end if;
  return null;
end $$;
