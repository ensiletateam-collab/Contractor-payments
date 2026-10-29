import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Stat, Empty } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useMe } from "@/hooks/use-me";
import { useProfiles } from "@/lib/queries";
import { ACTION_LABELS, errMsg, fmtDateTime, inr, stageAmount, type StageStatus } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Lock, Plus, Trash2, Unlock } from "lucide-react";

export const Route = createFileRoute("/_authenticated/works/$workId")({
  head: () => ({ meta: [{ title: "Work stages — Contractor payments" }] }),
  component: WorkPage,
});

type Item = {
  id: string; stage_id: string; seq: number; label: string; mandatory: boolean;
  completed: boolean; completed_by: string | null; completed_at: string | null;
  verified: boolean; verified_by: string | null; verified_at: string | null;
};
type Stage = {
  id: string; seq: number; name: string; amount_type: "fixed" | "percent"; amount_value: number;
  amount: number; status: StageStatus; checklist_items: Item[];
};

function WorkPage() {
  const { workId } = Route.useParams();
  const me = useMe();
  const qc = useQueryClient();
  const { data: names } = useProfiles();
  const { data: work } = useQuery({
    queryKey: ["work", workId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("works")
        .select("*, projects(id,name), contractors(id,name), work_categories(name), stages(*, checklist_items(*))")
        .eq("id", workId)
        .single();
      if (error) throw error;
      return data as unknown as {
        id: string; title: string; contract_amount: number; sequential: boolean; quantity: number | null; unit: string | null; boq_parent_title: string | null; boq_active: boolean;
        projects: { id: string; name: string }; contractors: { id: string; name: string };
        work_categories: { name: string } | null; stages: Stage[];
      };
    },
  });
  const { data: events = [] } = useQuery({
    queryKey: ["events", workId],
    enabled: !!work,
    queryFn: async () => {
      const ids = work!.stages.map((s) => s.id);
      if (!ids.length) return [];
      const { data } = await supabase.from("stage_events").select("*").in("stage_id", ids).order("created_at", { ascending: false }).limit(200);
      return data ?? [];
    },
  });

  const { data: progressLogs = [] } = useQuery({
    queryKey: ["work-progress", workId],
    queryFn: async () => {
      const { data, error } = await supabase.from("work_progress_logs").select("*").eq("work_id", workId)
        .order("progress_date", { ascending: false }).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressDate, setProgressDate] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  });
  const [progressNotes, setProgressNotes] = useState("");

  if (!work) return null;
  const stages = [...work.stages].sort((a, b) => a.seq - b.seq);
  const refresh = () => qc.invalidateQueries();
  async function saveProgress() {
    const { error } = await supabase.from("work_progress_logs").insert({
      work_id: workId,
      progress_percent: progressPercent,
      progress_date: progressDate,
      notes: progressNotes.trim(),
    });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Daily progress recorded");
    setProgressNotes("");
    refresh();
  }
  const total = stages.reduce((a, s) => a + Number(s.amount), 0);
  const paid = stages.filter((s) => s.status === "paid").reduce((a, s) => a + Number(s.amount), 0);
  const isOpen = (s: Stage) =>
    !work.sequential || stages.filter((p) => p.seq < s.seq).every((p) => ["eligible", "approved", "paid"].includes(p.status));
  const stageName = new Map(stages.map((s) => [s.id, `${s.seq}. ${s.name}`]));

  return (
    <div>
      <div className="mb-2 text-sm text-muted-foreground">
        <Link to="/projects/$projectId" params={{ projectId: work.projects.id }} className="hover:underline">{work.projects.name}</Link> /{" "}
        {work.work_categories?.name ?? "Work"}
      </div>
      <PageHeader
        title={work.title}
        subtitle={<>{work.boq_parent_title && work.boq_parent_title !== work.title && <>BOQ item: {work.boq_parent_title} · </>}Contractor: <Link to="/contractors/$contractorId" params={{ contractorId: work.contractors.id }} className="underline">{work.contractors.name}</Link> · {work.sequential ? "Sequential stages" : "Stages open in parallel"}{work.quantity != null && <> · BOQ quantity {work.quantity} {work.unit}</>}</>}
        actions={me.canManage && Number(work.contract_amount) > 0 && <StageDialog workId={workId} contract={Number(work.contract_amount)} nextSeq={(stages.at(-1)?.seq ?? 0) + 1} onDone={refresh} />}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Contract" value={inr(work.contract_amount)} />
        <Stat label="Allocated to stages" value={inr(total)} tone={total === Number(work.contract_amount) ? "success" : "warning"} />
        <Stat label="Paid" value={inr(paid)} tone="success" />
        <Stat label="Balance" value={inr(Number(work.contract_amount) - paid)} />
      </div>
      {Number(work.contract_amount) === 0 && stages.length === 0 && (
        <p className="mt-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning-foreground">
          This work was imported before a quote amount was available. Daily site progress can be recorded now; payment stages will be added when a priced BOQ revision is confirmed.
        </p>
      )}
      {me.canManage && stages.length === 1 && stages[0].name === "BOQ line amount" && stages[0].status === "pending" && (
        <p className="mt-3 rounded-md border border-info/40 bg-info/10 p-3 text-sm text-info">
          This imported item has one full-value placeholder stage. Edit it to the first installment, or delete it, before adding the remaining payment stages.
        </p>
      )}

      <section className="mt-6 rounded-lg border border-border bg-card p-4 sm:p-5" aria-label="Daily work progress">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2 className="font-semibold">Daily work progress</h2><p className="mt-1 text-sm text-muted-foreground">Record site progress for this contractor work item.</p></div>
          {progressLogs[0] && <span className="text-sm font-medium">Latest: {progressLogs[0].progress_percent}% · {progressLogs[0].progress_date}</span>}
        </div>
        {work.boq_active === false && <p className="mt-3 text-sm text-muted-foreground">This item belongs to a previous BOQ revision. Its progress history is read-only.</p>}
        {me.canVerify && work.boq_active !== false && (
          <div className="mt-4 grid gap-3 sm:grid-cols-[150px_160px_minmax(200px,1fr)_auto] sm:items-end">
            <div><Label htmlFor="work-progress-date">Date</Label><Input id="work-progress-date" type="date" value={progressDate} onChange={(event) => setProgressDate(event.target.value)} /></div>
            <div><Label htmlFor="work-progress-percent">Completed (%)</Label><Input id="work-progress-percent" type="number" min="0" max="100" step="0.01" value={progressPercent} onChange={(event) => setProgressPercent(Number(event.target.value))} /></div>
            <div><Label htmlFor="work-progress-notes">Site notes</Label><Input id="work-progress-notes" value={progressNotes} onChange={(event) => setProgressNotes(event.target.value)} placeholder="Work completed, blockers, measurements…" /></div>
            <Button type="button" disabled={!progressNotes.trim() || !progressDate || progressPercent < 0 || progressPercent > 100} onClick={() => void saveProgress()}>Record progress</Button>
          </div>
        )}
        {progressLogs.length > 0 && (
          <div className="mt-4 divide-y divide-border rounded-md border border-border">
            {progressLogs.map((log) => <div key={log.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-sm"><span className="w-28 text-xs text-muted-foreground">{log.progress_date}</span><span className="font-medium">{log.progress_percent}%</span><span className="text-muted-foreground">{log.notes}</span><span className="ml-auto text-xs text-muted-foreground">{names?.get(log.created_by) ?? "Site team"}</span></div>)}
          </div>
        )}
      </section>

      <div className="mt-8 space-y-4">
        {stages.length === 0 && <Empty>No payment stages yet. Add fixed or percentage stages that together stay within this work item's contract amount.</Empty>}
        {stages.map((s) => (
          <StageCard key={s.id} stage={s} open={isOpen(s)} contract={Number(work.contract_amount)} names={names} onChange={refresh} />
        ))}
      </div>

      <h2 className="mb-3 mt-10 text-lg font-semibold">Approval & payment history</h2>
      {events.length === 0 ? <Empty>No activity yet.</Empty> : (
        <div className="rounded-md border border-border bg-card">
          {events.map((e) => (
            <div key={e.id} className="flex flex-wrap items-baseline gap-x-3 border-b border-border px-4 py-2 text-sm last:border-0">
              <span className="num w-32 text-xs text-muted-foreground">{fmtDateTime(e.created_at)}</span>
              <span className="font-medium">{ACTION_LABELS[e.action] ?? e.action}</span>
              <span className="text-muted-foreground">{stageName.get(e.stage_id)}</span>
              {e.note && <span className="text-muted-foreground">— {e.note}</span>}
              <span className="ml-auto text-xs text-muted-foreground">{e.actor ? names?.get(e.actor) : "system"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StageCard({ stage: s, open, contract, names, onChange }: { stage: Stage; open: boolean; contract: number; names: Map<string, string> | undefined; onChange: () => void }) {
  const me = useMe();
  const items = [...s.checklist_items].sort((a, b) => a.seq - b.seq);
  const mandatory = items.filter((i) => i.mandatory);
  const done = mandatory.filter((i) => i.completed && i.verified).length;
  const locked = !open && s.status === "pending";
  const frozen = s.status === "approved" || s.status === "paid";
  const [newItem, setNewItem] = useState("");
  const [newMandatory, setNewMandatory] = useState(true);

  async function rpc(fn: "set_item_completed" | "set_item_verified", item: Item, value: boolean) {
    const { error } = await supabase.rpc(fn, { _item_id: item.id, _value: value });
    if (error) toast.error(errMsg(error));
    onChange();
  }
  async function addItem() {
    if (!newItem.trim()) return;
    const { error } = await supabase.from("checklist_items").insert({ stage_id: s.id, label: newItem.trim(), mandatory: newMandatory, seq: items.length + 1 });
    if (error) { toast.error(errMsg(error)); return; }
    setNewItem("");
    onChange();
  }
  async function removeItem(id: string) {
    const { error } = await supabase.from("checklist_items").delete().eq("id", id);
    if (error) toast.error(errMsg(error));
    onChange();
  }
  async function deleteStage() {
    if (!confirm("Delete this stage and its checklist?")) return;
    const { error } = await supabase.from("stages").delete().eq("id", s.id);
    if (error) toast.error(errMsg(error));
    onChange();
  }
  async function approve() {
    const { error } = await supabase.rpc("approve_stage", { _stage_id: s.id });
    if (error) toast.error(errMsg(error)); else toast.success("Stage approved for payment");
    onChange();
  }

  return (
    <div className={`rounded-md border bg-card ${locked ? "border-dashed border-border opacity-70" : "border-border"}`}>
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <div className="num flex h-8 w-8 items-center justify-center rounded-sm bg-secondary text-sm font-semibold">{s.seq}</div>
        <div className="min-w-0 flex-1">
          <div className="font-display font-semibold">{s.name}</div>
          <div className="text-xs text-muted-foreground">
            {s.amount_type === "percent" ? `${s.amount_value}% of contract` : "Fixed amount"} · {done}/{mandatory.length} mandatory conditions verified
          </div>
        </div>
        <div className="num text-lg font-semibold">{inr(s.amount)}</div>
        <StatusBadge status={s.status} locked={locked} />
      </div>

      <div className="p-4">
        {items.length === 0 && <p className="mb-2 text-sm text-muted-foreground">No conditions yet. A stage needs at least one mandatory condition before it can become payment eligible.</p>}
        <div className="space-y-1">
          {items.map((i) => (
            <div key={i.id} className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-sm px-2 py-1.5 hover:bg-muted md:grid-cols-[1fr_120px_120px_auto]">
              <div className="text-sm">
                {i.label}
                {i.mandatory ? <span className="ml-2 text-xs text-destructive">required</span> : <span className="ml-2 text-xs text-muted-foreground">optional</span>}
                {i.verified && <div className="text-xs text-muted-foreground">Verified by {names?.get(i.verified_by ?? "")} · {fmtDateTime(i.verified_at)}</div>}
                {i.completed && !i.verified && <div className="text-xs text-muted-foreground">Done by {names?.get(i.completed_by ?? "")} · {fmtDateTime(i.completed_at)}</div>}
              </div>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox checked={i.completed} disabled={!me.canVerify || locked || frozen} onCheckedChange={(v) => rpc("set_item_completed", i, !!v)} /> Completed
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox checked={i.verified} disabled={!me.canVerify || locked || frozen || !i.completed} onCheckedChange={(v) => rpc("set_item_verified", i, !!v)} /> Verified
              </label>
              {me.canManage && !frozen ? (
                <button onClick={() => removeItem(i.id)} className="text-muted-foreground hover:text-destructive" aria-label="Remove condition"><Trash2 className="h-4 w-4" /></button>
              ) : <span />}
            </div>
          ))}
        </div>
        {me.canManage && !frozen && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="Add condition, e.g. Material delivered" className="max-w-sm" onKeyDown={(e) => e.key === "Enter" && addItem()} />
            <label className="flex items-center gap-1 text-xs"><Checkbox checked={newMandatory} onCheckedChange={(v) => setNewMandatory(!!v)} /> Mandatory</label>
            <Button size="sm" variant="outline" onClick={addItem}><Plus className="mr-1 h-3 w-3" />Add</Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/50 p-3">
        {s.status === "pending" || s.status === "rejected" ? (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><Lock className="h-4 w-4" />
            {locked ? "Opens after the previous stage is complete" : "Payment locked until all mandatory conditions are completed and verified"}
          </span>
        ) : s.status === "eligible" ? (
          <span className="flex items-center gap-1.5 text-sm"><Unlock className="h-4 w-4 text-warning" /> Ready for approval</span>
        ) : s.status === "approved" ? (
          <span className="flex items-center gap-1.5 text-sm"><Unlock className="h-4 w-4 text-info" /> Approved — awaiting payment by Accounts</span>
        ) : (
          <span className="text-sm text-success">Paid</span>
        )}
        <div className="ml-auto flex gap-2">
          {s.status === "eligible" && me.canApprove && <Button size="sm" onClick={approve}>Approve</Button>}
          {(s.status === "eligible" || s.status === "approved") && (me.canApprove || me.canPay) && <RejectDialog stageId={s.id} onDone={onChange} />}
          {s.status === "approved" && me.canPay && <PayDialog stageId={s.id} amount={Number(s.amount)} onDone={onChange} />}
          {me.canManage && !frozen && <StageDialog stage={s} workId="" contract={contract} nextSeq={s.seq} onDone={onChange} />}
          {me.canManage && !frozen && <Button size="sm" variant="ghost" onClick={deleteStage}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      </div>
    </div>
  );
}

function StageDialog({ workId, stage, contract, nextSeq, onDone }: { workId: string; stage?: Stage; contract: number; nextSeq: number; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"fixed" | "percent">(stage?.amount_type ?? "percent");
  const [value, setValue] = useState(String(stage?.amount_value ?? ""));
  const [checklist, setChecklist] = useState("Material delivered\nWork completed\nMeasurement verified\nSupervisor approved");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const row = { name: String(f.get("name")), seq: Number(f.get("seq")), amount_type: type, amount_value: Number(value) };
    if (stage) {
      const { error } = await supabase.from("stages").update(row).eq("id", stage.id);
      if (error) { toast.error(errMsg(error)); return; }
    } else {
      const { data, error } = await supabase.from("stages").insert({ ...row, work_id: workId }).select("id").single();
      if (error) { toast.error(errMsg(error)); return; }
      const lines = checklist.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length) {
        const r = await supabase.from("checklist_items").insert(lines.map((label, i) => ({ stage_id: data.id, label, seq: i + 1, mandatory: true })));
        if (r.error) toast.error(errMsg(r.error));
      }
    }
    setOpen(false);
    onDone();
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{stage ? <Button size="sm" variant="outline">Edit</Button> : <Button><Plus className="mr-1 h-4 w-4" />Add stage</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{stage ? "Edit stage" : "Add payment stage"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid grid-cols-[80px_1fr] gap-3">
            <div><Label>Order</Label><Input name="seq" type="number" min={1} defaultValue={stage?.seq ?? nextSeq} required /></div>
            <div><Label>Stage name</Label><Input name="name" defaultValue={stage?.name ?? `Stage ${nextSeq}`} required /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Amount type</Label>
              <select value={type} onChange={(e) => setType(e.target.value as "fixed" | "percent")} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                <option value="percent">Percentage of contract</option><option value="fixed">Fixed amount (₹)</option>
              </select>
            </div>
            <div><Label>{type === "percent" ? "Percent" : "Amount (₹)"}</Label><Input type="number" min={0} step="0.01" max={type === "percent" ? 100 : undefined} value={value} onChange={(e) => setValue(e.target.value)} required /></div>
          </div>
          <p className="num text-sm text-muted-foreground">= {inr(stageAmount(contract, type, Number(value || 0)))}</p>
          {!stage && (
            <div><Label>Checklist conditions (one per line, all mandatory — adjust later)</Label><Textarea rows={5} value={checklist} onChange={(e) => setChecklist(e.target.value)} /></div>
          )}
          <Button type="submit">Save stage</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ stageId, onDone }: { stageId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  async function go() {
    const { error } = await supabase.rpc("reject_stage", { _stage_id: stageId, _note: note });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Stage sent back for re-verification");
    setOpen(false);
    onDone();
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline">Send back</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Send stage back</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">All verifications on this stage will be cleared and need to be redone.</p>
        <Textarea placeholder="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button variant="destructive" onClick={go} disabled={!note.trim()}>Send back</Button>
      </DialogContent>
    </Dialog>
  );
}

export function PayDialog({ stageId, amount, onDone }: { stageId: string; amount: number; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await supabase.rpc("record_payment", {
      _stage_id: stageId,
      _paid_on: String(f.get("paid_on")),
      _mode: String(f.get("mode")),
      _reference: String(f.get("reference") || ""),
      _notes: String(f.get("notes") || ""),
    });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Payment recorded");
    setOpen(false);
    onDone();
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Record payment</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Record payment of {inr(amount)}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Paid on</Label><Input type="date" name="paid_on" defaultValue={new Date().toISOString().slice(0, 10)} required /></div>
            <div>
              <Label>Mode</Label>
              <select name="mode" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                <option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="cash">Cash</option>
              </select>
            </div>
          </div>
          <div><Label>Reference / UTR / cheque no.</Label><Input name="reference" /></div>
          <div><Label>Notes</Label><Textarea name="notes" /></div>
          <Button type="submit">Confirm payment</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
