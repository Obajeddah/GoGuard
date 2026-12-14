import { GoGuardLoader } from "@/components/goguard-loader";
import { useEffect, useState } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import type { EmailOtpType } from "@supabase/supabase-js";
import { z } from "zod";

import { supabase } from "@/integrations/supabase/client";
import { accessOf, meQueryOptions } from "@/hooks/use-me";
import { homeFor } from "@/lib/access";
import { createMarketerProfile } from "@/lib/marketer.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { AuthFrame, Field } from "@/components/auth-frame";
import { saveRememberChoice } from "@/lib/remember-me";
import { emailHasAccount } from "@/lib/password-reset.functions";
import { friendlyError } from "@/lib/form-errors";
import { pageSeo } from "@/lib/seo";

export const Route = createFileRoute("/auth")({
  // A school that started from the pricing calculator comes back to it after
  // signing in or verifying its email, so the payment lands on its own account.
  validateSearch: z.object({
    redirect: z.string().optional().catch(undefined),
    app: z.enum(["guard", "bus"]).optional().catch(undefined),
  }),
  beforeLoad: ({ search }) => {
    // Old bus and scanner links, and saved sign-in screens, move to the phone
    // app's own sign-in, which sits inside that app's saved scope.
    if (search.app === "bus") throw redirect({ to: "/bus-app/signin", search: {}, replace: true });
    if (search.app === "guard")
      throw redirect({ to: "/gate-scanner/signin", search: {}, replace: true });
  },
  head: () =>
    pageSeo({
      title: "Sign in · GoGuard",
      description: "Sign in to GoGuard as a school administrator or member of gate staff.",
      path: "/auth",
      noindex: true,
    }),
  component: AuthPage,
});

/**
 * The verification emails link to /auth?token_hash=…&type=… so the link a
 * parent or school sees stays on goguard.ng instead of pointing at the
 * Supabase project URL. The token is swapped for a session here.
 */
function isGrowthSubdomain(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "growth.goguard.ng";
}

function readConfirmLink(): { tokenHash: string; type: string } | null {
  if (typeof window === "undefined") return null;
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const tokenHash = search.get("token_hash") ?? hash.get("token_hash");
  if (!tokenHash) return null;
  return { tokenHash, type: search.get("type") || hash.get("type") || "email" };
}

function AuthPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { redirect, app } = Route.useSearch();
  // Guard and bus crew sign in through their own apps: no school registration
  // link, and password resets go through the school admin.
  const staffMode = app === "guard" || app === "bus";
  const safeRedirect =
    redirect && redirect.startsWith("/") && !redirect.startsWith("//") ? redirect : null;
  // A signup from the pricing prompt stores where to return to, because the
  // verification email is often opened in another tab.
  const storedRedirect = () => {
    if (typeof window === "undefined") return null;
    const stored = window.localStorage.getItem("goguard:after-auth");
    if (stored) window.localStorage.removeItem("goguard:after-auth");
    return stored && stored.startsWith("/") && !stored.startsWith("//") ? stored : null;
  };
  const checkAccount = useServerFn(emailHasAccount);
  const createProfile = useServerFn(createMarketerProfile);
  const [confirmLink] = useState(readConfirmLink);
  const [confirming, setConfirming] = useState(() => readConfirmLink() !== null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const growthMode = isGrowthSubdomain();

  useEffect(() => {
    // On the growth subdomain, if the user already has a session (e.g. Supabase
    // verified server-side and redirected with tokens), skip the OTP flow.
    if (growthMode && !confirmLink) {
      (async () => {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          const me = await queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
          navigate({ to: "/growth/dashboard" });
        }
      })();
      return;
    }
    if (!confirmLink) return;
    let cancelled = false;
    // Supabase may redirect with an access_token in the hash (server-side
    // verification already done) instead of a token_hash. Handle both.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");

    (async () => {
      let error: { message: string } | null = null;
      if (accessToken && refreshToken) {
        const res = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        error = res.error;
      } else if (confirmLink) {
        const attempt = (type: string) =>
          supabase.auth.verifyOtp({ token_hash: confirmLink.tokenHash, type: type as EmailOtpType });
        ({ error } = await attempt(confirmLink.type));
        if (error && confirmLink.type !== "email") ({ error } = await attempt("email"));
      }
      if (cancelled) return;
      // Drop the token from the address bar whether it worked or not.
      window.history.replaceState({}, "", window.location.pathname);
      if (error) {
        setConfirming(false);
        setConfirmError(
          /expired|invalid/i.test(error.message)
            ? "That verification link has expired or was already used. Sign in below, or use \"Forgot password?\" to get a new one."
            : friendlyError(error),
        );
        return;
      }
      // Verifying from the email link is a real sign-in: keep the school signed
      // in on this device for the same 30 days as a password sign-in.
      saveRememberChoice(true);
      // If this is a marketer signup, create their profile from auth metadata.
      const { data: userData } = await supabase.auth.getUser();
      const isMarketer = userData?.user?.user_metadata?.["signup_kind"] === "marketer";
      if (isMarketer) {
        try {
          await createProfile();
        } catch (e) {
          console.error("[auth] marketer profile creation failed", e);
        }
      }
      const me = await queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
      if (cancelled) return;
      setConfirming(false);
      const target = safeRedirect ?? storedRedirect();
      if (growthMode && isMarketer) navigate({ to: "/growth/dashboard" });
      else if (target) window.location.assign(target);
      else if (isMarketer) window.location.assign("https://growth.goguard.ng/growth/dashboard");
      else navigate({ to: homeFor(accessOf(me)) });
    })();

    return () => {
      cancelled = true;
    };
  }, [confirmLink, navigate, queryClient, safeRedirect]);

  async function onSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setBusy(false);
      setError(
        /confirm/i.test(error.message)
          ? "Please confirm your email first. Check your inbox for the verification link."
          : "That email and password don't match. Please try again.",
      );
      return;
    }
    saveRememberChoice(remember);
    const me = await queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
    setBusy(false);
    const target = safeRedirect ?? storedRedirect();
    if (growthMode) navigate({ to: "/growth/dashboard" });
    else if (target) window.location.assign(target);
    else navigate({ to: homeFor(accessOf(me)) });
  }

  async function onForgot(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    // Ask for a reset email only when an account exists for this address, so an
    // email is never sent to an address that never registered. If the check
    // itself cannot run, the sign-in service still refuses unknown addresses.
    try {
      const { known } = await checkAccount({ data: { email: email.trim() } });
      if (known === false) {
        setBusy(false);
        setNotice("If an account exists for that email, we've sent a reset link.");
        return;
      }
    } catch {
      // Fall through to the sign-in service, which ignores unknown addresses.
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    // A rate limit is the only failure worth mentioning: it is the only one the
    // person can do something about, and it is not an account-existence leak.
    if (error && /rate limit|too many|security purposes/i.test(error.message)) {
      setNotice(friendlyError(error));
      return;
    }
    setNotice("If an account exists for that email, we've sent a reset link.");
  }

  if (confirming) {
    return (
      <AuthFrame>
        <div className="text-center">
          <GoGuardLoader className="mx-auto size-7 text-primary" />
          <h1 className="mt-5 text-2xl font-bold">
            {growthMode ? "Confirming your Growth Partner email" : "Confirming your email"}
          </h1>
          <p className="mt-2 text-muted-foreground">One moment while we finish setting up.</p>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      {mode === "signin" ? (
        <>
          <h1 className="text-3xl font-bold">{growthMode ? "Partner sign in" : "Sign in"}</h1>
          <p className="mt-1 text-muted-foreground">
            {growthMode
              ? "Sign in to your Growth Partner account."
              : "For school administrators, gate staff and bus crew. Parents don't need an account."}
          </p>
          <form onSubmit={onSignIn} className="mt-6 space-y-4">
            <Field label="Email">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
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
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <Checkbox
                checked={remember}
                onCheckedChange={(v) => setRemember(v === true)}
                className="size-5"
              />
              Keep me signed in for 30 days
            </label>
            {(confirmError || error) && (
              <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {confirmError || error}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy && <GoGuardLoader />} Sign in
            </Button>
          </form>
          <div className="mt-4 flex justify-between text-sm">
            <button
              type="button"
              onClick={() => setMode("forgot")}
              className="text-muted-foreground hover:text-foreground"
            >
              Forgot password?
            </button>
            {!staffMode && (
              <Link
                to="/signup"
                search={safeRedirect ? { redirect: safeRedirect } : {}}
                className="font-medium text-primary"
              >
                Register your school
              </Link>
            )}
          </div>
        </>
      ) : staffMode ? (
        <>
          <h1 className="text-3xl font-bold">Reset your password</h1>
          <p className="mt-1 text-muted-foreground">
            Please ask your school admin to reset your password for you.
          </p>
          <button
            type="button"
            onClick={() => setMode("signin")}
            className="mt-4 text-sm text-muted-foreground hover:text-foreground"
          >
            ← Back to sign in
          </button>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-bold">Reset your password</h1>
          <p className="mt-1 text-muted-foreground">
            Enter your email and we'll send you a link to choose a new one.
          </p>
          <form onSubmit={onForgot} className="mt-6 space-y-4">
            <Field label="Email">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </Field>
            {notice && (
              <p className="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
                {notice}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy && <GoGuardLoader />} Send reset link
            </Button>
          </form>
          <button
            type="button"
            onClick={() => setMode("signin")}
            className="mt-4 text-sm text-muted-foreground hover:text-foreground"
          >
            ← Back to sign in
          </button>
        </>
      )}
    </AuthFrame>
  );
}
