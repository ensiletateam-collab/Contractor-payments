import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Stat, Empty } from "@/components/page-header";
import { useWorksFull, summarize } from "@/lib/queries";
import { fmtDate, inr } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/contractors/$contractorId")({
  head: () => ({ meta: [{ title: "Contractor ledger — Contractor payments" }] }),
  component: Ledger,
});

function Ledger() {
  const { contractorId } = Route.useParams();
  const { data: c } = useQuery({ queryKey: ["contractor", contractorId], queryFn: async () => (await supabase.from("contractors").select("*").eq("id", contractorId).single()).data });
  const { data: pays = [] } = useQuery({
    queryKey: ["payments", "c", contractorId],
    queryFn: async () => (await supabase.from("payments").select("*, projects(name), works(title), stages(seq,name)").eq("contractor_id", contractorId).order("paid_on")).data ?? [],
  });
  const { data: all = [] } = useWorksFull();
  const works = all.filter((w) => w.contractor_id === contractorId);
  const s = summarize(works);
  if (!c) return null;
  let running = 0;
  return (
    <div>
      <PageHeader title={c.name} subtitle={[c.trade, c.phone, c.gstin && `GSTIN ${c.gstin}`, `PAN checked: ${c.pan_verified == null ? "Not recorded" : c.pan_verified ? "Yes" : "No"}`].filter(Boolean).join(" · ")} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total contract" value={inr(s.contract)} /><Stat label="Paid" value={inr(s.paid)} tone="success" />
        <Stat label="Approved, unpaid" value={inr(s.approved)} tone="info" /><Stat label="Balance" value={inr(s.balance)} />
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold">Works</h2>
      <div className="space-y-1">
        {works.map((w) => (
          <Link key={w.id} to="/works/$workId" params={{ workId: w.id }} className="flex justify-between rounded-md border border-border bg-card p-3 text-sm hover:border-primary">
            <span>{w.projects?.name} — {w.title}</span><span className="num">{inr(w.contract_amount)} · paid {inr(summarize([w]).paid)}</span>
          </Link>
        ))}
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold">Ledger</h2>
      {pays.length === 0 ? <Empty>No payments yet.</Empty> : (
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Date</th><th className="p-3">Project / work / stage</th><th className="p-3">Mode / ref</th><th className="p-3 text-right">Amount</th><th className="p-3 text-right">Cumulative</th></tr></thead>
            <tbody>
              {pays.map((p) => { running += Number(p.amount); return (
                <tr key={p.id} className="border-t border-border">
                  <td className="num p-3">{fmtDate(p.paid_on)}</td>
                  <td className="p-3">{p.projects?.name} / {p.works?.title} / {p.stages?.seq}. {p.stages?.name}</td>
                  <td className="p-3 capitalize">{p.mode.replace("_", " ")} {p.reference && `· ${p.reference}`}</td>
                  <td className="num p-3 text-right">{inr(p.amount)}</td><td className="num p-3 text-right">{inr(running)}</td>
                </tr>); })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
