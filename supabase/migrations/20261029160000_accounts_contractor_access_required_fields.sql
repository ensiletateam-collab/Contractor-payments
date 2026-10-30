-- Accounts staff can maintain contractor master data without project setup access.
drop policy if exists "managers insert contractors" on public.contractors;
drop policy if exists "managers update contractors" on public.contractors;

create policy "authorized staff insert contractors"
  on public.contractors for insert to authenticated
  with check (public.has_any_role(auth.uid(), array['admin','project_manager','accounts']::app_role[]));

create policy "authorized staff update contractors"
  on public.contractors for update to authenticated
  using (public.has_any_role(auth.uid(), array['admin','project_manager','accounts']::app_role[]))
  with check (public.has_any_role(auth.uid(), array['admin','project_manager','accounts']::app_role[]));

alter table public.contractors
  add column if not exists pan_verified boolean;

-- Keep existing contractor records intact; validate complete details on each
-- new insert or edit so legacy records can be completed as they are maintained.
create or replace function public.validate_contractor_details()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if nullif(trim(new.name), '') is null then raise exception 'Contractor name is required'; end if;
  if nullif(trim(new.phone), '') is null then raise exception 'Phone is required'; end if;
  if nullif(trim(new.trade), '') is null then raise exception 'Trade is required'; end if;
  if nullif(trim(new.pan), '') is null then raise exception 'PAN is required'; end if;
  if new.pan_verified is null then raise exception 'Select whether the PAN was checked'; end if;
  if nullif(trim(new.bank_account), '') is null then raise exception 'Bank account number is required'; end if;
  if nullif(trim(new.ifsc), '') is null then raise exception 'IFSC is required'; end if;
  if nullif(trim(new.address), '') is null then raise exception 'Address is required'; end if;
  return new;
end;
$$;

drop trigger if exists contractors_require_details on public.contractors;
create trigger contractors_require_details
  before insert or update on public.contractors
  for each row execute function public.validate_contractor_details();
