import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowUpRight, FolderKanban, MapPin, Search, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useProjects, useWorksFull, summarize } from "@/lib/queries";
import { useMe } from "@/hooks/use-me";
import { fmtDate, inr } from "@/lib/format";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProjectDialog } from "@/components/project-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";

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
  const [sort, setSort] = useState("recent");

  const projectRows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return projects
      .map((project) => {
        const projectWorks = works.filter((work) => work.project_id === project.id);
        return { project, works: projectWorks, summary: summarize(projectWorks) };
      })
      .filter(({ project }) => {
        const matchesSearch =
          !needle ||
          [project.name, project.client_name, project.location, projectStatusLabel(project.status)]
            .filter(Boolean)
            .join(" ")
            .toLocaleLowerCase()
            .includes(needle);
        return matchesSearch && (status === "all" || project.status === status);
      })
      .sort((a, b) => {
        if (sort === "name") return a.project.name.localeCompare(b.project.name);
        if (sort === "value") return b.summary.contract - a.summary.contract;
        return (b.project.start_date ?? "").localeCompare(a.project.start_date ?? "");
      });
  }, [projects, works, search, status, sort]);

  const portfolio = summarize(works);
  const activeCount = projects.filter((project) => project.status === "active").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        subtitle="Track project commitments, contractor work, and payment progress."
        actions={me.canManageProjects && <ProjectDialog />}
      />

      <section
        aria-label="Project portfolio summary"
        className="grid grid-cols-2 border-y border-border py-3 sm:grid-cols-4"
      >
        <div className="border-r border-border px-3 py-1">
          <p className="text-xs text-muted-foreground">Total projects</p>
          <p className="num mt-1 text-lg font-semibold">{projects.length.toLocaleString()}</p>
        </div>
        <div className="px-3 py-1 sm:border-r sm:border-border">
          <p className="text-xs text-muted-foreground">Active projects</p>
          <p className="num mt-1 text-lg font-semibold text-info">{activeCount.toLocaleString()}</p>
        </div>
        {me.canSeeFinancial && <div className="border-r border-border px-3 py-1">
          <p className="text-xs text-muted-foreground">Contract value</p>
          <p className="num mt-1 text-lg font-semibold">{inr(portfolio.contract)}</p>
        </div>}
        {me.canSeeFinancial && <div className="px-3 py-1">
          <p className="text-xs text-muted-foreground">Paid to date</p>
          <p className="num mt-1 text-lg font-semibold text-success">{inr(portfolio.paid)}</p>
        </div>}
      </section>

      <section aria-label="Project directory">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-semibold">Project directory</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Search projects, clients, locations, or status.
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            {projectRows.length} of {projects.length} projects
          </p>
        </div>
        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search projects"
              placeholder="Search project, client, location, or status…"
              className="h-10 border-border bg-card pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger
              className="h-10 w-full bg-card sm:w-40"
              aria-label="Filter projects by status"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="on_hold">On hold</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-10 w-full bg-card sm:w-44" aria-label="Sort projects">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Recently started</SelectItem>
              <SelectItem value="name">Project name</SelectItem>
              <SelectItem value="value">Contract value</SelectItem>
            </SelectContent>
          </Select>
          {(search || status !== "all") && (
            <Button
              type="button"
              variant="ghost"
              className="h-10"
              onClick={() => {
                setSearch("");
                setStatus("all");
              }}
            >
              <X className="mr-1.5 h-4 w-4" />
              Clear
            </Button>
          )}
        </div>
      </section>

      {projectsLoading || worksLoading ? (
        <div className="border-y border-border px-4 py-12 text-center text-sm text-muted-foreground">
          Loading projects…
        </div>
      ) : projectsError ? (
        <div className="border-y border-destructive/30 px-4 py-8 text-sm text-destructive">
          Projects could not be loaded. Please refresh and try again.
        </div>
      ) : projectRows.length === 0 ? (
        <div className="border-y border-border px-4 py-12 text-center">
          {projects.length === 0 ? (
            <FolderKanban className="mx-auto h-8 w-8 text-muted-foreground" />
          ) : (
            <Search className="mx-auto h-8 w-8 text-muted-foreground" />
          )}
          <h3 className="mt-3 font-medium">
            {projects.length === 0 ? "No projects yet" : "No matching projects"}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {projects.length === 0
              ? "Create a project to start organizing work and payments."
              : "Try a different search or status filter."}
          </p>
          {projects.length === 0 && me.canManageProjects && (
            <div className="mt-4">
              <ProjectDialog />
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto border-y border-border bg-card">
          <Table className="min-w-[900px]">
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="pl-4">Project</TableHead>
                <TableHead>Client & location</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Work items</TableHead>
                {me.canSeeFinancial && <><TableHead className="text-right">Contract value</TableHead><TableHead className="text-right">Paid to date</TableHead><TableHead>Payment progress</TableHead></>}
                <TableHead className="pr-4 text-right">Started</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projectRows.map(({ project, works: projectWorks, summary }) => {
                const progress =
                  summary.contract > 0
                    ? Math.min(100, Math.round((summary.paid / summary.contract) * 100))
                    : 0;
                return (
                  <TableRow key={project.id} className="group">
                    <TableCell className="pl-4">
                      <Link
                        to="/projects/$projectId"
                        params={{ projectId: project.id }}
                        className="font-medium text-foreground hover:text-primary hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {project.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">
                        {project.client_name || (
                          <span className="font-normal text-muted-foreground">No client</span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        {project.location ? (
                          <>
                            <MapPin className="h-3 w-3" />
                            {project.location}
                          </>
                        ) : (
                          "Location not provided"
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${projectStatusStyle(project.status)}`}
                      >
                        {projectStatusLabel(project.status)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{projectWorks.length}</TableCell>
                    {me.canSeeFinancial && <TableCell className="text-right font-medium tabular-nums">
                      {inr(summary.contract)}
                    </TableCell>}
                    {me.canSeeFinancial && <TableCell className="text-right font-medium tabular-nums text-success">
                      {inr(summary.paid)}
                    </TableCell>}
                    {me.canSeeFinancial && <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-success"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="w-9 text-xs tabular-nums text-muted-foreground">
                          {progress}%
                        </span>
                      </div>
                    </TableCell>}
                    <TableCell className="pr-4 text-right text-muted-foreground">
                      {project.start_date ? fmtDate(project.start_date) : "—"}
                      <Link
                        aria-label={`View ${project.name}`}
                        to="/projects/$projectId"
                        params={{ projectId: project.id }}
                        className="ml-3 inline-flex align-middle text-foreground opacity-60 hover:text-primary hover:opacity-100"
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
