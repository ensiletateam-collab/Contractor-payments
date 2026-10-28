import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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

    const apiKey = process.env["OPENAI_API_KEY"];
    if (!apiKey) throw new Error("OpenAI PDF extraction is not configured. Set OPENAI_API_KEY on the server and try again.");

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env["OPENAI_MODEL"] || "gpt-4.1",
        input: [{
          role: "user",
          content: [
            {
              type: "input_text",
              text: "Extract every priced or measurable BOQ work line from this PDF. Return one row per work item in document order. Exclude headings, notes, subtotals, and grand totals. Copy descriptions faithfully. Use null for quantity, amount, or rate when missing or unreadable; never guess values. If only quantity and unit rate are present, return both and leave amount null. If only line amount is present, return it as amount. Keep the original unit. Return an empty category when no category is stated.",
            },
            {
              type: "input_file",
              filename: "boq.pdf",
              file_data: `data:application/pdf;base64,${data.pdfBase64}`,
              detail: "high",
            },
          ],
        }],
        text: {
          format: {
            type: "json_schema",
            name: "boq_rows",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              properties: { rows: { type: "array", items: rowSchema } },
              required: ["rows"],
            },
          },
        },
      }),
    });

    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
      console.error("OpenAI BOQ extraction failed:", response.status, failure?.error?.code ?? "unknown");
      if (response.status === 401) throw new Error("OpenAI rejected the configured API key. Check OPENAI_API_KEY on the server.");
      if (response.status === 429) throw new Error("OpenAI is temporarily rate limited or out of API quota. Try again later.");
      throw new Error("OpenAI could not read this PDF. Try a clearer or smaller PDF, or upload a spreadsheet.");
    }

    const result = await response.json() as {
      output_text?: string;
      output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
    };
    const outputText = result.output_text ?? result.output?.flatMap((item) => item.content ?? [])
      .find((part) => part.type === "output_text")?.text;
    if (!outputText) throw new Error("OpenAI returned no BOQ rows. Try a clearer PDF or upload a spreadsheet.");

    try {
      const parsed = JSON.parse(outputText) as { rows?: unknown };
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
