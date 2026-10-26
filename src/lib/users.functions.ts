import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const inviteUserSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required").max(120),
  email: z.string().trim().email("Enter a valid email address").max(254),
  role: z.enum(["admin", "project_manager", "supervisor", "accounts", "ceo"]),
});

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
