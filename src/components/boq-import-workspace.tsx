import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Mail,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv, useCategories, useContractors } from "@/lib/queries";
import {
  STANDARD_BOQ_CATEGORIES,
  hashFile,
  mapAiBoqRows,
  parseSpreadsheet,
  type BoqDraftItem,
} from "@/lib/boq-import";
import { extractBoqPdf } from "@/lib/boq-ai.functions";
import { errMsg, inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/page-header";
import { toast } from "sonner";
import type { Json } from "@/integrations/supabase/types";

const MAX_FILE_BYTES = 15 * 1024 * 1024;

async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function itemCategory(item: BoqDraftItem) {
  return item.categoryName === "Other" ? item.customCategory.trim() || "Other" : item.categoryName;
}

function newItemId() {
  return (
    globalThis.crypto?.randomUUID?.() ?? `boq-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

function newSubItem(item: BoqDraftItem) {
  return {
    id: newItemId(),
    description: "",
    quantity: 1,
    unit: item.unit || "lot",
    amount: 0,
    contractorId: item.contractorId,
  };
}

export function BoqImportLink({
  projectId,
  hasSavedBoq,
}: {
  projectId: string;
  hasSavedBoq: boolean;
}) {
  return (
    <Button asChild variant="outline">
      <a href={`/boq-import/${projectId}`}>
        {hasSavedBoq ? (
          <FileSpreadsheet className="mr-2 h-4 w-4" />
        ) : (
          <Upload className="mr-2 h-4 w-4" />
        )}
        {hasSavedBoq ? "Open BOQ" : "Upload BOQ"}
      </a>
    </Button>
  );
}

export function BoqImportWorkspace({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const [items, setItems] = useState<BoqDraftItem[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedContractorId, setSelectedContractorId] = useState("");
  const [openCategory, setOpenCategory] = useState("");
  const [fileHash, setFileHash] = useState("");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [duplicateMessage, setDuplicateMessage] = useState("");
  const [processing, setProcessing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [draftSaveStatus, setDraftSaveStatus] = useState<"saved" | "saving" | "error">("saved");
  const fileInput = useRef<HTMLInputElement>(null);
  const draftHydrated = useRef(false);
  const draftWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const { data: categories = [] } = useCategories();
  const { data: contractors = [], isLoading: contractorsLoading } = useContractors();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const savedDraftQuery = useQuery({
    queryKey: ["boq-import-draft", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("boq_import_drafts_access_view")
        .select("*")
        .eq("project_id", projectId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const activeContractors = contractors.filter((contractor) => contractor.active);
  const selectedItems = items.filter((item) => selectedItemIds.includes(item.id));
  const selectedContractor = activeContractors.find(
    (contractor) => contractor.id === selectedContractorId,
  );

  const persistDraft = useCallback(
    async (
      nextFileHash: string,
      nextFileName: string,
      nextItems: BoqDraftItem[],
      confirmed = false,
    ) => {
      setDraftSaveStatus("saving");
      const write = draftWriteQueue.current.then(async () => {
        const { error } = await supabase
          .from("boq_import_drafts")
          .upsert(
            {
              project_id: projectId,
              file_hash: nextFileHash,
              file_name: nextFileName,
              is_confirmed: confirmed,
              items: nextItems as unknown as Json,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "project_id" },
          );
        if (error) throw error;
        qc.setQueryData(["boq-import-draft", projectId], { project_id: projectId, file_hash: nextFileHash, file_name: nextFileName, is_confirmed: confirmed, items: nextItems });
      });
      draftWriteQueue.current = write.catch(() => undefined);
      try {
        await write;
        setDraftSaveStatus("saved");
      } catch (cause) {
        setDraftSaveStatus("error");
        throw cause;
      }
    },
    [projectId, qc],
  );

  useEffect(() => {
    if (savedDraftQuery.isLoading || draftHydrated.current) return;
    if (savedDraftQuery.data) {
      setFileHash(savedDraftQuery.data.file_hash);
      setFileName(savedDraftQuery.data.file_name);
      setItems(savedDraftQuery.data.items as unknown as BoqDraftItem[]);
      setSelectedItemIds([]);
      setOpenCategory("");
      setIsConfirmed(savedDraftQuery.data.is_confirmed);
      setDraftSaveStatus("saved");
    }
    draftHydrated.current = true;
    setDraftReady(true);
  }, [savedDraftQuery.data, savedDraftQuery.isLoading]);

  useEffect(() => {
    if (!draftReady || !fileHash || !items.length || confirming || isConfirmed) return;
    const timer = window.setTimeout(() => {
      void persistDraft(fileHash, fileName, items).catch((cause) => {
        toast.error(`BOQ draft could not be saved: ${errMsg(cause)}`);
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [draftReady, fileHash, fileName, items, confirming, isConfirmed, persistDraft]);

  const categoryOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...STANDARD_BOQ_CATEGORIES,
          ...categories.map((category) => category.name),
          ...items.map((item) => item.categoryName),
        ]),
      ).sort((a, b) => a.localeCompare(b)),
    [categories, items],
  );
  const groups = useMemo(() => {
    const result = new Map<string, BoqDraftItem[]>();
    for (const item of items) {
      const category = itemCategory(item);
      result.set(category, [...(result.get(category) ?? []), item]);
    }
    return [...result.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [items]);
  const itemAmount = (item: BoqDraftItem) =>
    item.subItems?.length
      ? item.subItems.reduce((sum, subItem) => sum + (Number(subItem.amount) || 0), 0)
      : Number(item.amount) || 0;
  const totalAmount = items.reduce((sum, item) => sum + itemAmount(item), 0);

  async function handleFile(file?: File) {
    if (!file) return;
    if (fileInput.current) fileInput.current.value = "";
    setError("");
    setDuplicateMessage("");
    setProgress("");
    const extension = file.name.split(".").pop()?.toLocaleLowerCase();
    if (!extension || !["xlsx", "xls", "pdf"].includes(extension)) {
      setError("Choose an Excel workbook (.xlsx or .xls) or a PDF file.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError(
        "The selected file is larger than 15 MB. Split it into smaller files and try again.",
      );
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
      const { data: existing, error: lookupError } = await supabase
        .from("boq_imports_access_view")
        .select("id,file_name")
        .eq("project_id", projectId)
        .eq("file_hash", digest)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) {
        setDuplicateMessage(
          `“${existing.file_name}” was imported before. Review and confirm these lines to sync assignment changes without duplicating existing work.`,
        );
      }

      const categoryNames = categories.map((category) => category.name);
      const parsed =
        extension === "pdf"
          ? await (async () => {
              setProgress("Sending the PDF for BOQ extraction…");
              const result = await extractBoqPdf({ data: { pdfBase64: await fileToBase64(file) } });
              return { items: mapAiBoqRows(result.rows, categoryNames), warnings: [] as string[] };
            })()
          : await parseSpreadsheet(file, categoryNames);
      if (!parsed.items.length) {
        setError("No BOQ rows were found in this file. Your current saved draft is unchanged.");
        setProgress("");
        return;
      }
      const previousById = new Map(items.map((item) => [item.id, item]));
      const previousByDescription = new Map<string, BoqDraftItem[]>();
      for (const previous of items) {
        const key = previous.description.trim().toLocaleLowerCase();
        previousByDescription.set(key, [...(previousByDescription.get(key) ?? []), previous]);
      }
      const reusedPreviousIds = new Set<string>();
      const reconciledItems = parsed.items.map((item) => {
        const exactMatches = previousByDescription.get(item.description.trim().toLocaleLowerCase()) ?? [];
        const previous = exactMatches.find((candidate) => !reusedPreviousIds.has(candidate.id))
          ?? (previousById.get(item.id) && !reusedPreviousIds.has(item.id) ? previousById.get(item.id) : undefined);
        if (!previous) return item;
        reusedPreviousIds.add(previous.id);
        const subItems = previous.subItems ?? [];
        return {
          ...item,
          id: previous.id,
          contractorId: previous.contractorId || item.contractorId,
          subItems,
          directPayment: subItems.length === 0,
          amount: subItems.length
            ? subItems.reduce((sum, subItem) => sum + (Number(subItem.amount) || 0), 0)
            : item.amount,
        };
      });
      await persistDraft(digest, file.name, reconciledItems);
      setFileHash(digest);
      setFileName(file.name);
      setItems(reconciledItems);
      setIsConfirmed(false);
      setSelectedItemIds([]);
      setSelectedContractorId("");
      setOpenCategory("");
      setWarnings(parsed.warnings);
      setProgress("");
    } catch (cause) {
      const message = errMsg(cause);
      const normalizedMessage = message.toLocaleLowerCase();
      if (normalizedMessage.includes("boq_import") || normalizedMessage.includes("schema cache")) {
        setError(
          "Supabase cannot find a BOQ import table yet. Apply the BOQ migrations to the same Supabase project used by this app, then refresh the database schema cache and reload.",
        );
      } else if (extension === "pdf" && /fetch|network/i.test(message)) {
        setError(
          "Could not reach OpenAI PDF extraction. Check your connection and try again, or upload a spreadsheet.",
        );
      } else {
        setError(
          message === "Something went wrong"
            ? "The selected file could not be read. Try another PDF or Excel file."
            : message,
        );
      }
      setProgress("");
    } finally {
      setProcessing(false);
    }
  }

  function updateItem(id: string, patch: Partial<BoqDraftItem>) {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function updateSubItem(itemId: string, subItemId: string, patch: Partial<NonNullable<BoqDraftItem["subItems"]>[number]>) {
    setItems((current) => current.map((item) => {
      if (item.id !== itemId) return item;
      const subItems = (item.subItems ?? []).map((subItem) => subItem.id === subItemId ? { ...subItem, ...patch } : subItem);
      return { ...item, subItems, amount: subItems.reduce((sum, subItem) => sum + (Number(subItem.amount) || 0), 0) };
    }));
  }

  function addSubItem(itemId: string) {
    setItems((current) => current.map((item) => {
      if (item.id !== itemId) return item;
      const subItems = [...(item.subItems ?? []), newSubItem(item)];
      return { ...item, directPayment: false, subItems, amount: subItems.reduce((sum, subItem) => sum + (Number(subItem.amount) || 0), 0) };
    }));
  }

  function removeSubItem(itemId: string, subItemId: string) {
    setItems((current) => current.map((item) => {
      if (item.id !== itemId) return item;
      const subItems = (item.subItems ?? []).filter((subItem) => subItem.id !== subItemId);
      return { ...item, subItems, amount: subItems.reduce((sum, subItem) => sum + (Number(subItem.amount) || 0), 0) };
    }));
  }

  function toggleItemSelection(itemId: string, checked: boolean) {
    setSelectedItemIds((current) =>
      checked
        ? current.includes(itemId)
          ? current
          : [...current, itemId]
        : current.filter((id) => id !== itemId),
    );
  }

  function toggleCategorySelection(category: string, checked: boolean) {
    const categoryIds =
      groups.find(([name]) => name === category)?.[1].map((item) => item.id) ?? [];
    setSelectedItemIds((current) => {
      const next = new Set(current);
      categoryIds.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return [...next];
    });
  }

  function assignSelectedToContractor() {
    if (!selectedContractorId || selectedItems.length === 0) return;
    const selectedIds = new Set(selectedItemIds);
    setItems((current) =>
      current.map((item) =>
        selectedIds.has(item.id) ? { ...item, contractorId: selectedContractorId } : item,
      ),
    );
    toast.success(
      `Assigned ${selectedItems.length} selected line${selectedItems.length === 1 ? "" : "s"} to ${selectedContractor?.name ?? "contractor"}.`,
    );
  }

  function createRfqEmail() {
    if (!selectedItems.length || !selectedContractor?.email) return;
    const rows: (string | number)[][] = [
      [
        "Line",
        "Category",
        "Description",
        "Quantity",
        "Unit",
        "Quoted unit rate",
        "Quoted amount",
        "Notes",
      ],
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
    const safeProjectName =
      projectName.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "project";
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
    setItems((current) => [
      ...current,
      {
        id,
        description: "",
        quantity: 1,
        unit: "lot",
        amount: 0,
        categoryName: openCategory || "Other",
        customCategory: "",
        contractorId: "",
        directPayment: true,
        subItems: [],
        quantityDetected: true,
        unitDetected: true,
        amountDetected: true,
      },
    ]);
  }

  const validationErrors = items.flatMap((item, index) => {
    const errors: string[] = [];
    if (!item.description.trim()) errors.push(`Item ${index + 1}: add a description.`);
    if (!itemCategory(item).trim()) errors.push(`Item ${index + 1}: choose or enter a category.`);
    const subItems = item.subItems ?? [];
    if (subItems.length) {
      subItems.forEach((subItem, subIndex) => {
        const label = `Item ${index + 1}, sub-item ${subIndex + 1}`;
        if (!subItem.description.trim()) errors.push(`${label}: add a description.`);
        if (!Number.isFinite(Number(subItem.quantity)) || Number(subItem.quantity) <= 0) errors.push(`${label}: enter a quantity greater than zero.`);
        if (!subItem.unit.trim()) errors.push(`${label}: enter a unit.`);
        if (!Number.isFinite(Number(subItem.amount)) || Number(subItem.amount) <= 0) errors.push(`${label}: enter an amount greater than zero.`);
        if (!subItem.contractorId) errors.push(`${label}: assign a contractor.`);
      });
    } else {
      const isUnpricedImport = !item.amountDetected && (Number(item.amount) || 0) === 0;
      if (item.quantityDetected && (!Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0)) errors.push(`Item ${index + 1}: enter a quantity greater than zero.`);
      if (!item.unit.trim() && !isUnpricedImport) errors.push(`Item ${index + 1}: enter a unit.`);
      if (!isUnpricedImport && (!Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0)) errors.push(`Item ${index + 1}: enter an amount greater than zero.`);
      if (!item.contractorId) errors.push(`Item ${index + 1}: assign a contractor.`);
    }
    return errors;
  });
  const readyItems = items.flatMap((item, index) => {
    if (item.subItems?.length) {
      const readySubItems = item.subItems.filter((subItem) => {
        return Boolean(subItem.description.trim())
          && Number.isFinite(Number(subItem.quantity)) && Number(subItem.quantity) > 0
          && Boolean(subItem.unit.trim())
          && Number.isFinite(Number(subItem.amount)) && Number(subItem.amount) > 0
          && Boolean(subItem.contractorId)
          && Boolean(item.description.trim())
          && Boolean(itemCategory(item).trim())
          && !validationErrors.some((error) => error.startsWith(`Item ${index + 1}:`));
      });
      return readySubItems.length ? [{ ...item, subItems: readySubItems }] : [];
    }
    const itemErrorPrefix = `Item ${index + 1}:`;
    return validationErrors.some((error) => error.startsWith(itemErrorPrefix)) ? [] : [item];
  });
  const readyWorkCount = readyItems.reduce(
    (count, item) => count + (item.subItems?.length ? item.subItems.length : 1),
    0,
  );
  const expectedWorkCount = items.reduce(
    (count, item) => count + (item.subItems?.length ? item.subItems.length : 1),
    0,
  );
  const allWorkItemsReady = readyWorkCount === expectedWorkCount && expectedWorkCount > 0;
  const unpricedItemCount = items.filter(
    (item) => !item.subItems?.length && !item.amountDetected && (Number(item.amount) || 0) === 0,
  ).length;

  async function confirmImport() {
    if (!fileHash || !items.length) return;
    if (!readyWorkCount) {
      setError(validationErrors[0] ?? "Complete at least one BOQ line before confirming.");
      return;
    }
    setError("");
    setConfirming(true);
    try {
      await persistDraft(fileHash, fileName, items, false);
      const { data, error: confirmError } = await supabase.rpc("confirm_boq_import", {
        _project_id: projectId,
        _file_hash: fileHash,
        _file_name: fileName,
        _items: readyItems.map((item) => ({
          item_key: item.id,
          description: item.description.trim(),
          category_name: itemCategory(item),
          quantity: item.quantityDetected ? Number(item.quantity) : null,
          unit: item.unit.trim(),
          amount: Number(item.amount),
          contractor_id: item.contractorId,
          sub_items: (item.subItems ?? []).map((subItem) => ({
            item_key: subItem.id,
            description: subItem.description.trim(),
            quantity: Number(subItem.quantity),
            unit: subItem.unit.trim(),
            amount: Number(subItem.amount),
            contractor_id: subItem.contractorId,
          })),
        })),
      });
      if (confirmError) throw confirmError;
      const result = data as unknown as { status?: string; work_count?: number; import_id?: string } | null;
      if (!result?.import_id) throw new Error("BOQ confirmation returned no import reference. Check that the BOQ migrations are applied.");
      if (result.status === "duplicate") {
        throw new Error("The database still has the old BOQ duplicate check and did not sync these assignment changes. Apply the latest BOQ migrations, then confirm again.");
      }
      const { data: syncedWorks, error: syncCheckError } = await supabase
        .from("works_financial_view")
        .select("id")
        .eq("project_id", projectId)
        .eq("boq_import_id", result.import_id);
      if (syncCheckError) throw syncCheckError;
      if (!syncedWorks?.length) throw new Error("The BOQ was confirmed, but no Work items were saved. Apply the BOQ migrations and confirm again.");
      await qc.invalidateQueries({ queryKey: ["works-full"] });
      await qc.refetchQueries({ queryKey: ["works-full"], type: "all" });
      await qc.invalidateQueries({ queryKey: ["project-work-progress", projectId] });
      const { error: confirmDraftError } = await supabase
        .from("boq_import_drafts")
        .update({ is_confirmed: allWorkItemsReady, updated_at: new Date().toISOString() })
        .eq("project_id", projectId);
      if (confirmDraftError) {
        toast.error("The BOQ was imported, but its saved view could not be marked as confirmed.");
      } else {
        setIsConfirmed(allWorkItemsReady);
        qc.setQueryData(["boq-import-draft", projectId], (current: Record<string, unknown> | undefined) => ({ ...(current ?? {}), is_confirmed: allWorkItemsReady }));
      }
      if (allWorkItemsReady) {
        toast.success(`${result.work_count ?? readyWorkCount} BOQ work items are saved in this project's Works section.`);
        navigate({ to: "/projects/$projectId", params: { projectId } });
      } else {
        setDuplicateMessage(`${readyWorkCount} work items were saved to the project. Complete the remaining BOQ lines here and confirm again.`);
        toast.success(`${readyWorkCount} BOQ work items added to the project. Incomplete lines remain in this draft.`);
      }
    } catch (cause) {
      const message = errMsg(cause);
      setError(
        message.toLocaleLowerCase().includes("duplicate")
          ? "This BOQ was already confirmed. No duplicate work was created."
          : message,
      );
    } finally {
      setConfirming(false);
    }
  }

  const selectedCategoryCount = groups.filter(([, groupItems]) =>
    groupItems.some((item) => selectedItemIds.includes(item.id)),
  ).length;
  const visibleGroup = groups.find(([category]) => category === openCategory);
  const openGroupItems = visibleGroup?.[1] ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import BOQ"
        subtitle={`Upload and review bill of quantities for ${projectName}.`}
        actions={
          <Button asChild variant="outline">
            <a href={`/projects/${projectId}`}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to project
            </a>
          </Button>
        }
      />

      <div className="flex flex-col gap-3 rounded-lg border border-dashed border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="rounded-md bg-primary/10 p-2 text-primary">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <div>
            <p className="font-medium">{fileName ? "BOQ file" : "Choose a BOQ file"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              XLSX, XLS, or PDF · Up to 15 MB · PDFs are read with OpenAI
            </p>
            {fileName && <p className="mt-1 text-xs text-foreground">Selected: {fileName}</p>}
            {fileHash && items.length > 0 && (
              <p
                className={`mt-1 text-xs ${draftSaveStatus === "error" ? "text-destructive" : "text-muted-foreground"}`}
              >
                {draftSaveStatus === "saving"
                  ? "Saving BOQ draft…"
                  : draftSaveStatus === "error"
                    ? "Draft save failed. Check your connection."
                    : "BOQ draft saved"}
                {draftSaveStatus === "saved" &&
                  " · Confirmed work stays in the project when you upload a revision."}
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Upload a revised file any time. It updates the saved draft; confirmed work is kept.
            </p>
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".xlsx,.xls,.pdf,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => fileInput.current?.click()}
          disabled={!draftReady || processing || confirming}
        >
          {processing ? (
            <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <FileText className="mr-2 h-4 w-4" />
          )}
          {processing ? "Reading file…" : fileHash ? "Upload revised BOQ" : "Browse files"}
        </Button>
      </div>

      {!draftReady && <p className="text-sm text-muted-foreground">Loading saved BOQ draft…</p>}
      {savedDraftQuery.error && (
        <Notice icon={<AlertCircle className="h-4 w-4" />} tone="error">
          The saved BOQ draft could not be loaded. Check that the BOQ draft migration has been
          applied.
        </Notice>
      )}
      {progress && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          {progress}
        </p>
      )}
      {duplicateMessage && (
        <Notice icon={<Check className="h-4 w-4" />} tone="info">
          {duplicateMessage}
        </Notice>
      )}
      {error && (
        <Notice icon={<AlertCircle className="h-4 w-4" />} tone="error">
          {error}
        </Notice>
      )}
      {warnings.map((warning) => (
        <Notice key={warning} icon={<AlertCircle className="h-4 w-4" />} tone="warning">
          {warning}
        </Notice>
      ))}
      {!isConfirmed && unpricedItemCount > 0 && (
        <Notice icon={<AlertCircle className="h-4 w-4" />} tone="warning">
          {unpricedItemCount} imported line{unpricedItemCount === 1 ? " has" : "s have"} no quote amount. You can still add them to Works for site progress at ₹0; payment stages will be created when a revised BOQ provides prices.
        </Notice>
      )}
      {isConfirmed && (
        <Notice icon={<FileSpreadsheet className="h-4 w-4" />} tone="info">
          This BOQ has already been added to the project. You can view it here or upload a revised
          BOQ; confirming a revision adds its work without removing existing project work.
        </Notice>
      )}

      {items.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Summary
              label="Selected for assignment"
              value={`${selectedItems.length} / ${items.length}`}
            />
            <Summary label="Categories found" value={groups.length.toLocaleString()} />
            <Summary label="Total amount" value={unpricedItemCount > 0 && totalAmount === 0 ? "Unpriced" : inr(totalAmount)} />
          </div>

          {!isConfirmed && (
            <section
              className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-4"
              aria-label="Bulk contractor assignment"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">
                  {selectedItems.length} line{selectedItems.length === 1 ? "" : "s"} selected across{" "}
                  {selectedCategoryCount} categor{selectedCategoryCount === 1 ? "y" : "ies"}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedItemIds(items.map((item) => item.id))}
                  >
                    Select all lines
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedItemIds([])}
                  >
                    Clear
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Selection is for bulk contractor assignment and RFQ. Confirm saves ready lines to
                the project; unfinished lines stay in this draft.
              </p>
              <div className="grid gap-2 sm:grid-cols-[minmax(220px,1fr)_auto_auto] sm:items-end">
                <div>
                  <Label htmlFor="boq-selected-contractor">
                    Assign selected lines or categories to
                  </Label>
                  <select
                    id="boq-selected-contractor"
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    value={selectedContractorId}
                    disabled={contractorsLoading}
                    onChange={(event) => setSelectedContractorId(event.target.value)}
                  >
                    <option value="">Choose a contractor</option>
                    {activeContractors.map((contractor) => (
                      <option key={contractor.id} value={contractor.id}>
                        {contractor.name}
                        {contractor.email ? "" : " (no email)"}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={assignSelectedToContractor}
                  disabled={!selectedItems.length || !selectedContractorId}
                >
                  Assign selected
                </Button>
                <Button
                  type="button"
                  onClick={createRfqEmail}
                  disabled={!selectedItems.length || !selectedContractor?.email}
                >
                  <Mail className="mr-2 h-4 w-4" />
                  Create RFQ email
                </Button>
              </div>
              {selectedContractorId && !selectedContractor?.email && (
                <p className="text-xs text-warning-foreground">
                  Add an email address to this contractor to create an RFQ email.
                </p>
              )}
            </section>
          )}

          {!openCategory ? (
            <section
              className="overflow-hidden rounded-lg border border-border bg-card"
              aria-label="BOQ categories"
            >
              <div className="border-b border-border px-4 py-3">
                <h2 className="font-semibold">Categories found</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Open a category to review its lines. Select multiple categories to assign them to
                  one contractor together.
                </p>
              </div>
              <div className="divide-y divide-border">
                {groups.map(([category, groupItems]) => {
                  const selectedCount = groupItems.filter((item) =>
                    selectedItemIds.includes(item.id),
                  ).length;
                  const categoryContractors = [
                    ...new Set(
                      groupItems
                        .map(
                          (item) =>
                            activeContractors.find(
                              (contractor) => contractor.id === item.contractorId,
                            )?.name,
                        )
                        .filter(Boolean),
                    ),
                  ];
                  return (
                    <div
                      key={category}
                      className="flex items-center gap-3 px-4 py-3 hover:bg-muted/20"
                    >
                      {!isConfirmed && (
                        <Checkbox
                          checked={
                            selectedCount === 0
                              ? false
                              : selectedCount === groupItems.length
                                ? true
                                : "indeterminate"
                          }
                          onCheckedChange={(checked) =>
                            toggleCategorySelection(category, checked === true)
                          }
                          aria-label={`${selectedCount === groupItems.length ? "Unselect" : "Select"} all ${category} lines`}
                        />
                      )}
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-left"
                        onClick={() => setOpenCategory(category)}
                      >
                        <span className="font-medium">{category}</span>
                        <span className="text-xs text-muted-foreground">
                          {groupItems.length} line{groupItems.length === 1 ? "" : "s"} ·{" "}
                          {selectedCount} selected ·{" "}
                          {inr(
                            groupItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
                          )}
                          {` · ${categoryContractors.length > 0 ? categoryContractors.join(", ") : "Unassigned"}`}
                        </span>
                      </button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setOpenCategory(category)}
                      >
                        Review lines
                      </Button>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <section
              className="overflow-hidden rounded-lg border border-border bg-card"
              aria-label={`${openCategory} BOQ items`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 px-4 py-3">
                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-ml-2 mb-1"
                    onClick={() => setOpenCategory("")}
                  >
                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                    All categories
                  </Button>
                  <h2 className="font-semibold">{openCategory}</h2>
                  <p className="text-xs text-muted-foreground">
                    {openGroupItems.length} lines ·{" "}
                    {inr(openGroupItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))}
                  </p>
                </div>
                {!isConfirmed && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => toggleCategorySelection(openCategory, true)}
                    >
                      Select category
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => toggleCategorySelection(openCategory, false)}
                    >
                      Clear category
                    </Button>
                  </div>
                )}
              </div>
              <div className="divide-y divide-border">
                {openGroupItems.map((item) => (
                  <div key={item.id} className="space-y-3 p-4">
                  <div
                    className="grid min-w-0 gap-3 lg:grid-cols-[24px_minmax(180px,2fr)_minmax(150px,1.2fr)_90px_100px_130px_minmax(160px,1.2fr)_36px] lg:items-end"
                  >
                    <div className="flex items-center lg:pb-2">
                      <Checkbox
                        checked={selectedItemIds.includes(item.id)}
                        disabled={isConfirmed}
                        onCheckedChange={(checked) =>
                          toggleItemSelection(item.id, checked === true)
                        }
                        aria-label={`Select ${item.description || "BOQ line"}`}
                      />
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor={`desc-${item.id}`}>Description</Label>
                      <Input
                        id={`desc-${item.id}`}
                        className="mt-1"
                        value={item.description}
                        disabled={isConfirmed}
                        onChange={(event) =>
                          updateItem(item.id, { description: event.target.value })
                        }
                      />
                      {!item.quantityDetected && !item.subItems?.length && (
                        <p className="mt-1 text-xs text-warning-foreground">
                          Quantity not found; you can add it in a revised BOQ.
                        </p>
                      )}
                      {!item.amountDetected && !item.subItems?.length && (
                        <p className="mt-1 text-xs text-warning-foreground">
                          No quote amount; this line is added at ₹0 until priced.
                        </p>
                      )}
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor={`category-${item.id}`}>Category</Label>
                      <select
                        id={`category-${item.id}`}
                        className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                        value={item.categoryName}
                        disabled={isConfirmed}
                        onChange={(event) =>
                          updateItem(item.id, {
                            categoryName: event.target.value,
                            customCategory: "",
                          })
                        }
                      >
                        {categoryOptions.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                      {item.categoryName === "Other" && (
                        <Input
                          className="mt-1"
                          aria-label="Custom category name"
                          placeholder="Enter category"
                          value={item.customCategory}
                          disabled={isConfirmed}
                          onChange={(event) =>
                            updateItem(item.id, { customCategory: event.target.value })
                          }
                        />
                      )}
                    </div>
                    <div>
                      <Label htmlFor={`quantity-${item.id}`}>Quantity</Label>
                      <Input
                        id={`quantity-${item.id}`}
                        className="mt-1"
                        type="number"
                        min="0.001"
                        step="0.001"
                        value={item.quantity}
                        disabled={isConfirmed}
                        onChange={(event) =>
                          updateItem(item.id, {
                            quantity: Number(event.target.value),
                            quantityDetected: true,
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor={`unit-${item.id}`}>Unit</Label>
                      <Input
                        id={`unit-${item.id}`}
                        className="mt-1"
                        value={item.unit}
                        disabled={isConfirmed}
                        onChange={(event) =>
                          updateItem(item.id, { unit: event.target.value, unitDetected: true })
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor={`amount-${item.id}`}>Amount (₹)</Label>
                      <Input
                        id={`amount-${item.id}`}
                        className="mt-1"
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={item.subItems?.length ? itemAmount(item) : item.amount}
                        disabled={isConfirmed || Boolean(item.subItems?.length)}
                        onChange={(event) =>
                          updateItem(item.id, {
                            amount: Number(event.target.value),
                            amountDetected: true,
                          })
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor={`contractor-${item.id}`}>Contractor</Label>
                      <select
                        id={`contractor-${item.id}`}
                        className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                        value={item.contractorId}
                        disabled={isConfirmed || Boolean(item.subItems?.length)}
                        onChange={(event) =>
                          updateItem(item.id, { contractorId: event.target.value })
                        }
                      >
                        <option value="">{item.subItems?.length ? "Assign per sub-item" : "Select contractor…"}</option>
                        {activeContractors.map((contractor) => (
                          <option key={contractor.id} value={contractor.id}>
                            {contractor.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={`Remove ${item.description || "BOQ item"}`}
                      disabled={isConfirmed}
                      onClick={() => {
                        setItems((current) => current.filter((entry) => entry.id !== item.id));
                        setSelectedItemIds((current) => current.filter((id) => id !== item.id));
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
                    <Checkbox
                      id={`direct-${item.id}`}
                      checked={!item.subItems?.length}
                      disabled={isConfirmed}
                      onCheckedChange={(checked) => {
                        if (checked === true) updateItem(item.id, { subItems: [], directPayment: true });
                        else if (!item.subItems?.length) addSubItem(item.id);
                      }}
                    />
                    <Label htmlFor={`direct-${item.id}`}>Direct payment item (no breakup)</Label>
                    {!isConfirmed && <Button type="button" size="sm" variant="outline" onClick={() => addSubItem(item.id)}><Plus className="mr-1.5 h-4 w-4" />Add sub-item</Button>}
                    {Boolean(item.subItems?.length) && <span className="text-sm text-muted-foreground">Sub-item total: {inr(itemAmount(item))} · main line amount is calculated automatically</span>}
                  </div>
                  {Boolean(item.subItems?.length) && (
                    <div className="ml-4 space-y-3 border-l-2 border-primary/20 pl-4">
                      {(item.subItems ?? []).map((subItem, subIndex) => (
                        <div key={subItem.id} className="grid gap-3 rounded-md bg-muted/20 p-3 md:grid-cols-[minmax(160px,2fr)_100px_110px_130px_minmax(160px,1.2fr)_36px] md:items-end">
                          <div><Label htmlFor={`sub-desc-${subItem.id}`}>Sub-item {subIndex + 1} description</Label><Input id={`sub-desc-${subItem.id}`} className="mt-1" value={subItem.description} disabled={isConfirmed} onChange={(event) => updateSubItem(item.id, subItem.id, { description: event.target.value })} /></div>
                          <div><Label htmlFor={`sub-qty-${subItem.id}`}>Quantity</Label><Input id={`sub-qty-${subItem.id}`} className="mt-1" type="number" min="0.001" step="0.001" value={subItem.quantity} disabled={isConfirmed} onChange={(event) => updateSubItem(item.id, subItem.id, { quantity: Number(event.target.value) })} /></div>
                          <div><Label htmlFor={`sub-unit-${subItem.id}`}>Unit</Label><Input id={`sub-unit-${subItem.id}`} className="mt-1" value={subItem.unit} disabled={isConfirmed} onChange={(event) => updateSubItem(item.id, subItem.id, { unit: event.target.value })} /></div>
                          <div><Label htmlFor={`sub-amount-${subItem.id}`}>Amount (₹)</Label><Input id={`sub-amount-${subItem.id}`} className="mt-1" type="number" min="0.01" step="0.01" value={subItem.amount} disabled={isConfirmed} onChange={(event) => updateSubItem(item.id, subItem.id, { amount: Number(event.target.value) })} /></div>
                          <div><Label htmlFor={`sub-contractor-${subItem.id}`}>Contractor</Label><select id={`sub-contractor-${subItem.id}`} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={subItem.contractorId} disabled={isConfirmed} onChange={(event) => updateSubItem(item.id, subItem.id, { contractorId: event.target.value })}><option value="">Select contractor…</option>{activeContractors.map((contractor) => <option key={contractor.id} value={contractor.id}>{contractor.name}</option>)}</select></div>
                          <Button type="button" variant="ghost" size="icon" aria-label={`Remove sub-item ${subIndex + 1}`} disabled={isConfirmed} onClick={() => removeSubItem(item.id, subItem.id)}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                      ))}
                    </div>
                  )}
                  </div>
                ))}
              </div>
              {!isConfirmed && (
                <div className="border-t border-border p-3">
                  <Button type="button" variant="outline" size="sm" onClick={addItem}>
                    <Plus className="mr-2 h-4 w-4" />
                    Add line to {openCategory}
                  </Button>
                </div>
              )}
            </section>
          )}

          {!isConfirmed && activeContractors.length === 0 && (
            <Notice icon={<AlertCircle className="h-4 w-4" />} tone="warning">
              Add an active contractor before confirming imported work.
            </Notice>
          )}
          {!isConfirmed && validationErrors.length > 0 && (
            <Notice
              icon={<AlertCircle className="h-4 w-4" />}
              tone="warning"
            >{`${validationErrors.length} field${validationErrors.length === 1 ? "" : "s"} need attention. You can confirm ${readyWorkCount} ready work item${readyWorkCount === 1 ? "" : "s"} now; incomplete lines will stay in this draft.`}</Notice>
          )}
          {!isConfirmed && (
            <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/95 py-3 backdrop-blur">
              <span className="text-xs text-muted-foreground">
                {items.length} lines · {selectedItems.length} selected
              </span>
              <Button
                type="button"
                onClick={() => void confirmImport()}
                disabled={
                  processing ||
                  confirming ||
                  readyWorkCount === 0 ||
                  !activeContractors.length ||
                  !items.length
                }
              >
                {confirming && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}
                {confirming
                  ? "Creating project work…"
                  : `Confirm ${readyWorkCount} ready work item${readyWorkCount === 1 ? "" : "s"}`}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold">{value}</p>
    </div>
  );
}

function Notice({
  children,
  icon,
  tone,
}: {
  children: ReactNode;
  icon: ReactNode;
  tone: "info" | "warning" | "error";
}) {
  const style =
    tone === "error"
      ? "border-destructive/30 bg-destructive/5 text-destructive"
      : tone === "warning"
        ? "border-warning/30 bg-warning/5 text-warning-foreground"
        : "border-info/30 bg-info/5 text-info";
  return (
    <div className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${style}`}>
      {icon}
      <p>{children}</p>
    </div>
  );
}
