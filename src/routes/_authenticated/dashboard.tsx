import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader, Panel, ProgressBar, Stat, Empty } from "@/components/page-header";
import { useWorksFull, summarize, groupBy } from "@/lib/queries";
import { errMsg, inr } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { Briefcase, CheckCircle2, CircleDollarSign, ClipboardCheck, Clock3, HardHat, Scale, Wallet } from "lucide-react";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Contractor payments" }] }),
  component: Dashboard,
});

function Dashboard() {
  const me = useMe();
  const { data: works = [], isLoading, error } = useWorksFull();
  const t = summarize(works);
  const byProject = [...groupBy(works, (w) => w.project_id).entries()];

  const completed = works.filter((work) => work.work_progress_status === "completed").length;
  const notStarted = works.filter((work) => (work.work_progress_status ?? "not_started") === "not_started").length;

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" subtitle={me.canSeeFinancial ? "Contract value, approvals and payments across all projects" : "Work progress across your projects"} />
      {me.canSeeFinancial ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Stat label="Contract value" value={inr(t.contract)} icon={Briefcase} />
          <Stat label="Earned from verified work" value={inr(t.earned)} tone="info" icon={Wallet} />
          <Stat label="Paid" value={inr(t.paid)} tone="success" icon={CircleDollarSign} />
          <Stat label="To pay now" value={inr(t.ready)} tone="warning" icon={Clock3} />
          <Stat label="Waiting for approval" value={inr(t.eligible)} tone="warning" icon={ClipboardCheck} />
          <Stat label="Pending balance" value={inr(t.balance)} icon={Scale} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Work items" value={works.length} icon={HardHat} />
          <Stat label="Not started" value={notStarted} tone="warning" icon={Clock3} />
          <Stat label="In progress" value={works.length - completed - notStarted} tone="info" icon={ClipboardCheck} />
          <Stat label="Completed" value={completed} tone="success" icon={CheckCircle2} />
        </div>
      )}

      {isLoading ? (
        <Empty>Loading projects…</Empty>
      ) : error ? (
        <Empty>Projects could not be loaded: {errMsg(error)}</Empty>
      ) : byProject.length === 0 ? (
        <Empty>
          {me.canManage
            ? <>No works yet. Start by creating a <Link to="/projects" className="underline">project</Link> and adding contractor works.</>
            : me.isSiteSupervisor
              ? "No work is assigned to you yet. Ask your Head of Operations to add you to a project."
              : "No works yet."}
        </Empty>
      ) : (
        <Panel title="Projects" description={`${byProject.length} ${byProject.length === 1 ? "project" : "projects"} with work`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-3 font-medium">Project</th><th className="px-4 py-3 text-right font-medium">Works</th>
                  {me.canSeeFinancial && <><th className="px-4 py-3 text-right font-medium">Contract</th><th className="px-4 py-3 text-right font-medium">Paid</th><th className="px-4 py-3 text-right font-medium">To pay now</th><th className="px-4 py-3 text-right font-medium">Balance</th></>}
                  <th className="w-52 px-5 py-3 font-medium">{me.canSeeFinancial ? "Payment progress" : "Works completed"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {byProject.map(([pid, ws]) => {
                  const s = summarize(ws);
                  const done = ws.filter((work) => work.work_progress_status === "completed").length;
                  const name = ws[0]?.projects?.name ?? "Project";
                  return (
                    <tr key={pid} className="hover:bg-muted/40">
                      <td className="px-5 py-3.5 font-medium">
                        <Link to="/projects/$projectId" params={{ projectId: pid }} className="hover:text-primary hover:underline">{name}</Link>
                      </td>
                      <td className="num px-4 py-3.5 text-right">{ws.length}</td>
                      {me.canSeeFinancial && <><td className="num px-4 py-3.5 text-right">{inr(s.contract)}</td><td className="num px-4 py-3.5 text-right text-success">{inr(s.paid)}</td><td className="num px-4 py-3.5 text-right">{inr(s.ready)}</td><td className="num px-4 py-3.5 text-right">{inr(s.balance)}</td></>}
                      <td className="px-5 py-3.5"><ProgressBar label={`${name} progress`} tone={me.canSeeFinancial ? "success" : "primary"} value={me.canSeeFinancial ? (s.contract ? (s.paid / s.contract) * 100 : 0) : (done / ws.length) * 100} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
