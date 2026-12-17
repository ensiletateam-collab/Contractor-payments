import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { errMsg, inrExact, localToday, money, PAYMENT_MODES } from "@/lib/format";
import { workAmounts, type PayableWork } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

type PaymentType = "progress" | "advance";

/** Records an advance or a payment for verified work. The database enforces the same limits. */
export function PaymentDialog({ work, onDone }: { work: PayableWork & { id: string; title: string }; onDone: () => void }) {
  const totals = workAmounts(work);
  const limits: Record<PaymentType, number> = { progress: totals.ready, advance: totals.balance };
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<PaymentType>("progress");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const limit = limits[type];
  const entered = Number(amount || 0);

  function choose(next: PaymentType) {
    setType(next);
    setAmount(next === "progress" && totals.ready > 0 ? String(totals.ready) : "");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    const { error } = await supabase.rpc("record_work_payment", {
      _work_id: work.id,
      _amount: entered,
      _paid_on: String(form.get("paid_on")),
      _mode: String(form.get("mode")),
      _reference: String(form.get("reference") ?? ""),
      _notes: String(form.get("notes") ?? ""),
      _payment_type: type,
    });
    setSaving(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(type === "advance" ? "Advance recorded" : "Payment recorded");
    setOpen(false);
    onDone();
  }

  if (totals.balance <= 0) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) choose(totals.ready > 0 ? "progress" : "advance");
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant={totals.ready > 0 ? "default" : "outline"}>
          {totals.ready > 0 ? `Pay ${money(totals.ready)}` : "Give advance"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>{work.title}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-md border border-border bg-muted/50 p-4 text-sm">
            {([
              ["Contract", totals.contract],
              ["Earned from verified work", totals.earned],
              ["Already paid", totals.paid],
              ["To pay now", totals.ready],
            ] as const).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="num font-semibold">{inrExact(value)}</dd>
              </div>
            ))}
          </dl>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Payment type</legend>
            <div className="grid grid-cols-2 gap-2">
              {([
                ["progress", "For completed work", "Up to the amount earned"],
                ["advance", "Advance", "Before work is completed"],
              ] as const).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={cn(
                    "relative rounded-md border p-3 text-sm focus-within:ring-2 focus-within:ring-ring",
                    type === value ? "border-primary bg-primary/5" : "border-border",
                    limits[value] <= 0 ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                  )}
                >
                  <input
                    type="radio"
                    name="payment_type"
                    className="sr-only"
                    checked={type === value}
                    disabled={limits[value] <= 0}
                    onChange={() => choose(value)}
                  />
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-2">
            <Label htmlFor="payment-amount">Amount paid (₹)</Label>
            <Input
              id="payment-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              max={limit}
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">
              {entered > limit
                ? type === "progress" && limit < totals.balance
                  ? `Only ${inrExact(limit)} is verified and unpaid. To pay more, choose Advance.`
                  : `The most you can enter is ${inrExact(limit)}.`
                : `Contract balance after this payment: ${inrExact(totals.balance - entered)}`}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="payment-date">Paid on</Label>
              <Input id="payment-date" type="date" name="paid_on" defaultValue={localToday()} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="payment-mode">Method</Label>
              <select id="payment-mode" name="mode" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                {Object.entries(PAYMENT_MODES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="payment-reference">Reference number (optional)</Label>
            <Input id="payment-reference" name="reference" placeholder="UTR or cheque number" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="payment-notes">Notes (optional)</Label>
            <Textarea id="payment-notes" name="notes" rows={2} />
          </div>
          <Button type="submit" disabled={saving || entered <= 0 || entered > limit}>
            {saving ? "Saving…" : type === "advance" ? "Mark advance as paid" : "Mark as paid"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type StagePayment = {
  id: string;
  name: string;
  amount: number | null;
  earned_amount: number | null;
  paid_amount: number | null;
  ready_to_pay: number | null;
};

/** Records only the newly earned, unpaid amount for one verified stage. */
export function StagePaymentDialog({ stage, onDone }: { stage: StagePayment; onDone: () => void }) {
  const earned = Number(stage.earned_amount ?? 0);
  const paid = Number(stage.paid_amount ?? 0);
  const ready = Math.max(0, Number(stage.ready_to_pay ?? earned - paid));
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(ready || ""));
  const [saving, setSaving] = useState(false);
  const entered = Number(amount || 0);

  function openDialog(next: boolean) {
    setOpen(next);
    if (next) setAmount(String(ready || ""));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    const { error } = await supabase.rpc("record_stage_payment", {
      _stage_id: stage.id,
      _amount: entered,
      _paid_on: String(form.get("paid_on")),
      _mode: String(form.get("mode")),
      _reference: String(form.get("reference") ?? ""),
      _notes: String(form.get("notes") ?? ""),
    });
    setSaving(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(`Payment recorded for ${stage.name}`);
    setOpen(false);
    onDone();
  }

  if (ready <= 0) return null;
  return (
    <Dialog open={open} onOpenChange={openDialog}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">Pay {money(ready)}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pay stage amount</DialogTitle>
          <DialogDescription>{stage.name} · only verified, unpaid work can be paid.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-md border border-border bg-muted/50 p-4 text-sm">
            {([
              ["Stage amount", Number(stage.amount ?? 0)],
              ["Earned from verified work", earned],
              ["Already paid", paid],
              ["Ready to pay", ready],
            ] as const).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="num font-semibold">{inrExact(value)}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-2">
            <Label htmlFor="stage-payment-amount">Amount paid (₹)</Label>
            <Input
              id="stage-payment-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              max={ready}
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">
              {entered > ready ? `The most you can enter is ${inrExact(ready)}.` : `Remaining after payment: ${inrExact(ready - entered)}`}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="stage-payment-date">Paid on</Label>
              <Input id="stage-payment-date" type="date" name="paid_on" defaultValue={localToday()} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="stage-payment-mode">Method</Label>
              <select id="stage-payment-mode" name="mode" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                {Object.entries(PAYMENT_MODES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="stage-payment-reference">Reference number (optional)</Label>
            <Input id="stage-payment-reference" name="reference" placeholder="UTR or cheque number" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="stage-payment-notes">Notes (optional)</Label>
            <Textarea id="stage-payment-notes" name="notes" rows={2} />
          </div>
          <Button type="submit" disabled={saving || entered <= 0 || entered > ready}>
            {saving ? "Saving…" : "Record stage payment"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PaymentTypeBadge({ type }: { type: string }) {
  return type === "advance" ? (
    <span className="inline-flex rounded-full border border-warning/50 bg-warning/15 px-2.5 py-0.5 text-xs font-medium text-warning-foreground">Advance</span>
  ) : (
    <span className="inline-flex rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Work payment</span>
  );
}
