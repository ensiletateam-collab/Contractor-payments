import type { WorkFull } from "@/lib/queries";

/** A payment stage, or a whole work that has no stages. */
export type PayableStage = {
  amount?: number | null | undefined;
  amount_type?: string | null | undefined;
  amount_value?: number | null | undefined;
  target_quantity?: number | null | undefined;
  reported_quantity?: number | null | undefined;
  verified_quantity?: number | null | undefined;
  earned_amount?: number | null | undefined;
  paid_amount?: number | null | undefined;
  ready_to_pay?: number | null | undefined;
  is_advance?: boolean | undefined;
};

const round = (value: number, digits = 2) =>
  Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits;
const positive = (value: number) => round(Math.max(0, value));

/**
 * Splits a stage amount into paid + ready + later, and works out what the
 * quantity still waiting for verification is worth. Amounts for verified work
 * come from the database, which enforces them.
 */
export function stagePay(stage: PayableStage) {
  const amount = Number(stage.amount ?? 0);
  const target = Number(stage.target_quantity ?? 0);
  const verified = Number(stage.verified_quantity ?? 0);
  const reported = Math.max(verified, Number(stage.reported_quantity ?? 0));
  const earned = Number(stage.earned_amount ?? 0);
  const paid = Number(stage.paid_amount ?? 0);
  const ready = positive(Number(stage.ready_to_pay ?? earned - paid));
  const earnedIfVerified =
    stage.is_advance || target <= 0
      ? earned
      : Math.max(earned, round(amount * Math.min(1, reported / target)));
  return {
    amount,
    target,
    verified,
    reported,
    earned,
    paid,
    ready,
    earnedIfVerified,
    later: positive(amount - paid - ready),
    waitingQuantity: stage.is_advance ? 0 : round(reported - verified, 3),
    waiting: positive(earnedIfVerified - earned),
    remainingQuantity: round(Math.max(0, target - reported), 3),
    rate: target > 0 ? amount / target : 0,
    percent: stage.amount_type === "percent" ? Number(stage.amount_value ?? 0) : null,
  };
}

/** A work without stages is paid like one stage worth the whole contract. */
export function wholeWorkStage(
  work: Pick<
    WorkFull,
    | "contract_amount"
    | "quantity"
    | "reported_quantity"
    | "verified_quantity"
    | "earned_amount"
    | "paid_amount"
  >,
): PayableStage {
  const earned = Number(work.earned_amount ?? 0);
  return {
    amount: work.contract_amount,
    target_quantity: work.quantity,
    reported_quantity: work.reported_quantity,
    verified_quantity: work.verified_quantity,
    earned_amount: earned,
    // Money paid ahead of the work is shown separately, as an advance.
    paid_amount: Math.min(earned, Number(work.paid_amount ?? 0)),
  };
}

/** What a work will owe on top of today's amount once reported work is verified. */
export function waitingAmount(
  work: Parameters<typeof wholeWorkStage>[0] & { stages: PayableStage[] },
) {
  const earned = Number(work.earned_amount ?? 0);
  const paid = Number(work.paid_amount ?? 0);
  const stages = work.stages.length ? work.stages : [wholeWorkStage(work)];
  const extra = stages.reduce((sum, stage) => sum + stagePay(stage).waiting, 0);
  return positive(Math.max(0, earned + extra - paid) - Math.max(0, earned - paid));
}
