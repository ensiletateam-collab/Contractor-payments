-- Create contractor work from an uploaded purchase order (PO): the contract
-- amount, payment stages and the work to finish in each stage come from the PO.

alter table public.works add column if not exists po_details jsonb;
alter table public.stages add column if not exists is_advance boolean not null default false;

-- Percentage stages are rounded to a paisa each, so stages of exactly 100% can
-- add up to slightly more than the contract.
create or replace function public.stages_total_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_total numeric; v_contract numeric; v_rounding numeric; v_work uuid;
begin
  v_work := coalesce(new.work_id, old.work_id);
  select contract_amount into v_contract from public.works where id = v_work;
  select coalesce(sum(amount), 0), 0.01 * count(*) filter (where amount_type = 'percent')
    into v_total, v_rounding from public.stages where work_id = v_work;
  if v_total > v_contract + v_rounding then
    raise exception 'Total of stage amounts (%) exceeds contract amount (%)', v_total, v_contract;
  end if;
  return null;
end $$;

-- As before, except that an advance stage closes as soon as it is paid.
create or replace function public.refresh_work_statuses(_work_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  w record; t record; s record;
  v_covered numeric; v_running numeric := 0; v_count integer := 0; v_workflow text;
begin
  select * into w from public.works where id = _work_id;
  if not found then return; end if;
  select * into t from public.work_payment_totals where work_id = _work_id;

  update public.works set
    work_progress_status = case
      when not exists (select 1 from public.work_progress_logs where work_id = _work_id) then 'not_started'
      when w.quantity > 0 and t.reported_quantity >= w.quantity then 'completed'
      when t.reported_quantity > 0 then 'partially_completed'
      else 'in_progress'
    end,
    payment_status = case
      when w.contract_amount > 0 and t.paid_amount >= w.contract_amount then 'fully_paid'
      when t.paid_amount > 0 then 'partially_paid'
      when t.earned_amount > 0 then 'ready_to_pay'
      else 'pending_verification'
    end
  where id = _work_id;

  -- Close stages in order once verified work and payments both cover them. An
  -- advance is due before any work, so payments alone cover it.
  if t.paid_amount <= 0 then return; end if;
  v_workflow := coalesce(current_setting('app.workflow', true), '');
  for s in select * from public.stages where work_id = _work_id order by seq loop
    v_running := v_running + s.amount;
    v_count := v_count + 1;
    v_covered := case when s.is_advance then t.paid_amount else least(t.earned_amount, t.paid_amount) end;
    -- One paisa per stage absorbs rounding of percentage stages.
    exit when s.status = 'rejected' or v_running > v_covered + v_count * 0.01;
    if s.status <> 'paid' and s.amount > 0 then
      perform set_config('app.workflow', 'on', true);
      update public.stages set status = 'paid' where id = s.id;
      insert into public.stage_events(stage_id, action, from_status, to_status, note, actor)
      values (s.id, 'paid', s.status, 'paid', 'Covered by recorded payments', auth.uid());
      perform set_config('app.workflow', v_workflow, true);
    end if;
  end loop;
end $$;

-- As before, with the PO details added.
create or replace view public.works_financial_view with (security_invoker = false) as
select w.id, w.project_id, w.category_id, w.contractor_id, w.title, w.contract_amount, w.po_rate,
  w.po_document_path, w.quantity, w.unit, w.sequential, w.notes, w.created_at, w.boq_import_id,
  w.boq_item_key, w.boq_parent_item_key, w.boq_parent_title, w.boq_parent_quantity, w.boq_parent_unit,
  w.boq_active, w.work_progress_status, w.payment_status, p.name as project_name,
  c.name as contractor_name, wc.name as category_name,
  coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'seq',s.seq,'name',s.name,'amount',s.amount,'status',s.status) order by s.seq)
    from public.stages s where s.work_id = w.id), '[]'::jsonb) as stages,
  t.reported_quantity, t.verified_quantity, t.earned_amount, t.paid_amount, t.advance_amount, t.last_paid_on,
  w.po_details
from public.works w
join public.projects p on p.id = w.project_id
join public.contractors c on c.id = w.contractor_id
join public.work_payment_totals t on t.work_id = w.id
left join public.work_categories wc on wc.id = w.category_id
where public.can_see_financials(auth.uid());

create or replace function public.create_work_from_po(
  _project_id uuid, _category_id uuid, _contractor_id uuid, _title text,
  _contract_amount numeric, _quantity numeric, _unit text,
  _po_document_path text, _po_details jsonb, _stages jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_work_id uuid; v_stage_id uuid; s record;
begin
  if not public.can_manage_works(auth.uid()) then raise exception 'Not allowed to create contractor work'; end if;
  if nullif(trim(_title), '') is null then raise exception 'Work name is required'; end if;
  if not exists (select 1 from public.projects where id = _project_id) then raise exception 'Project not found'; end if;
  if not exists (select 1 from public.contractors where id = _contractor_id and active) then raise exception 'Contractor not found'; end if;
  if _po_document_path is null or not starts_with(_po_document_path, 'po/' || _project_id || '/')
    or not exists (select 1 from storage.objects where bucket_id = 'contractor-po-documents' and name = _po_document_path) then
    raise exception 'Upload the purchase order first';
  end if;
  if coalesce(_contract_amount, 0) <= 0 or coalesce(_quantity, 0) <= 0 or nullif(trim(_unit), '') is null then
    raise exception 'The order amount and quantity are required';
  end if;

  insert into public.works(project_id, category_id, contractor_id, title, contract_amount, quantity, unit, po_document_path, po_details)
  values (_project_id, _category_id, _contractor_id, trim(_title), round(_contract_amount, 2), _quantity, trim(_unit), _po_document_path, _po_details)
  returning id into v_work_id;

  for s in select value as stage, ordinality as seq from jsonb_array_elements(coalesce(_stages, '[]'::jsonb)) with ordinality loop
    insert into public.stages(work_id, seq, name, amount_type, amount_value, is_advance)
    values (v_work_id, s.seq, s.stage ->> 'name', (s.stage ->> 'amount_type')::public.amount_type,
      (s.stage ->> 'amount_value')::numeric, coalesce((s.stage ->> 'is_advance')::boolean, false))
    returning id into v_stage_id;
    insert into public.checklist_items(stage_id, seq, label, mandatory)
    select v_stage_id, c.ordinality, c.value ->> 'label', coalesce((c.value ->> 'mandatory')::boolean, true)
    from jsonb_array_elements(coalesce(s.stage -> 'checklist', '[]'::jsonb)) with ordinality c;
  end loop;
  return v_work_id;
end $$;
revoke execute on function public.create_work_from_po(uuid, uuid, uuid, text, numeric, numeric, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.create_work_from_po(uuid, uuid, uuid, text, numeric, numeric, text, text, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
