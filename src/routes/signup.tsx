import { GoGuardLoader } from "@/components/goguard-loader";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, MailCheck } from "lucide-react";
import { z } from "zod";

import { supabase } from "@/integrations/supabase/client";
import { claimReferral } from "@/lib/referral.functions";
import { claimMarketerReferral } from "@/lib/marketer.functions";
import { checkOrgEmail, getSignupConfig } from "@/lib/signup.functions";
import { signupMetadata } from "@/lib/signup-rules";
import { SignupCaptcha } from "@/components/signup-captcha";
import { orgEmailPolicyError } from "@/lib/email-domain";
import { friendlyError, passwordProblem } from "@/lib/form-errors";
import { termsFor, type OrgType } from "@/lib/org-terms";
import { pageSeo } from "@/lib/seo";

import { AuthFrame, Field } from "@/components/auth-frame";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/signup")({
  validateSearch: z.object({
    ref: z.string().optional().catch(undefined),
    redirect: z.string().optional().catch(undefined),
  }),
  head: () =>
    pageSeo({
      title: "Register your school · GoGuard",
      description:
        "Set up GoGuard for your school in a few minutes: classes, pupils, guardians, gate passes and school transport.",
      path: "/signup",
      noindex: true,
    }),
  component: SignupPage,
});

const schema = z.object({
  orgName: z.string().trim().min(2, "Enter your school's name").max(120),
  fullName: z.string().trim().min(2, "Enter your full name").max(120),
  email: z.string().trim().email("Enter a valid email address").max(255),
  password: z.string().min(8, "Use at least 8 characters").max(72),
});

/** GoGuard is school-only for now; other org types stay supported internally. */
const TYPE: OrgType = "school";

