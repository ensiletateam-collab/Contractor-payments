import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Briefcase, CircleDollarSign, Clock3, HandCoins, Scale, Search, Wallet } from "lucide-react";
import { Empty, PageHeader, Panel, ProgressBar, Stat } from "@/components/page-header";
import { PaymentDialog } from "@/components/payment-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/use-me";
import { errMsg, fmtDate, inr } from "@/lib/format";
import { summarize, useWorksFull, workAmounts } from "@/lib/queries";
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
        return { work, amounts, completed: amounts.contract > 0 && amounts.balance <= 0 };
      })
      // Work that can be paid now comes first.
      .sort((a, b) => b.amounts.ready - a.amounts.ready || b.amounts.balance - a.amounts.balance),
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
      <PageHeader title="Work payments" subtitle="Amounts are calculated from the quantity completed and verified on site." />

      <section aria-label="Payment summary" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Contract value" value={inr(totals.contract)} icon={Briefcase} />
        <Stat label="Earned from verified work" value={inr(totals.earned)} tone="info" icon={Wallet} />
        <Stat label="Paid" value={inr(totals.paid)} tone="success" icon={CircleDollarSign} />
        <Stat label="To pay now" value={inr(totals.ready)} tone="warning" icon={Clock3} />
        <Stat label="Advance not yet earned" value={inr(totals.openAdvance)} icon={HandCoins} />
        <Stat label="Pending balance" value={inr(totals.balance)} icon={Scale} />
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
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[1040px] text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-3 font-medium">Work</th>
                  <th className="w-52 px-4 py-3 font-medium">Verified work</th>
                  <th className="px-4 py-3 text-right font-medium">Contract</th>
                  <th className="px-4 py-3 text-right font-medium">Earned</th>
                  <th className="px-4 py-3 text-right font-medium">Paid</th>
                  <th className="px-4 py-3 text-right font-medium">To pay now</th>
                  <th className="px-4 py-3 text-right font-medium">Pending balance</th>
                  <th className="px-5 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map(({ work, amounts }) => {
                  const verified = Number(work.verified_quantity ?? 0);
                  const reported = work.reported_quantity == null ? null : Number(work.reported_quantity);
                  return (
                    <tr key={work.id} className="align-top hover:bg-muted/40">
                      <td className="px-5 py-4">
                        <Link to="/works/$workId" params={{ workId: work.id }} className="font-medium hover:text-primary hover:underline">{work.title}</Link>
                        <p className="mt-0.5 text-xs text-muted-foreground">{work.projects?.name} · {work.contractors?.name}</p>
                      </td>
                      <td className="px-4 py-4">
                        <ProgressBar label={`${work.title} verified work`} value={amounts.contract > 0 ? (amounts.earned / amounts.contract) * 100 : 0} />
                        {work.quantity != null && <p className="num mt-1 text-xs text-muted-foreground">{verified} of {Number(work.quantity)} {work.unit}</p>}
                        {reported != null && reported !== verified && (
                          <Link to="/works/$workId" params={{ workId: work.id }} className="num mt-1 block text-xs font-medium text-info hover:underline">
                            {reported} {work.unit} reported, not verified
                          </Link>
                        )}
                      </td>
                      <td className="num px-4 py-4 text-right">{inr(amounts.contract)}</td>
                      <td className="num px-4 py-4 text-right">{inr(amounts.earned)}</td>
                      <td className="num px-4 py-4 text-right">
                        <span className="text-success">{inr(amounts.paid)}</span>
                        {Number(work.advance_amount) > 0 && <p className="mt-0.5 whitespace-nowrap text-xs text-muted-foreground">Advance {inr(work.advance_amount)}</p>}
                        {work.last_paid_on && <p className="mt-0.5 whitespace-nowrap text-xs text-muted-foreground">Last {fmtDate(work.last_paid_on)}</p>}
                      </td>
                      <td className="num px-4 py-4 text-right font-semibold">{inr(amounts.ready)}</td>
                      <td className="num px-4 py-4 text-right">{inr(amounts.balance)}</td>
                      <td className="px-5 py-3 text-right">
                        {me.canPay && <PaymentDialog work={work} onDone={() => void qc.invalidateQueries()} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
