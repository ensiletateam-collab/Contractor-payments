import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AppRole } from "@/lib/format";

export function useMe() {
  const q = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return null;
      const [{ data: roles }, { data: profile }] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", u.user.id),
        supabase.from("profiles").select("*").eq("id", u.user.id).maybeSingle(),
      ]);
      return {
        user: u.user,
        profile,
        roles: (roles ?? []).map((r) => r.role as AppRole),
      };
    },
  });
  const roles = q.data?.roles ?? [];
  const has = (...r: AppRole[]) => roles.some((x) => r.includes(x));
  return {
    ...q,
    roles,
    has,
    canManage: has("super_admin", "project_manager"),
    canManageContractors: has("super_admin", "project_manager", "accounts"),
    canVerify: has("super_admin", "project_manager", "supervisor"),
    canApprove: has("super_admin", "project_manager", "ceo"),
    canPay: has("super_admin", "accounts"),
    canDeleteProject: has("super_admin", "ceo"),
    canCreatePaymentRequest: has("admin", "super_admin", "project_manager"),
    isAdmin: has("super_admin"),
    isSuperAdmin: has("super_admin"),
  };
}