function SignupPage() {
  const check = useServerFn(checkOrgEmail);
  const claimReferralFn = useServerFn(claimReferral);
  const claimMarketerReferralFn = useServerFn(claimMarketerReferral);
  const config = useQuery({ queryKey: ["signup-config"], queryFn: () => getSignupConfig() });
  const { ref: refParam, redirect } = Route.useSearch();
  const safeRedirect =
    redirect && redirect.startsWith("/") && !redirect.startsWith("//") ? redirect : null;
  const [referralCode, setReferralCode] = useState(() => (refParam ?? "").toUpperCase());
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaVersion, setCaptchaVersion] = useState(0);
  const type = TYPE;
  const [form, setForm] = useState({
    orgName: "",
    fullName: "",
    email: "",
    password: "",
  });
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const terms = termsFor(type);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = schema.safeParse(form);
    const next: Record<string, string> = {};
    if (!parsed.success) for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
    const policy = form.email ? orgEmailPolicyError(form.email, type) : null;
    if (policy) next["email"] = policy;
    const pwProblem = form.password ? passwordProblem(form.password) : null;
    if (pwProblem) next["password"] = pwProblem;
    if (form.password !== confirmPassword)
      next["confirmPassword"] = "The two passwords don't match.";
    if (!agreed)
      next["terms"] = "Please agree to the terms and privacy policy to continue.";
    setErrors(next);
    if (Object.keys(next).length || !parsed.success) return;

    setBusy(true);
    try {
      const res = await check({ data: { email: parsed.data.email, type, captchaToken } });
      if (!res.ok) {
        setErrors({ email: res.error });
        return;
      }
      // A school that came from the pricing prompt returns to it after its
      // email is verified: kept in storage for this tab, and carried on the
      // verification link for any tab or device.
      if (safeRedirect) window.localStorage.setItem("goguard:after-auth", safeRedirect);
      const authLink = new URL("/auth", window.location.origin);
      if (safeRedirect) authLink.searchParams.set("redirect", safeRedirect);
      const { error } = await supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: authLink.toString(),
          data: {
            signup_kind: "org_admin",
            org_name: parsed.data.orgName,
            org_type: type,
            full_name: parsed.data.fullName,
            // The emergency line is added after sign-in, from Settings, where
            // it is encrypted. Sending it here would write it in plain text
            // through the signup trigger.
            // No plan is chosen at signup any more: every school starts with its
            // free month and picks a plan when it pays.
            ...signupMetadata(res.ticket, "basic"),
          },
        },
      });
      if (error) {
        setErrors({ form: friendlyError(error) });
        return;
      }
      // Points go to the school that shared the code. A wrong code is ignored:
      // it must never stand between a school and its registration.
      const code = referralCode.trim().toUpperCase();
      if (code) {
        // Marketer referral codes start with GG-MKT- and link the school to a marketer.
        if (code.startsWith("GG-MKT-")) {
          void claimMarketerReferralFn({
            data: { marketerCode: code, email: parsed.data.email },
          }).catch(() => {});
        } else {
          void claimReferralFn({
            data: { code, email: parsed.data.email },
          }).catch(() => {});
        }
      }
      setSentTo(parsed.data.email);
    } catch (err) {
      console.error("[signup] Error:", err);
      setErrors({ form: friendlyError(err) });
    } finally {
      setBusy(false);
      setCaptchaToken("");
      setCaptchaVersion((v) => v + 1);
    }
  }

  if (sentTo) {
    return (
      <AuthFrame>
        <div className="text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
            <MailCheck className="size-7" />
          </div>
          <h1 className="mt-5 text-2xl font-bold">Check your inbox</h1>
          <p className="mt-2 text-muted-foreground">
            We've sent a verification link to{" "}
            <span className="font-medium text-foreground">{sentTo}</span>. Open it to activate your
            account, then sign in.
          </p>
          <p className="mt-3 rounded-xl bg-signal/15 p-3 text-sm">
            You have one month free. Nothing to pay now. When you are ready, pay from Settings or
            from the{" "}
            <Link to="/pricing" hash="calculator" className="font-medium underline">
              price calculator
            </Link>
            .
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
      <h1 className="text-3xl font-bold">Register your school</h1>
      <p className="mt-1 text-muted-foreground">
        Verify your official school email to get started.
      </p>

      <p className="mt-4 rounded-xl bg-signal/15 p-3 text-sm">
        <span className="font-semibold">One month free, no payment now.</span> No plan to choose
        here. When you are ready to pay, do it from Settings or with the{" "}
        <Link to="/pricing" hash="calculator" className="font-medium underline">
          price calculator
        </Link>
        .
      </p>

      <form onSubmit={onSubmit} className="mt-6 space-y-5" noValidate>
        <div className="space-y-4">
          <Field label="School name" error={errors["orgName"]}>
            <Input
              value={form.orgName}
              onChange={set("orgName")}
              placeholder="Greenfield Academy"
            />
          </Field>
          <p className="rounded-xl border bg-muted/40 p-3 text-sm text-muted-foreground">
            You can add the emergency line parents should call right after your first sign-in, from
            Settings. It is stored encrypted and never written in plain text.
          </p>
        </div>

        <div className="space-y-4 border-t pt-5">
          <p className="text-sm font-semibold">Administrator account</p>
          <Field label="Full name" error={errors["fullName"]}>
            <Input value={form.fullName} onChange={set("fullName")} autoComplete="name" />
          </Field>
          <Field
            label="Official school email"
            hint="Must be on your school's own domain, e.g. admin@greenfield.edu.ng"
            error={errors["email"]}
          >
            <Input type="email" value={form.email} onChange={set("email")} autoComplete="email" />
          </Field>
          <Field label="Password" hint="At least 8 characters." error={errors["password"]}>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value={form.password}
                onChange={set("password")}
                autoComplete="new-password"
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
          <Field label="Confirm password" error={errors["confirmPassword"]}>
            <div className="relative">
              <Input
                type={showConfirm ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? "Hide password" : "Show password"}
                aria-pressed={showConfirm}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
              >
                {showConfirm ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
          <Field label="Referral code (optional)">
            <Input
              value={referralCode}
              onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
              maxLength={12}
              placeholder="From the school that invited you"
            />
          </Field>
        </div>

        {config.data?.turnstileSiteKey ? (
          <SignupCaptcha
            key={captchaVersion}
            siteKey={config.data.turnstileSiteKey}
            onToken={setCaptchaToken}
          />
        ) : config.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading security check…</p>
        ) : null}
        <div>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <Checkbox
              checked={agreed}
              onCheckedChange={(v) => {
                const on = v === true;
                setAgreed(on);
                if (on)
                  setErrors((current) => {
                    const rest = { ...current };
                    delete rest["terms"];
                    return rest;
                  });
              }}
              className="mt-0.5 size-5"
            />
            <span>
              I agree to the{" "}
              <Link
                to="/terms"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline underline-offset-4"
              >
                terms and agreement
              </Link>{" "}
              and the{" "}
              <Link
                to="/privacy"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline underline-offset-4"
              >
                privacy policy
              </Link>
              .
            </span>
          </label>
          {errors["terms"] && (
            <p className="mt-1.5 text-sm text-destructive">{errors["terms"]}</p>
          )}
        </div>
        {errors["form"] && (
          <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {errors["form"]}
          </p>
        )}

        <Button
          type="submit"
          variant="signal"
          size="lg"
          className="w-full"
          disabled={busy || Boolean(config.data?.turnstileSiteKey && !captchaToken)}
        >
          {busy && <GoGuardLoader />}{" "}
          Register school
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          Already registered?{" "}
          <Link
            to="/auth"
            search={safeRedirect ? { redirect: safeRedirect } : {}}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </form>
    </AuthFrame>
  );
}
