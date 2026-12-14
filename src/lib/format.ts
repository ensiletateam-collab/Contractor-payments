export const inr = (n: number | string | null | undefined) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    Number(n ?? 0),
  );

export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export const fmtDateTime = (d: string | null | undefined) =>
  d
    ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

export type AppRole =
  | "admin" | "project_manager" | "supervisor" | "accounts" | "ceo"
  | "super_admin" | "head_operations" | "purchaser" | "accountant" | "design" | "site_supervisor";
export const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Super Admin", project_manager: "Head of Operations", supervisor: "Site Supervisor",
  accounts: "Accountant", ceo: "Head of Operations", super_admin: "Super Admin",
  head_operations: "Head of Operations", purchaser: "Purchaser", accountant: "Accountant",
  design: "Design", site_supervisor: "Site Supervisor",
};
export const ALL_ROLES: AppRole[] = ["super_admin", "head_operations", "admin", "purchaser", "accountant", "design", "site_supervisor"];

export type StageStatus = "pending" | "eligible" | "approved" | "paid" | "rejected";
export const STAGE_LABELS: Record<StageStatus, string> = {
  pending: "In progress",
  eligible: "Payment eligible",
  approved: "Approved",
  paid: "Paid",
  rejected: "Sent back",
};

export const ACTION_LABELS: Record<string, string> = {
  item_completed: "Marked complete",
  item_uncompleted: "Unmarked complete",
  item_verified: "Verified",
  item_unverified: "Verification removed",
  became_eligible: "Became payment eligible",
  status_reset: "Conditions no longer met",
  approved: "Approved for payment",
  rejected: "Sent back",
  paid: "Payment recorded",
};

export function errMsg(e: unknown) {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Something went wrong";
}

/** Compute a stage amount the same way the database does. */
export function stageAmount(contract: number, type: "fixed" | "percent", value: number) {
  return type === "percent" ? Math.round(contract * value) / 100 : value;
}
