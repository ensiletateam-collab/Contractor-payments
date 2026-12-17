import { money } from "@/lib/format";
import { stagePay, type PayableStage } from "@/lib/stage-pay";
import { cn } from "@/lib/utils";

/** For example: 300 SQFT × ₹100 × 20% = ₹6,000 */
export function PayFormula({
  stage,
  quantity,
  value,
  unit,
  workRate,
}: {
  stage: PayableStage;
  quantity: number;
  value: number;
  unit: string | null;
  workRate: number;
}) {
  const { rate, percent } = stagePay(stage);
  // The contract rate only fits when the stage covers the full quantity.
  const usePercent = percent != null && Math.abs((workRate * percent) / 100 - rate) < 0.01;
  return (
    <span className="num">
      {quantity.toLocaleString("en-IN")} {unit ?? "units"} ×{" "}
      {usePercent ? `${money(workRate)} × ${percent}%` : money(rate)} ={" "}
      <b className="font-semibold">{money(value)}</b>
    </span>
  );
}

/** The calculation behind one stage, in words and numbers. */
export function PayExplanation({
  stage,
  unit,
  workRate,
}: {
  stage: PayableStage;
  unit: string | null;
  workRate: number;
}) {
  const pay = stagePay(stage);
  return (
    <div className="space-y-1 text-sm">
      {stage.is_advance ? (
        <p>
          Advance of <b className="num font-semibold">{money(pay.amount)}</b>, due before work
          starts
        </p>
      ) : pay.verified > 0 && pay.target > 0 ? (
        <p>
          <PayFormula
            stage={stage}
            quantity={pay.verified}
            value={pay.earned}
            unit={unit}
            workRate={workRate}
          />
          {pay.paid > 0 && (
            <span className="num">
              {" "}
              − {money(pay.paid)} paid = <b className="font-semibold">{money(pay.ready)}</b>
            </span>
          )}
        </p>
      ) : pay.waitingQuantity <= 0 ? (
        <p className="text-muted-foreground">Nothing to pay yet. No work is reported.</p>
      ) : null}
      {pay.waitingQuantity > 0 && (
        <p className="text-warning-foreground">
          {pay.verified > 0 ? "New, not verified: " : "Not verified yet: "}
          <PayFormula
            stage={stage}
            quantity={pay.waitingQuantity}
            value={pay.waiting}
            unit={unit}
            workRate={workRate}
          />
        </p>
      )}
    </div>
  );
}

/** Paid + pay now + balance always adds up to the total. */
export function PaySplit({
  paid,
  ready,
  later,
  laterHint,
  large,
}: {
  paid: number;
  ready: number;
  later: number;
  laterHint?: string | undefined;
  large?: boolean;
}) {
  return (
    <dl className="grid grid-cols-3 gap-3 text-sm">
      {(
        [
          ["Paid", paid, paid > 0 ? "text-success" : "", undefined],
          ["Pay now", ready, ready > 0 ? "text-primary" : "", undefined],
          ["Balance", later, "", laterHint],
        ] as const
      ).map(([label, value, tone, hint]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd
            className={cn(
              "num break-words font-semibold",
              large ? "text-base sm:text-2xl" : "text-sm sm:text-base",
              tone,
            )}
          >
            {money(value)}
          </dd>
          {hint && <dd className="num text-xs text-muted-foreground">{hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
