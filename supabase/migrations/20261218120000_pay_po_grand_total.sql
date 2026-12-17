-- Contractors are paid the PO grand total, with whatever GST and TDS the PO
-- includes. Works already created from a PO used the amount before GST. Correct
-- those where no payment or approval has happened yet; stage amounts follow.
update public.works w
set contract_amount = round((w.po_details ->> 'grandTotal')::numeric, 2),
    po_rate = round((w.po_details ->> 'grandTotal')::numeric / w.quantity, 2)
where (w.po_details ->> 'grandTotal')::numeric > 0
  and w.quantity > 0
  and w.contract_amount = round((w.po_details ->> 'subtotal')::numeric, 2)
  and w.contract_amount <> round((w.po_details ->> 'grandTotal')::numeric, 2)
  and not exists (select 1 from public.payments p where p.work_id = w.id)
  and not exists (select 1 from public.stages s where s.work_id = w.id
    and (s.status in ('approved', 'paid') or s.amount_type = 'fixed'));
