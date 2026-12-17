import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Empty, InitialsAvatar, PageHeader, Panel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMe } from "@/hooks/use-me";
import { ASSIGNABLE_ROLES, errMsg, ROLE_LABELS, type AppRole } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => ({ meta: [{ title: "Activity — Contractor payments" }] }),
  component: ActivityPage,
});

const PAGE_SIZE = 50;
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

const show = (value: unknown) =>
  value == null || value === "" ? "empty" : typeof value === "object" ? JSON.stringify(value) : String(value);

function ActivityPage() {
  const me = useMe();
  const [role, setRole] = useState("all");
  const [type, setType] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, isLoading, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ["activity", role, type, from, to, search],
    enabled: me.canSeeActivity,
    placeholderData: keepPreviousData,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      let query = supabase.from("activity_log").select("*").order("created_at", { ascending: false }).limit(PAGE_SIZE);
      if (role !== "all") query = query.eq("actor_role", role);
      if (type !== "all") query = query.eq("entity", type);
      // Dates are chosen in the viewer's own time zone.
      if (from) query = query.gte("created_at", new Date(`${from}T00:00:00`).toISOString());
      if (to) query = query.lte("created_at", new Date(`${to}T23:59:59.999`).toISOString());
      // Escape LIKE wildcards so the text is matched as typed.
      if (search.trim()) query = query.ilike("summary", `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`);
      if (pageParam) query = query.lt("created_at", pageParam);
      const { data: rows, error: queryError } = await query;
      if (queryError) throw queryError;
      return rows ?? [];
    },
    getNextPageParam: (last) => (last.length === PAGE_SIZE ? (last.at(-1)?.created_at ?? null) : null),
  });

  if (!me.canSeeActivity) return <Empty>Only Head of Operations and Super Admins can view activity.</Empty>;

  const entries = data?.pages.flat() ?? [];
  const days = new Map<string, typeof entries>();
  for (const entry of entries) {
    const day = new Date(entry.created_at).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  const filtered = role !== "all" || type !== "all" || Boolean(from || to || search);

  return (
    <div className="space-y-6">
      <PageHeader title="Activity" subtitle="Everything added, changed, verified or paid by your team." />

      <Panel>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search activity" className="pl-9" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger aria-label="Filter by role"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              {ASSIGNABLE_ROLES.map((value) => <SelectItem key={value} value={value}>{ROLE_LABELS[value]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger aria-label="Filter by type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All activity</SelectItem>
              {Object.entries(TYPES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input aria-label="From date" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
          <Input aria-label="To date" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </div>
      </Panel>

      {isLoading ? (
        <Empty>Loading activity…</Empty>
      ) : error ? (
        <Empty>Activity could not be loaded: {errMsg(error)}</Empty>
      ) : entries.length === 0 ? (
        <Empty>{filtered ? "No activity matches these filters." : "No activity yet. New updates will appear here."}</Empty>
      ) : (
        [...days.entries()].map(([day, items]) => (
          <Panel key={day} title={day}>
            <ul className="divide-y divide-border">
              {items.map((entry) => {
                const changes = entry.action === "updated" ? Object.entries((entry.details ?? {}) as Record<string, { old: unknown; new: unknown }>) : [];
                return (
                  <li key={entry.id} className="flex gap-3 px-4 py-4 text-sm sm:px-5">
                    <InitialsAvatar name={entry.actor_name ?? "System"} />
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-medium">
                        {entry.work_id && entry.action !== "deleted" ? (
                          <Link to="/works/$workId" params={{ workId: entry.work_id }} className="hover:text-primary hover:underline">{entry.summary}</Link>
                        ) : entry.summary}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {entry.actor_name ?? "System"}
                        {entry.actor_role && ` · ${ROLE_LABELS[entry.actor_role as AppRole] ?? entry.actor_role}`}
                        {entry.project_name && ` · ${entry.project_name}`}
                      </p>
                      {changes.length > 0 && (
                        <ul className="mt-2 space-y-0.5 text-xs">
                          {changes.map(([field, change]) => (
                            <li key={field} className="break-words">
                              <span className="text-muted-foreground">{field.replaceAll("_", " ")}:</span> {show(change.old)} → {show(change.new)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <time dateTime={entry.created_at} className="shrink-0 text-xs text-muted-foreground">
                      {new Date(entry.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                    </time>
                  </li>
                );
              })}
            </ul>
          </Panel>
        ))
      )}
      {hasNextPage && (
        <div className="text-center">
          <Button variant="outline" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>{isFetchingNextPage ? "Loading…" : "Load older activity"}</Button>
        </div>
      )}
    </div>
  );
}
