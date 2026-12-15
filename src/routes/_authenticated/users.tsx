import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { InitialsAvatar, PageHeader, Stat } from "@/components/page-header";
import { useMe } from "@/hooks/use-me";
import { ASSIGNABLE_ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS, errMsg, toAssignableRoles, type AssignableRole } from "@/lib/format";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createEmployee, deleteEmployee, listEmployeeAccounts, setEmployeeActive, setEmployeeRole, updateEmployee } from "@/lib/users.functions";
import { toast } from "sonner";
import { ChevronDown, Copy, Eye, EyeOff, KeyRound, Pencil, Power, Search, ShieldCheck, Trash2, UsersRound, UserRoundPlus } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/users")({
  head: () => ({ meta: [{ title: "Users & roles — Contractor payments" }] }),
  component: Users,
});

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
      const userRoles = toAssignableRoles(roles.filter((role) => role.user_id === profile.id).map((role) => role.role)).map((role) => ROLE_LABELS[role]);
      const active = profile.active && (accountStatus.get(profile.id) ?? true);
      return [profile.full_name, profile.email, ...userRoles, active ? "active" : "deactivated"]
        .some((value) => value?.toLowerCase().includes(needle));
    });
  }, [profiles, roles, accountStatus, search]);
  const assignedCount = profiles.filter((profile) => roles.some((role) => role.user_id === profile.id)).length;
  const activeProfileIds = new Set(profiles.filter((profile) => profile.active && accountStatus.get(profile.id) !== false).map((profile) => profile.id));
  const adminCount = new Set(roles.filter((role) => (role.role === "admin" || role.role === "super_admin") && activeProfileIds.has(role.user_id)).map((role) => role.user_id)).size;

  if (!me.isAdmin) return <p className="text-muted-foreground">Only Admins can manage users.</p>;

  async function toggle(userId: string, role: AssignableRole, enabled: boolean) {
    setActionUserId(userId);
    try {
      await setEmployeeRole({ data: { userId, role, enabled } });
      toast.success(`${ROLE_LABELS[role]} ${enabled ? "assigned" : "removed"}`);
      await qc.invalidateQueries({ queryKey: ["users-roles"] });
      await qc.invalidateQueries({ queryKey: ["me"] });
    } catch (cause) {
      toast.error(errMsg(cause));
    } finally {
      setActionUserId("");
    }
  }

  async function changeActive(userId: string, active: boolean) {
    setActionUserId(userId);
    try {
      await setEmployeeActive({ data: { userId, active } });
      toast.success(active ? "Account activated" : "Account deactivated");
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
      toast.success("Account deleted");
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
        <Stat label="Total users" value={profiles.length} icon={UsersRound} />
        <Stat label="Access assigned" value={assignedCount} icon={KeyRound} />
        <Stat label="Administrators" value={adminCount} icon={ShieldCheck} />
      </section>

      <section>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-semibold">Team directory</h2>
            <p className="text-sm text-muted-foreground">Create sign-ins, reset passwords and assign roles.</p>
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
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">User</th>
                  <th scope="col" className="px-4 py-3 font-medium">Roles</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
            {filteredUsers.map((profile) => {
              const userRoles = toAssignableRoles(roles.filter((role) => role.user_id === profile.id).map((role) => role.role));
              const displayName = profile.full_name || profile.email || "Unnamed user";
              const active = profile.active && (accountStatus.get(profile.id) ?? true);
              const isSelf = profile.id === me.data?.user.id;
              return (
                <Fragment key={profile.id}>
                  <tr className="align-middle hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <InitialsAvatar name={displayName} />
                        <div className="min-w-0">
                          <p className="font-medium">{displayName}{isSelf && <span className="ml-2 text-xs font-normal text-muted-foreground">You</span>}</p>
                          <p className="text-xs text-muted-foreground">{profile.email || "No email"}</p>
                        </div>
                      </div>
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
                      <div className="flex justify-end gap-1.5">
                        <EditEmployeeDialog userId={profile.id} name={profile.full_name ?? ""} email={profile.email ?? ""} />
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
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {ASSIGNABLE_ROLES.map((role) => {
                      const checked = userRoles.includes(role);
                      const locked = (isSelf && role === "super_admin") || actionUserId === profile.id;
                      return (
                        <label key={role} className={`flex items-start gap-3 rounded-md border p-3 transition-colors ${checked ? "border-primary/40 bg-primary/5" : "border-border bg-card hover:bg-muted/50"} ${locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                          <Checkbox className="mt-0.5" checked={checked} disabled={locked} onCheckedChange={(value) => void toggle(profile.id, role, !!value)} aria-label={`${checked ? "Remove" : "Assign"} ${ROLE_LABELS[role]} for ${displayName}`} />
                          <span><span className="block text-sm font-medium">{ROLE_LABELS[role]}</span><span className="block text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</span></span>
                        </label>
                      );
                    })}
                    </div>
                    {isSelf && <p className="mt-2 text-xs text-muted-foreground">You cannot remove your own Super Admin role.</p>}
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

function generatePassword() {
  // Skips look-alike characters so the password can be read out or typed easily.
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  // Discard bytes past the last full multiple to keep every character equally likely.
  const limit = 256 - (256 % alphabet.length);
  let password = "";
  while (password.length < 14) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      if (byte < limit && password.length < 14) password += alphabet[byte % alphabet.length];
    }
  }
  return password;
}

function PasswordField({ id, value, onChange, required }: { id: string; value: string; onChange: (value: string) => void; required: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <Input id={id} type={visible ? "text" : "password"} autoComplete="new-password" value={value} onChange={(event) => onChange(event.target.value)} required={required} minLength={8} maxLength={128} className="pr-11" />
        <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-1/2 h-7 w-8 -translate-y-1/2 text-muted-foreground" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={() => setVisible((current) => !current)}>
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </Button>
      </div>
      <Button type="button" variant="outline" onClick={() => { onChange(generatePassword()); setVisible(true); }}>Generate</Button>
    </div>
  );
}

type Credentials = { email: string; password: string };

function CredentialsPanel({ credentials, onClose }: { credentials: Credentials; onClose: () => void }) {
  const signInUrl = `${window.location.origin}/auth`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(`Sign in: ${signInUrl}\nEmail: ${credentials.email}\nPassword: ${credentials.password}`);
      toast.success("Sign-in details copied");
    } catch {
      toast.error("Could not copy. Select the details and copy them manually.");
    }
  }
  return (
    <div className="grid gap-4">
      <dl className="grid gap-3 rounded-md border border-border bg-muted/40 p-4 text-sm">
        {[["Sign-in page", signInUrl], ["Email", credentials.email], ["Password", credentials.password]].map(([label, value]) => (
          <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-all font-medium">{value}</dd></div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">Copy the password now. It cannot be shown again, but you can set a new one at any time.</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>Done</Button>
        <Button type="button" onClick={() => void copy()}><Copy className="mr-1 h-4 w-4" />Copy details</Button>
      </div>
    </div>
  );
}

function CreateEmployeeDialog() {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AssignableRole>("site_supervisor");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Credentials | null>(null);
  const qc = useQueryClient();

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) {
      setFullName("");
      setEmail("");
      setPassword("");
      setRole("site_supervisor");
      setCreated(null);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await createEmployee({ data: { fullName, email, password, role } });
      setCreated({ email: result.email, password });
      await qc.invalidateQueries({ queryKey: ["users-roles"] });
      await qc.invalidateQueries({ queryKey: ["site-supervisors"] });
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild><Button><UserRoundPlus className="mr-1 h-4 w-4" />Create user</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{created ? "Account ready" : "Create user account"}</DialogTitle>
          <DialogDescription>{created ? "This person can sign in now with these details." : "Set the email and password this person will sign in with. No email confirmation is needed."}</DialogDescription>
        </DialogHeader>
        {created ? <CredentialsPanel credentials={created} onClose={() => changeOpen(false)} /> : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="create-name">Full name</Label>
              <Input id="create-name" autoComplete="off" value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={120} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-email">Email</Label>
              <Input id="create-email" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-password">Password</Label>
              <PasswordField id="create-password" value={password} onChange={setPassword} required />
              <p className="text-xs text-muted-foreground">At least 8 characters.</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-role">Role</Label>
              <Select value={role} onValueChange={(value) => setRole(value as AssignableRole)}>
                <SelectTrigger id="create-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ASSIGNABLE_ROLES.map((option) => <SelectItem key={option} value={option}>{ROLE_LABELS[option]}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</p>
            </div>
            <Button type="submit" disabled={saving}>{saving ? "Creating account…" : "Create account"}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditEmployeeDialog({ userId, name, email: currentEmail }: { userId: string; name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState(name);
  const [email, setEmail] = useState(currentEmail);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [updated, setUpdated] = useState<Credentials | null>(null);
  const qc = useQueryClient();

  function changeOpen(next: boolean) {
    setOpen(next);
    setFullName(name);
    setEmail(currentEmail);
    setPassword("");
    setUpdated(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await updateEmployee({ data: { userId, fullName, email, password } });
      toast.success("Sign-in details updated");
      if (password) setUpdated({ email: result.email, password });
      else setOpen(false);
      await qc.invalidateQueries({ queryKey: ["users-roles"] });
      await qc.invalidateQueries({ queryKey: ["profiles"] });
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild><Button type="button" size="sm" variant="outline"><Pencil className="mr-1 h-3.5 w-3.5" />Edit login</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{updated ? "Password changed" : "Edit sign-in details"}</DialogTitle>
          <DialogDescription>{updated ? "Share the new details with this person." : "Change this person's name, email or password."}</DialogDescription>
        </DialogHeader>
        {updated ? <CredentialsPanel credentials={updated} onClose={() => changeOpen(false)} /> : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor={`name-${userId}`}>Full name</Label>
              <Input id={`name-${userId}`} autoComplete="off" value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={120} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`email-${userId}`}>Email</Label>
              <Input id={`email-${userId}`} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`password-${userId}`}>New password</Label>
              <PasswordField id={`password-${userId}`} value={password} onChange={setPassword} required={false} />
              <p className="text-xs text-muted-foreground">Leave blank to keep the current password.</p>
            </div>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeleteEmployeeDialog({ name, disabled, onDelete }: { name: string; disabled: boolean; onDelete: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" disabled={disabled} aria-label={`Delete ${name}`}><Trash2 className="h-4 w-4" /></Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>This permanently deletes the user’s sign-in account, profile, and assigned roles. This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={onDelete}>Delete user</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
