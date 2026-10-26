import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowUpRight, BriefcaseBusiness, FolderKanban, MapPin, Search } from "lucide-react";
import { PageHeader, Stat } from "@/components/page-header";
import { useProjects, useWorksFull, summarize } from "@/lib/queries";
import { useMe } from "@/hooks/use-me";
import { fmtDate, inr } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProjectDialog } from "@/components/project-dialog";

export const Route = createFileRoute("/_authenticated/projects/")({
  head: () => ({ meta: [{ title: "Projects — Contractor payments" }] }),
  component: Projects,
});

function projectStatusLabel(status: string) {
  if (status === "on_hold") return "On hold";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function projectStatusStyle(status: string) {
  if (status === "completed") return "border-success/40 bg-success/10 text-success";
  if (status === "on_hold") return "border-warning/40 bg-warning/10 text-warning-foreground";
  return "border-info/40 bg-info/10 text-info";
}

function Projects() {
  const { data: projects = [], isLoading: projectsLoading, error: projectsError } = useProjects();
  const { data: works = [], isLoading: worksLoading } = useWorksFull();
  const me = useMe();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");

  const projectRows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return projects
      .map((project) => {
        const projectWorks = works.filter((work) => work.project_id === project.id);
        return { project, works: projectWorks, summary: summarize(projectWorks) };
      })
      .filter(({ project }) => {
        const matchesSearch = !needle || [project.name, project.client_name, project.location]
          .filter(Boolean).join(" ").toLocaleLowerCase().includes(needle);
        return matchesSearch && (status === "all" || project.status === status);
      });
  }, [projects, works, search, status]);

  const portfolio = summarize(works);
  const activeCount = projects.filter((project) => project.status === "active").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        subtitle="Track project commitments, contractor work, and payment progress."
        actions={me.canManage && <ProjectDialog />}
      />

      <section aria-label="Project portfolio summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total projects" value={projects.length.toLocaleString()} />
        <Stat label="Active projects" value={activeCount.toLocaleString()} tone="info" />
        <Stat label="Contract value" value={inr(portfolio.contract)} />
        <Stat label="Paid to date" value={inr(portfolio.paid)} tone="success" />
      </section>

      <section className="rounded-lg border border-border bg-card p-4 sm:p-5" aria-label="Project search and filters">
        <div className="mb-4">
          <h2 className="font-semibold">Project directory</h2>
          <p className="mt-1 text-sm text-muted-foreground">Search by project, client, or location.</p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search projects"
              placeholder="Search projects…"
              className="pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-full sm:w-48" aria-label="Filter projects by status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="on_hold">On hold</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Showing {projectRows.length} of {projects.length} projects</p>
      </section>

      {projectsLoading || worksLoading ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">Loading projects…</div>
      ) : projectsError ? (
        <div className="rounded-lg border border-destructive/30 bg-card p-8 text-center text-sm text-destructive">Projects could not be loaded. Please refresh and try again.</div>
      ) : projectRows.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center">
          {projects.length === 0 ? <FolderKanban className="mx-auto h-8 w-8 text-muted-foreground" /> : <Search className="mx-auto h-8 w-8 text-muted-foreground" />}
          <h3 className="mt-3 font-medium">{projects.length === 0 ? "No projects yet" : "No matching projects"}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {projects.length === 0 ? "Create a project to start organizing work and payments." : "Try a different search or status filter."}
          </p>
          {projects.length === 0 && me.canManage && <div className="mt-4"><ProjectDialog /></div>}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {projectRows.map(({ project, works: projectWorks, summary }) => {
            const progress = summary.contract > 0 ? Math.min(100, Math.round((summary.paid / summary.contract) * 100)) : 0;
            return (
              <Link
                key={project.id}
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="group flex min-w-0 flex-col rounded-lg border border-border bg-card p-5 transition-colors hover:border-primary/50 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <BriefcaseBusiness className="h-3.5 w-3.5" />
                      <span>PROJECT</span>
                    </div>
                    <h3 className="mt-2 truncate font-display text-lg font-semibold group-hover:text-primary">{project.name}</h3>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${projectStatusStyle(project.status)}`}>
                    {projectStatusLabel(project.status)}
                  </span>
                </div>

                <div className="mt-3 min-h-10 text-sm text-muted-foreground">
                  {project.client_name && <p className="truncate">{project.client_name}</p>}
                  {project.location && <p className="mt-1 flex items-center gap-1.5 truncate"><MapPin className="h-3.5 w-3.5 shrink-0" />{project.location}</p>}
                  {!project.client_name && !project.location && <p>Client and location not provided</p>}
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3 rounded-md bg-muted/40 p-3">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Contract value</p>
                    <p className="num mt-1 truncate font-semibold">{inr(summary.contract)}</p>
                  </div>
                  <div className="min-w-0 border-l border-border pl-3">
                    <p className="text-xs text-muted-foreground">Paid to date</p>
                    <p className="num mt-1 truncate font-semibold text-success">{inr(summary.paid)}</p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">Payment progress</span>
                    <span className="font-medium">{progress}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={`${project.name} payment progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                    <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${progress}%` }} />
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>{projectWorks.length} {projectWorks.length === 1 ? "work item" : "work items"}{project.start_date ? ` · Started ${fmtDate(project.start_date)}` : ""}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground group-hover:text-primary">View project <ArrowUpRight className="h-3.5 w-3.5" /></span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
