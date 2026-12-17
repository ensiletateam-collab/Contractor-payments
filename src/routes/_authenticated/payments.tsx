import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Filter, Search, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Stat } from "@/components/page-header";
import { downloadCsv, useProfiles } from "@/lib/queries";
import { fmtDate, inr, PAYMENT_MODES } from "@/lib/format";
import { PaymentActions } from "@/components/admin-actions";
import { PaymentTypeBadge } from "@/components/payment-dialog";
import { Button } from "@/components/ui/button";
import { useMe } from "@/hooks/use-me";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/payments")({
  head: () => ({ meta: [{ title: "Payment history — Contractor payments" }] }),
  component: Payments,
});

const paymentModes = Object.entries(PAYMENT_MODES).map(([value, label]) => ({ value, label }));

function Payments() {
  const me = useMe();
  const { data: names } = useProfiles();
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const { data: pays = [], isLoading, error } = useQuery({
    queryKey: ["payments", "all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("payments_access_view")
        .select("*")
        .order("paid_on", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const filteredPays = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return pays.filter((p) => {
      const recordedBy = names?.get(p.paid_by) ?? "";
      const searchable = [
        p.project_name,
        p.contractor_name,
        p.work_title,
        p.mode,
        p.payment_type === "advance" ? "advance" : "work payment",
        p.reference,
        recordedBy,
      ].filter(Boolean).join(" ").toLocaleLowerCase();
      return (!term || searchable.includes(term))
        && (mode === "all" || p.mode === mode)
        && (!dateFrom || p.paid_on >= dateFrom)
        && (!dateTo || p.paid_on <= dateTo);
    });
  }, [pays, search, mode, dateFrom, dateTo, names]);

  const total = filteredPays.reduce((sum, p) => sum + Number(p.amount), 0);
  const contractorCount = new Set(filteredPays.map((p) => p.contractor_id)).size;
  const average = filteredPays.length ? total / filteredPays.length : 0;
  const hasFilters = Boolean(search || mode !== "all" || dateFrom || dateTo);
  const exportCsv = () => downloadCsv("payment-history.csv", [
    ["Date", "Project", "Contractor", "Work", "Type", "Mode", "Reference", "Amount", "Recorded by"],
    ...filteredPays.map((p) => [
      p.paid_on,
      p.project_name ?? "",
      p.contractor_name ?? "",
      p.work_title ?? "",
      p.payment_type === "advance" ? "Advance" : "Work payment",
      paymentModes.find((item) => item.value === p.mode)?.label ?? p.mode,
      p.reference ?? "",
      Number(p.amount),
      names?.get(p.paid_by) ?? "",
    ]),
  ]);

  if (!me.canSeeFinancial) return <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">Payment information is available only to authorized financial roles.</div>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payment history"
        subtitle="Review, search and export payments recorded across your projects."
        actions={(
          <Button variant="outline" onClick={exportCsv} disabled={!filteredPays.length}>
            <Download className="mr-2 h-4 w-4" /> Export CSV
          </Button>
        )}
      />

      <section aria-label="Payment summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={hasFilters ? "Filtered total paid" : "Total paid"} value={inr(total)} tone="success" />
        <Stat label="Transactions" value={filteredPays.length.toLocaleString()} tone="info" />
        <Stat label="Contractors paid" value={contractorCount.toLocaleString()} />
        <Stat label="Average payment" value={inr(average)} tone="warning" />
      </section>

      <section className="rounded-lg border border-border bg-card p-4 sm:p-5" aria-label="Payment filters">
        <div className="mb-4 flex items-center gap-2 text-sm font-medium">
          <Filter className="h-4 w-4 text-muted-foreground" />
          Find payments
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_180px_160px_160px_auto]">
          <label className="grid gap-1 text-xs text-muted-foreground">
            Search
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search payments"
                className="pl-9"
                placeholder="Project, contractor, reference…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </span>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Method
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger aria-label="Payment method"><SelectValue placeholder="All methods" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All methods</SelectItem>
                {paymentModes.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            From date
            <Input aria-label="From date" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            To date
            <Input aria-label="To date" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </label>
          {hasFilters && (
            <Button
              variant="ghost"
              className="self-end sm:col-span-2 xl:col-span-1"
              onClick={() => { setSearch(""); setMode("all"); setDateFrom(""); setDateTo(""); }}
            >
              Clear filters
            </Button>
          )}
        </div>
        <div className="mt-3 text-xs text-muted-foreground">
          Showing {filteredPays.length.toLocaleString()} of {pays.length.toLocaleString()} payments
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card" aria-label="Payment records">
        {isLoading ? (
          <div className="flex min-h-56 flex-col items-center justify-center gap-3 p-8 text-sm text-muted-foreground">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading payment history…
          </div>
        ) : error ? (
          <div className="p-8 text-center text-sm text-destructive">Payment history could not be loaded. Please refresh and try again.</div>
        ) : filteredPays.length === 0 ? (
          <div className="flex min-h-44 flex-col items-center justify-center gap-2 p-6 text-center">
            {pays.length === 0 ? (
              <>
                <Wallet className="h-7 w-7 text-muted-foreground" />
                <p className="font-medium">No payments have been recorded yet.</p>
                <p className="text-sm text-muted-foreground">Payments will appear here after they are recorded against a work.</p>
              </>
            ) : (
              <>
                <Search className="h-7 w-7 text-muted-foreground" />
                <p className="font-medium">No matching payments</p>
                <p className="text-sm text-muted-foreground">Try changing your search or date range.</p>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] text-sm">
              <thead className="bg-muted/70 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Project / work</th>
                  <th className="px-4 py-3 font-medium">Contractor</th>
                  <th className="px-4 py-3 font-medium">Payment details</th>
                  <th className="px-4 py-3 font-medium">Recorded by</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  {me.isSuperAdmin && <th className="px-4 py-3"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {filteredPays.map((p) => (
                  <tr key={p.id} className="border-t border-border transition-colors hover:bg-muted/30">
                    <td className="whitespace-nowrap px-4 py-4 align-top text-muted-foreground">{fmtDate(p.paid_on)}</td>
                    <td className="max-w-[300px] px-4 py-4 align-top">
                      <div className="font-medium">{p.project_name ?? "Unassigned project"}</div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">
                        {p.work_title ?? "Work"}
                      </div>
                    </td>
                    <td className="px-4 py-4 align-top font-medium">{p.contractor_name ?? "—"}</td>
                    <td className="px-4 py-4 align-top">
                      <div className="mb-1"><PaymentTypeBadge type={p.payment_type} /></div>
                      <div>{paymentModes.find((item) => item.value === p.mode)?.label ?? p.mode}</div>
                      {p.reference && <div className="mt-1 text-xs text-muted-foreground">Ref: {p.reference}</div>}
                    </td>
                    <td className="px-4 py-4 align-top text-muted-foreground">{names?.get(p.paid_by) ?? "—"}</td>
                    <td className="num whitespace-nowrap px-4 py-4 text-right align-top font-semibold">{inr(p.amount)}</td>
                    {me.isSuperAdmin && <td className="w-24 px-2 py-2 align-top"><PaymentActions payment={p} /></td>}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/40">
                <tr>
                  <td colSpan={5} className="px-4 py-3 text-right text-sm font-medium">Filtered total</td>
                  <td className="num whitespace-nowrap px-4 py-3 text-right font-semibold">{inr(total)}</td>
                  {me.isSuperAdmin && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
