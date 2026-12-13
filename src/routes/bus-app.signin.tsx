import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Bus, LogIn } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { meQueryOptions } from "@/hooks/use-me";
import { isBackendConfigured } from "@/lib/backend-config";
import { saveRememberChoice } from "@/lib/remember-me";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/auth-frame";
import { GoGuardLoader } from "@/components/goguard-loader";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/bus-app/signin")({
  head: () => ({
    meta: [
      { title: "Bus sign in · GoGuard" },
      {
        name: "description",
        content: "Sign in to the GoGuard bus app with the bus login your school created.",
      },
      { name: "theme-color", content: "#14251f" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "GoGuard Bus" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: BusSignInPage,
});

/**
 * The bus phone's own sign-in screen. It lives on /bus-app so the saved app
 * stays inside its own scope when the session ends: the driver never lands on
 * the public site, only on this sign-in.
 */
function BusSignInPage() {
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
      .register("/bus-sw.js", { scope: "/bus-app", updateViaCache: "none" })
      .then((reg) => reg.update())
      .catch(() => {
        // Signing in still works; only the saved copy is skipped.
      });
  }, []);

  // A bus phone that already has its session goes straight to the console.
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
        if (me?.isBus && !me.isAdmin) navigate({ to: "/bus-app", replace: true });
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
            ? "This bus login is not confirmed. Ask the school office to set it up again."
            : "That email and password don't match. Please try again.",
        );
        return;
      }
      const me = await queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
      // This app is only for a bus login. Any other account is signed straight
      // back out instead of being sent to the school site.
      if (!me?.isBus || me.isAdmin) {
        await supabase.auth.signOut({ scope: "local" });
        queryClient.clear();
        setError("This app only opens for a bus login. Use the bus account your school created.");
        return;
      }
      saveRememberChoice(true);
      navigate({ to: "/bus-app", replace: true });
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
            <Bus />
          </span>
          <div>
            <p className="font-display text-xl font-bold tracking-tight">GoGuard Bus</p>
            <p className="text-sm text-muted-foreground">The bus phone app</p>
          </div>
        </div>

        <form onSubmit={onSignIn} className="glass rounded-[2rem] p-6">
          <h1 className="text-2xl font-bold">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Use the bus login your school created for this bus.
          </p>
          <div className="mt-5 space-y-4">
            <Field label="Bus email">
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
            Forgot the password? Ask your school office to set a new one for this bus.
          </p>
        </form>
      </div>
    </div>
  );
}
