import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { CategoryField, categoryFromForm } from "@/components/category-field";
import { PoDetails } from "@/components/po-details";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { errMsg, inrExact, stageAmount } from "@/lib/format";
import { extractPurchaseOrder } from "@/lib/po-ai.functions";
import { buildWorkFromPo, matchContractor, MAX_PO_BYTES, PO_MIME_TYPES } from "@/lib/po-import";
import { useCategories, useContractors } from "@/lib/queries";
import { fileToBase64 } from "@/lib/utils";

async function readPo(file: File) {
  const mimeType = PO_MIME_TYPES.find((type) => type === file.type);
  if (!mimeType) throw new Error("Upload the PO as a PDF, JPG or PNG file.");
  if (file.size > MAX_PO_BYTES)
    throw new Error("This file is larger than 3 MB. Upload a smaller PDF or photo.");
  return extractPurchaseOrder({ data: { fileBase64: await fileToBase64(file), mimeType } });
}

export function WorkDialog({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-1 h-4 w-4" />
          Add work
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add contractor work</DialogTitle>
          <DialogDescription>
            Enter a name and attach the PO. The amount, payment stages and work to complete are read
            from it.
          </DialogDescription>
        </DialogHeader>
        <WorkForm projectId={projectId} onCreated={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function WorkForm({ projectId, onCreated }: { projectId: string; onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [chosenContractor, setChosenContractor] = useState<string | null>(null);
  const { data: categories = [] } = useCategories();
  const { data: allContractors = [], isSuccess: contractorsLoaded } = useContractors();
  const contractors = allContractors.filter((contractor) => contractor.active);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const reading = useMutation({ mutationFn: readPo });
  const po = file ? reading.data : undefined;
  const work = po && buildWorkFromPo(po);
  const matched = po ? matchContractor(po.vendor, contractors) : null;
  const contractorId = chosenContractor ?? matched?.id ?? "";

  const creating = useMutation({
    mutationFn: async (form: FormData) => {
      if (!file || !po || !work) throw new Error("Attach the PO first.");
      const categoryId = await categoryFromForm(form);
      const path = `po/${projectId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
      const upload = await supabase.storage
        .from("contractor-po-documents")
        .upload(path, file, { upsert: false });
      if (upload.error) throw upload.error;
      const { data, error } = await supabase.rpc("create_work_from_po", {
        _project_id: projectId,
        _category_id: categoryId,
        _contractor_id: contractorId,
        _title: title.trim(),
        _contract_amount: work.contractAmount,
        _quantity: work.quantity,
        _unit: work.unit,
        _po_document_path: path,
        _po_details: po,
        _stages: work.stages,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (workId) => {
      void qc.invalidateQueries();
      onCreated();
      void navigate({ to: "/works/$workId", params: { workId } });
    },
    onError: (error) => toast.error(errMsg(error)),
  });

  function chooseFile(next: File | null) {
    setFile(next);
    setChosenContractor(null);
    reading.reset();
    if (next) reading.mutate(next);
  }

  const ready = Boolean(title.trim() && work && !work.problems.length && contractorId);
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !creating.isPending) creating.mutate(new FormData(event.currentTarget));
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="work-title">Work name</Label>
        <Input
          id="work-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          placeholder="e.g. Gypsum partition"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="work-po">Purchase order (PO)</Label>
        <Input
          id="work-po"
          type="file"
          accept={PO_MIME_TYPES.join(",")}
          required
          disabled={creating.isPending}
          onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
        />
        <p className="text-xs text-muted-foreground">PDF, JPG or PNG, up to 3 MB</p>
      </div>

      <div aria-live="polite" className="grid min-w-0 gap-4 empty:hidden">
        {reading.isPending && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Reading the PO…
          </p>
        )}
        {file && reading.isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
            <p>{errMsg(reading.error)}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => reading.mutate(file)}>
              Try again
            </Button>
          </div>
        )}
        {work?.problems.map((problem) => (
          <p key={problem} className="text-sm text-destructive">
            {problem}
          </p>
        ))}
        {work?.warnings.map((warning) => (
          <p
            key={warning}
            className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"
          >
            {warning}
          </p>
        ))}
      </div>

      {po && work && po.isPurchaseOrder && (
        <>
          <CategoryField
            defaultId={categories.find((category) => category.name === po.category)?.id ?? null}
          />
          <div className="grid gap-2">
            <Label htmlFor="work-contractor">Contractor</Label>
            <select
              id="work-contractor"
              value={contractorId}
              onChange={(event) => setChosenContractor(event.target.value)}
              required
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">Select…</option>
              {contractors.map((contractor) => (
                <option key={contractor.id} value={contractor.id}>
                  {contractor.name}
                </option>
              ))}
            </select>
            {contractorsLoaded && !matched && (
              <p className="text-xs text-destructive">
                {po.vendor.name || "The contractor on this PO"} was not found in your contractor
                list. Select the contractor, or{" "}
                <Link to="/contractors" className="underline">
                  add them in Contractors
                </Link>{" "}
                first.
              </p>
            )}
          </div>
          <section
            className="rounded-md border border-border p-4"
            aria-label="Details read from the PO"
          >
            <PoDetails po={po} />
          </section>
          {work.stages.length > 0 && (
            <section aria-label="Payment stages">
              <h3 className="font-semibold">Payment stages</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Stage amounts are calculated on the PO grand total.
              </p>
              <ol className="mt-2 divide-y divide-border rounded-md border border-border text-sm">
                {work.stages.map((stage, index) => (
                  <li key={index} className="p-3">
                    <div className="flex justify-between gap-3 font-medium">
                      <span className="min-w-0 break-words">
                        {index + 1}. {stage.name}
                      </span>
                      <span className="num shrink-0">
                        {stage.amount_type === "percent" && `${stage.amount_value}% · `}
                        {inrExact(
                          stageAmount(work.contractAmount, stage.amount_type, stage.amount_value),
                        )}
                      </span>
                    </div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">
                      {stage.checklist.map((item, itemIndex) => (
                        <li
                          key={itemIndex}
                          className={item.mandatory ? undefined : "text-muted-foreground"}
                        >
                          {item.label}
                          {!item.mandatory && " (suggested, optional)"}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}

      <Button type="submit" disabled={!ready || creating.isPending}>
        {creating.isPending ? "Creating…" : "Create work"}
      </Button>
    </form>
  );
}
