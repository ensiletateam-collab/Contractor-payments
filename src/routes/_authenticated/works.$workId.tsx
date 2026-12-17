import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Panel, ProgressBar, Stat, Empty, WorkStatusBadge } from "@/components/page-header";
import { StageRemarks, type StageRemark } from "@/components/stage-remarks";
import { StatusBadge } from "@/components/status-badge";
import { useMe } from "@/hooks/use-me";
import { useProfiles, workAmounts } from "@/lib/queries";
import { PaymentActions, ProgressActions, WorkActions } from "@/components/admin-actions";
import { PoDetails } from "@/components/po-details";
import type { PurchaseOrder } from "@/lib/po-import";
import { PaymentDialog, PaymentTypeBadge, StagePaymentDialog } from "@/components/payment-dialog";
import { ACTION_LABELS, errMsg, fmtDate, fmtDateTime, inr, inrExact, localToday, PAYMENT_MODES, type StageStatus } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Briefcase, Camera, CircleDollarSign, Clock3, Download, Plus, Ruler, Scale, Trash2, Wallet } from "lucide-react";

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
  target_quantity: number | null;
  reported_quantity: number;
  verified_quantity: number;
  progress_percent: number;
  earned_amount: number | null;
  paid_amount: number | null;
  ready_to_pay: number | null;
  status: StageStatus;
  checklist_items: Item[];
  remarks: StageRemark[];
};
type Work = {
  id: string;
  title: string;
  project_id: string;
  category_id: string | null;
  contractor_id: string;
  quantity: number | null;
  unit: string | null;
  contract_amount: number | null;
  po_rate: number | null;
  po_document_path: string | null;
  po_details?: PurchaseOrder | null;
  work_progress_status: string;
  payment_status: string;
  verified_quantity?: number;
  earned_amount?: number;
  paid_amount?: number;
  advance_amount?: number;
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
  const navigate = useNavigate();
  const { data: names } = useProfiles();
  const { data: work, error: workError } = useQuery({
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
      const none = { data: [], error: null };
      const [checklist, remarks] = ids.length
        ? await Promise.all([
            supabase.from("checklist_items").select("*").in("stage_id", ids).order("seq"),
            supabase
              .from("stage_events")
              .select("id,stage_id,note,actor,created_at")
              .in("stage_id", ids)
              .eq("action", "remark")
              .order("created_at"),
          ])
        : [none, none];
      if (checklist.error) throw checklist.error;
      if (remarks.error) throw remarks.error;
      return {
        ...base.data,
        stages: (stageRows.data ?? []).map((s) => ({
          ...s,
          amount_type: s.amount_type as Stage["amount_type"],
          status: s.status as StageStatus,
          checklist_items: (checklist.data ?? []).filter((i) => i.stage_id === s.id),
          remarks: (remarks.data ?? []).filter((remark) => remark.stage_id === s.id),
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
  if (workError && !work)
    return <Empty>This work could not be loaded: {errMsg(workError)}</Empty>;
  if (!work)
    return (
      <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Loading work…
      </div>
    );
  const stages = [...work.stages].sort((a, b) => a.seq - b.seq);
  const verifiedQuantity = Number(work.verified_quantity ?? 0);
  const amounts = workAmounts(work);
  const rate = Number(work.quantity) > 0 ? amounts.contract / Number(work.quantity) : 0;
  const refresh = () => void qc.invalidateQueries();
  const stageCards = stages.map((stage) => (
    <StageCard
      key={stage.id}
      stage={stage}
      unit={work.unit}
      logs={progressLogs.filter((log) => (log as { stage_id?: string }).stage_id === stage.id)}
      names={names}
      onChange={refresh}
      contract={Number(work.contract_amount ?? 0)}
    />
  ));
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
          <>
            {me.isSuperAdmin && (
              <WorkActions
                work={work}
                onDeleted={() =>
                  void navigate({ to: "/projects/$projectId", params: { projectId: work.project_id }, replace: true })
                }
              />
            )}
            {me.canManage && Number(work.contract_amount ?? 0) > 0 && (
              <StageDialog
                workId={work.id}
                contract={Number(work.contract_amount)}
                nextSeq={(stages.at(-1)?.seq ?? 0) + 1}
                onDone={refresh}
              />
            )}
          </>
        }
      />
      {!me.canSeeFinancial ? (
        <div className="space-y-8">
          {stages.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold">Stages and work to complete</h2>
              {me.isSiteSupervisor && (
                <p className="mt-1 text-sm text-muted-foreground">
                  Mark each item done when it is finished, in any order, and add remarks under the stage. Head of Operations then verifies it.
                </p>
              )}
              <div className="mt-4 space-y-4">{stageCards}</div>
            </section>
          )}
          <SupervisorProgress work={work} logs={progressLogs} names={names} onDone={refresh} />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat label="Total PO" value={inr(work.contract_amount)} icon={Briefcase} />
            <Stat
              label="Verified completed"
              value={`${verifiedQuantity} ${work.unit ?? ""}`}
              tone="info"
              icon={Ruler}
            />
            <Stat label="Earned" value={inr(amounts.earned)} icon={Wallet} />
            <Stat label="Paid" value={inr(amounts.paid)} tone="success" icon={CircleDollarSign} />
            <Stat label="To pay now" value={inr(amounts.ready)} tone="warning" icon={Clock3} />
            <Stat label="Pending balance" value={inr(amounts.balance)} icon={Scale} />
          </div>
          <Panel
            className="mt-6"
            title="Purchase order and verified progress"
            description={
              stages.length > 0
                ? `${verifiedQuantity} ${work.unit ?? "units"} verified across stage updates. Earned amounts are calculated separately for each stage from its verified quantity.`
                : rate > 0
                ? `${verifiedQuantity} ${work.unit ?? "units"} verified × ${inrExact(rate)} = ${inrExact(amounts.earned)} earned${work.po_details ? " (rate from the PO grand total)" : ""}`
                : "Earned amount follows the verified completion percentage"
            }
            actions={<PoLink path={work.po_document_path} />}
          >
            <div className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap gap-2">
                <WorkStatusBadge status={work.work_progress_status} />
                <WorkStatusBadge status={work.payment_status} />
              </div>
              <ProgressBar
                label="Verified completion"
                value={percentOf(amounts.earned, amounts.contract)}
              />
              <QuantitySummary
                work={work}
                completed={verifiedQuantity}
                completedLabel="Verified completed"
              />
            </div>
          </Panel>
          {work.po_details && (
            <Panel className="mt-6" title="PO details" description="Read from the uploaded purchase order">
              <div className="p-4 sm:p-5">
                <PoDetails po={work.po_details} />
              </div>
            </Panel>
          )}
          <Panel className="mt-6" title="Site progress updates">
            <ProgressHistory
              unit={work.unit}
              logs={progressLogs}
              names={names}
              canVerify={me.canVerify}
              onDone={refresh}
            />
          </Panel>
          <Panel
            className="mt-6"
            title="Payments"
            description={
              Number(work.advance_amount) > 0
                ? `Includes ${inr(work.advance_amount)} paid as advance`
                : undefined
            }
            actions={me.canPay && <PaymentDialog work={work} onDone={refresh} />}
          >
            {payments.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">No payments recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {payments.map((payment) => (
                  <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm sm:px-5">
                    <div className="min-w-0">
                      <p className="num font-medium">{inrExact(payment.amount)}</p>
                      <p className="mt-0.5 break-words text-xs text-muted-foreground">
                        {fmtDate(payment.paid_on)} · {PAYMENT_MODES[payment.mode] ?? payment.mode}
                        {payment.reference ? ` · ${payment.reference}` : ""} ·{" "}
                        {names?.get(payment.paid_by) ?? "Accountant"}
                      </p>
                      {payment.notes && <p className="mt-1 break-words">{payment.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <PaymentTypeBadge type={payment.payment_type} />
                      {me.isSuperAdmin && <PaymentActions payment={payment} />}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {stages.length > 0 && (
            <div className="mt-8 space-y-4">{stageCards}</div>
          )}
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

const percentOf = (completed: unknown, total: unknown) =>
  Number(total) > 0 ? Math.min(100, Math.round((Number(completed ?? 0) / Number(total)) * 10000) / 100) : 0;

function QuantitySummary({ work, completed, completedLabel }: { work: Work; completed: number; completedLabel: string }) {
  const total = Number(work.quantity ?? 0);
  const entries: [string, string | number][] = [
    ["Total work", work.quantity ?? "—"],
    [completedLabel, completed],
    ["Remaining", Math.round(Math.max(0, total - completed) * 1000) / 1000],
  ];
  return (
    <dl className="grid grid-cols-3 gap-4 text-sm">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="num mt-0.5 text-base font-semibold">
            {value} <span className="text-sm font-normal text-muted-foreground">{work.unit}</span>
          </dd>
        </div>
      ))}
    </dl>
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
  const [quantity, setQuantity] = useState("");
  const [date, setDate] = useState(localToday);
  const [remarks, setRemarks] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const latest = Math.max(0, ...logs.map((log) => Number(log.completed_quantity ?? 0)));
  const total = Number(work.quantity ?? 0);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const paths: string[] = [];
      for (const file of files) {
        const path = `progress/${work.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
        const upload = await supabase.storage
          .from("contractor-po-documents")
          .upload(path, file, { upsert: false });
        if (upload.error) throw upload.error;
        paths.push(path);
      }
      const { error } = await supabase.from("work_progress_logs").insert({
        work_id: work.id,
        progress_percent: percentOf(quantity, total),
        completed_quantity: Number(quantity),
        progress_date: date,
        notes: remarks.trim(),
        photo_paths: paths,
      });
      if (error) throw error;
      toast.success("Progress update saved");
      setQuantity("");
      setRemarks("");
      setFiles([]);
      setFileInputKey((key) => key + 1);
      onDone();
    } catch (cause) {
      toast.error(errMsg(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Panel title="Work progress" actions={<WorkStatusBadge status={work.work_progress_status} />}>
        <div className="space-y-5 p-4 sm:p-5">
          <ProgressBar label="Completed work" value={percentOf(latest, total)} />
          <QuantitySummary work={work} completed={latest} completedLabel="Completed" />
        </div>
      </Panel>

      {false && (
        <Panel
          title="Add progress update"
          description="Enter the total quantity completed so far, not only today's work."
        >
          <form onSubmit={(event) => void save(event)} className="grid gap-5 p-4 sm:grid-cols-2 sm:p-5">
            <div className="grid content-start gap-2">
              <Label htmlFor="progress-quantity">Total completed{work.unit ? ` (${work.unit})` : ""}</Label>
              <Input
                id="progress-quantity"
                type="number"
                inputMode="decimal"
                min={0}
                max={work.quantity ?? undefined}
                step="0.001"
                placeholder={String(latest)}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                required
              />
              {quantity !== "" && total > 0 && (
                <p className="text-xs text-muted-foreground">
                  This will set completion to {percentOf(quantity, total)}%.
                </p>
              )}
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="progress-date">Date</Label>
              <Input
                id="progress-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                required
              />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="progress-remarks">Remarks</Label>
              <Textarea
                id="progress-remarks"
                rows={3}
                value={remarks}
                onChange={(event) => setRemarks(event.target.value)}
                placeholder="For example, framework completed in the living room"
                required
              />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="progress-photos" className="flex items-center gap-1.5">
                <Camera className="h-4 w-4" /> Photos (optional)
              </Label>
              <Input
                key={fileInputKey}
                id="progress-photos"
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
              />
            </div>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" className="w-full sm:w-auto" disabled={saving || !remarks.trim()}>
                {saving ? "Saving…" : "Save update"}
              </Button>
            </div>
          </form>
        </Panel>
      )}

      <Panel title="Update history">
        <ProgressHistory logs={logs} names={names} unit={work.unit} canVerify={false} onDone={onDone} />
      </Panel>
    </div>
  );
}

function ProgressHistory({
  logs,
  names,
  unit,
  canVerify,
  onDone,
}: {
  logs: any[];
  names: Map<string, string> | undefined;
  unit: string | null;
  canVerify: boolean;
  onDone: () => void;
}) {
  const me = useMe();
  if (!logs.length)
    return <p className="p-8 text-center text-sm text-muted-foreground">No progress updates yet.</p>;
  return (
    <ul className="divide-y divide-border">
      {logs.map((log) => (
        <li key={log.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm sm:px-5">
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {log.completed_quantity != null
                ? `${log.completed_quantity} ${unit ?? ""} completed`
                : `${log.progress_percent}% completed`}
            </p>
            {log.stage_name && <p className="text-xs font-medium text-primary">Stage: {log.stage_name}</p>}
            <p className="mt-0.5 break-words">{log.notes}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {fmtDate(log.progress_date)} · {names?.get(log.created_by) ?? "Site team"}
            </p>
            {log.photo_paths?.length > 0 && <ProgressPhotos paths={log.photo_paths} />}
          </div>
          {log.verified ? (
            <WorkStatusBadge status="verified" />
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
            <WorkStatusBadge status="pending_verification" />
          )}
          {me.isSuperAdmin && <ProgressActions log={log} unit={unit} />}
        </li>
      ))}
    </ul>
  );
}

function ProgressPhotos({ paths }: { paths: string[] }) {
  const { data: urls = [] } = useQuery({
    queryKey: ["progress-photos", paths],
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("contractor-po-documents").createSignedUrls(paths, 3600);
      if (error) throw error;
      return data.flatMap((item) => (item.signedUrl ? [item.signedUrl] : []));
    },
  });
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {urls.map((url, index) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={`Site photo ${index + 1}`} loading="lazy" className="h-16 w-16 rounded-md border border-border object-cover" />
        </a>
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

/** Stage status in terms of site work, for people who cannot see payments. */
function SiteStageStatus({ stage }: { stage: Stage }) {
  const required = stage.checklist_items.filter((item) => item.mandatory);
  const [label, style] =
    stage.status === "rejected"
      ? ["Sent back", "border-destructive/40 bg-destructive/10 text-destructive"]
      : stage.status !== "pending"
        ? ["Completed", "border-success/40 bg-success/15 text-success"]
        : required.length > 0 && required.every((item) => item.completed)
          ? ["Waiting for verification", "border-warning/50 bg-warning/20 text-warning-foreground"]
          : [stage.checklist_items.some((item) => item.completed) ? "In progress" : "Not started", "border-border bg-muted text-muted-foreground"];
  return <span className={`rounded-sm border px-2 py-0.5 text-xs font-medium ${style}`}>{label}</span>;
}

function StageQuantityDialog({
  stage,
  unit,
  logs,
  onDone,
}: {
  stage: Stage;
  unit: string | null;
  logs: any[];
  onDone: () => void;
}) {
  const latest = Math.max(Number(stage.reported_quantity ?? 0), ...logs.map((log) => Number(log.completed_quantity ?? 0)));
  const target = Number(stage.target_quantity ?? 0);
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(String(latest));
  const [date, setDate] = useState(localToday);
  const [remarks, setRemarks] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const entered = Number(quantity || 0);

  function openDialog(next: boolean) {
    setOpen(next);
    if (next) {
      setQuantity(String(latest));
      setDate(localToday());
      setRemarks("");
      setFiles([]);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!Number.isFinite(entered) || entered < latest || (target > 0 && entered > target)) {
      toast.error(`Enter a cumulative quantity between ${latest} and ${target || "the stage target"}.`);
      return;
    }
    setSaving(true);
    try {
      const paths: string[] = [];
      for (const file of files) {
        const path = `progress/${stage.work_id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
        const upload = await supabase.storage.from("contractor-po-documents").upload(path, file, { upsert: false });
        if (upload.error) throw upload.error;
        paths.push(path);
      }
      const { error } = await supabase.from("work_progress_logs").insert({
        work_id: stage.work_id,
        stage_id: stage.id,
        progress_percent: percentOf(entered, target),
        completed_quantity: entered,
        progress_date: date,
        notes: remarks.trim(),
        photo_paths: paths,
      });
      if (error) throw error;
      toast.success(`${stage.name} progress update saved`);
      setOpen(false);
      setFileInputKey((key) => key + 1);
      onDone();
    } catch (cause) {
      toast.error(errMsg(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={openDialog}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline"><Plus className="mr-1.5 h-4 w-4" /> Update quantity</Button>
      </DialogTrigger>
      <DialogContent className="left-auto right-0 top-0 h-screen max-h-screen max-w-md translate-x-0 translate-y-0 overflow-y-auto rounded-none border-l sm:rounded-l-xl">
        <DialogHeader>
          <DialogTitle>Update {stage.name}</DialogTitle>
          <DialogDescription>Enter the cumulative quantity completed so far. This update is saved only for this stage.</DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border border-border bg-muted/40 p-4">
          <ProgressBar label="Stage completion" value={percentOf(latest, target)} />
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-muted-foreground">Target</dt><dd className="num font-semibold">{target} {unit}</dd></div>
            <div><dt className="text-muted-foreground">Completed</dt><dd className="num font-semibold">{latest} {unit}</dd></div>
            <div><dt className="text-muted-foreground">Remaining</dt><dd className="num font-semibold">{Math.max(0, target - latest)} {unit}</dd></div>
          </dl>
        </div>
        <form onSubmit={(event) => void save(event)} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`stage-quantity-${stage.id}`}>Total completed{unit ? ` (${unit})` : ""}</Label>
            <Input id={`stage-quantity-${stage.id}`} type="number" inputMode="decimal" min={latest} max={target || undefined} step="0.001" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
            {target > 0 && <p className="text-xs text-muted-foreground">This update represents {percentOf(entered, target)}% of the stage.</p>}
          </div>
          <div className="grid gap-2"><Label htmlFor={`stage-date-${stage.id}`}>Date</Label><Input id={`stage-date-${stage.id}`} type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></div>
          <div className="grid gap-2">
            <Label htmlFor={`stage-remarks-${stage.id}`}>Completion remarks</Label>
            <Textarea id={`stage-remarks-${stage.id}`} rows={4} value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="For example, framework completed in the living room" required />
          </div>
          <div className="grid gap-2"><Label htmlFor={`stage-photos-${stage.id}`} className="flex items-center gap-1.5"><Camera className="h-4 w-4" /> Progress photos (optional)</Label><Input key={fileInputKey} id={`stage-photos-${stage.id}`} type="file" accept="image/*" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} /></div>
          <Button type="submit" disabled={saving || !remarks.trim() || entered < latest || (target > 0 && entered > target)}>{saving ? "Saving…" : "Save stage update"}</Button>
        </form>
        {logs.length > 0 && (
          <div className="border-t border-border pt-4">
            <h3 className="text-sm font-semibold">Previous stage updates</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {logs.slice(0, 5).map((log) => <li key={log.id} className="rounded-md bg-muted/40 p-3"><div className="flex justify-between gap-3"><span className="num font-medium">{log.completed_quantity} {unit}</span><span className="text-xs text-muted-foreground">{fmtDate(log.progress_date)}</span></div><p className="mt-1 text-muted-foreground">{log.notes}</p></li>)}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function StageQuantityEntry({
  stage,
  unit,
  onDone,
}: {
  stage: Stage;
  unit: string | null;
  onDone: () => void;
}) {
  const latest = Number(stage.reported_quantity ?? 0);
  const target = Number(stage.target_quantity ?? 0);
  const [quantity, setQuantity] = useState(String(latest));
  const [saving, setSaving] = useState(false);
  const entered = Number(quantity || 0);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!Number.isFinite(entered) || entered < latest || (target > 0 && entered > target)) {
      toast.error(`Enter a quantity between ${latest} and ${target || "the stage target"}.`);
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("work_progress_logs").insert({
      work_id: stage.work_id,
      stage_id: stage.id,
      progress_percent: percentOf(entered, target),
      completed_quantity: entered,
      progress_date: localToday(),
      notes: "Quantity update",
      photo_paths: [],
    });
    setSaving(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(`${stage.name} quantity saved`);
    onDone();
  }

  return (
    <form onSubmit={(event) => void save(event)} className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
      <div className="grid min-w-[170px] flex-1 gap-1.5 sm:flex-none">
        <Label htmlFor={`quick-quantity-${stage.id}`} className="text-xs text-muted-foreground">Completed quantity{unit ? ` (${unit})` : ""}</Label>
        <Input id={`quick-quantity-${stage.id}`} type="number" inputMode="decimal" min={latest} max={target || undefined} step="0.001" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
      </div>
      <Button type="submit" size="sm" disabled={saving || entered < latest || (target > 0 && entered > target)}>{saving ? "Saving…" : "Save quantity"}</Button>
    </form>
  );
}

function StageDetailsDialog({
  stage,
  unit,
  logs,
}: {
  stage: Stage;
  unit: string | null;
  logs: any[];
}) {
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" variant="outline">View details</Button></DialogTrigger>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{stage.name} details</DialogTitle>
          <DialogDescription>Quantity updates, verification history, and stage payment calculation.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-4">
          <Stat label="Target" value={`${stage.target_quantity ?? "—"} ${unit ?? ""}`} />
          <Stat label="Reported" value={`${stage.reported_quantity} ${unit ?? ""}`} />
          <Stat label="Verified" value={`${stage.verified_quantity} ${unit ?? ""}`} />
          <Stat label="Remaining" value={`${Math.max(0, Number(stage.target_quantity ?? 0) - Number(stage.reported_quantity ?? 0))} ${unit ?? ""}`} />
        </div>
        <ProgressBar label="Verified quantity" value={percentOf(stage.verified_quantity, stage.target_quantity)} />
        <div className="grid gap-3 rounded-lg border border-border bg-muted/40 p-4 text-sm sm:grid-cols-4">
          <div><span className="text-muted-foreground">Stage amount</span><div className="num font-semibold">{inr(stage.amount)}</div></div>
          <div><span className="text-muted-foreground">Earned</span><div className="num font-semibold">{inr(stage.earned_amount)}</div></div>
          <div><span className="text-muted-foreground">Paid</span><div className="num font-semibold">{inr(stage.paid_amount)}</div></div>
          <div><span className="text-muted-foreground">Ready to pay</span><div className="num font-semibold text-warning-foreground">{inr(stage.ready_to_pay)}</div></div>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Quantity update history</h3>
          {logs.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No quantity updates yet.</p> : (
            <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
              {logs.map((log) => (
                <li key={log.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                  <div><p className="num font-medium">{log.completed_quantity} {unit ?? ""} completed</p><p className="text-muted-foreground">{log.notes}</p></div>
                  <div className="text-right"><p>{fmtDate(log.progress_date)}</p><p className="text-xs text-muted-foreground">{log.verified ? "Verified" : "Pending verification"}</p></div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StageCard({
  stage: s,
  unit,
  logs,
  names,
  onChange,
  contract,
}: {
  stage: Stage;
  unit: string | null;
  logs: any[];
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
          {me.canSeeFinancial && (
            <div className="text-xs text-muted-foreground">
              {s.amount_type === "percent" ? `${s.amount_value}% of contract` : "Fixed amount"}
            </div>
          )}
        </div>
        {me.canSeeFinancial ? (
          <>
            <div className="font-semibold">{inr(s.amount)}</div>
            <StatusBadge status={s.status} />
          </>
        ) : (
          <SiteStageStatus stage={s} />
        )}
      </div>
      <div className="space-y-4 border-b border-border bg-muted/20 p-4">
        <ProgressBar label={`Quantity completion · ${s.reported_quantity} / ${s.target_quantity ?? "—"} ${unit ?? ""}`} value={s.progress_percent} />
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div><span className="text-muted-foreground">Target</span><div className="num font-semibold">{s.target_quantity ?? "—"} {unit}</div></div>
          <div><span className="text-muted-foreground">Reported</span><div className="num font-semibold">{s.reported_quantity} {unit}</div></div>
          <div><span className="text-muted-foreground">Remaining</span><div className="num font-semibold">{Math.max(0, Number(s.target_quantity ?? 0) - Number(s.reported_quantity ?? 0))} {unit}</div></div>
        </div>
        {me.canSeeFinancial && (
          <div className="grid gap-3 border-t border-border pt-3 text-sm sm:grid-cols-3">
            <div><span className="text-muted-foreground">Earned</span><div className="num font-semibold">{inr(s.earned_amount)}</div></div>
            <div><span className="text-muted-foreground">Paid</span><div className="num font-semibold">{inr(s.paid_amount)}</div></div>
            <div><span className="text-muted-foreground">Ready to pay</span><div className="num font-semibold text-warning-foreground">{inr(s.ready_to_pay)}</div></div>
          </div>
        )}
      </div>
      <div className="space-y-1 p-4">
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">No checklist conditions for this stage.</p>
        )}
        {items.map((i) => (
          <div
            key={i.id}
            className="flex items-center gap-3 rounded-sm px-2 py-1.5"
          >
            <div className="min-w-0 flex-1 text-sm">
              {i.label}
              {!i.mandatory && <span className="ml-2 text-xs text-muted-foreground">Optional</span>}
              {i.verified && (
                <div className="text-xs text-muted-foreground">
                  Verified by {names?.get(i.verified_by ?? "")}
                </div>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={i.completed}
                disabled={!me.canCompleteWork || frozen || (i.verified && !me.canVerify)}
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
                onClick={() => {
                  if (confirm(`Delete "${i.label}" from this stage?`)) void removeItem(i.id);
                }}
                className="text-muted-foreground hover:text-destructive"
                aria-label={`Delete ${i.label}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
      <StageRemarks stageId={s.id} remarks={s.remarks} names={names} onChange={onChange} />
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/50 p-3 empty:hidden">
        {me.isSiteSupervisor && <StageQuantityEntry stage={s} unit={unit} onDone={onChange} />}
        {me.canSeeFinancial && <StageDetailsDialog stage={s} unit={unit} logs={logs} />}
        {me.canPay && <StagePaymentDialog stage={s} onDone={onChange} />}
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
        {me.canManage && !frozen && (
          <>
            <StageDialog workId="" stage={s} contract={contract} nextSeq={s.seq} onDone={onChange} />
            <Button size="sm" variant="ghost" onClick={() => void deleteStage()}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        )}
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

function Activity({ workId, names }: { workId: string; names: Map<string, string> | undefined }) {
  const [showAll, setShowAll] = useState(false);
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
  const shown = showAll ? data : data.slice(0, 5);
  return data.length ? (
    <div className="rounded-md border border-border bg-card">
      {shown.map((event) => (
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
      {data.length > 5 && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full rounded-t-none"
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Show less" : `Show all ${data.length}`}
        </Button>
      )}
    </div>
  ) : (
    <Empty>No activity yet.</Empty>
  );
}
