/** Read a PDF or photo with OpenAI and return JSON that follows the given schema. Server only. */
export async function extractFromDocument(request: {
  /** What is being read, for error messages. */
  label: string;
  schemaName: string;
  schema: Record<string, unknown>;
  prompt: string;
  fileBase64: string;
  mimeType?: string;
}): Promise<unknown> {
  const { label, mimeType = "application/pdf" } = request;
  const apiKey = process.env["OPENAI_API_KEY"];
  if (!apiKey)
    throw new Error(
      `OpenAI ${label} extraction is not configured. Set OPENAI_API_KEY on the server and try again.`,
    );

  const dataUrl = `data:${mimeType};base64,${request.fileBase64}`;
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env["OPENAI_MODEL"] || "gpt-4.1",
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: request.prompt },
            mimeType === "application/pdf"
              ? { type: "input_file", filename: "document.pdf", file_data: dataUrl, detail: "high" }
              : { type: "input_image", image_url: dataUrl, detail: "high" },
          ],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: request.schemaName,
          strict: true,
          schema: request.schema,
        },
      },
    }),
  });

  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    console.error(
      `OpenAI ${label} extraction failed:`,
      response.status,
      failure?.error?.code ?? "unknown",
    );
    if (response.status === 401)
      throw new Error(
        "OpenAI rejected the configured API key. Check OPENAI_API_KEY on the server.",
      );
    if (response.status === 429)
      throw new Error("OpenAI is temporarily rate limited or out of API quota. Try again later.");
    throw new Error(`OpenAI could not read this ${label}. Try a clearer or smaller file.`);
  }

  const result = (await response.json()) as {
    output_text?: string;
    output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
  };
  const outputText =
    result.output_text ??
    result.output?.flatMap((item) => item.content ?? []).find((part) => part.type === "output_text")
      ?.text;
  if (!outputText)
    throw new Error(`OpenAI returned nothing for this ${label}. Try a clearer file.`);
  try {
    return JSON.parse(outputText);
  } catch {
    throw new Error(`OpenAI returned an incomplete ${label}. Try again.`);
  }
}
