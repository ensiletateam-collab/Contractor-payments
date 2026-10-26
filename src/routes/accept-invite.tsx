import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export const Route = createFileRoute("/accept-invite")({
  head: () => ({ meta: [{ title: "Set up your account — Contractor payments" }] }),
  component: AcceptInvite,
});

function AcceptInvite() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setHasSession(!!data.session);
      setChecking(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setHasSession(!!session);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  async function setAccountPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      toast.error(error.message);
      setSaving(false);
      return;
    }
    toast.success("Your account is ready.");
    navigate({ to: "/dashboard", replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-6">
          <div className="font-display text-sm font-semibold text-primary">Contractor payments</div>
          <h1 className="mt-3 text-2xl font-semibold">Set up your account</h1>
          <p className="mt-1 text-sm text-muted-foreground">Choose a password to finish accepting your invitation.</p>
        </div>

        {checking ? <p className="text-sm text-muted-foreground">Checking your invitation…</p> : !hasSession ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">This invitation link is invalid or has expired. Ask your Admin to send a new invitation.</p>
            <Button asChild variant="outline" className="w-full"><Link to="/auth">Return to sign in</Link></Button>
          </div>
        ) : (
          <form onSubmit={setAccountPassword} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="new-password">New password</Label>
              <Input id="new-password" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="confirm-password">Confirm password</Label>
              <Input id="confirm-password" type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
            </div>
            <Button type="submit" disabled={saving}>{saving ? "Saving password…" : "Finish account setup"}</Button>
          </form>
        )}
      </div>
    </div>
  );
}
