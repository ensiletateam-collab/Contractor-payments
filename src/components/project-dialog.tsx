import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { errMsg } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Plus } from "lucide-react";

export function ProjectDialog({ project }: { project?: { id: string; name: string; client_name: string | null; location: string | null; status: string; start_date: string | null; end_date: string | null; notes: string | null } }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const row = {
      name: String(f.get("name")),
      client_name: String(f.get("client_name") || "") || null,
      location: String(f.get("location") || "") || null,
      status: String(f.get("status") || "active"),
      start_date: String(f.get("start_date") || "") || null,
      end_date: String(f.get("end_date") || "") || null,
      notes: String(f.get("notes") || "") || null,
    };
    const { error } = project
      ? await supabase.from("projects").update(row).eq("id", project.id)
      : await supabase.from("projects").insert(row);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(project ? "Project updated" : "Project created");
    qc.invalidateQueries();
    setOpen(false);
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {project ? <Button variant="outline">Edit project</Button> : <Button><Plus className="mr-1 h-4 w-4" />New project</Button>}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{project ? "Edit project" : "New project"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div><Label>Name</Label><Input name="name" required defaultValue={project?.name} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Client</Label><Input name="client_name" defaultValue={project?.client_name ?? ""} /></div>
            <div><Label>Location</Label><Input name="location" defaultValue={project?.location ?? ""} /></div>
            <div><Label>Start</Label><Input type="date" name="start_date" defaultValue={project?.start_date ?? ""} /></div>
            <div><Label>End</Label><Input type="date" name="end_date" defaultValue={project?.end_date ?? ""} /></div>
          </div>
          <div>
            <Label>Status</Label>
            <select name="status" defaultValue={project?.status ?? "active"} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="active">Active</option><option value="on_hold">On hold</option><option value="completed">Completed</option>
            </select>
          </div>
          <div><Label>Notes</Label><Textarea name="notes" defaultValue={project?.notes ?? ""} /></div>
          <Button type="submit">Save</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
