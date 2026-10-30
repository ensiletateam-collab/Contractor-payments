import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/page-header";
import { useContractors, useWorksFull, summarize } from "@/lib/queries";
import { useMe } from "@/hooks/use-me";
import { errMsg, inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Mail, Pencil, Phone, Plus, Search, Trash2, UsersRound, X } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/contractors/")({
  head: () => ({ meta: [{ title: "Contractors — Contractor payments" }] }),
  component: Contractors,
});

type Contractor = {
  id: string;
  name: string;
  trade: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  pan: string | null;
  pan_verified: boolean | null;
  bank_name: string | null;
  bank_account: string | null;
  ifsc: string | null;
  address: string | null;
  active: boolean;
};

function Contractors() {
  const { data: list = [], isLoading } = useContractors();
  const { data: works = [] } = useWorksFull();
  const me = useMe();
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return list.filter((contractor) =>
      [
        contractor.name,
        contractor.trade,
        contractor.phone,
        contractor.email,
        contractor.gstin,
        contractor.pan,
      ].some((value) => value?.toLowerCase().includes(needle)),
    );
  }, [list, search]);
  const totals = summarize(works);
  const activeCount = list.filter((contractor) => contractor.active).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contractors"
        subtitle="Manage contractor contacts and monitor contract and payment activity."
        actions={me.canManageContractors && <ContractorDialog />}
      />

      <section
        className="grid grid-cols-3 border-y border-border py-3"
        aria-label="Contractor summary"
      >
        <div className="border-r border-border px-3 py-1">
          <p className="text-xs text-muted-foreground">Total contractors</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{list.length}</p>
        </div>
        <div className="border-r border-border px-3 py-1">
          <p className="text-xs text-muted-foreground">Active contractors</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-success">{activeCount}</p>
        </div>
        <div className="px-3 py-1">
          <p className="text-xs text-muted-foreground">Contract value</p>
          <p className="num mt-1 text-lg font-semibold">{inr(totals.contract)}</p>
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-semibold">Contractor directory</h2>
            <p className="text-sm text-muted-foreground">
              {filtered.length} of {list.length} contractors
            </p>
          </div>
          <div className="flex w-full gap-2 sm:max-w-xl">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, trade, contact, GSTIN, or PAN"
                className="h-10 bg-card pl-9"
                aria-label="Search contractors"
              />
            </div>
            {search && (
              <Button type="button" variant="ghost" className="h-10" onClick={() => setSearch("")}>
                <X className="mr-1 h-4 w-4" />
                Clear
              </Button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="border-y border-border px-4 py-12 text-center text-sm text-muted-foreground">
            Loading contractors…
          </div>
        ) : filtered.length === 0 ? (
          <div className="border-y border-border px-6 py-12 text-center">
            <UsersRound className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-medium">
              {search ? "No matching contractors" : "No contractors yet"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {search
                ? "Try another name, trade, or contact detail."
                : "Add a contractor to start tracking their project work."}
            </p>
            {!search && me.canManageContractors && (
              <div className="mt-4">
                <ContractorDialog />
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto border-y border-border bg-card">
            <Table className="min-w-[850px]">
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="pl-4">Contractor</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Works</TableHead>
                  <TableHead className="text-right">Contract value</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="pr-4 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((contractor) => {
                  const contractorWorks = works.filter(
                    (work) => work.contractor_id === contractor.id,
                  );
                  const totals = summarize(contractorWorks);
                  return (
                    <TableRow key={contractor.id}>
                      <TableCell className="pl-4">
                        <Link
                          to="/contractors/$contractorId"
                          params={{ contractorId: contractor.id }}
                          className="font-medium hover:text-primary hover:underline"
                        >
                          {contractor.name}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {contractor.trade || "Trade not specified"}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1 text-sm">
                          {contractor.phone && (
                            <span className="inline-flex items-center gap-1.5">
                              <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                              {contractor.phone}
                            </span>
                          )}
                          {contractor.email && (
                            <span className="inline-flex items-center gap-1.5">
                              <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                              {contractor.email}
                            </span>
                          )}
                          {!contractor.phone && !contractor.email && (
                            <span className="text-muted-foreground">No contact details</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${contractor.active ? "bg-success/10 text-success" : "bg-secondary text-muted-foreground"}`}
                        >
                          {contractor.active ? "Active" : "Inactive"}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {contractorWorks.length}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {inr(totals.contract)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums text-success">
                        {inr(totals.paid)}
                      </TableCell>
                      <TableCell className="pr-4">
                        <div className="flex justify-end gap-1">
                          {me.canManageContractors && <ContractorDialog contractor={contractor} />}
                          {me.isAdmin && (
                            <DeleteContractorButton id={contractor.id} name={contractor.name} />
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}

const BASIC_FIELDS = [
  ["name", "Name"],
  ["phone", "Phone"],
  ["email", "Email"],
] as const;
const REQUIRED_BUSINESS_FIELDS = [
  ["trade", "Trade"],
  ["gstin", "GSTIN"],
  ["pan", "PAN"],
  ["bank_name", "Bank name"],
  ["bank_account", "Account no."],
  ["ifsc", "IFSC"],
] as const;

function ContractorDialog({ contractor }: { contractor?: Contractor }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [panValue, setPanValue] = useState(contractor?.pan ?? "");
  const [panVerified, setPanVerified] = useState(
    contractor?.pan_verified == null ? "" : String(contractor.pan_verified),
  );
  const qc = useQueryClient();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const required = (key: string) => String(formData.get(key) ?? "").trim();
    const optional = (key: string) => String(formData.get(key) ?? "").trim() || null;
    const row = {
      name: required("name"),
      phone: required("phone"),
      email: optional("email"),
      trade: required("trade"),
      gstin: optional("gstin"),
      pan: required("pan"),
      pan_verified: required("pan_verified") === "true",
      bank_name: optional("bank_name"),
      bank_account: required("bank_account"),
      ifsc: required("ifsc"),
      address: required("address"),
    };
    if (Object.entries(row).some(([key, value]) => !["email", "gstin", "bank_name"].includes(key) && typeof value === "string" && !value) || !panVerified) {
      toast.error("Complete every required contractor field and select whether the PAN was checked.");
      return;
    }
    setSaving(true);
    const result = contractor
      ? await supabase.from("contractors").update(row).eq("id", contractor.id)
      : await supabase.from("contractors").insert(row);
    if (result.error) {
      toast.error(errMsg(result.error));
      setSaving(false);
      return;
    }
    toast.success(contractor ? "Contractor updated" : "Contractor added");
    await qc.invalidateQueries();
    setSaving(false);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {contractor ? (
          <Button variant="outline" size="icon" aria-label={`Edit ${contractor.name}`}>
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button>
            <Plus className="mr-1 h-4 w-4" />
            Add contractor
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{contractor ? "Edit contractor" : "Add contractor"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div>
            <h3 className="mb-3 text-sm font-medium">Contact information</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {BASIC_FIELDS.map(([key, label]) => (
                <div key={key} className={key === "name" ? "sm:col-span-2" : ""}>
                  <Label htmlFor={`contractor-${key}`}>{label}{key === "email" ? " (optional)" : " *"}</Label>
                  <Input
                    id={`contractor-${key}`}
                    name={key}
                    type={key === "email" ? "email" : key === "phone" ? "tel" : "text"}
                    required={key !== "email"}
                    defaultValue={contractor?.[key] ?? ""}
                    placeholder={key === "name" ? "Contractor or business name" : undefined}
                  />
                </div>
              ))}
            </div>
          </div>
          <details open className="rounded-md border border-border px-3 py-2.5">
            <summary className="cursor-pointer text-sm font-medium">
              Business and payment details
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {REQUIRED_BUSINESS_FIELDS.map(([key, label]) => (
                <div key={key}>
                  <Label htmlFor={`contractor-${key}`}>{label}{["gstin", "bank_name"].includes(key) ? " (optional)" : " *"}</Label>
                  {key === "pan" ? (
                    <Input
                      id="contractor-pan"
                      name="pan"
                      required
                      value={panValue}
                      onChange={(event) => {
                        const nextPan = event.target.value;
                        if (nextPan !== panValue) setPanVerified("");
                        setPanValue(nextPan);
                      }}
                    />
                  ) : (
                    <Input id={`contractor-${key}`} name={key} required={!(["gstin", "bank_name"].includes(key))} defaultValue={contractor?.[key] ?? ""} />
                  )}
                  {key === "pan" && (
                    <div className="mt-3">
                      <Label htmlFor="contractor-pan-verified">PAN checked? *</Label>
                      <select
                        id="contractor-pan-verified"
                        name="pan_verified"
                        required
                        value={panVerified}
                        onChange={(event) => setPanVerified(event.target.value)}
                        className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      >
                        <option value="">Select Yes or No</option>
                        <option value="true">Yes</option>
                        <option value="false">No</option>
                      </select>
                    </div>
                  )}
                </div>
              ))}
              <div className="sm:col-span-2">
                <Label htmlFor="contractor-address">Address *</Label>
                <Input
                  id="contractor-address"
                  name="address"
                  required
                  defaultValue={contractor?.address ?? ""}
                />
              </div>
            </div>
          </details>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : contractor ? "Save changes" : "Add contractor"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteContractorButton({ id, name }: { id: string; name: string }) {
  const qc = useQueryClient();

  async function removeContractor() {
    const { error } = await supabase.rpc("force_delete_contractor", { _contractor_id: id });
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success("Contractor and related records deleted");
    await qc.invalidateQueries();
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Force delete ${name}`}>
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Force delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes the contractor, all of their works, stages, checklists, and
            payment history. This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              void removeContractor();
            }}
          >
            Force delete contractor
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
