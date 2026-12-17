import { z } from "zod";

// Vercel rejects requests over 4.5 MB, and base64 adds a third to the file size.
export const MAX_PO_BYTES = 3 * 1024 * 1024;
export const PO_MIME_TYPES = ["application/pdf", "image/png", "image/jpeg"] as const;

export const poSchema = z.object({
  isPurchaseOrder: z.boolean(),
  orderNo: z.string(),
  orderDate: z.string().nullable(),
  deliveryDate: z.string().nullable(),
  site: z.string(),
  vendor: z.object({ name: z.string(), gstin: z.string(), phone: z.string() }),
  items: z.array(
    z.object({
      description: z.string(),
      unit: z.string(),
      quantity: z.number().nullable(),
      rate: z.number().nullable(),
      gstPercent: z.number().nullable(),
      amount: z.number().nullable(),
    }),
  ),
  subtotal: z.number().nullable(),
  gstAmount: z.number().nullable(),
  tdsAmount: z.number().nullable(),
  grandTotal: z.number().nullable(),
  paymentTerms: z.string(),
  category: z.string(),
  stages: z.array(
    z.object({
      name: z.string(),
      isAdvance: z.boolean(),
      amountType: z.enum(["percent", "fixed"]),
      amountValue: z.number(),
      tasks: z.array(z.object({ label: z.string(), source: z.enum(["po", "suggested"]) })),
    }),
  ),
});
export type PurchaseOrder = z.infer<typeof poSchema>;

export type PoStage = {
  name: string;
  is_advance: boolean;
  amount_type: "percent" | "fixed";
  amount_value: number;
  checklist: { label: string; mandatory: boolean }[];
};

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

/** Turn an extracted PO into the work to create. Problems block creation; warnings do not. */
export function buildWorkFromPo(po: PurchaseOrder) {
  const problems: string[] = [];
  const warnings: string[] = [];

  const itemTotal = round(
    po.items.reduce(
      (sum, item) => sum + (item.amount ?? (item.quantity ?? 0) * (item.rate ?? 0)),
      0,
    ),
  );
  const subtotal = round(po.subtotal ?? itemTotal);
  const calculated = round(subtotal + (po.gstAmount ?? 0) - (po.tdsAmount ?? 0));
  // Contractors are paid what the PO totals to, with whatever GST and TDS it includes.
  const contractAmount = round(po.grandTotal ?? calculated);
  if (!po.isPurchaseOrder) problems.push("This file does not look like a purchase order.");
  else if (!(contractAmount > 0)) problems.push("The total amount could not be read from this PO.");
  else {
    if (Math.abs(itemTotal - subtotal) > 1)
      warnings.push(
        `The item lines add up to ₹${itemTotal}, but the PO subtotal is ₹${subtotal}. Check the PO.`,
      );
    if (Math.abs(calculated - contractAmount) > 1)
      warnings.push(
        `The PO amounts add up to ₹${calculated}, but its grand total is ₹${contractAmount}. The grand total is used.`,
      );
  }

  // One quantity can only describe one item. Several items are tracked by percent.
  const single = po.items.length === 1 ? po.items[0] : undefined;
  const measured = single?.quantity != null && single.quantity > 0;
  const quantity = measured ? round(single!.quantity!, 3) : 100;
  const unit = measured ? single!.unit.trim() || "NOS" : "%";

  const stages: PoStage[] = po.stages.map((stage, index) => {
    const name = stage.name.trim() || `Stage ${index + 1}`;
    const checklist = stage.tasks
      .filter((task) => task.label.trim())
      .map((task) => ({ label: task.label.trim(), mandatory: task.source === "po" }));
    // A stage without a required condition can never become eligible and would lock the later ones.
    if (!checklist.some((item) => item.mandatory))
      checklist.unshift({
        label: stage.isAdvance ? "Contractor has accepted the PO" : `Complete the work for ${name}`,
        mandatory: true,
      });
    return {
      name,
      is_advance: stage.isAdvance,
      amount_type: stage.amountType,
      amount_value: round(stage.amountValue),
      checklist,
    };
  });

  const staged = round(
    stages.reduce(
      (sum, stage) =>
        sum +
        (stage.amount_type === "percent"
          ? (contractAmount * stage.amount_value) / 100
          : stage.amount_value),
      0,
    ),
  );
  if (!stages.length)
    warnings.push(
      "No payment stages were found in this PO. You can add them after creating the work.",
    );
  else if (stages.some((stage) => !(stage.amount_value > 0)))
    problems.push("The amount of a payment stage could not be read from this PO.");
  else if (staged - contractAmount > 1)
    problems.push(
      `The payment stages add up to ₹${staged}, more than the PO grand total of ₹${contractAmount}.`,
    );
  else if (contractAmount - staged > 1)
    warnings.push(`The payment stages cover only ₹${staged} of ₹${contractAmount}.`);

  return { contractAmount, quantity, unit, stages, problems, warnings };
}

type ContractorIdentity = {
  id: string;
  name: string;
  gstin: string | null;
  pan: string | null;
  phone: string | null;
};

/** Find the PO's contractor by the strongest identifier that matches exactly one record. */
export function matchContractor<T extends ContractorIdentity>(
  vendor: PurchaseOrder["vendor"],
  contractors: T[],
): T | null {
  const code = (value: string | null) => (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const phone = (value: string | null) => (value ?? "").replace(/\D/g, "").slice(-10);
  const gstin = code(vendor.gstin);
  // Characters 3 to 12 of a GSTIN are the holder's PAN.
  const pan = gstin.length === 15 ? gstin.slice(2, 12) : "";
  const checks: [string, (contractor: T) => string][] = [
    [gstin, (contractor) => code(contractor.gstin)],
    [pan, (contractor) => code(contractor.pan)],
    [phone(vendor.phone), (contractor) => phone(contractor.phone)],
    [code(vendor.name), (contractor) => code(contractor.name)],
  ];
  for (const [wanted, read] of checks) {
    if (!wanted) continue;
    const found = contractors.filter((contractor) => read(contractor) === wanted);
    if (found.length === 1) return found[0]!;
  }
  return null;
}
