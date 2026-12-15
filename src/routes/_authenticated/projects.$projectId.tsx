import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Stat } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useCategories, useContractors, useWorksFull, summarize, type WorkFull } from "@/lib/queries";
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
import { ArrowUpRight, BriefcaseBusiness, CalendarDays, MapPin, Plus, Trash2, Users } from "lucide-react";
import { ProjectDialog } from "@/components/project-dialog";
import { BoqImportLink } from "@/components/boq-import-workspace";
import { Checkbox } from "@/components/ui/checkbox";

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
        .from("projects_access_view")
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
        .from("boq_import_drafts_access_view")
        .select("*")
        .eq("project_id", projectId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: me.canManageProjects,
  });
  const { data: all = [], isLoading: worksLoading, error: worksError } = useWorksFull();
  const works = all.filter((w) => w.project_id === projectId);
  const { data: archivedWorks = [] } = useQuery({
    queryKey: ["archived-boq-works", projectId],
    queryFn: async () => {
      const view = me.canSeeFinancial ? "works_financial_view" : "works_site_view";
      const { data, error } = await supabase.from(view)
        .select("*")
        .eq("project_id", projectId).eq("boq_active", false).order("created_at");
      if (error) throw error;
      return (data ?? []).map((work) => ({ ...work, projects: { name: work.project_name }, contractors: { name: work.contractor_name }, work_categories: work.category_name ? { name: work.category_name } : null, stages: Array.isArray(work.stages) ? work.stages : [] })) as unknown as WorkFull[];
    },
  });
  const { data: progressLogs = [] } = useQuery({
    queryKey: ["project-work-progress", projectId, [...works, ...archivedWorks].map((work) => work.id)],
    enabled: works.length + archivedWorks.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("work_progress_access_view")
        .select("work_id,progress_percent,progress_date,created_at")
        .in("work_id", [...works, ...archivedWorks].map((work) => work.id))
        .order("progress_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const latestProgress = new Map<string, number>();
  for (const entry of progressLogs) {
    if (!latestProgress.has(entry.work_id)) latestProgress.set(entry.work_id, Number(entry.progress_percent));
  }
  const categoryGroups = new Map<string, typeof works>();
  for (const work of works) {
    const category = work.work_categories?.name ?? "Uncategorised work";
    categoryGroups.set(category, [...(categoryGroups.get(category) ?? []), work]);
  }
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
        {worksError
          ? `Project Work items could not load: ${errMsg(worksError)}`
          : projectError
            ? `Project details could not load: ${errMsg(projectError)}`
            : "This project could not be found. Please refresh and try again."}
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
            {me.canManageProjects && (
              <>
                <ProjectDialog project={project} />
                <BoqImportLink projectId={projectId} hasSavedBoq={Boolean(savedBoq)} />
                <ProjectAssignments projectId={projectId} />
              </>
            )}
            {me.canManage && <WorkDialog projectId={projectId} />}
            {me.canDeleteProject && (
              <DeleteProjectButton projectId={projectId} projectName={project.name} />
            )}
          </>
        }
      />

      {me.canSeeFinancial && <section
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
      </section>}

      {me.canSeeFinancial && <section
        aria-label="Project financial summary"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <Stat label="Contract value" value={inr(s.contract)} />
        <Stat label="Paid to date" value={inr(s.paid)} tone="success" />
        <Stat label="Approved and eligible" value={inr(s.approved + s.eligible)} tone="warning" />
        <Stat label="Balance remaining" value={inr(s.balance)} />
      </section>}

      {me.canSeeFinancial && <section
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
      </section>}

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Works & estimates</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Contractor assignments and payment stages for this project. Open a work item to add or edit its payment stages.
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
          <div className="space-y-6">
            {[...categoryGroups.entries()].map(([category, categoryWorks]) => {
              const parents = new Map<string, typeof categoryWorks>();
              for (const work of categoryWorks) {
                const parentKey = work.boq_parent_item_key ?? work.id;
                parents.set(parentKey, [...(parents.get(parentKey) ?? []), work]);
              }
              return (
                <section key={category} aria-label={`${category} works`} className="space-y-3">
                  <h3 className="border-b border-border pb-2 font-semibold">{category}</h3>
                  {[...parents.entries()].map(([parentKey, children]) => {
                    const isBreakup = children.some((work) => Boolean(work.boq_parent_item_key && work.boq_item_key && work.boq_item_key !== work.boq_parent_item_key));
                    const parentTitle = children[0]?.boq_parent_title ?? children[0]?.title ?? "BOQ item";
                    const groupAmount = children.reduce((sum, work) => sum + Number(work.contract_amount), 0);
                    const parentQuantity = children[0]?.boq_parent_quantity;
                    const parentUnit = children[0]?.boq_parent_unit;
                    const assignedContractors = [...new Set(children.map((work) => work.contractors?.name).filter(Boolean))];
                    const reportedChildren = children.filter((work) => latestProgress.has(work.id));
                    const combinedWorkProgress = groupAmount > 0 && reportedChildren.length > 0
                      ? Math.round(reportedChildren.reduce((sum, work) => sum + Number(work.contract_amount) * (latestProgress.get(work.id) ?? 0), 0) / groupAmount)
                      : null;
                    return (
                      <div key={parentKey} className="space-y-2">
                        {isBreakup && (
                          <div className="rounded-md border border-border bg-muted/30 px-4 py-3">
                            <div className="flex flex-wrap justify-between gap-2">
                              <div className="min-w-0"><p className="text-xs text-muted-foreground">Parent BOQ item</p><h4 className="whitespace-pre-wrap break-words font-medium">{parentTitle}</h4>{parentQuantity != null && <p className="mt-1 text-xs text-muted-foreground">Quantity: {parentQuantity} {parentUnit ?? ""}</p>}<p className="mt-1 text-xs text-muted-foreground">Sub-item contractors: {assignedContractors.join(", ") || "Not assigned"}</p><p className="mt-1 text-xs text-muted-foreground">Combined work progress: {combinedWorkProgress == null ? "Not reported" : `${combinedWorkProgress}%`}</p></div>
                              <p className="num font-semibold">{groupAmount > 0 ? inr(groupAmount) : "Unpriced"}</p>
                            </div>
                          </div>
                        )}
                        <div className={`grid gap-3 xl:grid-cols-2 ${isBreakup ? "ml-4 border-l-2 border-primary/20 pl-4" : ""}`}>
                          {children.map((work) => <WorkSummaryCard key={work.id} work={work} dailyProgress={latestProgress.get(work.id)} />)}
                        </div>
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}
      </section>
      {archivedWorks.length > 0 && (
        <details className="rounded-lg border border-border bg-card p-4">
          <summary className="cursor-pointer font-medium">Previous BOQ revision history ({archivedWorks.length} work items)</summary>
          <p className="mt-2 text-sm text-muted-foreground">Replaced or removed BOQ lines stay available here with their progress, stages, and payment history.</p>
          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            {archivedWorks.map((work) => <WorkSummaryCard key={work.id} work={work} dailyProgress={latestProgress.get(work.id)} />)}
          </div>
        </details>
      )}
    </div>
  );
}

function ProjectAssignments({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const qc = useQueryClient();
  const { data: people = [] } = useQuery({ queryKey: ["site-supervisors"], queryFn: async () => { const [{ data: profiles }, { data: roles }] = await Promise.all([supabase.from("profiles").select("id,full_name,email").order("full_name"), supabase.from("user_roles").select("user_id,role")]); const ids = new Set((roles ?? []).filter((role) => role.role === "supervisor" || role.role === "site_supervisor").map((role) => role.user_id)); return (profiles ?? []).filter((profile) => ids.has(profile.id)); } });
  const { data: assigned = [] } = useQuery({ queryKey: ["project-assignments", projectId], queryFn: async () => { const { data, error } = await supabase.from("project_assignments").select("user_id").eq("project_id", projectId); if (error) throw error; return data ?? []; } });
  useEffect(() => { if (open) setSelected(assigned.map((row) => row.user_id)); }, [open, assigned]);
  async function save() { const current = new Set(assigned.map((row) => row.user_id)); const next = new Set(selected); const removed = [...current].filter((id) => !next.has(id)); const added = [...next].filter((id) => !current.has(id)); if (removed.length) { const { error } = await supabase.from("project_assignments").delete().eq("project_id", projectId).in("user_id", removed); if (error) { toast.error(errMsg(error)); return; } } if (added.length) { const { error } = await supabase.from("project_assignments").insert(added.map((user_id) => ({ project_id: projectId, user_id }))); if (error) { toast.error(errMsg(error)); return; } } toast.success("Site supervisor assignments updated"); setOpen(false); qc.invalidateQueries(); }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant="outline"><Users className="mr-1 h-4 w-4" />Assign site team</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Assign site supervisors</DialogTitle></DialogHeader><div className="space-y-2">{people.length ? people.map((person) => <label key={person.id} className="flex items-center gap-3 rounded-md border border-border p-3 text-sm"><Checkbox checked={selected.includes(person.id)} onCheckedChange={(value) => setSelected((current) => value ? [...new Set([...current, person.id])] : current.filter((id) => id !== person.id))} /><span>{person.full_name || person.email || "Site supervisor"}</span></label>) : <p className="text-sm text-muted-foreground">Create a Site Supervisor account first.</p>}</div><Button onClick={() => void save()}>Save assignments</Button></DialogContent></Dialog>;
}

function WorkSummaryCard({ work, dailyProgress }: { work: WorkFull; dailyProgress: number | undefined }) {
  const me = useMe();
  const summary = summarize([work]);
  const stages = [...work.stages].sort((a, b) => a.seq - b.seq);
  const paymentProgress = summary.contract > 0 ? Math.min(100, Math.round((summary.paid / summary.contract) * 100)) : 0;
  return (
    <Link
      to="/works/$workId"
      params={{ workId: work.id }}
      className="group flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="whitespace-pre-wrap break-words font-display font-semibold leading-snug group-hover:text-primary">{work.title}</h4>
          <p className="mt-1 break-words text-sm text-muted-foreground">{work.contractors?.name ?? "No contractor assigned"}</p>
          {work.quantity != null && <p className="mt-1 text-xs text-muted-foreground">Quantity: {work.quantity} {work.unit ?? ""}</p>}
        </div>
        <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
      </div>
      {me.canSeeFinancial && <div className="mt-3 grid grid-cols-3 gap-2 rounded-md bg-muted/40 p-3">
        <div><p className="text-xs text-muted-foreground">Amount</p><p className="num mt-1 truncate text-sm font-semibold">{Number(work.contract_amount) > 0 ? inr(work.contract_amount) : "Unpriced"}</p></div>
        <div className="border-l border-border pl-2"><p className="text-xs text-muted-foreground">Paid</p><p className="num mt-1 truncate text-sm font-semibold text-success">{inr(summary.paid)}</p></div>
        <div className="border-l border-border pl-2"><p className="text-xs text-muted-foreground">Balance</p><p className="num mt-1 truncate text-sm font-semibold">{inr(summary.balance)}</p></div>
      </div>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex justify-between text-xs"><span className="text-muted-foreground">Work progress</span><span className="font-medium">{dailyProgress == null ? "Not reported" : `${dailyProgress}%`}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${dailyProgress ?? 0}%` }} /></div>
        </div>
        {me.canSeeFinancial && <div>
          <div className="mb-1.5 flex justify-between text-xs"><span className="text-muted-foreground">Payment progress</span><span className="font-medium">{paymentProgress}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-success" style={{ width: `${paymentProgress}%` }} /></div>
        </div>}
      </div>
      {me.canSeeFinancial && <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
        {stages.length === 0 ? <span className="text-xs text-muted-foreground">Open this item to add payment stages</span> : stages.map((stage) => (
          <div key={stage.id} className="flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1.5 text-xs">
            <span className="max-w-32 truncate font-medium">{stage.seq}. {stage.name}</span><span className="num text-muted-foreground">{inr(stage.amount)}</span><StatusBadge status={stage.status} />
          </div>
        ))}
      </div>}
    </Link>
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
        <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive">
          <Trash2 className="mr-1 h-4 w-4" />
          Delete project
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
            {deleting ? "Deleting…" : "Delete project"}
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
    const quantity = Number(f.get("quantity"));
    const rate = Number(f.get("rate"));
    const nStages = Number(f.get("stages") || 0);
    const file = (f.get("po_document") as File | null) ?? null;
    let poDocumentPath = "";
    if (file && file.size > 0) {
      const path = `po/${projectId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
      const upload = await supabase.storage.from("contractor-po-documents").upload(path, file, { upsert: false });
      if (upload.error) { toast.error(errMsg(upload.error)); return; }
      poDocumentPath = path;
    }
    const { data, error } = await supabase.rpc("create_contractor_work", {
      _project_id: projectId,
      _category_id: String(f.get("category_id") || "") || null,
      _contractor_id: String(f.get("contractor_id")),
      _title: String(f.get("title")),
      _quantity: quantity,
      _unit: String(f.get("unit")),
      _rate: rate,
      _po_document_path: poDocumentPath || null,
      _sequential: sequential,
      _stage_count: nStages,
    });
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    qc.invalidateQueries();
    setOpen(false);
    navigate({ to: "/works/$workId", params: { workId: String(data) } });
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
      <DialogTitle>Add contractor work / PO</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div>
            <Label>Work description</Label>
            <Input name="title" required placeholder="e.g. Gypsum framework" />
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
            <div><Label>Quantity</Label><Input name="quantity" type="number" min={0.001} step="0.001" required /></div>
            <div><Label>Unit</Label><Input name="unit" required placeholder="SQFT, RMTR, NOS" /></div>
            <div><Label>Rate per unit (₹)</Label><Input name="rate" type="number" min={0} step="0.01" required /></div>
            <div>
              <Label>Quick stages (equal %)</Label>
              <Input name="stages" type="number" min={0} max={20} defaultValue={4} />
            </div>
          </div>
          <div><Label>Contractor PO document</Label><Input name="po_document" type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" /></div>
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
