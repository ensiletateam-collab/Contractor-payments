import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/hooks/use-me";
import { supabase } from "@/integrations/supabase/client";
import { errMsg, fmtDateTime } from "@/lib/format";

export type StageRemark = {
  id: string;
  stage_id: string;
  note: string | null;
  actor: string | null;
  created_at: string;
};

export function StageRemarks({
  stageId,
  remarks,
  names,
  onChange,
}: {
  stageId: string;
  remarks: StageRemark[];
  names: Map<string, string> | undefined;
  onChange: () => void;
}) {
  const me = useMe();
  const [note, setNote] = useState("");
  const onError = (error: Error) => toast.error(errMsg(error));
  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("add_stage_remark", { _stage_id: stageId, _note: note });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Remark added");
      setNote("");
      onChange();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("delete_stage_remark", { _event_id: id });
      if (error) throw error;
    },
    onSuccess: onChange,
    onError,
  });

  if (!remarks.length && !me.canCompleteWork) return null;
  const inputId = `remark-${stageId}`;
  return (
    <div className="space-y-3 border-t border-border p-4">
      <Label htmlFor={inputId} className="block">
        Remarks
      </Label>
      {remarks.length > 0 && (
        <ul className="space-y-3">
          {remarks.map((remark) => (
            <li key={remark.id} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="whitespace-pre-wrap break-words">{remark.note}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {names?.get(remark.actor ?? "") ?? "Site team"} · {fmtDateTime(remark.created_at)}
                </p>
              </div>
              {(me.isSuperAdmin || remark.actor === me.data?.user.id) && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label="Delete remark"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (confirm("Delete this remark?")) remove.mutate(remark.id);
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {me.canCompleteWork && (
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            if (note.trim() && !add.isPending) add.mutate();
          }}
        >
          <Textarea
            id={inputId}
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="For example, framework finished, waiting for boards"
          />
          <Button type="submit" variant="outline" disabled={!note.trim() || add.isPending}>
            {add.isPending ? "Adding…" : "Add remark"}
          </Button>
        </form>
      )}
    </div>
  );
}
