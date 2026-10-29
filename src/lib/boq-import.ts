import * as XLSX from "xlsx";

export const STANDARD_BOQ_CATEGORIES = [
  "Carpentry",
  "False Ceiling",
  "Partitions",
  "Painting",
  "Flooring",
  "Electrical",
  "Plumbing",
  "Glass & Aluminium",
  "Other",
] as const;

export type BoqDraftItem = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  amount: number;
  categoryName: string;
  customCategory: string;
  contractorId: string;
  directPayment?: boolean;
  subItems?: BoqDraftSubItem[];
  quantityDetected: boolean;
  unitDetected: boolean;
  amountDetected: boolean;
};

export type BoqDraftSubItem = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  amount: number;
  contractorId: string;
};

export type BoqParseResult = {
  items: BoqDraftItem[];
  duplicateRowsSkipped: number;
  warnings: string[];
};

type Columns = {
  description: number;
  quantity: number;
  unit: number;
  amount: number;
  rate: number;
  category: number;
};

export type AiBoqRow = {
  description: string;
  quantity: number | null;
  unit: string;
  amount: number | null;
  rate: number | null;
  category: string;
};

const EMPTY_COLUMNS: Columns = { description: -1, quantity: -1, unit: -1, amount: -1, rate: -1, category: -1 };

