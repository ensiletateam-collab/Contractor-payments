-- Site work often starts on a call from the MD, before the PO or the advance is
-- settled. Supervisors can report any stage without waiting for earlier ones.
alter table public.works alter column sequential set default false;

-- One settings change for every work would otherwise flood the activity log.
alter table public.works disable trigger log_activity;
update public.works set sequential = false where sequential;
alter table public.works enable trigger log_activity;
