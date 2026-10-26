
revoke execute on function public.has_role(uuid, app_role), public.has_any_role(uuid, app_role[]), public.is_member(uuid), public.stage_is_open(uuid), public.stage_conditions_met(uuid) from public, anon;
revoke execute on function public.handle_new_user(), public.stages_before_write(), public.stages_total_check(), public.works_after_update(), public.checklist_before_write(), public.checklist_after_change() from public, anon, authenticated;
grant execute on function public.has_role(uuid, app_role), public.has_any_role(uuid, app_role[]), public.is_member(uuid), public.stage_is_open(uuid), public.stage_conditions_met(uuid) to authenticated;
