import { createFileRoute, Link, Outlet, redirect, useNavigate, useLocation } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/use-me";
import { ROLE_LABELS } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  HardHat,
  LayoutDashboard,
  LogOut,
  Receipt,
  Settings2,
  Users,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  component: Shell,
});

const nav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/approvals", label: "Approvals & Pay", icon: ClipboardCheck },
  { to: "/projects", label: "Projects", icon: Building2 },
  { to: "/contractors", label: "Contractors", icon: HardHat },
  { to: "/payments", label: "Payment history", icon: Receipt },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/setup", label: "Work categories", icon: Settings2 },
] as const;

function Shell() {
  const me = useMe();
  const location = useLocation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isPaymentRequestAdmin = me.roles.includes("admin") && !me.roles.includes("super_admin");
  const adminAllowed = location.pathname === "/projects" || location.pathname.startsWith("/projects/");
  useEffect(() => { if (isPaymentRequestAdmin && !adminAllowed) navigate({ to: "/projects", replace: true }); }, [isPaymentRequestAdmin, adminAllowed, navigate]);

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  if (me.isLoading) return <div className="p-10 text-muted-foreground">Loading…</div>;

  if (me.data && me.roles.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-md border border-border bg-card p-8 text-center">
          <h1 className="text-xl font-semibold">Waiting for access</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You're signed in as {me.data.user.email}. Ask an Admin to assign you a role.
          </p>
          <Button variant="outline" className="mt-6" onClick={signOut}>Sign out</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex">
        <div className="px-5 py-5 font-display text-lg font-semibold text-sidebar-primary">Contractor payments</div>
        <nav className="flex-1 space-y-0.5 px-2">
          {[...(isPaymentRequestAdmin ? nav.filter((n) => n.to === "/projects") : nav), ...(me.isAdmin ? [{ to: "/users", label: "Users & roles", icon: Users } as const] : [])].map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className="flex items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-sidebar-accent"
              activeProps={{ className: "bg-sidebar-accent text-sidebar-primary" }}
            >
              <n.icon className="h-4 w-4" /> {n.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-sidebar-border p-4 text-xs">
          <div className="truncate font-medium text-sidebar-accent-foreground">{me.data?.profile?.full_name ?? me.data?.user.email}</div>
          <div className="opacity-70">{me.roles.map((r) => ROLE_LABELS[r]).join(", ")}</div>
          <button onClick={signOut} className="mt-3 flex items-center gap-2 opacity-80 hover:opacity-100">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex gap-1 overflow-x-auto border-b border-border bg-sidebar p-2 md:hidden">
          {[...(isPaymentRequestAdmin ? nav.filter((n) => n.to === "/projects") : nav), ...(me.isAdmin ? [{ to: "/users", label: "Users & roles", icon: Users } as const] : [])].map((n) => (
            <Link key={n.to} to={n.to} className="whitespace-nowrap rounded px-3 py-1.5 text-xs text-sidebar-foreground" activeProps={{ className: "bg-sidebar-accent text-sidebar-primary" }}>
              {n.label}
            </Link>
          ))}
          <button onClick={signOut} className="px-3 text-xs text-sidebar-foreground">Sign out</button>
        </div>
        <main className="mx-auto w-full max-w-7xl flex-1 p-6 md:p-8">
          {!isPaymentRequestAdmin || adminAllowed ? <Outlet /> : null}
        </main>
      </div>
    </div>
  );
}
