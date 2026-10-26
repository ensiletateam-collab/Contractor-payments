import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, CircleDollarSign, ClipboardCheck, Search, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useWorksFull, type WorkFull } from "@/lib/queries";
import { useMe } from "@/hooks/use-me";
import { errMsg, inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { PayDialog } from "./works.$workId";

export const Route = createFileRoute("/_authenticated/approvals")({
  head: () => ({ meta: [{ title: "Approvals & payments — Contractor payments" }] }),
  component: Approvals,
});

function Approvals() {
  const { data: works = [], isLoading, error } = useWorksFull();
  const me = useMe();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return works.flatMap((work) => work.stages.map((stage) => ({ work, stage })))
      .filter(({ work, stage }) => {
        if (stage.status !== "eligible" && stage.status !== "approved") return false;
        return !term || [
          work.projects?.name,
          work.title,
          work.contractors?.name,
          work.work_categories?.name,
          stage.name,
          `stage ${stage.seq}`,
        ].filter(Boolean).join(" ").toLocaleLowerCase().includes(term);
      })
      .sort((a, b) => a.stage.seq - b.stage.seq || a.work.title.localeCompare(b.work.title));
  }, [works, search]);

  const eligible = rows.filter(({ stage }) => stage.status === "eligible");
  const approved = rows.filter(({ stage }) => stage.status === "approved");
  const eligibleAmount = eligible.reduce((sum, row) => sum + Number(row.stage.amount), 0);
  const approvedAmount = approved.reduce((sum, row) => sum + Number(row.stage.amount), 0);

  async function approve(stageId: string) {
    setApprovingId(stageId);
    const { error } = await supabase.rpc("approve_stage", { _stage_id: stageId });
    if (error) toast.error(errMsg(error));
    else toast.success("Stage approved for payment");
    await qc.invalidateQueries();
    setApprovingId(null);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approvals & pay"
        subtitle="Move verified work through approval and payment with a clear view of each action queue."
      />

      <section aria-label="Approval and payment queue summary" className="grid gap-4 lg:grid-cols-2">
        <QueueSummary
          label="Awaiting approval"
          description="Verified stages ready for an approver to review."
          count={eligible.length}
          amount={eligibleAmount}
          icon={<ClipboardCheck className="h-5 w-5" />}
          tone="warning"
        />
        <QueueSummary
          label="Ready for payment"
          description="Approved stages awaiting payment processing."
          count={approved.length}
          amount={approvedAmount}
          icon={<Wallet className="h-5 w-5" />}
          tone="info"
        />
      </section>

      <section className="rounded-lg border border-border bg-card p-4 sm:p-5" aria-label="Search action queues">
        <div className="mb-3">
          <h2 className="font-semibold">Action queues</h2>
          <p className="mt-1 text-sm text-muted-foreground">Review eligible stages or record payment for approved work.</p>
        </div>
        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search approval and payment queues"
            className="pl-9"
            placeholder="Search project, work, contractor, or stage…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </section>

      {isLoading ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">Loading approval queues…</div>
      ) : error ? (
        <div className="rounded-lg border border-destructive/30 bg-card p-8 text-center text-sm text-destructive">Approval queues could not be loaded. Please refresh and try again.</div>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <QueuePanel
            title="Awaiting approval"
            caption="Confirm the verified stage before it moves to payment."
            icon={<ClipboardCheck className="h-4 w-4" />}
            rows={eligible}
            emptyTitle={search ? "No matching stages" : "Approval queue is clear"}
            emptyDescription={search ? "Try another search term." : "Stages become available here after checklist verification."}
            canAct={me.canApprove}
            actionLabel="Approve stage"
            actionIcon={<Check className="mr-1.5 h-4 w-4" />}
            busyId={approvingId}
            onApprove={approve}
          />
          <QueuePanel
            title="Ready for payment"
            caption="Record payment for stages approved by an authorized reviewer."
            icon={<CircleDollarSign className="h-4 w-4" />}
            rows={approved}
            emptyTitle={search ? "No matching stages" : "No payments waiting"}
            emptyDescription={search ? "Try another search term." : "Approved stages will appear here when they are ready to pay."}
            canAct={me.canPay}
            actionLabel="Record payment"
            onPay={(row) => <PayDialog stageId={row.stage.id} amount={Number(row.stage.amount)} onDone={() => qc.invalidateQueries()} />}
          />
        </div>
      )}
    </div>
  );
}

