import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/page-header";
import { useMe } from "@/hooks/use-me";
import { ALL_ROLES, ROLE_LABELS, errMsg, type AppRole } from "@/lib/format";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { inviteUser } from "@/lib/users.functions";
import { toast } from "sonner";
import { KeyRound, MailPlus, Search, ShieldCheck, UsersRound, UserRoundPlus } from "lucide-react";

export const Route = createFileRoute("/_authenticated/users")({
  head: () => ({ meta: [{ title: "Users & roles — Contractor payments" }] }),
  component: Users,
});

const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  admin: "Manage users and all company settings",
  project_manager: "Manage projects, contractors, and work setup",
  supervisor: "Complete and verify work checklists",
  accounts: "Record and review contractor payments",
  ceo: "Review and approve project stages",
};

function Users() {
  const me = useMe();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const { data, isLoading, error } = useQuery({
    queryKey: ["users-roles"],
    queryFn: async () => {
      const [profiles, roles] = await Promise.all([
        supabase.from("profiles").select("*").order("created_at"),
        supabase.from("user_roles").select("*"),
      ]);
      if (profiles.error) throw profiles.error;
      if (roles.error) throw roles.error;
      return { profiles: profiles.data ?? [], roles: roles.data ?? [] };
    },
  });

  const filteredUsers = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (data?.profiles ?? []).filter((profile) =>
      [profile.full_name, profile.email].some((value) => value?.toLowerCase().includes(needle)),
    );
  }, [data, search]);
  const profiles = data?.profiles ?? [];
  const roles = data?.roles ?? [];
  const assignedCount = profiles.filter((profile) => roles.some((role) => role.user_id === profile.id)).length;
  const adminCount = roles.filter((role) => role.role === "admin").length;

  if (!me.isAdmin) return <p className="text-muted-foreground">Only Admins can manage users.</p>;

  async function toggle(userId: string, role: AppRole, enabled: boolean) {
    const result = enabled
      ? await supabase.from("user_roles").insert({ user_id: userId, role })
      : await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", role);
    if (result.error) {
      toast.error(errMsg(result.error));
      return;
    }
    toast.success(`${ROLE_LABELS[role]} ${enabled ? "assigned" : "removed"}`);
    await qc.invalidateQueries({ queryKey: ["users-roles"] });
    await qc.invalidateQueries({ queryKey: ["me"] });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & roles"
        subtitle="Control who can access the workspace and which actions they can perform."
        actions={<InviteUserDialog />}
      />

      <section className="grid gap-3 sm:grid-cols-3" aria-label="User access summary">
        <SummaryCard label="Total users" value={String(profiles.length)} icon={<UsersRound className="h-4 w-4" />} />
        <SummaryCard label="Access assigned" value={String(assignedCount)} icon={<KeyRound className="h-4 w-4" />} />
        <SummaryCard label="Administrators" value={String(adminCount)} icon={<ShieldCheck className="h-4 w-4" />} />
      </section>

      <section>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-semibold">Team directory</h2>
            <p className="text-sm text-muted-foreground">Invite teammates and assign their initial role before they join.</p>
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" className="pl-9" aria-label="Search users" />
          </div>
        </div>

        {isLoading ? <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">Loading users…</div> : error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">Could not load users: {errMsg(error)}</div>
        ) : filteredUsers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-6 py-12 text-center">
            <UserRoundPlus className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-medium">{search ? "No matching users" : "No users yet"}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{search ? "Try another name or email." : "New user accounts will appear here."}</p>
          </div>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {filteredUsers.map((profile) => {
              const userRoles = roles.filter((role) => role.user_id === profile.id).map((role) => role.role);
              const displayName = profile.full_name || profile.email || "Unnamed user";
              const initials = displayName.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "U";
              const hasAccess = userRoles.length > 0;
              return (
                <article key={profile.id} className="rounded-lg border border-border bg-card p-4 shadow-sm sm:p-5">
                  <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{initials}</div>
                      <div className="min-w-0">
                        <h3 className="truncate font-semibold">{displayName}</h3>
                        {profile.full_name && profile.email && <p className="truncate text-sm text-muted-foreground">{profile.email}</p>}
                      </div>
                    </div>
                    <Badge variant={hasAccess ? "secondary" : "outline"} className={hasAccess ? "shrink-0 bg-success/10 text-success" : "shrink-0 text-warning"}>
                      {hasAccess ? `${userRoles.length} ${userRoles.length === 1 ? "role" : "roles"}` : "Access pending"}
                    </Badge>
                  </div>
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    {ALL_ROLES.map((role) => {
                      const checked = userRoles.includes(role);
                      const isOwnAdminRole = profile.id === me.data?.user.id && role === "admin";
                      return (
                        <label key={role} className={`flex min-w-0 items-start gap-2.5 rounded-md border border-border p-2.5 transition-colors ${checked ? "bg-muted/50" : "hover:bg-muted/30"} ${isOwnAdminRole ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                          <Checkbox checked={checked} disabled={isOwnAdminRole} onCheckedChange={(value) => void toggle(profile.id, role, !!value)} aria-label={`${checked ? "Remove" : "Assign"} ${ROLE_LABELS[role]} for ${displayName}`} />
                          <span className="min-w-0"><span className="block text-sm font-medium">{ROLE_LABELS[role]}</span><span className="block text-xs leading-snug text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</span></span>
                        </label>
                      );
                    })}
                  </div>
                  {profile.id === me.data?.user.id && <p className="mt-3 text-xs text-muted-foreground">Your Admin role is protected from removal here.</p>}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function InviteUserDialog() {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("supervisor");
  const [sending, setSending] = useState(false);
  const qc = useQueryClient();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    try {
      const result = await inviteUser({ data: { fullName, email, role } });
      toast.success(`Invitation sent to ${result.email}`);
      setFullName("");
      setEmail("");
      setRole("supervisor");
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ["users-roles"] });
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><MailPlus className="mr-1 h-4 w-4" />Invite user</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite a teammate</DialogTitle>
          <p className="text-sm text-muted-foreground">They’ll receive an email invitation and set their own password.</p>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="invite-name">Full name</Label>
            <Input id="invite-name" autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={120} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="invite-email">Work email</Label>
            <Input id="invite-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="invite-role">Initial role</Label>
            <Select value={role} onValueChange={(value) => setRole(value as AppRole)}>
              <SelectTrigger id="invite-role"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ALL_ROLES.map((option) => <SelectItem key={option} value={option}>{ROLE_LABELS[option]}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</p>
          </div>
          <Button type="submit" disabled={sending}>{sending ? "Sending invitation…" : "Send invitation"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SummaryCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="rounded-md bg-primary/10 p-2 text-primary">{icon}</div>
      <div><p className="text-sm text-muted-foreground">{label}</p><p className="num mt-1 text-xl font-semibold">{value}</p></div>
    </div>
  );
}
