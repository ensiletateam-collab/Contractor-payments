-- Email, GSTIN, and bank name are optional; all other contractor details
-- and the PAN checked response remain mandatory for new edits and inserts.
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
