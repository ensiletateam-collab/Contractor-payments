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
    canManage: has("admin", "project_manager"),
    canManageContractors: has("admin", "project_manager", "accounts"),
    canVerify: has("admin", "project_manager", "supervisor"),
    canApprove: has("admin", "project_manager", "ceo"),
    canPay: has("admin", "accounts"),
    canDeleteProject: has("admin", "ceo"),
    isAdmin: has("admin"),
  };
}
