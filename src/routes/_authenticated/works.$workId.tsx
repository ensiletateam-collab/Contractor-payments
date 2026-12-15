import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Stat, Empty } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useMe } from "@/hooks/use-me";
import { useProfiles } from "@/lib/queries";
import { ACTION_LABELS, errMsg, fmtDateTime, inr, type StageStatus } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { ArrowLeft, Camera, CheckCircle2, Clock3, Download, Plus, Ruler, Trash2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/works/$workId")({
  head: () => ({ meta: [{ title: "Work details — Contractor payments" }] }),
  component: WorkPage,
});

type Item = {
  id: string;
  stage_id: string;
  seq: number;
  label: string;
  mandatory: boolean;
  completed: boolean;
  completed_by: string | null;
  completed_at: string | null;
  verified: boolean;
  verified_by: string | null;
  verified_at: string | null;
};
type Stage = {
  id: string;
  work_id: string;
  seq: number;
  name: string;
  amount_type: "fixed" | "percent" | null;
  amount_value: number | null;
  amount: number | null;
  status: StageStatus;
  checklist_items: Item[];
};
type Work = {
  id: string;
  title: string;
  project_id: string;
  quantity: number | null;
  unit: string | null;
  contract_amount: number | null;
  po_rate: number | null;
  po_document_path: string | null;
  work_progress_status: string;
  payment_status: string;
  boq_parent_title: string | null;
  boq_active: boolean;
  project_name: string;
  contractor_name: string;
  category_name: string | null;
  stages: Stage[];
};

