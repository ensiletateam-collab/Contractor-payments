import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { errMsg, inrExact, PAYMENT_MODES } from "@/lib/format";
import { useCategories, useContractors } from "@/lib/queries";

// Corrections only Super Admins can make. The database checks the role again.

const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
type Result = PromiseLike<{ error: { message: string } | null }>;

/** Run a change, report the outcome and refresh every page that shows it. */
function useChange(success: string, onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (change: () => Result) => {
      const { error } = await change();
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(success);
      onDone?.();
      void qc.invalidateQueries();
    },
    onError: (error) => toast.error(errMsg(error)),
  });
}

function EditDialog({
  title,
  compact,
  success,
  save,
  children,
}: {
  title: string;
  compact?: boolean;
  success: string;
  save: (form: FormData) => Result;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const change = useChange(success, () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {compact ? (
          <Button size="icon" variant="ghost" aria-label={title} title={title}>
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button variant="outline">
            <Pencil className="mr-1 h-4 w-4" /> {title}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            change.mutate(() => save(form));
          }}
        >
          {children}
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? "Saving…" : "Save changes"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  label,
  compact,
  title,
  description,
  success,
  remove,
  onDeleted,
}: {
  label: string;
  compact?: boolean;
  title: string;
  description: string;
  success: string;
  remove: () => Result;
  onDeleted?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const change = useChange(success, () => {
    setOpen(false);
    onDeleted?.();
  });
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          size={compact ? "icon" : "default"}
          variant={compact ? "ghost" : "outline"}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          aria-label={label}
          title={label}
        >
          <Trash2 className={compact ? "h-4 w-4" : "mr-1 h-4 w-4"} />
          {!compact && label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription>{description} This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={change.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={change.isPending}
            onClick={(event) => {
              event.preventDefault();
              change.mutate(remove);
            }}
          >
            {change.isPending ? "Deleting…" : label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Label className="grid min-w-0 content-start gap-2">
      {label}
      {children}
    </Label>
  );
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

type EditableWork = {
  id: string;
  title: string;
  category_id: string | null;
  contractor_id: string;
  quantity: number | null;
  unit: string | null;
  contract_amount: number | null;
  paid_amount?: number;
};

export function WorkActions({ work, onDeleted }: { work: EditableWork; onDeleted: () => void }) {
  const { data: categories = [] } = useCategories();
  const { data: contractors = [] } = useContractors();
  const paid = Number(work.paid_amount ?? 0);
  return (
    <>
      <EditDialog
        title="Edit work"
        success="Work updated"
        save={(form) =>
          supabase.rpc("admin_update_work", {
            _work_id: work.id,
            _title: text(form, "title"),
            _category_id: text(form, "category") || null,
            _contractor_id: text(form, "contractor"),
            _quantity: Number(form.get("quantity")),
            _unit: text(form, "unit"),
            _contract_amount: Number(form.get("amount")),
          })
        }
      >
        <Field label="Work name">
          <Input name="title" defaultValue={work.title} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select
              key={categories.length}
              name="category"
              defaultValue={work.category_id ?? ""}
              className={selectClass}
            >
              <option value="">None</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Contractor">
            <select
              key={contractors.length}
              name="contractor"
              defaultValue={work.contractor_id}
              required
              className={selectClass}
            >
              {contractors
                .filter((contractor) => contractor.active || contractor.id === work.contractor_id)
                .map((contractor) => (
                  <option key={contractor.id} value={contractor.id}>
                    {contractor.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Quantity">
            <Input
              name="quantity"
              type="number"
              min="0"
              step="0.001"
              defaultValue={work.quantity ?? ""}
              required
            />
          </Field>
          <Field label="Unit">
            <Input name="unit" defaultValue={work.unit ?? ""} required />
          </Field>
        </div>
        <Field label="Total PO amount (₹)">
          <Input
            name="amount"
            type="number"
            min="0"
            step="0.01"
            defaultValue={work.contract_amount ?? ""}
            required
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          Percentage stages are recalculated from this amount.
        </p>
      </EditDialog>
      <DeleteDialog
        label="Delete work"
        title={`Delete ${work.title}?`}
        description={`This permanently deletes the work with its stages, site progress and payment history${paid > 0 ? `, including ${inrExact(paid)} already recorded as paid` : ""}.`}
        success="Work deleted"
        remove={() => supabase.rpc("force_delete_work", { _work_id: work.id })}
        onDeleted={onDeleted}
      />
    </>
  );
}

type EditablePayment = {
  id: string;
  amount: number;
  paid_on: string;
  mode: string;
  reference: string | null;
  notes: string | null;
  payment_type: string;
};

export function PaymentActions({ payment }: { payment: EditablePayment }) {
  return (
    <div className="flex">
      <EditDialog
        compact
        title="Edit payment"
        success="Payment updated"
        save={(form) =>
          supabase.rpc("admin_update_payment", {
            _payment_id: payment.id,
            _amount: Number(form.get("amount")),
            _paid_on: text(form, "paid_on"),
            _mode: text(form, "mode"),
            _reference: text(form, "reference"),
            _notes: text(form, "notes"),
            _payment_type: text(form, "type"),
          })
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount paid (₹)">
            <Input
              name="amount"
              type="number"
              min="0.01"
              step="0.01"
              defaultValue={payment.amount}
              required
            />
          </Field>
          <Field label="Payment type">
            <select name="type" defaultValue={payment.payment_type} className={selectClass}>
              <option value="progress">For completed work</option>
              <option value="advance">Advance</option>
            </select>
          </Field>
          <Field label="Paid on">
            <Input name="paid_on" type="date" defaultValue={payment.paid_on} required />
          </Field>
          <Field label="Method">
            <select name="mode" defaultValue={payment.mode} className={selectClass}>
              {Object.entries(PAYMENT_MODES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Reference number (optional)">
          <Input name="reference" defaultValue={payment.reference ?? ""} />
        </Field>
        <Field label="Notes (optional)">
          <Textarea name="notes" rows={2} defaultValue={payment.notes ?? ""} />
        </Field>
      </EditDialog>
      <DeleteDialog
        compact
        label="Delete payment"
        title={`Delete the payment of ${inrExact(payment.amount)}?`}
        description="The amount goes back to the pending balance, and stages it covered are reopened."
        success="Payment deleted"
        remove={() => supabase.rpc("admin_delete_payment", { _payment_id: payment.id })}
      />
    </div>
  );
}

type EditableProgress = {
  id: string;
  completed_quantity: number | null;
  progress_date: string;
  notes: string;
  verified: boolean;
};

export function ProgressActions({ log, unit }: { log: EditableProgress; unit: string | null }) {
  return (
    <div className="flex">
      {log.completed_quantity != null && (
        <EditDialog
          compact
          title="Edit progress update"
          success="Progress update saved"
          save={(form) =>
            supabase.rpc("admin_update_progress", {
              _log_id: log.id,
              _quantity: Number(form.get("quantity")),
              _date: text(form, "date"),
              _notes: text(form, "notes"),
            })
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Total completed${unit ? ` (${unit})` : ""}`}>
              <Input
                name="quantity"
                type="number"
                min="0"
                step="0.001"
                defaultValue={log.completed_quantity}
                required
              />
            </Field>
            <Field label="Date">
              <Input name="date" type="date" defaultValue={log.progress_date} required />
            </Field>
          </div>
          <Field label="Remarks">
            <Textarea name="notes" rows={3} defaultValue={log.notes} required />
          </Field>
        </EditDialog>
      )}
      <DeleteDialog
        compact
        label="Delete progress update"
        title="Delete this progress update?"
        description={
          log.verified
            ? "This update is verified, so the earned amount may change."
            : "The site team will need to report it again if it was correct."
        }
        success="Progress update deleted"
        remove={() => supabase.rpc("admin_delete_progress", { _log_id: log.id })}
      />
    </div>
  );
}
