import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader, Stat, Empty } from "@/components/page-header";
import { useWorksFull, summarize, groupBy } from "@/lib/queries";
import { inr } from "@/lib/format";
import { Progress } from "@/components/ui/progress";
import { useMe } from "@/hooks/use-me";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Contractor payments" }] }),
  component: Dashboard,
});

function Dashboard() {
  const me = useMe();
  const { data: works = [], isLoading } = useWorksFull();
  const t = summarize(works);
  const byProject = [...groupBy(works, (w) => w.project_id).entries()];

  return (
    <div>
      <PageHeader title={me.canSeeFinancial ? "Payment dashboard" : "Site progress dashboard"} subtitle={me.canSeeFinancial ? "Project-wise view of contract value, stage progress and payments" : "Project-wise physical work progress and completion status"} />
      {me.canSeeFinancial && <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Contract value" value={inr(t.contract)} />
        <Stat label="Paid" value={inr(t.paid)} tone="success" />
        <Stat label="Approved, to pay" value={inr(t.approved)} tone="info" />
        <Stat label="Eligible, to approve" value={inr(t.eligible)} tone="warning" />
        <Stat label="Balance" value={inr(t.balance)} />
      </div>}

      <h2 className="mb-3 mt-8 text-lg font-semibold">Projects</h2>
      {isLoading ? null : byProject.length === 0 ? (
        <Empty>
          No works yet. Start by creating a <Link to="/projects" className="underline">project</Link> and adding contractor works.
        </Empty>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3">Project</th><th className="p-3">Works</th>
                {me.canSeeFinancial && <><th className="p-3 text-right">Contract</th><th className="p-3 text-right">Paid</th><th className="p-3 text-right">Pending pay</th><th className="p-3 text-right">Balance</th></>}
                <th className="w-40 p-3">Progress</th>
              </tr>
            </thead>
            <tbody>
              {byProject.map(([pid, ws]) => {
                const s = summarize(ws);
                const physicalProgress = ws.length ? Math.round(ws.reduce((sum, work) => sum + (work.work_progress_status === "completed" ? 100 : work.work_progress_status === "partially_completed" ? 50 : work.work_progress_status === "in_progress" ? 25 : 0), 0) / ws.length) : 0;
                return (
                  <tr key={pid} className="border-t border-border">
                    <td className="p-3 font-medium">
                      <Link to="/projects/$projectId" params={{ projectId: pid }} className="hover:underline">{ws[0]?.projects?.name}</Link>
                    </td>
                    <td className="p-3">{ws.length}</td>
                    {me.canSeeFinancial && <><td className="num p-3 text-right">{inr(s.contract)}</td><td className="num p-3 text-right text-success">{inr(s.paid)}</td><td className="num p-3 text-right">{inr(s.approved + s.eligible)}</td><td className="num p-3 text-right">{inr(s.balance)}</td></>}
                    <td className="p-3"><Progress value={me.canSeeFinancial ? (s.contract ? (s.paid / s.contract) * 100 : 0) : physicalProgress} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
