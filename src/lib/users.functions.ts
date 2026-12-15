import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { ASSIGNABLE_ROLES, ROLE_GROUPS, ROLE_LABELS } from "@/lib/format";

const inviteUserSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required").max(120),
  email: z.string().trim().email("Enter a valid email address").max(254),
  role: z.enum(ASSIGNABLE_ROLES),
});

const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required").max(120),
  email: z.string().trim().email("Enter a valid email address").max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  role: z.enum(ASSIGNABLE_ROLES),
});

const userIdSchema = z.object({ userId: z.string().uuid() });

const updateEmployeeSchema = userIdSchema.extend({
  fullName: z.string().trim().min(1, "Name is required").max(120),
  email: z.string().trim().email("Enter a valid email address").max(254),
  // Blank keeps the current password.
  password: z.union([z.literal(""), z.string().min(8, "Password must be at least 8 characters").max(128)]),
});

const employeeRoleSchema = userIdSchema.extend({
  role: z.enum(ASSIGNABLE_ROLES),
  enabled: z.boolean(),
});

type AppSupabaseClient = SupabaseClient<Database>;

async function requireAdmin(context: { supabase: AppSupabaseClient; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error) throw new Error("Could not verify administrator permissions.");
  if (!data) throw new Error("Only Admins can manage users.");
}

/** Record a user-management action for the Activity page. Never blocks the action itself. */
async function logUserActivity(supabaseAdmin: AppSupabaseClient, actorId: string, action: string, summary: string) {
  const { error } = await supabaseAdmin.rpc("add_activity", { _actor: actorId, _entity: "user", _action: action, _summary: summary });
  if (error) console.error("Could not record user activity:", error.message);
}

async function accountName(supabaseAdmin: AppSupabaseClient, userId: string) {
  const { data } = await supabaseAdmin.from("profiles").select("full_name,email").eq("id", userId).maybeSingle();
  return data?.full_name || data?.email || "a user";
}

