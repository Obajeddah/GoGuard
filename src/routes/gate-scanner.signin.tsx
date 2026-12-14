import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { LogIn, ScanLine } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { meQueryOptions } from "@/hooks/use-me";
import { isBackendConfigured } from "@/lib/backend-config";
import { saveRememberChoice } from "@/lib/remember-me";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/auth-frame";
import { GoGuardLoader } from "@/components/goguard-loader";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/gate-scanner/signin")({
  head: () => ({
    meta: [
      { title: "Scanner sign in · GoGuard" },
      {
        name: "description",
        content: "Sign in to the GoGuard gate scanner with the gate staff login your school created.",
      },
      { name: "theme-color", content: "#14251f" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "GoGuard Gate" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: GuardSignInPage,
});

/**
 * The gate phone's own sign-in screen. It lives under /gate-scanner so the
 * saved scanner stays inside its own scope when the session ends: the guard
 * never lands on the public site, only on this sign-in.
 */
function GuardSignInPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/guard-sw.js", { scope: "/gate-scanner", updateViaCache: "none" })
      .then((reg) => reg.update())
      .catch(() => {
        // Signing in still works; only the saved copy is skipped.
      });
  }, []);

  // A gate phone that already has its session goes straight to the scanner.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!isBackendConfigured()) return;
        const { data } = await supabase.auth.getSession();
        if (!data.session || cancelled) return;
        const me = await queryClient
          .fetchQuery({ ...meQueryOptions, staleTime: 0 })
          .catch(() => null);
        if (cancelled) return;
        if (me && (me.isGuard || me.isAdmin)) navigate({ to: "/gate-scanner", replace: true });
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [navigate, queryClient]);

  async function onSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError) {
        setError(
          /confirm/i.test(authError.message)
            ? "This gate login is not confirmed. Ask the school office to set it up again."
            : "That email and password don't match. Please try again.",
        );
        return;
      }
      const me = await queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
      // This app is only for gate staff and school administrators running the
      // gate. Any other account is signed straight back out instead of being
      // sent to the school site.
      if (!me || (!me.isGuard && !me.isAdmin)) {
        await supabase.auth.signOut({ scope: "local" });
        queryClient.clear();
        setError(
          "This app only opens for gate staff. Use the gate login your school created.",
        );
        return;
      }
      saveRememberChoice(true);
      navigate({ to: "/gate-scanner", replace: true });
    } catch {
      setError("Couldn't sign in just now. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <div className="dark flex min-h-screen items-center justify-center bg-background text-foreground">
        <GoGuardLoader className="size-7 text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="dark min-h-screen bg-background text-foreground">
      <div className="bg-aurora pointer-events-none fixed inset-0 opacity-40" aria-hidden />
      <div className="relative mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-10">
        <div className="mb-8 flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <ScanLine />
          </span>
          <div>
            <p className="font-display text-xl font-bold tracking-tight">GoGuard Gate</p>
            <p className="text-sm text-muted-foreground">The gate scanner app</p>
          </div>
        </div>

        <form onSubmit={onSignIn} className="glass rounded-[2rem] p-6">
          <h1 className="text-2xl font-bold">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Use the gate staff login your school created for this gate.
          </p>
          <div className="mt-5 space-y-4">
            <Field label="Gate email">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                spellCheck={false}
                required
              />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>
          </div>
          {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
          <Button type="submit" className="mt-5 w-full" disabled={busy}>
            {busy ? <GoGuardLoader className="size-4" /> : <LogIn />}
            {busy ? "Signing in" : "Sign in"}
          </Button>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Forgot the password? Ask your school office to set a new one for this gate.
          </p>
        </form>
      </div>
    </div>
  );
}
