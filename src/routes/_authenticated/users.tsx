import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useMemo, useState } from "react";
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
import { createEmployee, deleteEmployee, listEmployeeAccounts, setEmployeeActive } from "@/lib/users.functions";
import { toast } from "sonner";
import { ChevronDown, Eye, EyeOff, KeyRound, Power, Search, ShieldCheck, Trash2, UsersRound, UserRoundPlus } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/users")({
  head: () => ({ meta: [{ title: "Users & roles — Contractor payments" }] }),
  component: Users,
});

const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  admin: "Complete access (legacy Super Admin)", super_admin: "Manage users and all company settings",
  project_manager: "Manage projects and workflow (legacy Head of Operations)", head_operations: "Create projects and monitor the complete workflow",
  supervisor: "Record site progress (legacy Site Supervisor)", site_supervisor: "Record physical work progress and photos",
  accounts: "Record payments (legacy Accountant)", accountant: "Record payments and payment history",
  ceo: "Review and approve project stages", purchaser: "Create contractor work and manage POs", design: "View assigned non-financial project work",
};

function Users() {
  const me = useMe();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [actionUserId, setActionUserId] = useState("");
  const [expandedUserId, setExpandedUserId] = useState("");
  const { data, isLoading, error } = useQuery({
    queryKey: ["users-roles"],
    queryFn: async () => {
      const [profiles, roles, accounts] = await Promise.all([
        supabase.from("profiles").select("*").order("created_at"),
        supabase.from("user_roles").select("*"),
        listEmployeeAccounts(),
      ]);
      if (profiles.error) throw profiles.error;
      if (roles.error) throw roles.error;
      return { profiles: profiles.data ?? [], roles: roles.data ?? [], accounts };
    },
    enabled: me.isAdmin,
  });

  const profiles = data?.profiles ?? [];
  const roles = data?.roles ?? [];
  const accountStatus = useMemo(() => new Map((data?.accounts ?? []).map((account) => [account.id, account.active])), [data?.accounts]);
  const filteredUsers = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return profiles.filter((profile) => {
      const userRoles = roles.filter((role) => role.user_id === profile.id).map((role) => ROLE_LABELS[role.role]);
      const active = profile.active && (accountStatus.get(profile.id) ?? true);
      return [profile.full_name, profile.email, ...userRoles, active ? "active" : "deactivated"]
        .some((value) => value?.toLowerCase().includes(needle));
    });
  }, [profiles, roles, accountStatus, search]);
  const assignedCount = profiles.filter((profile) => roles.some((role) => role.user_id === profile.id)).length;
  const activeProfileIds = new Set(profiles.filter((profile) => profile.active && accountStatus.get(profile.id) !== false).map((profile) => profile.id));
  const adminCount = roles.filter((role) => role.role === "admin" && activeProfileIds.has(role.user_id)).length;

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

  async function changeActive(userId: string, active: boolean) {
    setActionUserId(userId);
    try {
      await setEmployeeActive({ data: { userId, active } });
      toast.success(active ? "Employee account activated" : "Employee account deactivated");
      await qc.invalidateQueries({ queryKey: ["users-roles"] });
    } catch (cause) {
      toast.error(errMsg(cause));
    } finally {
      setActionUserId("");
    }
  }

  async function removeEmployee(userId: string) {
    setActionUserId(userId);
    try {
      await deleteEmployee({ data: { userId } });
      toast.success("Employee account deleted");
      await qc.invalidateQueries({ queryKey: ["users-roles"] });
    } catch (cause) {
      toast.error(errMsg(cause));
    } finally {
      setActionUserId("");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & roles"
        subtitle="Control who can access the workspace and which actions they can perform."
        actions={<CreateEmployeeDialog />}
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
            <p className="text-sm text-muted-foreground">Create employee accounts, manage access, and assign roles.</p>
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, role, or status" className="pl-9" aria-label="Search users by name, email, role, or status" />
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
          <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-sm">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Employee</th>
                  <th scope="col" className="px-4 py-3 font-medium">Roles</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
            {filteredUsers.map((profile) => {
              const userRoles = roles.filter((role) => role.user_id === profile.id).map((role) => role.role);
              const displayName = profile.full_name || profile.email || "Unnamed user";
              const active = profile.active && (accountStatus.get(profile.id) ?? true);
              const isSelf = profile.id === me.data?.user.id;
              return (
                <Fragment key={profile.id}>
                  <tr className="align-middle hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <p className="font-medium">{displayName}{isSelf && <span className="ml-2 text-xs font-normal text-muted-foreground">You</span>}</p>
                      <p className="text-xs text-muted-foreground">{profile.email || "No email"}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {userRoles.length ? userRoles.map((role) => <Badge key={role} variant="secondary" className="px-2 py-0.5 text-[11px]">{ROLE_LABELS[role]}</Badge>) : <span className="text-xs text-warning">No roles assigned</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={active ? "secondary" : "outline"} className={active ? "bg-success/10 text-success" : "text-warning"}>{active ? "Active" : "Deactivated"}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button type="button" size="sm" variant="outline" disabled={actionUserId === profile.id || isSelf} onClick={() => void changeActive(profile.id, !active)}>
                          <Power className="mr-1.5 h-3.5 w-3.5" />{active ? "Deactivate" : "Activate"}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" aria-expanded={expandedUserId === profile.id} onClick={() => setExpandedUserId((current) => current === profile.id ? "" : profile.id)}>
                          Manage roles<ChevronDown className={`ml-1 h-3.5 w-3.5 transition-transform ${expandedUserId === profile.id ? "rotate-180" : ""}`} />
                        </Button>
                        <DeleteEmployeeDialog name={displayName} disabled={actionUserId === profile.id || isSelf} onDelete={() => removeEmployee(profile.id)} />
                      </div>
                    </td>
                  </tr>
                  {expandedUserId === profile.id && <tr className="bg-muted/20"><td colSpan={4} className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                    {ALL_ROLES.map((role) => {
                      const checked = userRoles.includes(role);
                      const isOwnAdminRole = isSelf && role === "admin";
                      return (
                        <label key={role} title={ROLE_DESCRIPTIONS[role]} className={`flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors ${checked ? "bg-primary/10" : "hover:bg-muted"} ${isOwnAdminRole ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                          <Checkbox checked={checked} disabled={isOwnAdminRole} onCheckedChange={(value) => void toggle(profile.id, role, !!value)} aria-label={`${checked ? "Remove" : "Assign"} ${ROLE_LABELS[role]} for ${displayName}`} />
                          <span className="text-xs font-medium">{ROLE_LABELS[role]}</span>
                        </label>
                      );
                    })}
                    </div>
                    {isSelf && <p className="mt-2 text-xs text-muted-foreground">Your Admin role is protected.</p>}
                  </td></tr>}
                </Fragment>
              );
            })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function CreateEmployeeDialog() {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<AppRole>("supervisor");
  const [sending, setSending] = useState(false);
  const qc = useQueryClient();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    try {
      const result = await createEmployee({ data: { fullName, email, password, role } });
      toast.success(`Account created for ${result.email}`);
      setFullName("");
      setEmail("");
      setPassword("");
      setShowPassword(false);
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
      <DialogTrigger asChild><Button><UserRoundPlus className="mr-1 h-4 w-4" />Create employee</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create employee account</DialogTitle>
          <p className="text-sm text-muted-foreground">The employee can sign in with this email and password. Share the credentials with them securely.</p>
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
            <Label htmlFor="invite-password">Password</Label>
            <div className="relative">
              <Input id="invite-password" type={showPassword ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} maxLength={128} className="pr-11" />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 text-muted-foreground"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">At least 8 characters. The password is sent only to Supabase Auth and is not saved in the app.</p>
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
          <Button type="submit" disabled={sending}>{sending ? "Creating account…" : "Create account"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteEmployeeDialog({ name, disabled, onDelete }: { name: string; disabled: boolean; onDelete: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="destructive" disabled={disabled}><Trash2 className="mr-2 h-4 w-4" />Delete</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>This permanently deletes the employee’s sign-in account, profile, and assigned roles. This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={onDelete}>Delete employee</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
