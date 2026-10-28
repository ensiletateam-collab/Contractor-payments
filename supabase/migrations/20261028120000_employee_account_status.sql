alter table public.profiles
  add column if not exists active boolean not null default true;

create or replace function public.protect_profile_active_status()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.active is distinct from old.active and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the server can change employee account status';
  end if;
  return new;
end $$;

drop trigger if exists protect_profile_active_status on public.profiles;
create trigger protect_profile_active_status
before update of active on public.profiles
for each row execute function public.protect_profile_active_status();

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id and r.role = _role
  )
$$;

create or replace function public.has_any_role(_user_id uuid, _roles app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id and r.role = any(_roles)
  )
$$;

create or replace function public.is_member(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id and p.active
    where r.user_id = _user_id
  )
$$;

drop policy if exists "read roles" on public.user_roles;
create policy "read roles" on public.user_roles
  for select to authenticated using (public.is_member(auth.uid()));
