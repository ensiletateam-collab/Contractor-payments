import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/page-header";
import { useCategories, useWorksFull } from "@/lib/queries";
import { useMe } from "@/hooks/use-me";
import { errMsg } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { toast } from "sonner";
import { Layers3, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/setup")({
  head: () => ({ meta: [{ title: "Work categories — Contractor payments" }] }),
  component: Setup,
});

function Setup() {
  const { data: categories = [], isLoading } = useCategories();
  const { data: works = [] } = useWorksFull();
  const me = useMe();
  const [search, setSearch] = useState("");
  const categoryCounts = new Map<string, number>();
  for (const work of works) {
    if (work.category_id)
      categoryCounts.set(work.category_id, (categoryCounts.get(work.category_id) ?? 0) + 1);
  }
  const filtered = categories.filter((category) =>
    category.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div>
      <PageHeader
        title="Work categories"
        subtitle="Organize project work with clear, consistent categories."
        actions={me.canManage && <CategoryDialog />}
      />
      <section className="mb-5 grid grid-cols-2 border-y border-border py-3">
        <div className="border-r border-border px-3 py-1">
          <p className="text-xs text-muted-foreground">Total categories</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{categories.length}</p>
        </div>
        <div className="px-3 py-1">
          <p className="text-xs text-muted-foreground">Works across projects</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{works.length}</p>
        </div>
      </section>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold">Category library</h2>
          <p className="text-sm text-muted-foreground">
            {me.canManage
              ? "Edit names or remove categories that are not in use."
              : "Browse the categories used to organize project work."}
          </p>
        </div>
        <div className="flex w-full gap-2 sm:max-w-sm">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search categories"
              className="h-10 bg-card pl-9"
              aria-label="Search categories"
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
        <p className="py-8 text-center text-sm text-muted-foreground">Loading categories…</p>
      ) : filtered.length === 0 ? (
        <div className="border-y border-border px-6 py-12 text-center">
          <Layers3 className="mx-auto h-8 w-8 text-muted-foreground" />
          <h3 className="mt-3 font-medium">
            {search ? "No matching categories" : "No categories yet"}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {search
              ? "Try a different search."
              : "Add a category to organize work in your projects."}
          </p>
          {!search && me.canManage && (
            <div className="mt-4">
              <CategoryDialog />
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto border-y border-border bg-card">
          <Table className="min-w-[600px]">
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="pl-4">Category</TableHead>
                <TableHead className="text-right">Work items</TableHead>
                <TableHead className="pr-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((category) => {
                const count = categoryCounts.get(category.id) ?? 0;
                return (
                  <TableRow key={category.id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-2">
                        <Layers3 className="h-4 w-4 text-muted-foreground" />
                        <span className="font-medium">{category.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{count}</TableCell>
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-1">
                        {me.canManage && (
                          <>
                            <CategoryDialog category={category} />
                            <DeleteCategoryButton id={category.id} name={category.name} />
                          </>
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
    </div>
  );
}

function CategoryDialog({ category }: { category?: { id: string; name: string } }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(category?.name ?? "");
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    setSaving(true);
    const result = category
      ? await supabase.from("work_categories").update({ name: cleanName }).eq("id", category.id)
      : await supabase.from("work_categories").insert({ name: cleanName });
    if (result.error) {
      toast.error(errMsg(result.error));
      setSaving(false);
      return;
    }
    toast.success(category ? "Category updated" : "Category added");
    await qc.invalidateQueries({ queryKey: ["categories"] });
    await qc.invalidateQueries({ queryKey: ["works-full"] });
    if (!category) setName("");
    setSaving(false);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {category ? (
          <Button variant="outline" size="icon" aria-label={`Edit ${category.name}`}>
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button>
            <Plus className="mr-1 h-4 w-4" />
            Add category
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{category ? "Edit category" : "Add work category"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={category ? `edit-category-${category.id}` : "new-category"}>
              Category name
            </Label>
            <Input
              id={category ? `edit-category-${category.id}` : "new-category"}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Glass & glazing"
              autoFocus
              required
            />
          </div>
          <Button type="submit" disabled={saving || !name.trim()}>
            {saving ? "Saving…" : category ? "Save changes" : "Add category"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteCategoryButton({ id, name }: { id: string; name: string }) {
  const qc = useQueryClient();

  async function remove() {
    const { data: usage, error: usageError } = await supabase
      .from("works_financial_view")
      .select("id")
      .eq("category_id", id)
      .limit(1);
    if (usageError) {
      toast.error(errMsg(usageError));
      return;
    }
    if (usage?.length) {
      toast.error("This category is assigned to work. Reassign that work before deleting it.");
      return;
    }
    const { error } = await supabase.from("work_categories").delete().eq("id", id);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success("Category deleted");
    await qc.invalidateQueries({ queryKey: ["categories"] });
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Delete ${name}`}>
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Categories assigned to existing work cannot be deleted. Reassign the work first to keep
            its records organized.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              void remove();
            }}
          >
            Delete category
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
