import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, FileSpreadsheet, FileText, LoaderCircle, Mail, Plus, Trash2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv, useCategories, useContractors } from "@/lib/queries";
import { STANDARD_BOQ_CATEGORIES, hashFile, parsePdf, parseSpreadsheet, type BoqDraftItem } from "@/lib/boq-import";
import { errMsg, inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";

const MAX_FILE_BYTES = 15 * 1024 * 1024;

function itemCategory(item: BoqDraftItem) {
  return item.categoryName === "Other" ? item.customCategory.trim() || "Other" : item.categoryName;
}

function newItemId() {
  return globalThis.crypto?.randomUUID?.() ?? `boq-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function BoqImportDialog({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BoqDraftItem[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedContractorId, setSelectedContractorId] = useState("");
  const [fileHash, setFileHash] = useState("");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [duplicateMessage, setDuplicateMessage] = useState("");
  const [processing, setProcessing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { data: categories = [] } = useCategories();
  const { data: contractors = [], isLoading: contractorsLoading } = useContractors();
  const qc = useQueryClient();
  const activeContractors = contractors.filter((contractor) => contractor.active);
  const selectedItems = items.filter((item) => selectedItemIds.includes(item.id));
  const selectedContractor = activeContractors.find((contractor) => contractor.id === selectedContractorId);

  const categoryOptions = useMemo(() => Array.from(new Set([
    ...STANDARD_BOQ_CATEGORIES,
    ...categories.map((category) => category.name),
    ...items.map((item) => item.categoryName),
  ])).sort((a, b) => a.localeCompare(b)), [categories, items]);
  const groups = useMemo(() => {
    const result = new Map<string, BoqDraftItem[]>();
    for (const item of items) {
      const category = itemCategory(item);
      result.set(category, [...(result.get(category) ?? []), item]);
    }
    return [...result.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [items]);
  const totalAmount = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  function reset() {
    setItems([]);
    setSelectedItemIds([]);
    setSelectedContractorId("");
    setFileHash("");
    setFileName("");
    setError("");
    setProgress("");
    setWarnings([]);
    setDuplicateMessage("");
    setProcessing(false);
    setConfirming(false);
    if (fileInput.current) fileInput.current.value = "";
  }

  function changeOpen(value: boolean) {
    if (!value && (processing || confirming)) return;
    setOpen(value);
    if (!value) reset();
  }

  async function handleFile(file?: File) {
    if (!file) return;
    setError("");
    setDuplicateMessage("");
    setItems([]);
    setSelectedItemIds([]);
    setSelectedContractorId("");
    setFileHash("");
    setFileName(file.name);
    setWarnings([]);
    setProgress("");
    const extension = file.name.split(".").pop()?.toLocaleLowerCase();
    if (!extension || !["xlsx", "xls", "pdf"].includes(extension)) {
      setError("Choose an Excel workbook (.xlsx or .xls) or a PDF file.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("The selected file is larger than 15 MB. Split it into smaller files and try again.");
      return;
    }
    if (!file.size) {
      setError("The selected file is empty.");
      return;
    }

    setProcessing(true);
    try {
      setProgress("Checking whether this file was already imported…");
      const digest = await hashFile(file);
      setFileHash(digest);
      const { data: existing, error: lookupError } = await supabase
        .from("boq_imports")
        .select("id,file_name")
        .eq("project_id", projectId)
        .eq("file_hash", digest)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) {
        setDuplicateMessage(`“${existing.file_name}” has already been imported to this project. No duplicate work was created.`);
        setProgress("");
        return;
      }

      const categoryNames = categories.map((category) => category.name);
      const parsed = extension === "pdf"
        ? await parsePdf(file, categoryNames, setProgress)
        : await parseSpreadsheet(file, categoryNames);
      setItems(parsed.items);
      setSelectedItemIds(parsed.items.map((item) => item.id));
      setWarnings(parsed.warnings);
      setProgress("");
      if (!parsed.items.length) setError("No BOQ rows were found in this file.");
    } catch (cause) {
      const message = errMsg(cause);
      const normalizedMessage = message.toLocaleLowerCase();
      if (normalizedMessage.includes("boq_imports") || normalizedMessage.includes("schema cache")) {
        setError("Supabase cannot find the BOQ imports table yet. Check that this app and the SQL Editor use the same Supabase project, then refresh the database schema cache and reload the app.");
      } else if (extension === "pdf" && /ocr|worker|wasm|fetch|network/i.test(message)) {
        setError("Could not start scanned PDF recognition. Check your connection and try again, or upload an Excel/text-based PDF.");
      } else {
        setError(message === "Something went wrong" ? "The selected file could not be read. Try another PDF or Excel file." : message);
      }
      setProgress("");
    } finally {
      setProcessing(false);
    }
  }

  function updateItem(id: string, patch: Partial<BoqDraftItem>) {
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function assignContractorToAll(contractorId: string) {
    setItems((current) => current.map((item) => ({ ...item, contractorId })));
  }

  function toggleItemSelection(itemId: string, checked: boolean) {
    setSelectedItemIds((current) => checked
      ? current.includes(itemId) ? current : [...current, itemId]
      : current.filter((id) => id !== itemId));
  }

  function assignSelectedToContractor() {
    if (!selectedContractorId || selectedItems.length === 0) return;
    const selectedIds = new Set(selectedItemIds);
    setItems((current) => current.map((item) => selectedIds.has(item.id) ? { ...item, contractorId: selectedContractorId } : item));
    toast.success(`Assigned ${selectedItems.length} selected line${selectedItems.length === 1 ? "" : "s"} to ${selectedContractor?.name ?? "contractor"}.`);
  }

  function createRfqEmail() {
    if (!selectedItems.length || !selectedContractor?.email) return;
    const rows: (string | number)[][] = [
      ["Line", "Category", "Description", "Quantity", "Unit", "Quoted unit rate", "Quoted amount", "Notes"],
      ...selectedItems.map((item, index) => [
        index + 1,
        itemCategory(item),
        item.description,
        item.quantityDetected ? item.quantity : "",
        item.unitDetected ? item.unit : "",
        "",
        "",
        "",
      ]),
    ];
    const safeProjectName = projectName.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "project";
    downloadCsv(`RFQ-${safeProjectName}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    const subject = encodeURIComponent(`Request for quotation - ${projectName}`);
    const body = encodeURIComponent(
      `Hello ${selectedContractor.name},\n\nPlease provide your quotation for the selected BOQ lines in the attached CSV. Fill in the quoted unit rate, quoted amount, and any notes, then reply with your quotation.\n\nProject: ${projectName}\nNumber of lines: ${selectedItems.length}\n\nRegards,`,
    );
    window.location.href = `mailto:${encodeURIComponent(selectedContractor.email)}?subject=${subject}&body=${body}`;
    toast.success("RFQ CSV downloaded and email draft opened. Attach the CSV before sending.");
  }

  function addItem() {
    const id = newItemId();
    setItems((current) => [...current, {
      id,
      description: "",
      quantity: 1,
      unit: "lot",
      amount: 0,
      categoryName: "Other",
      customCategory: "",
      contractorId: "",
      quantityDetected: true,
      unitDetected: true,
      amountDetected: true,
    }]);
    setSelectedItemIds((current) => [...current, id]);
  }

  const validationErrors = items.flatMap((item, index) => {
    const errors: string[] = [];
    if (!item.description.trim()) errors.push(`Item ${index + 1}: add a description.`);
    if (!itemCategory(item).trim()) errors.push(`Item ${index + 1}: choose or enter a category.`);
    if (!Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0) errors.push(`Item ${index + 1}: enter a quantity greater than zero.`);
    if (!item.unit.trim()) errors.push(`Item ${index + 1}: enter a unit.`);
    if (!Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0) errors.push(`Item ${index + 1}: enter an amount greater than zero.`);
    if (!item.contractorId) errors.push(`Item ${index + 1}: assign a contractor.`);
    return errors;
  });

  async function confirmImport() {
    if (!fileHash || !items.length) return;
    if (validationErrors.length) {
      setError(validationErrors[0]);
      return;
    }
    setError("");
    setConfirming(true);
    try {
      const { data, error: confirmError } = await supabase.rpc("confirm_boq_import", {
        _project_id: projectId,
        _file_hash: fileHash,
        _file_name: fileName,
        _items: items.map((item) => ({
          item_key: item.id,
          description: item.description.trim(),
          category_name: itemCategory(item),
          quantity: Number(item.quantity),
          unit: item.unit.trim(),
          amount: Number(item.amount),
          contractor_id: item.contractorId,
        })),
      });
      if (confirmError) throw confirmError;
      const result = data as unknown as { status?: string; work_count?: number } | null;
      await qc.invalidateQueries();
      if (result?.status === "duplicate") {
        toast.info("This BOQ has already been imported. No duplicate work was created.");
      } else {
        toast.success(`${result?.work_count ?? items.length} BOQ work items added to the project.`);
      }
      setOpen(false);
      reset();
    } catch (cause) {
      const message = errMsg(cause);
      setError(message.toLocaleLowerCase().includes("duplicate")
        ? "This BOQ was already confirmed. No duplicate work was created."
        : message);
    } finally {
      setConfirming(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant="outline"><Upload className="mr-2 h-4 w-4" />Upload BOQ</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import bill of quantities</DialogTitle>
          <p className="text-sm text-muted-foreground">Upload an Excel or PDF BOQ, review the categorized work items, then confirm to add them to this project.</p>
        </DialogHeader>

        <div className="space-y-5">
          <div className="flex flex-col gap-3 rounded-lg border border-dashed border-border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-start gap-3">
              <span className="rounded-md border border-border bg-background p-2 text-primary"><FileSpreadsheet className="h-5 w-5" /></span>
              <div>
                <p className="font-medium">Choose a BOQ file</p>
                <p className="mt-1 text-xs text-muted-foreground">XLSX, XLS, or PDF · Up to 15 MB · Scanned PDFs use English OCR</p>
              </div>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx,.xls,.pdf,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
            <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={processing || confirming}>
              {processing ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
              {processing ? "Reading file…" : "Browse files"}
            </Button>
          </div>

          {fileName && <p className="text-sm text-muted-foreground">Selected: <span className="font-medium text-foreground">{fileName}</span></p>}
          {progress && <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />{progress}</p>}
          {duplicateMessage && <Notice icon={<Check className="h-4 w-4" />} tone="info">{duplicateMessage}</Notice>}
          {error && <Notice icon={<AlertCircle className="h-4 w-4" />} tone="error">{error}</Notice>}
          {warnings.map((warning) => <Notice key={warning} icon={<AlertCircle className="h-4 w-4" />} tone="warning">{warning}</Notice>)}

          {items.length > 0 && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Summary label="Selected BOQ lines" value={`${selectedItems.length} / ${items.length}`} />
                <Summary label="Categories" value={groups.length.toLocaleString()} />
                <Summary label="Total amount" value={inr(totalAmount)} />
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h3 className="font-semibold">Review extracted items</h3>
                  <p className="mt-1 text-sm text-muted-foreground">Check quantities and totals, assign contractors, and correct categories before confirmation.</p>
                </div>
                <div className="w-full sm:max-w-xs">
                  <Label htmlFor="boq-default-contractor">Assign contractor to all items</Label>
                  <select
                    id="boq-default-contractor"
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    disabled={contractorsLoading || activeContractors.length === 0}
                    value=""
                    onChange={(event) => { if (event.target.value) assignContractorToAll(event.target.value); }}
                  >
                    <option value="">Choose a contractor…</option>
                    {activeContractors.map((contractor) => <option key={contractor.id} value={contractor.id}>{contractor.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{selectedItems.length} of {items.length} lines selected</p>
                  <div className="flex gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedItemIds(items.map((item) => item.id))}>Select all</Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedItemIds([])}>Clear selection</Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-[minmax(220px,1fr)_auto_auto] sm:items-end">
                  <div>
                    <Label htmlFor="boq-selected-contractor">Contractor</Label>
                    <select
                      id="boq-selected-contractor"
                      className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      value={selectedContractorId}
                      onChange={(event) => setSelectedContractorId(event.target.value)}
                    >
                      <option value="">Choose a contractor</option>
                      {activeContractors.map((contractor) => <option key={contractor.id} value={contractor.id}>{contractor.name}{contractor.email ? "" : " (add email to send RFQ)"}</option>)}
                    </select>
                  </div>
                  <Button type="button" variant="outline" onClick={assignSelectedToContractor} disabled={!selectedItems.length || !selectedContractorId}>Assign selected</Button>
                  <Button type="button" onClick={createRfqEmail} disabled={!selectedItems.length || !selectedContractor?.email}>
                    <Mail className="mr-2 h-4 w-4" />Create RFQ email
                  </Button>
                </div>
                {selectedContractorId && !selectedContractor?.email && <p className="text-xs text-warning-foreground">Add an email address to this contractor record before creating an RFQ email.</p>}
              <p className="text-xs text-muted-foreground">The RFQ downloads a CSV and opens your email app. Attach the CSV and send it to the contractor. After they reply, assign the selected lines and enter the agreed amounts. Unselected lines stay in the review; remove unwanted lines before confirming the BOQ.</p>
              </div>

              {groups.map(([category, groupItems]) => (
                <section key={category} className="overflow-hidden rounded-lg border border-border bg-card" aria-label={`${category} BOQ items`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
                    <h3 className="font-semibold">{category}</h3>
                    <span className="text-xs text-muted-foreground">{groupItems.length} {groupItems.length === 1 ? "item" : "items"} · {inr(groupItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))}</span>
                  </div>
                  <div className="divide-y divide-border">
                    {groupItems.map((item) => (
                      <div key={item.id} className="grid min-w-0 gap-3 p-4 lg:grid-cols-[24px_minmax(180px,2fr)_minmax(160px,1.2fr)_90px_100px_130px_minmax(170px,1.2fr)_36px] lg:items-end">
                        <div className="flex items-center lg:pb-2">
                          <Checkbox
                            checked={selectedItemIds.includes(item.id)}
                            onCheckedChange={(checked) => toggleItemSelection(item.id, checked === true)}
                            aria-label={`Select ${item.description || "BOQ line"}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <Label htmlFor={`desc-${item.id}`}>Description</Label>
                          <Input id={`desc-${item.id}`} className="mt-1" value={item.description} onChange={(event) => updateItem(item.id, { description: event.target.value })} />
                          {!item.quantityDetected && <p className="mt-1 text-xs text-warning-foreground">Quantity is blank in the BOQ; enter the agreed quantity.</p>}
                          {!item.amountDetected && <p className="mt-1 text-xs text-warning-foreground">Amount is blank or zero in the BOQ; enter the agreed amount.</p>}
                        </div>
                        <div className="min-w-0">
                          <Label htmlFor={`category-${item.id}`}>Category</Label>
                          <select
                            id={`category-${item.id}`}
                            className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                            value={item.categoryName}
                            onChange={(event) => updateItem(item.id, { categoryName: event.target.value, customCategory: "" })}
                          >
                            {categoryOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                          {item.categoryName === "Other" && <Input className="mt-1" aria-label="Custom category name" placeholder="Enter category" value={item.customCategory} onChange={(event) => updateItem(item.id, { customCategory: event.target.value })} />}
                        </div>
                        <div><Label htmlFor={`quantity-${item.id}`}>Quantity</Label><Input id={`quantity-${item.id}`} className="mt-1" type="number" min="0.001" step="0.001" value={item.quantity} onChange={(event) => updateItem(item.id, { quantity: Number(event.target.value), quantityDetected: true })} /></div>
                        <div><Label htmlFor={`unit-${item.id}`}>Unit</Label><Input id={`unit-${item.id}`} className="mt-1" value={item.unit} onChange={(event) => updateItem(item.id, { unit: event.target.value, unitDetected: true })} />{!item.unitDetected && <p className="mt-1 text-xs text-warning-foreground">Unit not detected.</p>}</div>
                        <div><Label htmlFor={`amount-${item.id}`}>Amount (₹)</Label><Input id={`amount-${item.id}`} className="mt-1" type="number" min="0.01" step="0.01" value={item.amount} onChange={(event) => updateItem(item.id, { amount: Number(event.target.value), amountDetected: true })} /></div>
                        <div className="min-w-0">
                          <Label htmlFor={`contractor-${item.id}`}>Contractor</Label>
                          <select id={`contractor-${item.id}`} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={item.contractorId} onChange={(event) => updateItem(item.id, { contractorId: event.target.value })}>
                            <option value="">Select contractor…</option>
                            {activeContractors.map((contractor) => <option key={contractor.id} value={contractor.id}>{contractor.name}</option>)}
                          </select>
                        </div>
                        <Button type="button" variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" aria-label={`Remove ${item.description || "BOQ item"}`} onClick={() => { setItems((current) => current.filter((entry) => entry.id !== item.id)); setSelectedItemIds((current) => current.filter((id) => id !== item.id)); }}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </section>
              ))}

              <Button type="button" variant="outline" onClick={addItem}><Plus className="mr-2 h-4 w-4" />Add BOQ item</Button>
              {activeContractors.length === 0 && <Notice icon={<AlertCircle className="h-4 w-4" />} tone="warning">Add an active contractor before confirming imported work.</Notice>}
              {validationErrors.length > 0 && (
                <ul className="list-inside list-disc space-y-1 text-xs text-destructive" aria-label="Items to fix before confirmation">
                  {validationErrors.slice(0, 4).map((message) => <li key={message}>{message}</li>)}
                  {validationErrors.length > 4 && <li>And {validationErrors.length - 4} more required fields.</li>}
                </ul>
              )}
            </>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={processing || confirming}>Cancel</Button>
            {items.length > 0 && (
              <Button type="button" onClick={() => void confirmImport()} disabled={processing || confirming || validationErrors.length > 0 || !activeContractors.length || !items.length}>
                {confirming && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}
                {confirming ? "Creating project work…" : `Confirm ${items.length} work item${items.length === 1 ? "" : "s"}`}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-border bg-card p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 truncate text-lg font-semibold">{value}</p></div>;
}

function Notice({ children, icon, tone }: { children: string; icon: ReactNode; tone: "info" | "warning" | "error" }) {
  const style = tone === "error" ? "border-destructive/30 bg-destructive/5 text-destructive" : tone === "warning" ? "border-warning/30 bg-warning/5 text-warning-foreground" : "border-info/30 bg-info/5 text-info";
  return <div className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${style}`}>{icon}<p>{children}</p></div>;
}
