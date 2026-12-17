import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Panel, ProgressBar, Empty, WorkStatusBadge } from "@/components/page-header";
import { PayExplanation, PaySplit } from "@/components/pay-breakdown";
import { StageRemarks, type StageRemark } from "@/components/stage-remarks";
import { useMe } from "@/hooks/use-me";
import { useProfiles, workAmounts } from "@/lib/queries";
import { stagePay, waitingAmount, wholeWorkStage } from "@/lib/stage-pay";
import { PaymentActions, ProgressActions, WorkActions } from "@/components/admin-actions";
import { PoDetails } from "@/components/po-details";
import type { PurchaseOrder } from "@/lib/po-import";
import { PaymentDialog, PaymentTypeBadge, StagePaymentDialog } from "@/components/payment-dialog";
import {
  ACTION_LABELS,
  errMsg,
  fmtDate,
  fmtDateTime,
  inr,
  inrExact,
  localToday,
  money,
  PAYMENT_MODES,
  type StageStatus,
} from "@/lib/format";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { ChevronDown, Download, Plus, Trash2 } from "lucide-react";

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
  is_advance?: boolean;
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
  reported_quantity?: number | null;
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
  if (workError && !work) return <Empty>This work could not be loaded: {errMsg(workError)}</Empty>;
  if (!work)
    return (
      <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Loading work…
      </div>
    );
  const stages = [...work.stages].sort((a, b) => a.seq - b.seq);
  const amounts = workAmounts(work);
  const refresh = () => void qc.invalidateQueries();
  const waiting = waitingAmount(work);
  const contract = Number(work.contract_amount ?? 0);
  const staged = stages.reduce((sum, stage) => sum + Number(stage.amount ?? 0), 0);
  const highest = (logs: ProgressLog[]) =>
    Math.max(0, ...logs.map((log) => Number(log.completed_quantity ?? 0)));
  // A work without payment stages is shown as one row covering the whole work.
  const rows: Stage[] = stages.length
    ? stages
    : [
        {
          ...wholeWorkStage(work),
          id: "",
          work_id: work.id,
          seq: 1,
          name: "Whole work",
          amount_type: null,
          amount_value: null,
          target_quantity: work.quantity,
          reported_quantity: highest(progressLogs),
          verified_quantity: highest(progressLogs.filter((log) => log.verified)),
          status: "pending",
          checklist_items: [],
          remarks: [],
        } as unknown as Stage,
      ];
  const stageList = (
    <div className="space-y-3">
      {rows.map((stage) => (
        <StageRow
          key={stage.id || "work"}
          stage={stage}
          unit={work.unit}
          workRate={Number(work.quantity) > 0 ? contract / Number(work.quantity) : 0}
          logs={progressLogs.filter((log) => (log.stage_id ?? "") === stage.id)}
          names={names}
          onChange={refresh}
          contract={contract}
        />
      ))}
    </div>
  );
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
                  void navigate({
                    to: "/projects/$projectId",
                    params: { projectId: work.project_id },
                    replace: true,
                  })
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
      {me.canSeeFinancial && (
        <section
          aria-label="Payment summary"
          className="mb-5 rounded-lg border border-border bg-card p-4 shadow-xs sm:p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Contract <b className="num font-semibold text-foreground">{money(contract)}</b>
              {work.quantity != null && contract > 0 && (
                <span className="num">
                  {" "}
                  = {Number(work.quantity).toLocaleString("en-IN")} {work.unit} ×{" "}
                  {money(contract / Number(work.quantity))}
                </span>
              )}
            </p>
            {me.canPay && <PaymentDialog work={work} onDone={refresh} />}
          </div>
          <PaySplit
            large
            paid={amounts.paid}
            ready={amounts.ready}
            later={Math.max(0, amounts.balance - amounts.ready)}
            laterHint={amounts.balance > amounts.ready ? "for remaining work" : undefined}
          />
          {(waiting > 0 || amounts.openAdvance > 0) && (
            <div className="mt-4 space-y-1 border-t border-border pt-3 text-sm">
              {waiting > 0 && (
                <p>
                  <b className="num font-semibold">{money(waiting)}</b> more to pay once Head of
                  Operations verifies the new quantity.
                </p>
              )}
              {amounts.openAdvance > 0 && (
                <p>
                  <b className="num font-semibold">{money(amounts.openAdvance)}</b> was paid in
                  advance. It is deducted as work is verified.
                </p>
              )}
            </div>
          )}
        </section>
      )}
      <Tabs defaultValue="stages">
        <div className="overflow-x-auto">
          <TabsList>
            <TabsTrigger value="stages">Stages</TabsTrigger>
            <TabsTrigger value="updates">Site updates</TabsTrigger>
            {me.canSeeFinancial && (
              <>
                <TabsTrigger value="payments">Payments</TabsTrigger>
                <TabsTrigger value="po">PO</TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </>
            )}
          </TabsList>
        </div>
        <TabsContent value="stages" className="mt-4">
          {stageList}
          {me.canSeeFinancial && stages.length > 0 && contract - staged >= 1 && (
            <p className="mt-3 text-sm text-muted-foreground">
              {money(contract - staged)} of the contract is not in any stage yet.
            </p>
          )}
        </TabsContent>
        <TabsContent value="updates" className="mt-4">
          <Panel>
            <ProgressHistory
              unit={work.unit}
              logs={progressLogs}
              names={names}
              canVerify={me.canVerify}
              onDone={refresh}
            />
          </Panel>
        </TabsContent>
        {me.canSeeFinancial && (
          <>
            <TabsContent value="payments" className="mt-4">
              <Panel>
                {payments.length === 0 ? (
                  <p className="p-8 text-center text-sm text-muted-foreground">
                    No payments recorded yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {payments.map((payment) => (
                      <li
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm sm:px-5"
                      >
                        <div className="min-w-0">
                          <p className="num font-medium">{inrExact(payment.amount)}</p>
                          <p className="mt-0.5 break-words text-xs text-muted-foreground">
                            {fmtDate(payment.paid_on)} ·{" "}
                            {PAYMENT_MODES[payment.mode] ?? payment.mode}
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
            </TabsContent>
            <TabsContent value="po" className="mt-4">
              <Panel title="Purchase order" actions={<PoLink path={work.po_document_path} />}>
                <div className="p-4 sm:p-5">
                  {work.po_details ? (
                    <PoDetails po={work.po_details} />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No details were read from a PO for this work.
                    </p>
                  )}
                </div>
              </Panel>
            </TabsContent>
            <TabsContent value="activity" className="mt-4">
              <Activity workId={workId} names={names} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

type ProgressLog = {
  id: string;
  stage_id?: string | null;
  stage_name?: string | null;
  completed_quantity: number | null;
  progress_percent: number;
  progress_date: string;
  notes: string;
  photo_paths: string[];
  created_by: string;
  verified: boolean;
};

async function verifyProgress(logId: string, onDone: () => void) {
  const { error } = await supabase.rpc("verify_work_progress", { _log_id: logId, _value: true });
  if (error) toast.error(errMsg(error));
  else toast.success("Quantity verified");
  onDone();
}

const percentOf = (completed: unknown, total: unknown) =>
  Number(total) > 0
    ? Math.min(100, Math.round((Number(completed ?? 0) / Number(total)) * 10000) / 100)
    : 0;

function ProgressHistory({
  logs,
  names,
  unit,
  canVerify,
  onDone,
}: {
  logs: ProgressLog[];
  names: Map<string, string> | undefined;
  unit: string | null;
  canVerify: boolean;
  onDone: () => void;
}) {
  const me = useMe();
  if (!logs.length)
    return (
      <p className="p-8 text-center text-sm text-muted-foreground">No progress updates yet.</p>
    );
  return (
    <ul className="divide-y divide-border">
      {logs.map((log) => (
        <li
          key={log.id}
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm sm:px-5"
        >
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {log.completed_quantity != null
                ? `${log.completed_quantity} ${unit ?? ""} completed`
                : `${log.progress_percent}% completed`}
            </p>
            {log.stage_name && (
              <p className="text-xs font-medium text-primary">Stage: {log.stage_name}</p>
            )}
            <p className="mt-0.5 break-words">{log.notes}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {fmtDate(log.progress_date)} · {names?.get(log.created_by) ?? "Site team"}
            </p>
            {log.photo_paths?.length > 0 && <ProgressPhotos paths={log.photo_paths} />}
          </div>
          {log.verified ? (
            <WorkStatusBadge status="verified" />
          ) : canVerify ? (
            <Button size="sm" variant="outline" onClick={() => void verifyProgress(log.id, onDone)}>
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
      const { data, error } = await supabase.storage
        .from("contractor-po-documents")
        .createSignedUrls(paths, 3600);
      if (error) throw error;
      return data.flatMap((item) => (item.signedUrl ? [item.signedUrl] : []));
    },
  });
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {urls.map((url, index) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          <img
            src={url}
            alt={`Site photo ${index + 1}`}
            loading="lazy"
            className="h-16 w-16 rounded-md border border-border object-cover"
          />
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

/** One status per stage. People who cannot see payments see site work only. */
function stageStatus(stage: Stage, canSeeFinancial: boolean) {
  const pay = stagePay(stage);
  if (stage.status === "rejected") return "sent_back";
  if (canSeeFinancial) {
    if (pay.amount > 0 && pay.paid >= pay.amount) return "fully_paid";
    if (pay.ready > 0) return "ready_to_pay";
  }
  if (pay.waitingQuantity > 0) return "pending_verification";
  if (stage.is_advance) return null;
  if (pay.target > 0 && pay.verified >= pay.target) return "completed";
  return pay.reported > 0 ? "in_progress" : "not_started";
}

function QuantityEntry({
  stage,
  unit,
  onDone,
}: {
  stage: Stage;
  unit: string | null;
  onDone: () => void;
}) {
  const { reported, target } = stagePay(stage);
  const [quantity, setQuantity] = useState("");
  const [saving, setSaving] = useState(false);
  const entered = Number(quantity || 0);
  const tooLow = quantity !== "" && entered <= reported;
  const tooHigh = target > 0 && entered > target;
  const inputId = `quantity-${stage.id || "work"}`;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    const { error } = await supabase.from("work_progress_logs").insert({
      work_id: stage.work_id,
      stage_id: stage.id || null,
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
    toast.success(`${stage.name}: ${entered} ${unit ?? ""} saved`);
    setQuantity("");
    onDone();
  }

  if (target > 0 && reported >= target) return null;
  return (
    <form onSubmit={(event) => void save(event)} className="space-y-1.5">
      <Label htmlFor={inputId}>Total completed so far{unit ? ` (${unit})` : ""}</Label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          type="number"
          inputMode="decimal"
          min={0}
          step="0.001"
          className="max-w-48"
          placeholder={String(reported)}
          aria-describedby={`${inputId}-hint`}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          required
        />
        <Button type="submit" disabled={saving || quantity === "" || tooLow || tooHigh}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
      <p id={`${inputId}-hint`} className="text-xs text-muted-foreground">
        {tooHigh
          ? `The total for this stage is ${target} ${unit ?? ""}.`
          : tooLow
            ? `${reported} ${unit ?? ""} is already saved. Enter the new total, not only today's work.`
            : quantity !== ""
              ? `${Math.round((entered - reported) * 1000) / 1000} ${unit ?? ""} new, ${Math.round((target - entered) * 1000) / 1000} ${unit ?? ""} left after this.`
              : "Enter the total, including earlier work."}
      </p>
    </form>
  );
}

function StageRow({
  stage: s,
  unit,
  workRate,
  logs,
  names,
  onChange,
  contract,
}: {
  stage: Stage;
  unit: string | null;
  workRate: number;
  logs: ProgressLog[];
  names: Map<string, string> | undefined;
  onChange: () => void;
  contract: number;
}) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const pay = stagePay(s);
  const status = stageStatus(s, me.canSeeFinancial);
  // Stages with nothing to do now are kept to a line or two.
  const started = Boolean(s.is_advance) || pay.reported > 0 || pay.paid > 0 || pay.ready > 0;
  const settled = pay.amount > 0 && pay.paid >= pay.amount;
  const items = [...s.checklist_items].sort((a, b) => a.seq - b.seq);
  const frozen = s.status === "approved" || s.status === "paid";
  // Quantities are running totals, so verifying the highest one covers the rest.
  const toVerify = logs
    .filter((log) => !log.verified && Number(log.completed_quantity ?? 0) > pay.verified)
    .sort((a, b) => Number(b.completed_quantity) - Number(a.completed_quantity))[0];
  const detailsId = `stage-details-${s.id}`;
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
    <article
      aria-label={s.name}
      className="overflow-hidden rounded-lg border border-border bg-card shadow-xs"
    >
      <div className="grid grid-cols-1 gap-3 p-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 break-words font-semibold">
            {s.id && <span className="num mr-2 text-muted-foreground">{s.seq}.</span>}
            {s.name}
            {me.canSeeFinancial && (
              <span className="num ml-2 text-sm font-normal text-muted-foreground">
                {pay.percent != null ? `${pay.percent}% = ` : ""}
                {money(pay.amount)}
              </span>
            )}
          </h2>
          <div className="ml-auto flex items-center gap-2">
            {status && <WorkStatusBadge status={status} />}
            {s.id && (
              <Button
                size="sm"
                variant="ghost"
                className="-mr-2 px-2 text-muted-foreground"
                aria-expanded={open}
                aria-controls={detailsId}
                onClick={() => setOpen(!open)}
              >
                {items.length > 0
                  ? `Checklist ${items.filter((item) => item.completed).length}/${items.length}`
                  : "Checklist"}
                {" · "}
                {s.remarks.length > 0
                  ? `${s.remarks.length} ${s.remarks.length === 1 ? "remark" : "remarks"}`
                  : "Remarks"}
                <ChevronDown
                  className={`ml-1 h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
                />
              </Button>
            )}
          </div>
        </div>

        {!s.is_advance && pay.target > 0 && (started || !me.canSeeFinancial) && (
          <div>
            <p className="num mb-1 text-sm">
              <b className="font-semibold">{pay.reported.toLocaleString("en-IN")}</b> of{" "}
              {pay.target.toLocaleString("en-IN")} {unit} done
              <span className="text-muted-foreground">
                {" "}
                · {pay.remainingQuantity.toLocaleString("en-IN")} {unit} left
              </span>
            </p>
            <ProgressBar
              label={`${s.name} completed`}
              value={percentOf(pay.reported, pay.target)}
            />
          </div>
        )}

        {me.canSeeFinancial && !started && (
          <p className="num text-sm text-muted-foreground">
            {pay.target.toLocaleString("en-IN")} {unit} to do · {money(pay.later)} balance
          </p>
        )}
        {me.canSeeFinancial && started && !settled && (
          <>
            <PayExplanation stage={s} unit={unit} workRate={workRate} />
            {/* For a work without stages, the summary above already shows this. */}
            {s.id && (
              <PaySplit
                paid={pay.paid}
                ready={pay.ready}
                later={pay.later}
                laterHint={
                  pay.later > 0 && pay.target > pay.verified
                    ? `for ${(Math.round((pay.target - pay.verified) * 1000) / 1000).toLocaleString("en-IN")} ${unit ?? ""}`
                    : undefined
                }
              />
            )}
          </>
        )}

        {me.isSiteSupervisor && !s.is_advance && (
          <QuantityEntry stage={s} unit={unit} onDone={onChange} />
        )}

        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          {me.canVerify && toVerify && (
            <Button size="sm" onClick={() => void verifyProgress(toVerify.id, onChange)}>
              Verify {Number(toVerify.completed_quantity).toLocaleString("en-IN")} {unit}
            </Button>
          )}
          {me.canPay && s.id && <StagePaymentDialog stage={s} onDone={onChange} />}
          {s.status === "eligible" && me.canApprove && (
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const { error } = await supabase.rpc("approve_stage", { _stage_id: s.id });
                if (error) toast.error(errMsg(error));
                else toast.success("Stage approved");
                onChange();
              }}
            >
              Approve stage
            </Button>
          )}
        </div>
      </div>

      {open && (
        <div id={detailsId} className="border-t border-border">
          <div className="space-y-1 p-4">
            {items.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No checklist conditions for this stage.
              </p>
            )}
            {items.map((i) => (
              <div key={i.id} className="flex items-center gap-3 rounded-sm px-2 py-1.5">
                <div className="min-w-0 flex-1 text-sm">
                  {i.label}
                  {!i.mandatory && (
                    <span className="ml-2 text-xs text-muted-foreground">Optional</span>
                  )}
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
          {me.canManage && !frozen && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/50 p-3">
              <StageDialog
                workId=""
                stage={s}
                contract={contract}
                nextSeq={s.seq}
                onDone={onChange}
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${s.name}`}
                onClick={() => void deleteStage()}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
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
        await supabase.from("checklist_items").insert(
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
