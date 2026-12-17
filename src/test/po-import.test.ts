import { describe, expect, it } from "vitest";
import { buildWorkFromPo, matchContractor, type PurchaseOrder } from "@/lib/po-import";

const po: PurchaseOrder = {
  isPurchaseOrder: true,
  orderNo: "EIMS120001",
  orderDate: "2026-12-16",
  deliveryDate: "2026-12-24",
  site: "Test",
  vendor: { name: "SKN Decors", gstin: "33BLOPK3665B1Z7", phone: "9962806993" },
  items: [
    {
      description: "Gypsum partition",
      unit: "SFT",
      quantity: 1000,
      rate: 105,
      gstPercent: 18,
      amount: 105000,
    },
  ],
  subtotal: 105000,
  gstAmount: 18900,
  tdsAmount: 1050,
  grandTotal: 122850,
  paymentTerms: "",
  category: "",
  stages: [
    { name: "Advance payment", isAdvance: true, amountType: "percent", amountValue: 40, tasks: [] },
    {
      name: "Running payment 1",
      isAdvance: false,
      amountType: "percent",
      amountValue: 60,
      tasks: [
        { label: "Complete the GI frame work", source: "po" },
        { label: "Check alignment", source: "suggested" },
      ],
    },
  ],
};

describe("buildWorkFromPo", () => {
  it("uses the PO grand total and requires only conditions from the PO", () => {
    const work = buildWorkFromPo(po);
    expect(work).toMatchObject({
      contractAmount: 122850,
      quantity: 1000,
      unit: "SFT",
      problems: [],
      warnings: [],
    });
    expect(work.stages[1]?.checklist.map((item) => item.mandatory)).toEqual([true, false]);
  });

  it("gives every stage a required condition so later stages can open", () => {
    expect(
      buildWorkFromPo(po).stages.every((stage) => stage.checklist.some((item) => item.mandatory)),
    ).toBe(true);
  });

  it("tracks a PO with several items by percent", () => {
    expect(
      buildWorkFromPo({
        ...po,
        items: [po.items[0]!, po.items[0]!],
        subtotal: 210000,
        gstAmount: null,
        tdsAmount: null,
        grandTotal: null,
      }),
    ).toMatchObject({ quantity: 100, unit: "%", contractAmount: 210000 });
  });

  it("leaves out GST when the PO has none and flags totals that do not add up", () => {
    expect(
      buildWorkFromPo({ ...po, gstAmount: null, tdsAmount: null, grandTotal: 105000 }),
    ).toMatchObject({
      contractAmount: 105000,
      warnings: [],
    });
    expect(buildWorkFromPo({ ...po, grandTotal: 222850 }).warnings).toHaveLength(1);
  });

  it("blocks stages above the order amount and files that are not POs", () => {
    expect(buildWorkFromPo({ ...po, stages: [...po.stages, po.stages[0]!] }).problems).toHaveLength(
      1,
    );
    expect(buildWorkFromPo({ ...po, isPurchaseOrder: false }).problems).toHaveLength(1);
  });
});

describe("matchContractor", () => {
  const contractor = { id: "1", name: "Someone", gstin: null, pan: null, phone: null };

  it("prefers tax identity over the name", () => {
    const list = [
      { ...contractor, name: "SKN Decors" },
      { ...contractor, id: "2", pan: "blopk3665b" },
    ];
    expect(matchContractor(po.vendor, list)?.id).toBe("2");
  });

  it("does not choose between two records that match equally", () => {
    const list = [
      { ...contractor, phone: "+91 99628 06993" },
      { ...contractor, id: "2", phone: "9962806993" },
    ];
    expect(matchContractor(po.vendor, list)).toBeNull();
  });
});
