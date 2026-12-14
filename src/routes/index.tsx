import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { CheckSquare, Lock, ShieldCheck, Wallet } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Contractor payments — Stage-wise payment tracking" },
      { name: "description", content: "Lock contractor payments until every stage checklist is completed and verified." },
      { property: "og:title", content: "Contractor payments — Stage-wise payment tracking" },
      { property: "og:description", content: "Lock contractor payments until every stage checklist is completed and verified." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) navigate({ to: "/dashboard", replace: true });
    });

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || !session) return;
      navigate({ to: event === "PASSWORD_RECOVERY" ? "/reset-password" : "/dashboard", replace: true });
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [navigate]);

  const steps = [
    { icon: CheckSquare, t: "Checklist", d: "Each stage has its own conditions" },
    { icon: ShieldCheck, t: "Verify", d: "Supervisor confirms on site" },
    { icon: Lock, t: "Unlock", d: "Payment opens only when all are verified" },
    { icon: Wallet, t: "Pay", d: "Approved, paid and on record" },
  ];
  return (
    <div className="min-h-screen bg-sidebar text-sidebar-foreground">
      <div className="mx-auto flex max-w-5xl flex-col px-6 py-10">
        <div className="font-display text-lg font-semibold text-sidebar-primary">Contractor payments</div>
        <div className="py-20">
          <h1 className="max-w-3xl text-4xl font-semibold leading-tight text-sidebar-accent-foreground md:text-6xl">
            No stage verified,<br />no rupee released.
          </h1>
          <p className="mt-6 max-w-xl text-lg opacity-80">
            Contractor payment control for interior projects — from estimate to stage checklist to approval and payment, with a full audit trail.
          </p>
          <Button asChild size="lg" className="mt-8 bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90">
            <Link to="/auth">Sign in</Link>
          </Button>
        </div>
        <div className="grid gap-px overflow-hidden rounded-md border border-sidebar-border bg-sidebar-border md:grid-cols-4">
          {steps.map((s, i) => (
            <div key={s.t} className="bg-sidebar p-5">
              <div className="num text-xs text-sidebar-primary">0{i + 1}</div>
              <s.icon className="mt-3 h-5 w-5 text-sidebar-primary" />
              <div className="mt-2 font-display font-semibold text-sidebar-accent-foreground">{s.t}</div>
              <div className="text-sm opacity-70">{s.d}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
