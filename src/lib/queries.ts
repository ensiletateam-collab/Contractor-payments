import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { StageStatus } from "@/lib/format";
import { useMe } from "@/hooks/use-me";

export type WorkFull = {
  id: string;
  title: string;
  contract_amount: number | null;
  po_rate?: number | null;
  po_document_path?: string | null;
  sequential: boolean;
  project_id: string;
  contractor_id: string;
  quantity: number | null;
  unit: string | null;
  category_id: string | null;
  boq_import_id: string | null;
  boq_item_key: string | null;
  boq_parent_item_key: string | null;
  boq_parent_title: string | null;
  boq_parent_quantity: number | null;
  boq_parent_unit: string | null;
  boq_active: boolean;
  projects: { name: string } | null;
  contractors: { name: string } | null;
  work_categories: { name: string } | null;
  work_progress_status?: string;
  payment_status?: string;
  stages: { id: string; seq: number; name: string; amount?: number | null; status: StageStatus }[];
};

export function useWorksFull() {
  const me = useMe();
  return useQuery({
    queryKey: ["works-full", me.canSeeFinancial],
    enabled: !me.isLoading && Boolean(me.data),
    queryFn: async () => {
      const view = me.canSeeFinancial ? "works_financial_view" : "works_site_view";
      const { data, error } = await supabase.from(view).select("*").order("created_at");
      if (error) throw error;
      return (data ?? []).filter((work) => !("boq_active" in work) || work.boq_active !== false).map((work) => ({
        ...work,
        projects: { name: work.project_name },
        contractors: { name: work.contractor_name },
        work_categories: work.category_name ? { name: work.category_name } : null,
        stages: Array.isArray(work.stages) ? work.stages : [],
      })) as unknown as WorkFull[];
    },
  });
}

export function summarize(works: WorkFull[]) {
  let contract = 0, paid = 0, approved = 0, eligible = 0;
  for (const w of works) {
    contract += Number(w.contract_amount);
    for (const s of w.stages) {
      const a = Number(s.amount);
      if (s.status === "paid") paid += a;
      else if (s.status === "approved") approved += a;
      else if (s.status === "eligible") eligible += a;
    }
  }
  return { contract, paid, approved, eligible, balance: contract - paid };
}

export function groupBy<T>(arr: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of arr) {
    const k = key(x);
    m.set(k, [...(m.get(k) ?? []), x]);
  }
  return m;
}

export function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase.from("projects_access_view").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}
export function useContractors() {
  return useQuery({
    queryKey: ["contractors"],
    queryFn: async () => {
      const { data, error } = await supabase.from("contractors_access_view").select("*").order("name");
      if (error) throw error;
      return data;
    },
  });
}
export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data, error } = await supabase.from("work_categories").select("*").order("name");
      if (error) throw error;
      return data;
    },
  });
}
export function useProfiles() {
  return useQuery({
    queryKey: ["profiles"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("*");
      if (error) throw error;
      return new Map((data ?? []).map((p) => [p.id, p.full_name || p.email || "User"]));
    },
  });
}

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
