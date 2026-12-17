import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Empty, PageHeader, Panel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMe } from "@/hooks/use-me";
import { downloadExcel, printTable } from "@/lib/export-table";
import { ASSIGNABLE_ROLES, errMsg, fmtDate, localToday, ROLE_LABELS, type AppRole } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => ({ meta: [{ title: "Activity — Contractor payments" }] }),
  component: ActivityPage,
});

const PAGE_SIZE = 20;
const EXPORT_BATCH = 1000;
const TYPES: Record<string, string> = {
  payment: "Payments",
  progress: "Site progress",
  work: "Work and purchase orders",
  stage: "Stages and approvals",
  boq: "BOQ imports",
  project: "Projects",
  contractor: "Contractors",
  team: "Site teams",
  user: "User accounts",
};

type Entry = Database["public"]["Tables"]["activity_log"]["Row"];

const show = (value: unknown) =>
  value == null || value === "" ? "empty" : typeof value === "object" ? JSON.stringify(value) : String(value);
const roleName = (role: string | null) => (role ? (ROLE_LABELS[role as AppRole] ?? role) : "");
const timeOf = (entry: Entry) =>
  new Date(entry.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
const changesOf = (entry: Entry) =>
  entry.action === "updated"
    ? Object.entries((entry.details ?? {}) as Record<string, { old: unknown; new: unknown }>).map(
        ([field, change]) => `${field.replaceAll("_", " ")}: ${show(change.old)} → ${show(change.new)}`,
      )
    : [];

function ActivityPage() {
  const me = useMe();
  const [filters, setFilters] = useState({ role: "all", type: "all", from: "", to: "", search: "" });
  const [page, setPage] = useState(0);
  const { role, type, from, to, search } = filters;

  function change(next: Partial<typeof filters>) {
    setFilters((current) => ({ ...current, ...next }));
    setPage(0);
  }

  async function load(start: number, size: number) {
    let query = supabase
      .from("activity_log")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, start + size - 1);
    if (role !== "all") query = query.eq("actor_role", role);
    if (type !== "all") query = query.eq("entity", type);
    // Dates are chosen in the viewer's own time zone.
    if (from) query = query.gte("created_at", new Date(`${from}T00:00:00`).toISOString());
    if (to) query = query.lte("created_at", new Date(`${to}T23:59:59.999`).toISOString());
    // Escape LIKE wildcards so the text is matched as typed.
    if (search.trim()) query = query.ilike("summary", `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`);
    const { data, error, count } = await query;
    if (error) throw error;
    return { entries: data ?? [], count: count ?? 0 };
  }

  const { data, error, isLoading } = useQuery({
    queryKey: ["activity", filters, page],
    enabled: me.canSeeActivity,
    placeholderData: keepPreviousData,
    queryFn: () => load(page * PAGE_SIZE, PAGE_SIZE),
  });

  const exporting = useMutation({
    mutationFn: async (format: "excel" | "pdf") => {
      const entries: Entry[] = [];
      for (;;) {
        const batch = await load(entries.length, EXPORT_BATCH);
        entries.push(...batch.entries);
        if (!batch.entries.length || entries.length >= batch.count) break;
      }
      const headings = ["Date", "Time", "Activity", "Changes", "Project", "Done by", "Role"];
      const rows = entries.map((entry) => [
        fmtDate(entry.created_at),
        timeOf(entry),
        entry.summary,
        changesOf(entry).join("; "),
        entry.project_name ?? "",
        entry.actor_name ?? "System",
        roleName(entry.actor_role),
      ]);
      if (format === "excel") return downloadExcel(`activity-${localToday()}.xlsx`, "Activity", headings, rows);
      const details = [
        from || to ? `${from ? fmtDate(from) : "Start"} to ${to ? fmtDate(to) : "today"}` : "All dates",
        role !== "all" && roleName(role),
        type !== "all" && TYPES[type],
        search.trim() && `Search: ${search.trim()}`,
        `${rows.length} entries`,
      ];
      printTable(`Activity ${localToday()}`, details.filter(Boolean).join(" · "), headings, rows);
    },
    onError: (cause) => toast.error(errMsg(cause)),
  });

  if (me.isLoading) return <Empty>Loading activity…</Empty>;
  if (!me.canSeeActivity) return <Empty>Only Head of Operations and Super Admins can view activity.</Empty>;

  const entries = data?.entries ?? [];
  const count = data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const filtered = role !== "all" || type !== "all" || Boolean(from || to || search);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity"
        subtitle="Everything added, changed, verified or paid by your team."
        actions={
          <>
            <Button variant="outline" disabled={!count || exporting.isPending} onClick={() => exporting.mutate("excel")}>
              <FileSpreadsheet className="mr-1 h-4 w-4" /> Excel
            </Button>
            <Button variant="outline" disabled={!count || exporting.isPending} onClick={() => exporting.mutate("pdf")}>
              <FileText className="mr-1 h-4 w-4" /> PDF
            </Button>
          </>
        }
      />

      <Panel>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search activity"
              className="pl-9"
              placeholder="Search"
              value={search}
              onChange={(event) => change({ search: event.target.value })}
            />
          </div>
          <Select value={role} onValueChange={(value) => change({ role: value })}>
            <SelectTrigger aria-label="Filter by role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              {ASSIGNABLE_ROLES.map((value) => (
                <SelectItem key={value} value={value}>
                  {ROLE_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={type} onValueChange={(value) => change({ type: value })}>
            <SelectTrigger aria-label="Filter by type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All activity</SelectItem>
              {Object.entries(TYPES).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            aria-label="From date"
            type="date"
            value={from}
            max={to || undefined}
            onChange={(event) => change({ from: event.target.value })}
          />
          <Input
            aria-label="To date"
            type="date"
            value={to}
            min={from || undefined}
            onChange={(event) => change({ to: event.target.value })}
          />
        </div>
      </Panel>

      {isLoading ? (
        <Empty>Loading activity…</Empty>
      ) : error ? (
        <Empty>Activity could not be loaded: {errMsg(error)}</Empty>
      ) : entries.length === 0 ? (
        <Empty>
          {filtered ? "No activity matches these filters." : "No activity yet. New updates will appear here."}
        </Empty>
      ) : (
        <Panel>
          <ul className="divide-y divide-border text-sm">
            {entries.map((entry) => {
              const changes = changesOf(entry);
              return (
                <li
                  key={entry.id}
                  className="grid gap-x-4 gap-y-0.5 px-4 py-2.5 md:grid-cols-[9.5rem_minmax(0,1fr)_13rem] sm:px-5"
                >
                  <time dateTime={entry.created_at} className="text-xs leading-5 text-muted-foreground">
                    {fmtDate(entry.created_at)}, {timeOf(entry)}
                  </time>
                  <div className="min-w-0">
                    <p className="line-clamp-2 break-words" title={entry.summary}>
                      {entry.work_id && entry.action !== "deleted" ? (
                        <Link
                          to="/works/$workId"
                          params={{ workId: entry.work_id }}
                          className="hover:text-primary hover:underline"
                        >
                          {entry.summary}
                        </Link>
                      ) : (
                        entry.summary
                      )}
                    </p>
                    {changes.length > 0 && (
                      <details className="text-xs text-muted-foreground">
                        <summary className="w-fit cursor-pointer hover:text-foreground">What changed</summary>
                        <ul className="mt-1 space-y-0.5">
                          {changes.map((text) => (
                            <li key={text} className="break-words">
                              {text}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                  <p className="min-w-0 truncate text-xs leading-5 text-muted-foreground">
                    <span className="text-foreground">{entry.actor_name ?? "System"}</span>
                    {entry.project_name && ` · ${entry.project_name}`}
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm sm:px-5">
            <p className="text-muted-foreground">
              {page * PAGE_SIZE + 1}–{page * PAGE_SIZE + entries.length} of {count}
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="mr-1 h-4 w-4" /> Newer
              </Button>
              <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
                Older <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
