create table if not exists public.boq_import_drafts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects(id) on delete cascade,
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  file_name text not null,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  is_confirmed boolean not null default false,
  updated_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.boq_import_drafts enable row level security;
grant select, insert, update, delete on public.boq_import_drafts to authenticated;
grant all on public.boq_import_drafts to service_role;

drop policy if exists "members read BOQ drafts" on public.boq_import_drafts;
create policy "members read BOQ drafts" on public.boq_import_drafts
  for select to authenticated using (public.is_member(auth.uid()));

drop policy if exists "managers manage BOQ drafts" on public.boq_import_drafts;
create policy "managers manage BOQ drafts" on public.boq_import_drafts
  for all to authenticated
  using (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]))
  with check (public.has_any_role(auth.uid(), array['admin','project_manager']::app_role[]));
