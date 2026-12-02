import { GoGuardLoader } from "@/components/goguard-loader";
import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthFrame, Field } from "@/components/auth-frame";
import { friendlyError, passwordProblem } from "@/lib/form-errors";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Set a new password · GoGuard" },
      { name: "description", content: "Choose a new password for your GoGuard account." },
      { property: "og:title", content: "Set a new password · GoGuard" },
      { property: "og:description", content: "Choose a new password for your GoGuard account." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [linkProblem, setLinkProblem] = useState<"expired" | "missing" | null>(null);

  // The email link carries a one-time token, in the address bar or as a code.
  // This turns it into a short session so the form below can save a password. A
  // link that has already been used, or has expired, says so instead of
  // pretending the page is broken.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const search = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      const tokenHash = search.get("token_hash") ?? hash.get("token_hash");
      const code = search.get("code");
      let problem: "expired" | "missing" | null = null;
      try {
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) problem = "expired";
        } else if (tokenHash) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          });
          if (error) problem = "expired";
        } else if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) problem = "expired";
        } else {
          const { data } = await supabase.auth.getSession();
          if (!data.session) problem = "missing";
        }
      } catch {
        problem = "expired";
      }
      if (cancelled) return;
      // A used token must not sit in the address bar or the history.
      window.history.replaceState({}, "", window.location.pathname);
      setLinkProblem(problem);
      setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      // A rejected password is not an expired link: say which one it is.
      setError(
        /session|expired|token|jwt/i.test(error.message) && !/password/i.test(error.message)
          ? "This reset link has expired. Request a new one from the sign-in page."
          : friendlyError(error),
      );
      return;
    }
    toast.success("Password updated");
    navigate({ to: "/auth" });
  }

  if (checking) {
    return (
      <AuthFrame>
        <div className="text-center">
          <GoGuardLoader className="mx-auto size-7 text-primary" />
          <h1 className="mt-5 text-2xl font-bold">Opening your reset link</h1>
          <p className="mt-2 text-muted-foreground">One moment.</p>
        </div>
      </AuthFrame>
    );
  }

  if (linkProblem) {
    return (
      <AuthFrame>
        <div className="text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
            <MailCheck className="size-7" />
          </div>
          <h1 className="mt-5 text-2xl font-bold">
            {linkProblem === "expired" ? "This link has expired" : "Open the link from your email"}
          </h1>
          <p className="mt-2 text-muted-foreground">
            {linkProblem === "expired"
              ? "This reset link has expired or was already used. Request a fresh one from the sign-in page and open it within the hour."
              : "Choose a new password from the link we emailed you. If you don't have one yet, request it from the sign-in page."}
          </p>
          <Button asChild variant="outline" className="mt-6">
            <Link to="/auth">Go to sign in</Link>
          </Button>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <h1 className="text-3xl font-bold">Set a new password</h1>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <Field label="New password" error={error ?? undefined}>
          <Input
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(null);
            }}
            autoComplete="new-password"
          />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy && <GoGuardLoader />} Update password
        </Button>
      </form>
    </AuthFrame>
  );
}
