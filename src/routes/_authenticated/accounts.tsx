import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Briefcase, CircleDollarSign, Clock3, Scale, Search } from "lucide-react";
import { Empty, PageHeader, Panel, Stat } from "@/components/page-header";
import { PayExplanation, PaySplit } from "@/components/pay-breakdown";
import { PaymentDialog } from "@/components/payment-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/use-me";
import { errMsg, fmtDate, inr, money } from "@/lib/format";
import { summarize, useWorksFull, workAmounts } from "@/lib/queries";
import { stagePay, waitingAmount, wholeWorkStage } from "@/lib/stage-pay";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/accounts")({
  head: () => ({ meta: [{ title: "Work payments — Contractor payments" }] }),
  component: Accounts,
});

const TABS = [
  ["pending", "Pending"],
  ["completed", "Completed"],
  ["all", "All"],
] as const;
type Tab = (typeof TABS)[number][0];

function Accounts() {
  const me = useMe();
  const qc = useQueryClient();
  const { data: works = [], isLoading, error } = useWorksFull();
  const [tab, setTab] = useState<Tab>("pending");
  const [search, setSearch] = useState("");

  const rows = useMemo(
    () => works
      .map((work) => {
        const amounts = workAmounts(work);
        return { work, amounts, waiting: waitingAmount(work), completed: amounts.contract > 0 && amounts.balance <= 0 };
      })
      // Work that can be paid now comes first, then work waiting for verification.
      .sort((a, b) => b.amounts.ready - a.amounts.ready || b.waiting - a.waiting || b.amounts.balance - a.amounts.balance),
    [works],
  );
  const counts: Record<Tab, number> = {
    pending: rows.filter((row) => !row.completed).length,
    completed: rows.filter((row) => row.completed).length,
    all: rows.length,
  };
  const needle = search.trim().toLowerCase();
  const visible = rows.filter(
    ({ work, completed }) =>
      (tab === "all" || (tab === "completed") === completed) &&
      (!needle || [work.title, work.projects?.name, work.contractors?.name].some((value) => value?.toLowerCase().includes(needle))),
  );
  const totals = summarize(works);

  if (!me.canSeeFinancial) return <Empty>Payment information is available only to authorized roles.</Empty>;

  return (
    <div className="space-y-6">
      <PageHeader title="Work payments" subtitle="How much to pay for the work completed on site" />

      <section aria-label="Payment summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pay now" value={inr(totals.ready)} icon={Clock3} />
        <Stat label="Waiting for verification" value={inr(rows.reduce((sum, row) => sum + row.waiting, 0))} icon={Briefcase} />
        <Stat label="Paid" value={inr(totals.paid)} tone="success" icon={CircleDollarSign} />
        <Stat label="Contract balance" value={inr(totals.balance)} icon={Scale} />
      </section>

      <Panel>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="Filter by payment status">
            {TABS.map(([value, label]) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={tab === value}
                className={cn("flex-1", tab === value && "bg-card shadow-xs hover:bg-card")}
                onClick={() => setTab(value)}
              >
                {label} <span className="num text-muted-foreground">{counts[value]}</span>
              </Button>
            ))}
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search work payments" className="pl-9" placeholder="Search work, project or contractor" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </div>

        {isLoading ? (
          <p className="p-10 text-center text-sm text-muted-foreground">Loading work payments…</p>
        ) : error ? (
          <p className="p-10 text-center text-sm text-destructive">Work payments could not be loaded: {errMsg(error)}</p>
        ) : visible.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">
            {needle ? "No matching work." : tab === "completed" ? "No work is fully paid yet." : tab === "pending" ? "No payments are pending." : "No contractor work has been added yet."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map(({ work, amounts, waiting }) => {
              const all = work.stages.length ? work.stages : [{ ...wholeWorkStage(work), id: work.id, name: "Whole work" }];
              // Only stages where something has to be done; the rest is on the work page.
              const active = all.filter((stage) => {
                const pay = stagePay(stage);
                return pay.ready > 0 || pay.waiting > 0;
              });
              return (
                <li key={work.id} className="grid gap-4 p-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
                  <div className="min-w-0 space-y-3">
                    <div>
                      <Link to="/works/$workId" params={{ workId: work.id }} className="font-medium hover:text-primary hover:underline">{work.title}</Link>
                      <p className="mt-0.5 text-xs text-muted-foreground">{work.projects?.name} · {work.contractors?.name}</p>
                    </div>
                    {active.map((stage) => (
                      <div key={stage.id}>
                        <p className="text-xs font-medium text-muted-foreground">{stage.name}</p>
                        <PayExplanation
                          stage={stage}
                          unit={work.unit}
                          workRate={Number(work.quantity) > 0 ? amounts.contract / Number(work.quantity) : 0}
                        />
                      </div>
                    ))}
                    {active.length === 0 && (
                      <p className="text-sm text-muted-foreground">{amounts.balance <= 0 ? "Fully paid." : "Nothing to pay until more work is reported."}</p>
                    )}
                  </div>
                  <div className="space-y-3">
                    <PaySplit paid={amounts.paid} ready={amounts.ready} later={Math.max(0, amounts.balance - amounts.ready)} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="num text-xs text-muted-foreground">
                        Contract {money(amounts.contract)}
                        {waiting > 0 && <> · {money(waiting)} waiting for verification</>}
                        {amounts.openAdvance > 0 && <> · {money(amounts.openAdvance)} advance to deduct</>}
                        {work.last_paid_on && <> · Last paid {fmtDate(work.last_paid_on)}</>}
                      </p>
                      {waiting > 0 && me.canVerify && (
                        <Button size="sm" variant="outline" asChild>
                          <Link to="/works/$workId" params={{ workId: work.id }}>Review quantity</Link>
                        </Button>
                      )}
                      {me.canPay && <PaymentDialog work={work} onDone={() => void qc.invalidateQueries()} />}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
