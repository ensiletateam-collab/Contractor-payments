import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — Contractor payments" },
      { name: "description", content: "Sign in to manage contractor stage payments." },
      { property: "og:title", content: "Sign in — Contractor payments" },
      { property: "og:description", content: "Sign in to manage contractor stage payments." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotPassword, setForgotPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard", replace: true });
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) navigate({ to: "/dashboard", replace: true });
    });
    return () => data.subscription.unsubscribe();
  }, [navigate]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      if (forgotPassword) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        toast.success("Password reset link sent. Check your email.");
        setForgotPassword(false);
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground md:flex">
        <Logo onDark className="h-14 self-start" />
        <p className="font-display text-3xl font-semibold leading-snug text-sidebar-accent-foreground">
          Every stage checked.<br />Every payment earned.
        </p>
        <div className="text-sm opacity-70">Stage-wise payment control for interior projects</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-card p-6 shadow-sm sm:p-8">
          <div className="mb-6">
            <Logo className="mb-6 md:hidden" />
            <h1 className="text-2xl font-semibold">{forgotPassword ? "Reset password" : "Sign in"}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{forgotPassword ? "Enter your email and we will send you a reset link." : "Use the email and password from your administrator."}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </div>
          {!forgotPassword && (
            <div className="space-y-1.5">
              <Label htmlFor="pw">Password</Label>
              <Input id="pw" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            </div>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {forgotPassword ? (busy ? "Sending…" : "Send reset link") : busy ? "Signing in…" : "Sign in"}
          </Button>
          <div className="pt-2 text-center text-sm text-muted-foreground">
            {!forgotPassword ? (
              <>
                <button type="button" className="text-primary underline-offset-4 hover:underline" onClick={() => setForgotPassword(true)}>
                  Forgot password?
                </button>
                <p className="mt-3">Need access? Ask your administrator to create an account for you.</p>
              </>
            ) : (
              <button type="button" className="text-primary underline-offset-4 hover:underline" onClick={() => setForgotPassword(false)}>
                Return to sign in
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
