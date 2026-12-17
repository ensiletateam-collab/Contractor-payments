import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useCategories } from "@/lib/queries";

const CUSTOM = "custom";

/** Optional category: choose one, type a new one, or leave it empty. Read it with categoryFromForm. */
export function CategoryField({ defaultId }: { defaultId: string | null }) {
  const { data: categories = [] } = useCategories();
  const [chosen, setChosen] = useState<string | null>(null);
  const value = chosen ?? defaultId ?? "";
  return (
    <div className="grid min-w-0 content-start gap-2">
      <Label htmlFor="work-category">Category (optional)</Label>
      <select
        id="work-category"
        name="category"
        value={value}
        onChange={(event) => setChosen(event.target.value)}
        className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
      >
        <option value="">No category</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
        <option value={CUSTOM}>+ Type a new category</option>
      </select>
      {value === CUSTOM && (
        <Input
          name="new_category"
          aria-label="New category name"
          placeholder="New category name"
          maxLength={80}
          autoFocus
          required
        />
      )}
    </div>
  );
}

/** The chosen category id, adding the category first when a new name was typed. */
export async function categoryFromForm(form: FormData): Promise<string | null> {
  const chosen = String(form.get("category") ?? "");
  if (chosen !== CUSTOM) return chosen || null;
  const name = String(form.get("new_category") ?? "").trim();
  if (!name) return null;
  const existing = await supabase.from("work_categories").select("id,name");
  if (existing.error) throw existing.error;
  const match = existing.data.find((category) => category.name.trim().toLowerCase() === name.toLowerCase());
  if (match) return match.id;
  const added = await supabase.from("work_categories").insert({ name }).select("id").single();
  if (added.error) throw added.error;
  return added.data.id;
}
