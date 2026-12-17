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
  reported_quantity?: number | null;
  verified_quantity?: number;
  earned_amount?: number;
  paid_amount?: number;
  advance_amount?: number;
  last_paid_on?: string | null;
  stages: {
    id: string;
    seq: number;
    name: string;
    amount?: number | null;
    amount_type?: string | null;
    amount_value?: number | null;
    is_advance?: boolean;
    status: StageStatus;
    target_quantity?: number | null;
    reported_quantity?: number;
    verified_quantity?: number;
    progress_percent?: number;
    earned_amount?: number | null;
    paid_amount?: number | null;
    ready_to_pay?: number | null;
  }[];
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

export type PayableWork = { contract_amount: number | null; earned_amount?: number; paid_amount?: number };

/** Amounts for one work, from the totals the database calculates. */
export function workAmounts(work: PayableWork) {
  const contract = Number(work.contract_amount ?? 0);
  const earned = Number(work.earned_amount ?? 0);
  const paid = Number(work.paid_amount ?? 0);
  const money = (value: number) => Math.round(Math.max(0, value) * 100) / 100;
  return { contract, earned, paid, ready: money(earned - paid), openAdvance: money(paid - earned), balance: money(contract - paid) };
}

export function summarize(works: WorkFull[]) {
  const total = { contract: 0, earned: 0, paid: 0, ready: 0, openAdvance: 0, balance: 0, approved: 0, eligible: 0 };
  for (const work of works) {
    const amounts = workAmounts(work);
    for (const key of Object.keys(amounts) as (keyof typeof amounts)[]) total[key] += amounts[key];
    for (const stage of work.stages) {
      if (stage.status === "approved") total.approved += Number(stage.amount);
      else if (stage.status === "eligible") total.eligible += Number(stage.amount);
    }
  }
  return total;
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
