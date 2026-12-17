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
  const isSuperAdmin = has("admin", "super_admin");
  const isHeadOperations = has("project_manager", "head_operations", "ceo");
  const isPurchaser = has("purchaser");
  const isAccountant = has("accounts", "accountant");
  const isSiteSupervisor = has("supervisor", "site_supervisor");
  const canSeeFinancial = isSuperAdmin || isHeadOperations || isPurchaser || isAccountant;
  return {
    ...q,
    roles,
    has,
    isSuperAdmin,
    isHeadOperations,
    isPurchaser,
    isAccountant,
    isSiteSupervisor,
    canSeeFinancial,
    canManage: isSuperAdmin || isHeadOperations || isPurchaser,
    canManageProjects: isSuperAdmin || isHeadOperations,
    canManageContractors: isSuperAdmin || isHeadOperations || isPurchaser || isAccountant,
    canCompleteWork: isSuperAdmin || isHeadOperations || isSiteSupervisor,
    canVerify: isSuperAdmin || isHeadOperations,
    canApprove: isSuperAdmin || isHeadOperations,
    canPay: isSuperAdmin || isAccountant,
    canSeeActivity: isSuperAdmin || isHeadOperations,
    canDeleteProject: isSuperAdmin,
    isAdmin: isSuperAdmin,
  };
}
