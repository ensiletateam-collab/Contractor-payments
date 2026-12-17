import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="break-words text-2xl font-semibold">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-muted-foreground">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

type Tone = "success" | "warning" | "info";
const VALUE_TONE: Record<Tone, string> = { success: "text-success", warning: "text-foreground", info: "text-info" };
const ICON_TONE: Record<Tone, string> = {
  success: "bg-success/10 text-success",
  warning: "bg-warning/20 text-warning-foreground",
  info: "bg-info/10 text-info",
};

export function Stat({ label, value, tone, icon: Icon }: { label: string; value: ReactNode; tone?: Tone; icon?: ComponentType<{ className?: string }> }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-4 shadow-xs">
      <div className="min-w-0">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className={cn("num mt-1.5 break-words text-lg font-semibold sm:text-xl", tone && VALUE_TONE[tone])}>{value}</div>
      </div>
      {Icon && (
        <span className={cn("hidden rounded-md p-2 sm:block", tone ? ICON_TONE[tone] : "bg-primary/10 text-primary")}>
          <Icon className="h-4 w-4" />
        </span>
      )}
    </div>
  );
}

/** Card section with an optional heading row. */
export function Panel({ title, description, actions, children, className }: { title?: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("overflow-hidden rounded-lg border border-border bg-card shadow-xs", className)}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 className="font-semibold">{title}</h2>
            {description && <div className="mt-0.5 text-sm text-muted-foreground">{description}</div>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function ProgressBar({ value, label, tone = "primary" }: { value: number; label: string; tone?: "primary" | "success" }) {
  const percent = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={cn("h-full rounded-full transition-[width]", tone === "success" ? "bg-success" : "bg-primary")} style={{ width: `${percent}%` }} />
      </div>
      <span className="num w-10 text-right text-xs text-muted-foreground">{percent}%</span>
    </div>
  );
}

export function InitialsAvatar({ name, className }: { name: string; className?: string }) {
  const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  return (
    <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary", className)}>
      {initials || "?"}
    </span>
  );
}

const WORK_STATUS: Record<string, [label: string, style: string]> = {
  not_started: ["Not started", "border-border bg-muted text-muted-foreground"],
  in_progress: ["In progress", "border-info/30 bg-info/10 text-info"],
  partially_completed: ["Partially completed", "border-info/30 bg-info/10 text-info"],
  completed: ["Completed", "border-success/30 bg-success/10 text-success"],
  on_hold: ["On hold", "border-warning/50 bg-warning/15 text-warning-foreground"],
  pending_verification: ["Pending verification", "border-warning/50 bg-warning/15 text-warning-foreground"],
  ready_to_pay: ["Ready to pay", "border-info/30 bg-info/10 text-info"],
  partially_paid: ["Partially paid", "border-info/30 bg-info/10 text-info"],
  fully_paid: ["Fully paid", "border-success/30 bg-success/10 text-success"],
  sent_back: ["Sent back", "border-destructive/40 bg-destructive/10 text-destructive"],
  verified: ["Verified", "border-success/30 bg-success/10 text-success"],
};

/** Work, payment and verification status, worded the same everywhere. */
export function WorkStatusBadge({ status }: { status: string }) {
  const [label, style] = WORK_STATUS[status] ?? [status.replaceAll("_", " "), "border-border bg-muted text-muted-foreground"];
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium", style)}>{label}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">{children}</div>;
}
