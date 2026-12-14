import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/use-me";
import { BoqImportWorkspace } from "@/components/boq-import-workspace";

export const Route = createFileRoute("/_authenticated/boq-import/$projectId")({
  head: () => ({ meta: [{ title: "Import BOQ — Contractor payments" }] }),
  component: BoqImportRoute,
});

function BoqImportRoute() {
  const { projectId } = Route.useParams();
  const me = useMe();
  const {
    data: project,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["project", projectId],
    queryFn: async () => {
      const { data, error: projectError } = await supabase
        .from("projects_access_view")
        .select("id,name")
        .eq("id", projectId)
        .single();
      if (projectError) throw projectError;
      return data;
    },
    enabled: me.canManageProjects,
  });

  if (me.isLoading) return <div className="p-8 text-sm text-muted-foreground">Loading access…</div>;
  if (!me.canManageProjects)
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-sm text-muted-foreground">
        Only Admins and Project Managers can import a BOQ.
      </div>
    );
  if (isLoading) return <div className="p-8 text-sm text-muted-foreground">Loading project…</div>;
  if (error || !project)
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-sm text-destructive">
        This project could not be loaded. Return to Projects and try again.
      </div>
    );

  return <BoqImportWorkspace projectId={project.id} projectName={project.name} />;
}
