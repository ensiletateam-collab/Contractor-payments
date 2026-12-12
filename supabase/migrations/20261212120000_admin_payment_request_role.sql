-- Admin is the limited payment request role. The former elevated admin behavior now
-- belongs to super_admin, so existing policies and workflow RPCs use the new boundary.
create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = _user_id
      and role = case when _role = 'admin' then 'super_admin'::app_role else _role end
  )
$$;

create or replace function public.has_any_role(_user_id uuid, _roles app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(_user_id, 'super_admin'::app_role)
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = _user_id
        and ur.role = any(array_remove(_roles, 'admin'::app_role))
    )
$$;

-- A request admin can submit a new work/payment request and its initial stages only.
drop policy if exists "admin submit payment requests" on public.works;
create policy "admin submit payment requests" on public.works
  for insert to authenticated
  with check (exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = 'admin'::app_role
  ));

drop policy if exists "admin add request stages" on public.stages;
create policy "admin add request stages" on public.stages
  for insert to authenticated
  with check (exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = 'admin'::app_role
  ));
