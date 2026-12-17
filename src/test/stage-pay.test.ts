import { describe, expect, it } from "vitest";
import { stagePay, waitingAmount } from "@/lib/stage-pay";

// 1000 SQFT at ₹100, paid through a 20% stage worth ₹20,000.
const stage = { amount: 20000, amount_type: "percent", amount_value: 20, target_quantity: 1000 };

describe("stage payments", () => {
  it("splits the stage into paid, ready and later", () => {
    const pay = stagePay({
      ...stage,
      reported_quantity: 500,
      verified_quantity: 300,
      earned_amount: 6000,
      paid_amount: 4000,
      ready_to_pay: 2000,
    });
    expect(pay).toMatchObject({
      paid: 4000,
      ready: 2000,
      later: 14000,
      rate: 20,
      percent: 20,
      waitingQuantity: 200,
      waiting: 4000,
      remainingQuantity: 500,
    });
    expect(pay.paid + pay.ready + pay.later).toBe(pay.amount);
  });

  it("never counts an advance stage as work waiting for verification", () => {
    expect(
      stagePay({
        ...stage,
        is_advance: true,
        reported_quantity: 400,
        earned_amount: 20000,
        ready_to_pay: 20000,
      }),
    ).toMatchObject({ waiting: 0, waitingQuantity: 0, ready: 20000, later: 0 });
  });

  it("uses an open advance before new work becomes payable", () => {
    const work = {
      contract_amount: 100000,
      quantity: 1000,
      reported_quantity: 200,
      verified_quantity: 0,
      earned_amount: 0,
      paid_amount: 1500,
    };
    expect(
      waitingAmount({ ...work, stages: [{ ...stage, reported_quantity: 200, earned_amount: 0 }] }),
    ).toBe(2500);
    expect(waitingAmount({ ...work, stages: [] })).toBe(18500);
  });
});
