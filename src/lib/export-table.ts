export async function downloadExcel(filename: string, sheetName: string, headings: string[], rows: string[][]) {
  const XLSX = await import("xlsx");
  const sheet = XLSX.utils.aoa_to_sheet([headings, ...rows]);
  sheet["!cols"] = headings.map((heading, column) => ({
    wch: Math.min(80, Math.max(heading.length, ...rows.map((row) => row[column]?.length ?? 0)) + 2),
  }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName);
  XLSX.writeFile(book, filename);
}

/** Opens the browser's print window with only this table, where it can be saved as a PDF. */
export function printTable(title: string, subtitle: string, headings: string[], rows: string[][]) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  document.body.append(frame);
  const page = frame.contentDocument!;
  // textContent keeps whatever people typed from being read as HTML.
  const add = (parent: Element, tag: string, text = "") => {
    const element = page.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  };
  page.title = title;
  add(
    page.head,
    "style",
    `@page { size: A4 landscape; margin: 12mm }
     body { font: 10px system-ui, sans-serif; color: #111; margin: 0 }
     h1 { font-size: 16px; margin: 0 0 2px } p { margin: 0 0 10px; color: #555 }
     table { width: 100%; border-collapse: collapse }
     th, td { text-align: left; vertical-align: top; padding: 4px 6px; border-bottom: 1px solid #ccc; overflow-wrap: anywhere }
     th { border-bottom: 1.5px solid #111 } tr { break-inside: avoid }`,
  );
  add(page.body, "h1", title);
  add(page.body, "p", subtitle);
  const table = add(page.body, "table");
  const headRow = add(add(table, "thead"), "tr");
  headings.forEach((heading) => add(headRow, "th", heading));
  const body = add(table, "tbody");
  for (const row of rows) {
    const line = add(body, "tr");
    row.forEach((cell) => add(line, "td", cell));
  }
  const view = frame.contentWindow!;
  view.addEventListener("afterprint", () => setTimeout(() => frame.remove()));
  // The suggested PDF file name comes from the main page's title in some browsers.
  const previousTitle = document.title;
  document.title = title;
  view.focus();
  view.print();
  document.title = previousTitle;
}