function WorkPage() {
  const { workId } = Route.useParams();
  const me = useMe();
  const qc = useQueryClient();
  const { data: names } = useProfiles();
  const { data: work, isLoading } = useQuery({
    queryKey: ["work", workId, me.canSeeFinancial],
    enabled: !me.isLoading && Boolean(me.data),
    queryFn: async () => {
      const view = me.canSeeFinancial ? "works_financial_view" : "works_site_view";
      const base = await supabase.from(view).select("*").eq("id", workId).single();
      if (base.error) throw base.error;
      const stageRows = await supabase
        .from("work_stage_access_view")
        .select("*")
        .eq("work_id", workId)
        .order("seq");
      if (stageRows.error) throw stageRows.error;
      const ids = (stageRows.data ?? []).map((s) => s.id);
      const checklist = ids.length
        ? await supabase.from("checklist_items").select("*").in("stage_id", ids).order("seq")
        : { data: [], error: null };
      if (checklist.error) throw checklist.error;
      return {
        ...base.data,
        stages: (stageRows.data ?? []).map((s) => ({
          ...s,
          amount_type: s.amount_type as Stage["amount_type"],
          status: s.status as StageStatus,
          checklist_items: (checklist.data ?? []).filter((i) => i.stage_id === s.id),
        })),
      } as unknown as Work;
    },
  });
  const { data: progressLogs = [] } = useQuery({
    queryKey: ["work-progress", workId],
    enabled: Boolean(work),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("work_progress_access_view")
        .select("*")
        .eq("work_id", workId)
        .order("progress_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: payments = [] } = useQuery({
    queryKey: ["work-payments", workId],
    enabled: Boolean(work) && me.canSeeFinancial,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("payments_access_view")
        .select("*")
        .eq("work_id", workId)
        .order("paid_on", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  if (isLoading || !work)
    return (
      <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Loading work…
      </div>
    );
  const stages = [...work.stages].sort((a, b) => a.seq - b.seq);
  const verifiedLatest = progressLogs.find((log) => log.verified);
  const rate = Number(work.po_rate ?? 0);
  const earned = Math.round(Number(verifiedLatest?.completed_quantity ?? 0) * rate * 100) / 100;
  const paid = payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
  const ready = Math.max(0, earned - paid);
  const refresh = () => void qc.invalidateQueries();
  const firstPayableStage = stages.find((stage) => stage.amount != null)?.id;
  return (
    <div>
      <div className="mb-2 text-sm text-muted-foreground">
        <Link
          to="/projects/$projectId"
          params={{ projectId: work.project_id }}
          className="hover:underline"
        >
          {work.project_name}
        </Link>{" "}
        / {work.category_name ?? "Work"}
      </div>
      <PageHeader
        title={work.title}
        subtitle={
          <>
            Contractor: {work.contractor_name}
            {work.quantity != null && (
              <>
                {" "}
                · Total work {work.quantity} {work.unit}
              </>
            )}
          </>
        }
        actions={
          me.canManage && Number(work.contract_amount ?? 0) > 0 ? (
            <StageDialog
              workId={work.id}
              contract={Number(work.contract_amount)}
              nextSeq={(stages.at(-1)?.seq ?? 0) + 1}
              onDone={refresh}
            />
          ) : undefined
        }
      />
      {!me.canSeeFinancial ? (
        <SupervisorProgress work={work} logs={progressLogs} names={names} onDone={refresh} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Total PO" value={inr(work.contract_amount)} />
            <Stat
              label="Verified completed"
              value={`${verifiedLatest?.completed_quantity ?? 0} ${work.unit ?? ""}`}
              tone="info"
            />
            <Stat label="Earned amount" value={inr(earned)} />
            <Stat label="Amount ready to pay" value={inr(ready)} tone="success" />
            <Stat label="Pending payment" value={inr(Math.max(0, earned - paid))} tone="warning" />
          </div>
          <section className="mt-6 rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">PO and verified progress</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Rate: {inr(rate)} / {work.unit ?? "unit"} · Work status:{" "}
                  {work.work_progress_status.replaceAll("_", " ")} · Payment status:{" "}
                  {work.payment_status.replaceAll("_", " ")}
                </p>
              </div>
              <PoLink path={work.po_document_path} />
            </div>
            <div className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
              <span>
                Total work: {work.quantity ?? "—"} {work.unit}
              </span>
              <span>
                Verified completed: {verifiedLatest?.completed_quantity ?? 0} {work.unit}
              </span>
              <span>
                Remaining:{" "}
                {Math.max(
                  0,
                  Number(work.quantity ?? 0) - Number(verifiedLatest?.completed_quantity ?? 0),
                )}{" "}
                {work.unit}
              </span>
            </div>
          </section>
          <section className="mt-6 rounded-lg border border-border bg-card p-4 sm:p-5">
            <h2 className="font-semibold">Site progress updates</h2>
            <ProgressHistory
              logs={progressLogs}
              names={names}
              canVerify={me.canApprove || me.isAccountant}
              onDone={refresh}
            />
          </section>
          {stages.length > 0 && (
            <div className="mt-8 space-y-4">
              {stages.map((stage) => (
                <StageCard
                  key={stage.id}
                  stage={stage}
                  names={names}
                  onChange={refresh}
                  contract={Number(work.contract_amount ?? 0)}
                />
              ))}
            </div>
          )}
          <section className="mt-8 rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Payment history</h2>
              {firstPayableStage && ready > 0 && (
                <PayDialog stageId={firstPayableStage} amount={ready} onDone={refresh} />
              )}
            </div>
            {payments.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No payments recorded yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-border">
                {payments.map((payment) => (
                  <div key={payment.id} className="flex flex-wrap gap-3 py-2 text-sm">
                    <span>{payment.paid_on}</span>
                    <span className="font-medium">{inr(payment.amount)}</span>
                    <span className="text-muted-foreground">
                      {payment.mode}
                      {payment.reference ? ` · ${payment.reference}` : ""}
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {names?.get(payment.paid_by) ?? "Accountant"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      {me.canSeeFinancial && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Approval activity</h2>
          <Activity workId={workId} names={names} />
        </section>
      )}
    </div>
  );
}

function SupervisorProgress({
  work,
  logs,
  names,
  onDone,
}: {
  work: Work;
  logs: any[];
  names: Map<string, string> | undefined;
  onDone: () => void;
}) {
  const [quantity, setQuantity] = useState(Number(logs[0]?.completed_quantity ?? 0));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const percent = work.quantity
    ? Math.min(100, Math.round((quantity / Number(work.quantity)) * 10000) / 100)
    : 0;
  async function save() {
    const paths: string[] = [];
    for (const file of files) {
      const path = `progress/${work.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
      const upload = await supabase.storage
        .from("contractor-po-documents")
        .upload(path, file, { upsert: false });
      if (upload.error) {
        toast.error(errMsg(upload.error));
        return;
      }
      paths.push(path);
    }
    const { error } = await supabase
      .from("work_progress_logs")
      .insert({
        work_id: work.id,
        progress_percent: percent,
        completed_quantity: quantity,
        progress_date: date,
        notes: remarks.trim(),
        photo_paths: paths,
      });
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success("Progress update recorded");
    setRemarks("");
    setFiles([]);
    onDone();
  }
  return (
    <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="border-b border-border bg-secondary/30 p-4 sm:p-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-primary">
            <div className="rounded-lg bg-primary/10 p-2"><Ruler className="h-4 w-4" /></div>
            <h2 className="font-semibold">Site work progress</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Enter completed quantity and remarks. Financial information is intentionally
            unavailable.
          </p>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium">
          {work.work_progress_status.replaceAll("_", " ")}
        </span>
      </div>
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
          <span>Completion progress</span>
          <span className="font-mono text-foreground">{percent}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
        </div>
      </div>
      </div>
      <div className="p-4 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[150px_150px_minmax(220px,1fr)_minmax(220px,1fr)_auto] lg:items-end">
        <div>
          <Label>Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <Label>Completed {work.unit ?? "quantity"}</Label>
          <Input
            type="number"
            min={0}
            max={work.quantity ?? undefined}
            step="0.001"
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value))}
          />
        </div>
        <div>
          <Label>Completion remarks</Label>
          <Input
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Framework completed"
          />
        </div>
        <div>
          <Label className="flex items-center gap-1">
            <Camera className="h-3.5 w-3.5" /> Progress photos
          </Label>
          <Input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          />
        </div>
        <Button type="button" disabled={!remarks.trim() || !date} onClick={() => void save()}>
          Save update
        </Button>
      </div>
      <div className="mt-5 grid gap-3 border-t border-border pt-5 text-sm sm:grid-cols-3">
        <span>
          Total work: {work.quantity ?? "—"} {work.unit}
        </span>
        <span>
          Latest completed: {logs[0]?.completed_quantity ?? 0} {work.unit}
        </span>
        <span>
          Remaining:{" "}
          {Math.max(0, Number(work.quantity ?? 0) - Number(logs[0]?.completed_quantity ?? 0))}{" "}
          {work.unit}
        </span>
      </div>
      </div>
      <ProgressHistory logs={logs} names={names} canVerify={false} onDone={onDone} />
    </section>
  );
}

function ProgressHistory({
  logs,
  names,
  canVerify,
  onDone,
}: {
  logs: any[];
  names: Map<string, string> | undefined;
  canVerify: boolean;
  onDone: () => void;
}) {
  if (!logs.length)
    return <p className="mt-4 text-sm text-muted-foreground">No progress updates yet.</p>;
  return (
    <div className="mt-4 divide-y divide-border rounded-md border border-border">
      {logs.map((log) => (
        <div key={log.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3 text-sm">
          <span className="w-24 text-xs text-muted-foreground">{log.progress_date}</span>
          <span className="font-medium">
            {log.completed_quantity ?? `${log.progress_percent}%`}
          </span>
          <span className="text-xs text-muted-foreground">
            {log.completed_quantity != null ? "completed quantity" : "progress"}
          </span>
          <span>{log.notes}</span>
          {log.verified ? (
            <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs text-success">
              Verified
            </span>
          ) : canVerify ? (
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const { error } = await supabase.rpc("verify_work_progress", {
                  _log_id: log.id,
                  _value: true,
                });
                if (error) toast.error(errMsg(error));
                else {
                  toast.success("Progress verified");
                  onDone();
                }
              }}
            >
              Verify
            </Button>
          ) : (
            <span className="text-xs text-warning">Pending verification</span>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {names?.get(log.created_by) ?? "Site team"}
          </span>
        </div>
      ))}
    </div>
  );
}

function PoLink({ path }: { path: string | null }) {
  const { data: url } = useQuery({
    queryKey: ["po-url", path],
    enabled: Boolean(path),
    queryFn: async () => {
      const result = await supabase.storage
        .from("contractor-po-documents")
        .createSignedUrl(path!, 3600);
      if (result.error) throw result.error;
      return result.data.signedUrl;
    },
  });
  return path && url ? (
    <Button variant="outline" size="sm" asChild>
      <a href={url} target="_blank" rel="noreferrer">
        <Download className="mr-1 h-4 w-4" />
        View PO
      </a>
    </Button>
  ) : (
    <span className="text-sm text-muted-foreground">No PO document</span>
  );
}

function StageCard({
  stage: s,
  names,
  onChange,
  contract,
}: {
  stage: Stage;
  names: Map<string, string> | undefined;
  onChange: () => void;
  contract: number;
}) {
  const me = useMe();
  const items = [...s.checklist_items].sort((a, b) => a.seq - b.seq);
  const frozen = s.status === "approved" || s.status === "paid";
  async function rpc(fn: "set_item_completed" | "set_item_verified", item: Item, value: boolean) {
    const { error } = await supabase.rpc(fn, { _item_id: item.id, _value: value });
    if (error) toast.error(errMsg(error));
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
    else onChange();
  }
  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-secondary text-sm font-semibold">
          {s.seq}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{s.name}</div>
          <div className="text-xs text-muted-foreground">
            {s.amount_type === "percent" ? `${s.amount_value}% of contract` : "Fixed amount"}
          </div>
        </div>
        <div className="font-semibold">{inr(s.amount)}</div>
        <StatusBadge status={s.status} />
      </div>
      <div className="p-4 space-y-1">
        {items.map((i) => (
          <div
            key={i.id}
            className="grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-sm px-2 py-1.5"
          >
            <div className="text-sm">
              {i.label}
              {i.verified && (
                <div className="text-xs text-muted-foreground">
                  Verified by {names?.get(i.verified_by ?? "")}
                </div>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={i.completed}
                disabled={!me.canVerify || frozen}
                onCheckedChange={(v) => void rpc("set_item_completed", i, !!v)}
              />
              Done
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={i.verified}
                disabled={!me.canVerify || frozen || !i.completed}
                onCheckedChange={(v) => void rpc("set_item_verified", i, !!v)}
              />
              Verified
            </label>
            {me.canManage && !frozen && (
              <button
                onClick={() => void removeItem(i.id)}
                className="text-muted-foreground hover:text-destructive"
                aria-label="Remove condition"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/50 p-3">
        {s.status === "eligible" && me.canApprove && (
          <Button
            size="sm"
            onClick={async () => {
              const { error } = await supabase.rpc("approve_stage", { _stage_id: s.id });
              if (error) toast.error(errMsg(error));
              else toast.success("Stage approved");
              onChange();
            }}
          >
            Approve
          </Button>
        )}
        {s.status === "approved" && me.canPay && (
          <PayDialog stageId={s.id} amount={Number(s.amount ?? 0)} onDone={onChange} />
        )}
        {me.canManage && !frozen && (
          <>
            <StageDialog workId="" stage={s} contract={contract} nextSeq={s.seq} onDone={onChange} />
            <Button size="sm" variant="ghost" onClick={() => void deleteStage()}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        )}
        <span className="ml-auto text-xs text-muted-foreground">{s.status}</span>
      </div>
    </div>
  );
}

function StageDialog({
  workId,
  stage,
  contract,
  nextSeq,
  onDone,
}: {
  workId: string;
  stage?: Stage;
  contract: number;
  nextSeq: number;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"fixed" | "percent">(
    stage?.amount_type === "fixed" ? "fixed" : "percent",
  );
  const [value, setValue] = useState(String(stage?.amount_value ?? ""));
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const row = {
      name: String(f.get("name")),
      seq: Number(f.get("seq")),
      amount_type: type,
      amount_value: Number(value),
    };
    if (stage) {
      const { error } = await supabase.from("stages").update(row).eq("id", stage.id);
      if (error) {
        toast.error(errMsg(error));
        return;
      }
    } else {
      const { error } = await supabase.from("stages").insert({ ...row, work_id: workId });
      if (error) {
        toast.error(errMsg(error));
        return;
      }
      const created = await supabase
        .from("work_stage_access_view")
        .select("id")
        .eq("work_id", workId!)
        .eq("seq", row.seq)
        .single();
      if (created.data) {
        const lines = [
          "Material delivered",
          "Work completed",
          "Measurement verified",
          "Supervisor approved",
        ];
        await supabase
          .from("checklist_items")
          .insert(
            lines.map((label, i) => ({
              stage_id: created.data.id,
              label,
              seq: i + 1,
              mandatory: true,
            })),
          );
      }
    }
    setOpen(false);
    onDone();
  }
  const computed =
    type === "percent" ? Math.round(contract * Number(value || 0)) / 100 : Number(value || 0);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {stage ? (
          <Button size="sm" variant="outline">
            Edit
          </Button>
        ) : (
          <Button>
            <Plus className="mr-1 h-4 w-4" />
            Add stage
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{stage ? "Edit stage" : "Add payment stage"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid grid-cols-[80px_1fr] gap-3">
            <div>
              <Label>Order</Label>
              <Input
                name="seq"
                type="number"
                min={1}
                defaultValue={stage?.seq ?? nextSeq}
                required
              />
            </div>
            <div>
              <Label>Stage name</Label>
              <Input name="name" defaultValue={stage?.name ?? `Stage ${nextSeq}`} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Amount type</Label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as "fixed" | "percent")}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="percent">Percentage of contract</option>
                <option value="fixed">Fixed amount (₹)</option>
              </select>
            </div>
            <div>
              <Label>{type === "percent" ? "Percent" : "Amount (₹)"}</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                max={type === "percent" ? 100 : undefined}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
              />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Calculated amount: {inr(computed)}</p>
          <Button type="submit">Save stage</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PayDialog({
  stageId,
  amount,
  onDone,
}: {
  stageId: string;
  amount: number;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(amount));
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await supabase.rpc("record_payment", {
      _stage_id: stageId,
      _paid_on: String(f.get("paid_on")),
      _mode: String(f.get("mode")),
      _reference: String(f.get("reference") || ""),
      _notes: String(f.get("notes") || ""),
      _amount: Number(value),
    });
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success("Payment recorded");
    setOpen(false);
    onDone();
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Record payment</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record partial payment</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div>
            <Label>Amount (₹)</Label>
            <Input
              type="number"
              min="0.01"
              max={amount}
              step="0.01"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Paid on</Label>
              <Input
                type="date"
                name="paid_on"
                defaultValue={new Date().toISOString().slice(0, 10)}
                required
              />
            </div>
            <div>
              <Label>Mode</Label>
              <select
                name="mode"
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="bank_transfer">Bank transfer</option>
                <option value="upi">UPI</option>
                <option value="cheque">Cheque</option>
                <option value="cash">Cash</option>
              </select>
            </div>
          </div>
          <div>
            <Label>Reference</Label>
            <Input name="reference" />
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea name="notes" />
          </div>
          <Button type="submit">Confirm payment</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Activity({ workId, names }: { workId: string; names: Map<string, string> | undefined }) {
  const { data = [] } = useQuery({
    queryKey: ["events", workId],
    queryFn: async () => {
      const stageIds =
        (
          await supabase.from("work_stage_access_view").select("id").eq("work_id", workId)
        ).data?.map((x) => x.id) ?? [];
      if (!stageIds.length) return [];
      const { data, error } = await supabase
        .from("stage_events")
        .select("*")
        .in("stage_id", stageIds)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  return data.length ? (
    <div className="rounded-md border border-border bg-card">
      {data.map((event) => (
        <div
          key={event.id}
          className="flex flex-wrap gap-3 border-b border-border px-4 py-2 text-sm last:border-0"
        >
          <span className="text-xs text-muted-foreground">{fmtDateTime(event.created_at)}</span>
          <span className="font-medium">{ACTION_LABELS[event.action] ?? event.action}</span>
          <span>{event.note}</span>
          <span className="ml-auto text-xs text-muted-foreground">
            {event.actor ? names?.get(event.actor) : "system"}
          </span>
        </div>
      ))}
    </div>
  ) : (
    <Empty>No activity yet.</Empty>
  );
}