function normalize(value: unknown) {
  return String(value ?? "").trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findHeader(headers: unknown[]): Columns | null {
  const columns = { ...EMPTY_COLUMNS };
  headers.forEach((header, index) => {
    const value = normalize(header);
    if (columns.description < 0 && /^(?:(?:boq )?item )?description(?: of (?:the )?(?:item|work))?$/.test(value)) columns.description = index;
    if (columns.description < 0 && /^particulars(?: of (?:the )?(?:item|work))?$/.test(value)) columns.description = index;
    if (columns.description < 0 && /^(scope|work description|activity|details|item|item details|work details)$/.test(value)) columns.description = index;
    if (columns.quantity < 0 && /^(qty|quantity|estimated quantity|boq quantity)$/.test(value)) columns.quantity = index;
    if (columns.unit < 0 && /^(unit|uom|units|unit of measurement)$/.test(value)) columns.unit = index;
    if (columns.amount < 0 && /^(amount|total amount|line amount|total|total value|line total|value|boq amount|amount rs|amount inr|amount rupees|total cost|total price)$/.test(value)) columns.amount = index;
    if (columns.rate < 0 && /^(rate|unit rate|price|unit price|rate rs|rate inr)$/.test(value)) columns.rate = index;
    if (columns.category < 0 && /^(category|trade|work category|work type|section)$/.test(value)) columns.category = index;
  });
  if (columns.description < 0 || (columns.amount < 0 && columns.rate < 0)) return null;
  return columns;
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = String(value ?? "").trim().replace(/[₹$€£\s,]/g, "").replace(/^\((.*)\)$/, "-$1");
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function classify(description: string, sourceCategory: string, knownCategories: string[], sectionCategory = "Other") {
  if (sourceCategory.trim()) {
    const existing = knownCategories.find((category) => category.toLocaleLowerCase() === sourceCategory.trim().toLocaleLowerCase());
    return existing ?? sourceCategory.trim();
  }

  const text = description.toLocaleLowerCase();
  const rules: [string, RegExp][] = [
    ["Partitions", /\b(partition|partitions|drywall|gypsum board|glass partition|cubicle|panel wall)\b/],
    ["Glass & Aluminium", /\b(glass|glazing|aluminium|aluminum|u\s*pvc|upvc|window|curtain wall|shutter)\b/],
    ["False Ceiling", /\b(false ceiling|gypsum ceiling|ceiling|grid ceiling|mineral fibre|mineral fiber|plasterboard ceiling)\b/],
    ["Electrical", /\b(electrical|wiring|cable|conduit|switch|socket|lighting|light fitting|distribution board|db panel|power point)\b/],
    ["Plumbing", /\b(plumb|plumbing|pipe|piping|sanitary|toilet|wash basin|faucet|tap|drainage|water supply)\b/],
    ["Painting", /\b(paint|painting|polish|putty|primer|emulsion|distemper|wall finish)\b/],
    ["Flooring", /\b(floor|flooring|tile|tiling|marble|granite|vinyl|carpet|skirting|stone finish)\b/],
    ["Carpentry", /\b(carpentry|wood|woodwork|joinery|cabinet|wardrobe|door|frame|furniture|counter|workstation|plywood|laminate|veneer)\b/],
  ];
  return rules.find(([, pattern]) => pattern.test(text))?.[0] ?? sectionCategory;
}

function pdfSectionHeading(value: string): { heading: true; category: string } | null {
  const heading = normalize(value);
  const sections: Record<string, string> = {
    "interior work": "Other",
    "gypsum partition works": "Partitions",
    "partition works": "Partitions",
    "carpentry works": "Carpentry",
    "wall finishing works": "Other",
    "flooring works": "Flooring",
    "other miscellaneous works": "Other",
    "electrical works": "Electrical",
    "plumbing works": "Plumbing",
    "painting works": "Painting",
    "false ceiling works": "False Ceiling",
    "glass aluminium works": "Glass & Aluminium",
    "glass and aluminium works": "Glass & Aluminium",
  };
  return Object.hasOwn(sections, heading) ? { heading: true, category: sections[heading]! } : null;
}

function createItem(args: {
  description: string;
  quantity: number | null;
  unit: string;
  amount: number | null;
  rate?: number | null;
  category?: string;
  sectionCategory?: string;
  knownCategories: string[];
  id: string;
}): BoqDraftItem | null {
  const description = args.description.trim().replace(/^\d+[.)\s-]+/, "").trim();
  const normalizedDescription = normalize(description);
  if (!description || /^(description|particulars|item|subtotal|sub total|grand total|total|carried forward|continued)$/.test(normalizedDescription) || /^total\b/.test(normalizedDescription)) return null;
  // Do not invent a quantity when the source cell is blank. Zero keeps the
  // row visible and the review form requires the user to enter the real value.
  const quantity = args.quantity ?? 0;
  const amount = args.amount ?? (args.rate !== null && args.rate !== undefined ? quantity * args.rate : null);
  return {
    id: args.id,
    description,
    quantity,
    unit: args.unit.trim() || "lot",
    amount: amount ?? 0,
    categoryName: classify(description, args.category ?? "", args.knownCategories, args.sectionCategory ?? "Other"),
    customCategory: "",
    contractorId: "",
    directPayment: true,
    subItems: [],
    quantityDetected: args.quantity !== null,
    unitDetected: Boolean(args.unit.trim()),
    // Treat zero totals as unpriced rows: this BOQ template prints 0.00 while
    // leaving the quantity and rate blank, so users need to enter the quote.
    amountDetected: (args.amount !== null && args.amount > 0) || (args.rate !== null && args.rate !== undefined && args.rate > 0),
  };
}

export function mapAiBoqRows(rows: AiBoqRow[], knownCategories: string[]): BoqDraftItem[] {
  return rows.flatMap((row, index) => {
    const item = createItem({
      description: row.description,
      quantity: row.quantity,
      unit: row.unit,
      amount: row.amount,
      rate: row.rate,
      category: row.category,
      knownCategories,
      id: `boq-${index}`,
    });
    return item ? [item] : [];
  });
}

function parseMatrix(matrix: unknown[][], knownCategories: string[], startIndex: number): BoqDraftItem[] {
  const headerIndex = matrix.findIndex((row) => Boolean(findHeader(row)));
  if (headerIndex < 0) return [];
  const columns = findHeader(matrix[headerIndex] ?? [])!;
  const items: BoqDraftItem[] = [];
  let sectionCategory = "Other";
  for (let index = headerIndex + 1; index < matrix.length; index += 1) {
    const row = matrix[index] ?? [];
    const section = row.map((cell) => pdfSectionHeading(String(cell ?? ""))).find(Boolean);
    if (section) {
      sectionCategory = section.category;
      continue;
    }
    const description = row[columns.description];
    if (!String(description ?? "").trim()) continue;
    const quantity = columns.quantity < 0 ? null : numberValue(row[columns.quantity]);
    const unit = columns.unit < 0 ? "" : String(row[columns.unit] ?? "").trim();
    const amount = columns.amount < 0 ? null : numberValue(row[columns.amount]);
    const rate = columns.rate < 0 ? null : numberValue(row[columns.rate]);
    const category = columns.category < 0 ? "" : String(row[columns.category] ?? "").trim();
    const item = createItem({ description: String(description), quantity, unit, amount, rate, category, sectionCategory, knownCategories, id: `boq-${startIndex + items.length}` });
    if (item) items.push(item);
  }
  return items;
}

export async function hashFile(file: File) {
  const bytes = await file.arrayBuffer();
  // Keep the fingerprint consistent in secure production and HTTP LAN previews;
  // Web Crypto is unavailable in some non-secure browser contexts.
  const data = new Uint8Array(bytes);
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5];
  const hashes = [...seeds];
  for (let index = 0; index < data.length; index += 1) {
    const lane = index & 7;
    const current = hashes[lane] ?? 0;
    hashes[lane] = Math.imul(current ^ ((data[index] ?? 0) + lane), 0x01000193);
    hashes[lane] = (hashes[lane] ?? 0) ^ ((hashes[lane] ?? 0) >>> 13);
  }
  return hashes.map((hash) => (hash >>> 0).toString(16).padStart(8, "0")).join("");
}

