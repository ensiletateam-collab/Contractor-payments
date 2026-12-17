import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { extractFromDocument } from "@/lib/document-ai";

const requestSchema = z.object({
  pdfBase64: z.string().min(1).max(21_000_000),
});

const rowSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    description: { type: "string" },
    quantity: { type: ["number", "null"] },
    unit: { type: "string" },
    amount: { type: ["number", "null"] },
    rate: { type: ["number", "null"] },
    category: { type: "string" },
  },
  required: ["description", "quantity", "unit", "amount", "rate", "category"],
};

export const extractBoqPdf = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => requestSchema.parse(input))
  .handler(async ({ data, context }) => {
    const [adminRole, managerRole] = await Promise.all([
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "project_manager" }),
    ]);
    if (adminRole.error || managerRole.error) throw new Error("Could not verify BOQ import permissions.");
    if (!adminRole.data && !managerRole.data) throw new Error("Only Admins and Project Managers can import a BOQ.");

    const parsed = await extractFromDocument({
      label: "BOQ",
      schemaName: "boq_rows",
      prompt: "Extract every priced or measurable BOQ work line from this PDF. Return one row per work item in document order. Exclude headings, notes, subtotals, and grand totals. Copy descriptions faithfully. Use null for quantity, amount, or rate when missing or unreadable; never guess values. If only quantity and unit rate are present, return both and leave amount null. If only line amount is present, return it as amount. Keep the original unit. Return an empty category when no category is stated.",
      fileBase64: data.pdfBase64,
      schema: {
        type: "object",
        additionalProperties: false,
        properties: { rows: { type: "array", items: rowSchema } },
        required: ["rows"],
      },
    }) as { rows?: unknown };

    try {
      const rows = z.array(z.object({
        description: z.string(),
        quantity: z.number().nullable(),
        unit: z.string(),
        amount: z.number().nullable(),
        rate: z.number().nullable(),
        category: z.string(),
      })).parse(parsed.rows);
      return { rows };
    } catch {
      throw new Error("OpenAI returned BOQ data in an unexpected format. Try again or upload a spreadsheet.");
    }
  });
