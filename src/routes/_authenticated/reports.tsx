import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { downloadCsv, groupBy, summarize, useWorksFull, type WorkFull } from "@/lib/queries";
import { inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowDownToLine, BriefcaseBusiness, CircleDollarSign, Search, Wallet } from "lucide-react";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => ({ meta: [{ title: "Reports — Contractor payments" }] }),
  component: Reports,
});

type GroupBy = "project" | "category" | "contractor";

const GROUPS: Record<GroupBy, { label: string; name: (work: WorkFull) => string }> = {
  project: { label: "Project", name: (work) => work.projects?.name ?? "Unknown project" },
  category: { label: "Work category", name: (work) => work.work_categories?.name ?? "Uncategorised" },
  contractor: { label: "Contractor", name: (work) => work.contractors?.name ?? "Unknown contractor" },
};

function Reports() {
  const { data: works = [], isLoading } = useWorksFull();
  const [groupByKey, setGroupByKey] = useState<GroupBy>("project");
  const [search, setSearch] = useState("");
  const summary = summarize(works);
  const paidPercent = summary.contract > 0 ? Math.min(100, (summary.paid / summary.contract) * 100) : 0;
  const grouping = GROUPS[groupByKey];

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return [...groupBy(works, grouping.name).entries()]
      .map(([name, groupedWorks]) => ({ name, workCount: groupedWorks.length, ...summarize(groupedWorks) }))
      .filter((row) => row.name.toLowerCase().includes(needle))
      .sort((a, b) => b.contract - a.contract);
  }, [works, grouping, search]);

  function exportReport() {
    const filename = `contractor-payments-by-${groupByKey}.csv`;
    const csvRows: (string | number)[][] = [
      [grouping.label, "Works", "Contract", "Paid", "Approved unpaid", "Payment eligible", "Balance"],
      ...rows.map((row) => [row.name, row.workCount, row.contract, row.paid, row.approved, row.eligible, row.balance]),
    ];
    downloadCsv(filename, csvRows);
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Reports & analytics" subtitle="A clear view of contract value, payment progress, and outstanding balances." />

      <section aria-label="Payment summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard label="Total contract value" value={inr(summary.contract)} icon={<BriefcaseBusiness className="h-4 w-4" />} />
        <MetricCard label="Paid to date" value={inr(summary.paid)} icon={<CircleDollarSign className="h-4 w-4" />} tone="success" />
        <MetricCard label="Approved, unpaid" value={inr(summary.approved)} icon={<Wallet className="h-4 w-4" />} tone="info" />
        <MetricCard label="Payment eligible" value={inr(summary.eligible)} icon={<Wallet className="h-4 w-4" />} tone="warning" />
        <MetricCard label="Balance remaining" value={inr(summary.balance)} icon={<CircleDollarSign className="h-4 w-4" />} />
      </section>

      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Overall payment progress</h2>
            <p className="text-sm text-muted-foreground">{inr(summary.paid)} paid of {inr(summary.contract)} contracted</p>
          </div>
          <div className="text-right"><span className="text-2xl font-semibold">{paidPercent.toFixed(0)}%</span><span className="ml-1 text-sm text-muted-foreground">paid</span></div>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="Overall payment progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(paidPercent)}>
          <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${paidPercent}%` }} />
        </div>
        <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{works.length} works tracked</span><span>{inr(summary.balance)} balance</span></div>
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex flex-col gap-4 border-b border-border p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-semibold">Detailed breakdown</h2>
            <p className="text-sm text-muted-foreground">Compare contract and payment totals across your records.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={groupByKey} onValueChange={(value) => setGroupByKey(value as GroupBy)}>
              <SelectTrigger className="w-full sm:w-48" aria-label="Group report by"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="project">By project</SelectItem>
                <SelectItem value="category">By work category</SelectItem>
                <SelectItem value="contractor">By contractor</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative min-w-0 sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${grouping.label.toLowerCase()}s`} className="pl-9" aria-label={`Search by ${grouping.label.toLowerCase()}`} />
            </div>
            <Button variant="outline" onClick={exportReport} disabled={rows.length === 0}><ArrowDownToLine className="h-4 w-4" />Export CSV</Button>
          </div>
        </div>

        {isLoading ? <div className="p-8 text-center text-sm text-muted-foreground">Loading report…</div> : rows.length === 0 ? (
          <div className="p-10 text-center">
            <Search className="mx-auto h-7 w-7 text-muted-foreground" />
            <h3 className="mt-3 font-medium">{works.length ? "No matching records" : "No work data yet"}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{works.length ? "Adjust your search to see report results." : "Add project work to see payment summaries here."}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">{grouping.label}</th>
                  <th className="px-4 py-3 text-right">Works</th>
                  <th className="px-4 py-3 text-right">Contract</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Approved unpaid</th>
                  <th className="px-4 py-3 text-right">Eligible</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name} className="border-t border-border transition-colors hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium">{row.name}</td>
                    <td className="num px-4 py-3 text-right">{row.workCount}</td>
                    <td className="num px-4 py-3 text-right">{inr(row.contract)}</td>
                    <td className="num px-4 py-3 text-right text-success">{inr(row.paid)}</td>
                    <td className="num px-4 py-3 text-right">{inr(row.approved)}</td>
                    <td className="num px-4 py-3 text-right">{inr(row.eligible)}</td>
                    <td className="num px-4 py-3 text-right font-medium">{inr(row.balance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/40 font-semibold">
                <tr>
                  <td className="px-4 py-3">Filtered total</td>
                  <td className="num px-4 py-3 text-right">{rows.reduce((sum, row) => sum + row.workCount, 0)}</td>
                  <td className="num px-4 py-3 text-right">{inr(rows.reduce((sum, row) => sum + row.contract, 0))}</td>
                  <td className="num px-4 py-3 text-right">{inr(rows.reduce((sum, row) => sum + row.paid, 0))}</td>
                  <td className="num px-4 py-3 text-right">{inr(rows.reduce((sum, row) => sum + row.approved, 0))}</td>
                  <td className="num px-4 py-3 text-right">{inr(rows.reduce((sum, row) => sum + row.eligible, 0))}</td>
                  <td className="num px-4 py-3 text-right">{inr(rows.reduce((sum, row) => sum + row.balance, 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Showing {rows.length} {rows.length === 1 ? "group" : "groups"} · Balance is contract value less payments recorded.</div>
      </section>
    </div>
  );
}

function MetricCard({ label, value, icon, tone }: { label: string; value: string; icon: React.ReactNode; tone?: "success" | "warning" | "info" }) {
  const toneClass = tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : tone === "info" ? "text-info" : "text-primary";
  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground"><span>{label}</span><span className={toneClass}>{icon}</span></div>
      <div className="num mt-3 text-xl font-semibold tracking-tight">{value}</div>
    </div>
  );
}
