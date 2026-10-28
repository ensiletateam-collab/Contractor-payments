import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Stat } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useCategories, useContractors, useWorksFull, summarize } from "@/lib/queries";
import { useMe } from "@/hooks/use-me";
import { errMsg, fmtDate, inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { ArrowUpRight, BriefcaseBusiness, CalendarDays, MapPin, Plus, Trash2 } from "lucide-react";
import { ProjectDialog } from "@/components/project-dialog";
import { BoqImportLink } from "@/components/boq-import-workspace";

export const Route = createFileRoute("/_authenticated/projects/$projectId")({
  head: () => ({ meta: [{ title: "Project — Contractor payments" }] }),
  component: ProjectPage,
});

function ProjectPage() {
  const { projectId } = Route.useParams();
  const me = useMe();
  const {
    data: project,
    isLoading: projectLoading,
    error: projectError,
  } = useQuery({
    queryKey: ["project", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("*")
        .eq("id", projectId)
        .single();
      if (error) throw error;
      return data;
    },
  });
  const { data: savedBoq } = useQuery({
    queryKey: ["boq-import-draft", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("boq_import_drafts")
        .select("*")
        .eq("project_id", projectId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: me.canManage,
  });
  const { data: all = [], isLoading: worksLoading, error: worksError } = useWorksFull();
  const works = all.filter((w) => w.project_id === projectId);
  const s = summarize(works);
  if (projectLoading || worksLoading)
    return (
      <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Loading project…
      </div>
    );
  if (projectError || worksError || !project)
    return (
      <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
        This project could not be found or loaded. Please refresh and try again.
      </div>
    );
  const progress = s.contract > 0 ? Math.min(100, Math.round((s.paid / s.contract) * 100)) : 0;
  const stageCount = works.reduce((count, work) => count + work.stages.length, 0);
  const paidStageCount = works.reduce(
    (count, work) => count + work.stages.filter((stage) => stage.status === "paid").length,
    0,
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title={project.name}
        subtitle="Project overview, contractor work, and payment progress."
        actions={
          <>
            {me.canManage && (
              <>
                <ProjectDialog project={project} />
                <BoqImportLink projectId={projectId} hasSavedBoq={Boolean(savedBoq)} />
                <WorkDialog projectId={projectId} />
              </>
            )}
            {me.canDeleteProject && (
              <DeleteProjectButton projectId={projectId} projectName={project.name} />
            )}
          </>
        }
      />

      <section
        className="rounded-lg border border-border bg-card p-4 sm:p-5"
        aria-label="Project details"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-1 text-xs font-medium ${project.status === "completed" ? "border-success/40 bg-success/10 text-success" : project.status === "on_hold" ? "border-warning/40 bg-warning/10 text-warning-foreground" : "border-info/40 bg-info/10 text-info"}`}
          >
            {project.status === "on_hold"
              ? "On hold"
              : project.status.charAt(0).toUpperCase() + project.status.slice(1)}
          </span>
          {project.client_name && (
            <span className="text-sm text-muted-foreground">
              Client: <span className="font-medium text-foreground">{project.client_name}</span>
            </span>
          )}
          {project.location && (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" />
              {project.location}
            </span>
          )}
          {project.start_date && (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" />
              Started {fmtDate(project.start_date)}
            </span>
          )}
          {project.end_date && (
            <span className="text-sm text-muted-foreground">
              Target end {fmtDate(project.end_date)}
            </span>
          )}
        </div>
        {project.notes && (
          <p className="mt-4 max-w-4xl border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground">
            {project.notes}
          </p>
        )}
      </section>

      <section
        aria-label="Project financial summary"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <Stat label="Contract value" value={inr(s.contract)} />
        <Stat label="Paid to date" value={inr(s.paid)} tone="success" />
        <Stat label="Approved and eligible" value={inr(s.approved + s.eligible)} tone="warning" />
        <Stat label="Balance remaining" value={inr(s.balance)} />
      </section>

      <section
        className="rounded-lg border border-border bg-card p-4 sm:p-5"
        aria-label="Project payment progress"
      >
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-semibold">Payment progress</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {inr(s.paid)} paid of {inr(s.contract)} contracted
            </p>
          </div>
          <div className="text-right">
            <span className="text-2xl font-semibold">{progress}%</span>
            <span className="ml-1 text-sm text-muted-foreground">paid</span>
          </div>
        </div>
        <div
          className="h-2.5 overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-label="Project payment progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div
            className="h-full rounded-full bg-success transition-[width]"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {works.length} {works.length === 1 ? "work item" : "work items"}
          </span>
          <span>
            {paidStageCount} of {stageCount} stages paid
          </span>
        </div>
      </section>

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Works & estimates</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Contractor assignments and payment stages for this project.
            </p>
          </div>
          <span className="text-sm text-muted-foreground">
            {works.length} {works.length === 1 ? "work item" : "work items"}
          </span>
        </div>
        {works.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center">
            <BriefcaseBusiness className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-medium">No work assigned yet</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Add a work item with a category, contractor, and contract amount to get started.
            </p>
            {me.canManage && (
              <div className="mt-4">
                <WorkDialog projectId={projectId} />
              </div>
            )}
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {works.map((w) => {
              const ws = summarize([w]);
              const stages = [...w.stages].sort((a, b) => a.seq - b.seq);
              const workProgress =
                ws.contract > 0 ? Math.min(100, Math.round((ws.paid / ws.contract) * 100)) : 0;
              return (
                <Link
                  key={w.id}
                  to="/works/$workId"
                  params={{ workId: w.id }}
                  className="group flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {w.work_categories?.name ?? "Uncategorised work"}
                      </span>
                      <h3 className="mt-1 truncate font-display text-lg font-semibold group-hover:text-primary">
                        {w.title}
                      </h3>
                      <p className="mt-1 truncate text-sm text-muted-foreground">
                        {w.contractors?.name ?? "No contractor assigned"}
                      </p>
                      {w.quantity != null && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          BOQ quantity: {w.quantity} {w.unit ?? ""}
                        </p>
                      )}
                    </div>
                    <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-md bg-muted/40 p-3">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Contract</p>
                      <p className="num mt-1 truncate text-sm font-semibold">
                        {inr(w.contract_amount)}
                      </p>
                    </div>
                    <div className="min-w-0 border-l border-border pl-2">
                      <p className="text-xs text-muted-foreground">Paid</p>
                      <p className="num mt-1 truncate text-sm font-semibold text-success">
                        {inr(ws.paid)}
                      </p>
                    </div>
                    <div className="min-w-0 border-l border-border pl-2">
                      <p className="text-xs text-muted-foreground">Balance</p>
                      <p className="num mt-1 truncate text-sm font-semibold">{inr(ws.balance)}</p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="mb-1.5 flex justify-between text-xs">
                      <span className="text-muted-foreground">Payment progress</span>
                      <span className="font-medium">{workProgress}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-success"
                        style={{ width: `${workProgress}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                    {stages.length === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        No payment stages defined
                      </span>
                    ) : (
                      stages.map((stage) => (
                        <div
                          key={stage.id}
                          className="flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                        >
                          <span className="max-w-32 truncate font-medium">
                            {stage.seq}. {stage.name}
                          </span>
                          <span className="num text-muted-foreground">{inr(stage.amount)}</span>
                          <StatusBadge status={stage.status} />
                        </div>
                      ))
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function DeleteProjectButton({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const [deleting, setDeleting] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();

  async function removeProject() {
    setDeleting(true);
    const { error } = await supabase.rpc("force_delete_project", { _project_id: projectId });
    if (error) {
      toast.error(errMsg(error));
      setDeleting(false);
      return;
    }
    toast.success("Project deleted");
    await qc.invalidateQueries();
    navigate({ to: "/projects" });
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">
          <Trash2 className="mr-1 h-4 w-4" />
          Force delete project
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {projectName}?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes the project, its works, stages, checklist records, and all
            payment history. This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              void removeProject();
            }}
            disabled={deleting}
          >
            {deleting ? "Deleting…" : "Force delete project"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function WorkDialog({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [sequential, setSequential] = useState(true);
  const { data: cats = [] } = useCategories();
  const { data: contractors = [] } = useContractors();
  const qc = useQueryClient();
  const navigate = useNavigate();

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const amount = Number(f.get("amount"));
    const nStages = Number(f.get("stages") || 0);
    const { data, error } = await supabase
      .from("works")
      .insert({
        project_id: projectId,
        category_id: String(f.get("category_id") || "") || null,
        contractor_id: String(f.get("contractor_id")),
        title: String(f.get("title")),
        contract_amount: amount,
        sequential,
      })
      .select("id")
      .single();
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    if (nStages > 0) {
      const base = Math.floor((100 / nStages) * 100) / 100;
      const rows = Array.from({ length: nStages }, (_, i) => ({
        work_id: data.id,
        seq: i + 1,
        name: `Stage ${i + 1}`,
        amount_type: "percent" as const,
        amount_value:
          i === nStages - 1 ? Math.round((100 - base * (nStages - 1)) * 100) / 100 : base,
      }));
      const r = await supabase.from("stages").insert(rows);
      if (r.error) toast.error(errMsg(r.error));
    }
    qc.invalidateQueries();
    setOpen(false);
    navigate({ to: "/works/$workId", params: { workId: data.id } });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-1 h-4 w-4" />
          Add work
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add work / estimate</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div>
            <Label>Title</Label>
            <Input name="title" required placeholder="e.g. Workstations & storage" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Category</Label>
              <select
                name="category_id"
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">—</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Contractor</Label>
              <select
                name="contractor_id"
                required
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">Select…</option>
                {contractors
                  .filter((c) => c.active)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <Label>Contract amount (₹)</Label>
              <Input name="amount" type="number" min={0} step="0.01" required />
            </div>
            <div>
              <Label>Quick stages (equal %)</Label>
              <Input name="stages" type="number" min={0} max={20} defaultValue={4} />
            </div>
          </div>
          {contractors.length === 0 && (
            <p className="text-xs text-destructive">Add a contractor first in Contractors.</p>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={sequential} onCheckedChange={setSequential} /> Sequential stages (next
            opens only after previous is complete)
          </label>
          <Button type="submit">Create work</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
