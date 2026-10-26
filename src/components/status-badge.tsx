import { cn } from "@/lib/utils";
import { STAGE_LABELS, type StageStatus } from "@/lib/format";
import { Lock } from "lucide-react";

const styles: Record<StageStatus, string> = {
  pending: "bg-muted text-muted-foreground border-border",
  eligible: "bg-warning/20 text-warning-foreground border-warning/50",
  approved: "bg-info/15 text-info border-info/40",
  paid: "bg-success/15 text-success border-success/40",
  rejected: "bg-destructive/10 text-destructive border-destructive/40",
};

export function StatusBadge({ status, locked }: { status: StageStatus; locked?: boolean }) {
  if (locked && status === "pending")
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">
        <Lock className="h-3 w-3" /> Locked
      </span>
    );
  return (
    <span className={cn("inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-medium", styles[status])}>
      {STAGE_LABELS[status]}
    </span>
  );
}