export async function parseSpreadsheet(file: File, knownCategories: string[]): Promise<BoqParseResult> {
  const workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellDates: false });
  const items: BoqDraftItem[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
    items.push(...parseMatrix(matrix, knownCategories, items.length));
  }
  if (!items.length) throw new Error("No BOQ rows found. Add a header row for Description, Quantity, Unit, and Amount, then upload again.");
  return {
    items,
    duplicateRowsSkipped: 0,
    warnings: [],
  };
}

function groupPdfTextRows(items: Array<{ str: string; transform?: number[] }>) {
  const positioned = items
    .filter((item) => item.str.trim() && item.transform)
    .map((item) => ({ x: item.transform![4] ?? 0, y: item.transform![5] ?? 0, text: item.str.trim() }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Array<{ y: number; cells: Array<{ x: number; text: string }> }> = [];
  for (const part of positioned) {
    let line = lines.find((candidate) => Math.abs(candidate.y - part.y) < 3);
    if (!line) {
      line = { y: part.y, cells: [] };
      lines.push(line);
    }
    line.cells.push({ x: part.x, text: part.text });
  }
  return lines.map((line) => {
    const cells: string[] = [];
    let previousX: number | undefined;
    for (const part of line.cells.sort((a, b) => a.x - b.x)) {
      if (previousX === undefined || part.x - previousX > 28) cells.push(part.text);
      else {
        const previousIndex = cells.length - 1;
        cells[previousIndex] = `${cells[previousIndex] ?? ""} ${part.text}`;
      }
      previousX = part.x + part.text.length * 2.4;
    }
    return cells;
  });
}

type PositionedPdfText = { str: string; x: number; y: number; width: number };
type PdfColumnBounds = { serialEnd: number; descriptionEnd: number; unitEnd: number; quantityEnd: number; rateEnd: number };
type PdfTextLine = {
  y: number;
  serial: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
  sectionCategory: string;
};

function findPdfColumnBounds(items: PositionedPdfText[]): PdfColumnBounds | null {
  const header = (name: string) => items.find((item) => normalize(item.str) === name);
  const serial = items.find((item) => normalize(item.str) === "sl no");
  const unit = header("unit");
  const quantity = header("qty") ?? header("quantity");
  const rate = header("rate") ?? header("unit rate");
  const total = header("total") ?? header("amount");
  if (!serial || !header("description") || !unit || !quantity || !rate || !total) return null;
  return {
    serialEnd: serial.x + serial.width + 2,
    descriptionEnd: unit.x - 3,
    unitEnd: quantity.x - 3,
    quantityEnd: rate.x - 3,
    rateEnd: total.x - 3,
  };
}

function parsePositionedPdfPage(
  sourceItems: PositionedPdfText[],
  columns: PdfColumnBounds,
  knownCategories: string[],
  startIndex: number,
  initialSectionCategory: string,
) {
  const positioned = sourceItems
    .filter((item) => item.str.trim())
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfTextLine[] = [];
  for (const word of positioned) {
    let line = lines.find((candidate) => Math.abs(candidate.y - word.y) < 2.5);
    if (!line) {
      line = { y: word.y, serial: "", description: "", unit: "", quantity: "", rate: "", amount: "", sectionCategory: initialSectionCategory };
      lines.push(line);
    }
    if (word.x < columns.serialEnd && /^\d{1,3}[.)]?$/.test(word.str.trim())) line.serial = word.str.trim().replace(/[.)]$/, "");
    else if (word.x < columns.descriptionEnd && word.x >= columns.serialEnd) line.description = `${line.description} ${word.str}`.trim();
    else if (word.x < columns.unitEnd && word.x >= columns.descriptionEnd) line.unit = `${line.unit} ${word.str}`.trim();
    else if (word.x < columns.quantityEnd && word.x >= columns.unitEnd) line.quantity = `${line.quantity} ${word.str}`.trim();
    else if (word.x < columns.rateEnd && word.x >= columns.quantityEnd) line.rate = `${line.rate} ${word.str}`.trim();
    else if (word.x >= columns.rateEnd) line.amount = `${line.amount} ${word.str}`.trim();
  }

  lines.sort((a, b) => b.y - a.y);
  let currentSection = initialSectionCategory;
  for (const line of lines) {
    const section = pdfSectionHeading(line.description);
    if (section) {
      currentSection = section.category;
      line.sectionCategory = currentSection;
      continue;
    }
    line.sectionCategory = currentSection;
  }

  const markers = lines.filter((line) => line.serial).map((line) => ({ y: line.y, serial: line.serial, sectionCategory: line.sectionCategory }));
  const drafts = new Map<string, { description: string[]; quantity: string; unit: string; rate: string; amount: string; sectionCategory: string; y: number }>();
  const orderedMarkers = [...markers].sort((a, b) => b.y - a.y);
  const nearestMarker = (y: number, sectionCategory: string, candidates = orderedMarkers) => candidates
    .filter((marker) => marker.sectionCategory === sectionCategory)
    .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
  const getDraft = (marker: (typeof orderedMarkers)[number]) => {
    const key = `${marker.sectionCategory}|${marker.y}|${marker.serial}`;
    let draft = drafts.get(key);
    if (!draft) {
      draft = { description: [], quantity: "", unit: "", rate: "", amount: "", sectionCategory: marker.sectionCategory, y: marker.y };
      drafts.set(key, draft);
    }
    return draft;
  };

  const descriptionLines = lines.filter((line) => {
    if (!line.description || pdfSectionHeading(line.description)) return false;
    if (/^total\b/i.test(normalize(line.description))) return false;
    if (/^(description|particulars|item)$/.test(normalize(line.description))) return false;
    return true;
  });
  const clusters: PdfTextLine[][] = [];
  for (const line of descriptionLines) {
    const lastCluster = clusters.at(-1);
    const previous = lastCluster?.at(-1);
    if (!lastCluster || !previous || previous.sectionCategory !== line.sectionCategory || previous.y - line.y > 13) clusters.push([line]);
    else lastCluster.push(line);
  }
  for (const cluster of clusters) {
    const top = cluster[0]?.y ?? 0;
    const bottom = cluster.at(-1)?.y ?? top;
    const clusterMarkers = orderedMarkers.filter((marker) =>
      marker.sectionCategory === cluster[0]?.sectionCategory && marker.y <= top + 8 && marker.y >= bottom - 8,
    );
    for (const line of cluster) {
      const marker = nearestMarker(line.y, line.sectionCategory, clusterMarkers.length ? clusterMarkers : orderedMarkers);
      if (marker) getDraft(marker).description.push(line.description);
    }
  }
  for (const line of lines) {
    if (!line.unit && !line.quantity && !line.rate && !line.amount) continue;
    const marker = line.serial
      ? orderedMarkers.find((candidate) => candidate.y === line.y && candidate.serial === line.serial && candidate.sectionCategory === line.sectionCategory)
      : nearestMarker(line.y, line.sectionCategory);
    if (!marker || Math.abs(marker.y - line.y) > 12) continue;
    const draft = getDraft(marker);
    if (line.unit) draft.unit = line.unit;
    if (line.quantity) draft.quantity = line.quantity;
    if (line.rate) draft.rate = line.rate;
    if (line.amount) draft.amount = line.amount;
  }

  const items = orderedMarkers.flatMap((marker, index) => {
    const key = `${marker.sectionCategory}|${marker.y}|${marker.serial}`;
    const draft = drafts.get(key);
    if (!draft?.description.length) return [];
    const item = createItem({
      description: draft.description.join(" "),
      quantity: numberValue(draft.quantity),
      unit: draft.unit,
      rate: numberValue(draft.rate),
      amount: numberValue(draft.amount),
      sectionCategory: draft.sectionCategory,
      knownCategories,
      id: `boq-${startIndex + index}`,
    });
    return item ? [item] : [];
  });
  return { items, sectionCategory: currentSection };
}

