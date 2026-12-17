export const inr = (n: number | string | null | undefined) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    Number(n ?? 0),
  );

/** Rupees with paise, for entering and checking payments. */
export const inrExact = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

/** Rupees, with paise only when there are any. */
export const money = (n: number) => (Number.isInteger(Math.round(n * 100) / 100) ? inr(n) : inrExact(n));

/** Today in the user's own time zone; toISOString alone would give the UTC date. */
export function localToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export const PAYMENT_MODES: Record<string, string> = {
  bank_transfer: "Bank transfer",
  upi: "UPI",
  cheque: "Cheque",
  cash: "Cash",
};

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
/** Roles an admin can assign. Older role names remain valid but are no longer offered. */
export const ASSIGNABLE_ROLES = ["super_admin", "head_operations", "purchaser", "accountant", "site_supervisor", "design"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];
/** Every stored role that grants the same access as an assignable role. */
export const ROLE_GROUPS: Record<AssignableRole, AppRole[]> = {
  super_admin: ["super_admin", "admin"],
  head_operations: ["head_operations", "project_manager", "ceo"],
  purchaser: ["purchaser"],
  accountant: ["accountant", "accounts"],
  site_supervisor: ["site_supervisor", "supervisor"],
  design: ["design"],
};
export const ROLE_DESCRIPTIONS: Record<AssignableRole, string> = {
  super_admin: "Full access, including user accounts and all payments",
  head_operations: "Creates projects, assigns site teams, verifies site work and approves stages",
  purchaser: "Creates contractor work and manages purchase orders",
  accountant: "Records payments for verified work",
  site_supervisor: "Sees stages and reports completed work for assigned projects, without rates or amounts",
  design: "Views project work without any financial information",
};
/** Collapse stored roles, including older names, to the roles shown in the app. */
export const toAssignableRoles = (roles: AppRole[]): AssignableRole[] =>
  ASSIGNABLE_ROLES.filter((role) => ROLE_GROUPS[role].some((stored) => roles.includes(stored)));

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
  remark: "Remark",
};

export function errMsg(e: unknown) {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Something went wrong";
}

/** Compute a stage amount the same way the database does. */
export function stageAmount(contract: number, type: "fixed" | "percent", value: number) {
  return type === "percent" ? Math.round(contract * value) / 100 : value;
}
