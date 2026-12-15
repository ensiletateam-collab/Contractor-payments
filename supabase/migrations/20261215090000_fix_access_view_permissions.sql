-- Access views intentionally expose only role-appropriate columns. They must
-- run with the view owner's table privileges because authenticated clients are
-- denied direct SELECT access to financial base tables such as public.works.
-- The views retain explicit auth.uid(), role, and assignment filters.

alter view public.projects_access_view set (security_invoker = false);
alter view public.contractors_access_view set (security_invoker = false);
alter view public.works_site_view set (security_invoker = false);
alter view public.works_financial_view set (security_invoker = false);
alter view public.work_stage_access_view set (security_invoker = false);
alter view public.work_progress_access_view set (security_invoker = false);
alter view public.payments_access_view set (security_invoker = false);
alter view public.boq_imports_access_view set (security_invoker = false);
alter view public.boq_import_drafts_access_view set (security_invoker = false);

grant select on public.projects_access_view,
  public.contractors_access_view,
  public.works_site_view,
  public.works_financial_view,
  public.work_stage_access_view,
  public.work_progress_access_view,
  public.payments_access_view,
  public.boq_imports_access_view,
  public.boq_import_drafts_access_view
to authenticated;