function parseLoosePdfText(text: string, knownCategories: string[], startIndex: number) {
  return text.split(/\r?\n/).map((line, index) => {
    const normalizedLine = normalize(line);
    if (/\b(description|particulars|item)\b/.test(normalizedLine) && /\b(qty|quantity)\b/.test(normalizedLine) && /\b(amount|total|rate)\b/.test(normalizedLine)) {
      const labels = line.trim().split(/\s+(?=(?:description|particulars|item|qty|quantity|unit|uom|rate|amount|total)\b)/i).filter(Boolean);
      return { cells: labels.length > 1 ? labels : [line.trim()], index };
    }
    const splitCells = line.trim().split(/\t+|\s{2,}/).map((cell) => cell.trim()).filter(Boolean);
    if (splitCells.length >= 2) return { cells: splitCells, index };
    const raw = line.trim().replace(/[\u20B9$\u20AC\u00A3]/g, "");
    const matches = [...raw.matchAll(/(?:^|\s)(\d[\d,]*(?:\.\d+)?)\s*(sqm|sq\.?\s*ft|sqft|sft|rft|rm|m2|m²|ft|nos?\.?|sets?|kg|ltr|litre|mm|cm|m|lot|ls|l\.s\.?)?\s+(\d[\d,]*(?:\.\d+)?)(?:\s+(\d[\d,]*(?:\.\d+)?))?\s*$/gi)];
    const match = matches.at(-1);
    if (!match) return { cells: [raw], index };
    const before = raw.slice(0, match.index).trim();
    const rest = match[0].trim().split(/\s+/);
    const hasUnit = rest.length >= 3 && !numberValue(rest[1]);
    const qty = match[1];
    const unit = hasUnit ? match[2] ?? "" : "";
    const rate = hasUnit ? match[3] : match[2];
    const amount = hasUnit ? match[4] : match[3];
    const cells = [before, qty, unit, amount ?? rate ?? ""];
    return { cells, index };
  }).map((row) => row.cells);
}