type QueueRow = { work: WorkFull; stage: WorkFull["stages"][number] };

function QueueSummary({
  label,
  description,
  count,
  amount,
  icon,
  tone,
}: {
  label: string;
  description: string;
  count: number;
  amount: number;
  icon: ReactNode;
  tone: "warning" | "info";
}) {
  const borderStyle = tone === "warning" ? "border-l-warning" : "border-l-info";
  const iconStyle = tone === "warning" ? "text-warning-foreground" : "text-info";
  return (
    <div className={`rounded-lg border border-border border-l-4 ${borderStyle} bg-card p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{count.toLocaleString()}</p>
        </div>
        <span className={`rounded-md bg-muted p-2 ${iconStyle}`}>{icon}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-2 border-t border-border pt-3">
        <p className="text-xs text-muted-foreground">{description}</p>
        <p className="num text-sm font-semibold">{inr(amount)}</p>
      </div>
    </div>
  );
}

function QueuePanel({
  title,
  caption,
  icon,
  rows,
  emptyTitle,
  emptyDescription,
  canAct,
  actionLabel,
  actionIcon,
  busyId,
  onApprove,
  onPay,
}: {
  title: string;
  caption: string;
  icon: ReactNode;
  rows: QueueRow[];
  emptyTitle: string;
  emptyDescription: string;
  canAct: boolean;
  actionLabel: string;
  actionIcon?: ReactNode;
  busyId?: string | null;
  onApprove?: (stageId: string) => void;
  onPay?: (row: QueueRow) => ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card" aria-label={title}>
      <div className="flex items-start justify-between gap-3 border-b border-border bg-muted/30 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 rounded-md border border-border bg-background p-2 text-primary">{icon}</span>
          <div>
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{caption}</p>
          </div>
        </div>
        <span className="rounded-full border border-border bg-background px-2.5 py-1 text-xs font-semibold tabular-nums">{rows.length}</span>
      </div>

      {rows.length === 0 ? (
        <div className="p-8 text-center sm:p-10">
          <Check className="mx-auto h-7 w-7 text-muted-foreground" />
          <h3 className="mt-3 font-medium">{emptyTitle}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{emptyDescription}</p>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {rows.map((row) => (
            <article key={row.stage.id} className="p-4 transition-colors hover:bg-muted/20 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">{row.work.projects?.name ?? "Project"}</span>
                    <StatusBadge status={row.stage.status} />
                  </div>
                  <Link to="/works/$workId" params={{ workId: row.work.id }} className="mt-2 block truncate font-semibold hover:text-primary hover:underline">
                    {row.work.title}
                  </Link>
                  <p className="mt-1 text-sm text-muted-foreground">Stage {row.stage.seq}: {row.stage.name}</p>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {row.work.contractors?.name ?? "No contractor"}
                    {row.work.work_categories?.name ? ` · ${row.work.work_categories.name}` : ""}
                  </p>
                </div>
                <p className="num whitespace-nowrap text-lg font-semibold">{inr(row.stage.amount)}</p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">{row.work.sequential ? "Sequential stage" : "Independent stage"}</span>
                {canAct ? (
                  onApprove ? (
                    <Button size="sm" onClick={() => onApprove(row.stage.id)} disabled={busyId === row.stage.id}>
                      {actionIcon}{busyId === row.stage.id ? "Approving…" : actionLabel}
                    </Button>
                  ) : onPay?.(row)
                ) : (
                  <span className="text-xs text-muted-foreground">Waiting for an authorized team member</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
