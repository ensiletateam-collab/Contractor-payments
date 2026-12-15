import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/use-me";
import { ROLE_LABELS, toAssignableRoles } from "@/lib/format";
import { InitialsAvatar } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  HardHat,
  History,
  LayoutDashboard,
  LogOut,
  Receipt,
  Settings2,
  Users,
  Wallet,
  type LucideIcon,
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

type NavItem = { to: string; label: string; icon: LucideIcon; financial?: boolean; admin?: boolean };
const NAV: { heading: string; items: NavItem[] }[] = [
  {
    heading: "Workspace",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/projects", label: "Projects", icon: Building2 },
      { to: "/contractors", label: "Contractors", icon: HardHat, financial: true },
    ],
  },
  {
    heading: "Payments",
    items: [
      { to: "/accounts", label: "Work payments", icon: Wallet, financial: true },
      { to: "/approvals", label: "Approvals", icon: ClipboardCheck, financial: true },
      { to: "/payments", label: "Payment history", icon: Receipt, financial: true },
      { to: "/reports", label: "Reports", icon: BarChart3, financial: true },
    ],
  },
  {
    heading: "Administration",
    items: [
      { to: "/setup", label: "Work categories", icon: Settings2, financial: true },
      { to: "/activity", label: "Activity", icon: History, admin: true },
      { to: "/users", label: "Users & roles", icon: Users, admin: true },
    ],
  },
];

function Shell() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();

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

  const groups = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => (!item.financial || me.canSeeFinancial) && (!item.admin || me.isAdmin)),
  })).filter((group) => group.items.length > 0);
  const displayName = me.data?.profile?.full_name || me.data?.user.email || "User";
  const roleLabel = toAssignableRoles(me.roles).map((role) => ROLE_LABELS[role]).join(", ");

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex items-center gap-3 px-5 py-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <HardHat className="h-4 w-4" />
          </span>
          <span className="whitespace-nowrap text-[15px] font-semibold text-sidebar-accent-foreground">Contractor payments</span>
        </div>
        <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
          {groups.map((group) => (
            <div key={group.heading}>
              <p className="mb-1 px-3 text-xs text-sidebar-foreground/60">{group.heading}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    activeProps={{ className: "bg-sidebar-accent font-medium text-sidebar-primary" }}
                  >
                    <item.icon className="h-4 w-4" /> {item.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="flex items-center gap-3 border-t border-sidebar-border p-4">
          <InitialsAvatar name={displayName} className="bg-sidebar-accent text-sidebar-primary" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-sidebar-accent-foreground">{displayName}</div>
            <div className="truncate text-xs opacity-70" title={roleLabel}>{roleLabel}</div>
          </div>
          <button onClick={signOut} aria-label="Sign out" title="Sign out" className="rounded-md p-2 opacity-80 hover:bg-sidebar-accent hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-sidebar text-sidebar-foreground md:hidden">
          <div className="flex items-center justify-between gap-3 px-4 pt-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-sidebar-accent-foreground">Contractor payments</div>
              <div className="truncate text-xs opacity-70">{displayName} · {roleLabel}</div>
            </div>
            <button onClick={signOut} className="flex shrink-0 items-center gap-1.5 rounded-md p-2 text-xs"><LogOut className="h-4 w-4" /> Sign out</button>
          </div>
          <nav aria-label="Main" className="flex gap-1 overflow-x-auto p-2">
            {groups.flatMap((group) => group.items).map((item) => (
              <Link key={item.to} to={item.to} className="flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm" activeProps={{ className: "bg-sidebar-accent text-sidebar-primary" }}>
                <item.icon className="h-4 w-4" /> {item.label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