export async function parsePdf(file: File, knownCategories: string[], onProgress?: (message: string) => void): Promise<BoqParseResult> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdfDocument = await loadingTask.promise;
  if (pdfDocument.numPages > 40) {
    await loadingTask.destroy();
    throw new Error("This PDF has more than 40 pages. Split it into smaller files before uploading.");
  }

  let ocrWorker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | undefined;
  const fallbackRows: unknown[][] = [];
  const extractedItems: BoqDraftItem[] = [];
  let columnBounds: PdfColumnBounds | null = null;
  let sectionCategory = "Other";
  try {
    for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
      onProgress?.(`Reading PDF page ${pageNumber} of ${pdfDocument.numPages}…`);
      const page = await pdfDocument.getPage(pageNumber);
      const text = await page.getTextContent();
      const pageItems: PositionedPdfText[] = text.items.flatMap((item) => "str" in item && item.str.trim() && "transform" in item
        ? [{ str: item.str, x: item.transform[4] ?? 0, y: item.transform[5] ?? 0, width: "width" in item ? item.width : item.str.length * 2.4 }]
        : []);
      const textLength = pageItems.reduce((sum, item) => sum + item.str.length, 0);
      if (textLength < 40) {
        onProgress?.(`Scanning page ${pageNumber} of ${pdfDocument.numPages} with OCR…`);
        if (!ocrWorker) {
          const { createWorker } = await import("tesseract.js");
          ocrWorker = await createWorker("eng", 1, {
            logger: (message) => {
              if (message.status === "recognizing text") onProgress?.(`OCR in progress (${Math.round(message.progress * 100)}%)…`);
            },
          });
        }
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not prepare the PDF page for OCR.");
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        const recognized = await ocrWorker.recognize(canvas);
        fallbackRows.push(...parseLoosePdfText(recognized.data.text, knownCategories, fallbackRows.length));
        canvas.width = 0;
        canvas.height = 0;
      } else {
        columnBounds = findPdfColumnBounds(pageItems) ?? columnBounds;
        if (columnBounds) {
          const pageResult = parsePositionedPdfPage(pageItems, columnBounds, knownCategories, extractedItems.length, sectionCategory);
          extractedItems.push(...pageResult.items);
          sectionCategory = pageResult.sectionCategory;
        } else {
          fallbackRows.push(...groupPdfTextRows(pageItems.map((item) => ({ str: item.str, transform: [1, 0, 0, 1, item.x, item.y] }))));
        }
      }
    }
  } finally {
    await ocrWorker?.terminate();
    await loadingTask.destroy();
  }

  const matrix = fallbackRows.some((row) => findHeader(row))
    ? fallbackRows
    : [["Description", "Quantity", "Unit", "Amount"], ...fallbackRows];
  const fallbackItems = fallbackRows.length ? parseMatrix(matrix, knownCategories, extractedItems.length) : [];
  const parsed = [...extractedItems, ...fallbackItems].map((item, index) => ({ ...item, id: `boq-${index}` }));
  if (!parsed.length) throw new Error("No BOQ items could be read. Ensure the PDF has clear Description, Quantity, and Amount columns, or enter the items manually in a spreadsheet.");
  return {
    items: parsed,
    duplicateRowsSkipped: 0,
    warnings: [],
  };
}