async function getAdminAccounts(supabaseAdmin: AppSupabaseClient) {
  const users: Array<{ id: string; email: string | undefined; banned_until: string | undefined }> = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Could not load employee account status: ${error.message}`);
    users.push(...data.users.map((user) => ({ id: user.id, email: user.email, banned_until: user.banned_until })));
    if (data.users.length < 1000) break;
  }
  return users;
}

async function protectLastAdmin(supabaseAdmin: AppSupabaseClient, targetUserId: string) {
  const [{ data: adminRoles, error: rolesError }, accounts] = await Promise.all([
    supabaseAdmin.from("user_roles").select("user_id").in("role", ["admin", "super_admin"]),
    getAdminAccounts(supabaseAdmin),
  ]);
  if (rolesError) throw new Error("Could not verify administrator accounts.");
  const activeUserIds = new Set(accounts
    .filter((account) => !account.banned_until || new Date(account.banned_until).getTime() <= Date.now())
    .map((account) => account.id));
  // A user can hold both admin role names, so count people rather than rows.
  const activeAdminIds = [...new Set((adminRoles ?? []).map((role) => role.user_id))].filter((id) => activeUserIds.has(id));
  if (activeAdminIds.includes(targetUserId) && activeAdminIds.length <= 1) {
    throw new Error("This is the last active Admin account. Assign another active Admin first.");
  }
}

export const inviteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => inviteUserSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error: roleCheckError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (roleCheckError) throw new Error(roleCheckError.message);
    if (!isAdmin) throw new Error("Only Admins can invite users.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = data.email.trim().toLowerCase();
    const { data: invitation, error: invitationError } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: data.fullName.trim() },
      redirectTo: new URL("/accept-invite", getRequest().url).toString(),
    });
    if (invitationError) throw new Error(invitationError.message);
    if (!invitation.user) throw new Error("Supabase did not return the invited user.");

    const { error: assignmentError } = await supabaseAdmin.from("user_roles").insert({
      user_id: invitation.user.id,
      role: data.role,
    });
    if (assignmentError) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(invitation.user.id);
      if (cleanupError) console.error("Failed to clean up an invite without a role:", cleanupError);
      throw new Error(`Invite could not be completed because the role could not be assigned: ${assignmentError.message}`);
    }

    return { email, role: data.role };
  });

export const listEmployeeAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const accounts = await getAdminAccounts(supabaseAdmin);
    return accounts.map(({ id, banned_until }) => ({
      id,
      active: !banned_until || new Date(banned_until).getTime() <= Date.now(),
    }));
  });

export const createEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => createEmployeeSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = data.email.trim().toLowerCase();
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.fullName.trim() },
    });
    if (createError) throw new Error(createError.message);
    if (!created.user) throw new Error("Supabase did not return the new employee account.");

    const { error: roleError } = await supabaseAdmin.from("user_roles").insert({
      user_id: created.user.id,
      role: data.role,
    });
    if (roleError) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      if (cleanupError) console.error("Could not clean up an employee account without a role:", cleanupError);
      throw new Error(`The employee account was not completed because its role could not be assigned: ${roleError.message}`);
    }
    await logUserActivity(supabaseAdmin, context.userId, "created", `Created account for ${data.fullName} (${ROLE_LABELS[data.role]})`);
    return { id: created.user.id, email, role: data.role };
  });

/** Change a user's name, sign-in email and, when provided, their password. */
export const updateEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => updateEmployeeSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = data.email.toLowerCase();
    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      email,
      email_confirm: true,
      user_metadata: { full_name: data.fullName },
      ...(data.password ? { password: data.password } : {}),
    });
    if (authError) throw new Error(authError.message);
    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({ full_name: data.fullName, email })
      .eq("id", data.userId);
    if (profileError) throw new Error(`The sign-in was updated, but the profile was not: ${profileError.message}`);
    await logUserActivity(supabaseAdmin, context.userId, "updated", `Edited sign-in details of ${data.fullName}${data.password ? " and set a new password" : ""}`);
    return { userId: data.userId, email };
  });

export const setEmployeeRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => employeeRoleSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.enabled) {
      const { error } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: data.userId, role: data.role }, { onConflict: "user_id,role", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    } else {
      if (data.role === "super_admin") {
        if (data.userId === context.userId) throw new Error("You cannot remove your own Admin role.");
        await protectLastAdmin(supabaseAdmin, data.userId);
      }
      // Remove older role names too, otherwise the access would remain.
      const { error } = await supabaseAdmin
        .from("user_roles")
        .delete()
        .eq("user_id", data.userId)
        .in("role", ROLE_GROUPS[data.role]);
      if (error) throw new Error(error.message);
    }
    const name = await accountName(supabaseAdmin, data.userId);
    await logUserActivity(supabaseAdmin, context.userId, "updated", `${data.enabled ? "Gave" : "Removed"} the ${ROLE_LABELS[data.role]} role ${data.enabled ? "to" : "from"} ${name}`);
    return { userId: data.userId };
  });

export const setEmployeeActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => userIdSchema.extend({ active: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (data.userId === context.userId && !data.active) throw new Error("You cannot deactivate your own account.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!data.active) await protectLastAdmin(supabaseAdmin, data.userId);
    if (data.active) {
      const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { ban_duration: "none" });
      if (authError) throw new Error(authError.message);
      const { error: profileError } = await supabaseAdmin.from("profiles").update({ active: true }).eq("id", data.userId);
      if (profileError) {
        await supabaseAdmin.auth.admin.updateUserById(data.userId, { ban_duration: "876000h" });
        throw new Error(`The account could not be activated: ${profileError.message}`);
      }
    } else {
      const { error: profileError } = await supabaseAdmin.from("profiles").update({ active: false }).eq("id", data.userId);
      if (profileError) throw new Error(profileError.message);
      const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { ban_duration: "876000h" });
      if (authError) {
        await supabaseAdmin.from("profiles").update({ active: true }).eq("id", data.userId);
        throw new Error(`The account could not be deactivated: ${authError.message}`);
      }
    }
    await logUserActivity(supabaseAdmin, context.userId, "updated", `${data.active ? "Activated" : "Deactivated"} the account of ${await accountName(supabaseAdmin, data.userId)}`);
    return { userId: data.userId, active: data.active };
  });

export const deleteEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => userIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (data.userId === context.userId) throw new Error("You cannot delete your own account.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await protectLastAdmin(supabaseAdmin, data.userId);
    const name = await accountName(supabaseAdmin, data.userId);
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(error.message);
    await logUserActivity(supabaseAdmin, context.userId, "deleted", `Deleted the account of ${name}`);
    return { userId: data.userId };
  });
