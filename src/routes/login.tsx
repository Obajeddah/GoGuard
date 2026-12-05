import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { getMarketerProfile } from "@/lib/marketer.functions";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pageSeo } from "@/lib/seo";

export const Route = createFileRoute("/login")({
  head: () =>
    pageSeo({
      title: "Partner sign in · GoGuard",
      description: "Sign in to the GoGuard Growth Partner portal.",
      path: "/login",
      noindex: true,
    }),
  component: GrowthLogin,
});

function GrowthLogin() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const getProfile = useServerFn(getMarketerProfile);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) {
      setBusy(false);
      setError(
        /confirm/i.test(signInError.message)
          ? "Please confirm your email first. Check your inbox for the verification link."
          : "That email and password don't match. Please try again.",
      );
      return;
    }
    // Verify this is a marketer account
    try {
      const profile = (await getProfile()) as { status?: string } | null;
      if (!profile) {
        await supabase.auth.signOut();
        setBusy(false);
        setError("No Growth Partner profile found for this account.");
        return;
      }
      if (profile.status === "pending") {
        setBusy(false);
        setError("Your account is pending admin approval. You'll be notified when approved.");
        await supabase.auth.signOut();
        return;
      }
      if (profile.status === "suspended" || profile.status === "terminated") {
        setBusy(false);
        setError("Your account has been suspended. Please contact support.");
        await supabase.auth.signOut();
        return;
      }
    } catch {
      // Profile lookup failed; allow navigation anyway
    }
    setBusy(false);
    navigate({ to: "/growth/dashboard" });
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div className="grid-lines pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" aria-hidden />
      <div className="relative mx-auto max-w-md px-6 py-12">
        <h1 className="text-3xl font-bold">Partner sign in</h1>
        <p className="mt-2 text-muted-foreground">Sign in to your Growth Partner account.</p>
        <form className="mt-8 space-y-4" onSubmit={onSubmit}>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy && <span className="animate-spin mr-2">⏳</span>} Sign in
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Don't have an account?{" "}
            <Link to="/growth/register" className="font-medium text-primary underline-offset-4 hover:underline">
              Register
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}