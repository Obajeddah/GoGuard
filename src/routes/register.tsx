import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { checkMarketerEmail, getMarketerSignupConfig } from "@/lib/marketer.functions";
import { SignupCaptcha } from "@/components/signup-captcha";
import { friendlyError, passwordProblem } from "@/lib/form-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocationPicker } from "@/components/location-picker";
import { LAGOS_LOCATIONS } from "@/lib/lagos-locations";
import { pageSeo } from "@/lib/seo";

export const Route = createFileRoute("/register")({
  head: () =>
    pageSeo({
      title: "Register as a Growth Partner · GoGuard",
      description: "Register as a GoGuard Growth Partner (marketer).",
      path: "/register",
      noindex: true,
    }),
  component: GrowthRegister,
});

function GrowthRegister() {
  const navigate = useNavigate();
  const check = useServerFn(checkMarketerEmail);
  const config = useQuery({ queryKey: ["marketer-signup-config"], queryFn: () => getMarketerSignupConfig() });

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [address, setAddress] = useState("");
  const [stateVal, setStateVal] = useState("");
  const [lga, setLga] = useState("");
  const [territory, setTerritory] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaVersion, setCaptchaVersion] = useState(0);
  const [signupTicket, setSignupTicket] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!fullName.trim() || fullName.trim().length < 2) next["fullName"] = "Enter your full name";
    if (!email.trim()) next["email"] = "Enter a valid email address";
    const pwProblem = password ? passwordProblem(password) : "Enter a password";
    if (pwProblem) next["password"] = pwProblem;
    if (password !== confirmPassword) next["confirmPassword"] = "The two passwords don't match.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      const res = await check({ data: { email: email.trim(), captchaToken } });
      if (!res.ok) {
        setErrors({ email: res.error });
        return;
      }
      const ticket = res.ticket;
      setSignupTicket(ticket);

      const authLink = new URL("/auth", window.location.origin);
      authLink.searchParams.set("redirect", "/growth/dashboard");

      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: authLink.toString(),
          data: {
            signup_kind: "marketer",
            signup_ticket: ticket,
            full_name: fullName.trim(),
            phone: phone.trim(),
            whatsapp: whatsapp.trim(),
            residential_address: address.trim(),
            state: stateVal.trim(),
            lga: lga.trim(),
            preferred_territory: territory.trim(),
          },
        },
      });
      if (error) {
        setErrors({ form: friendlyError(error) });
        return;
      }
      setSentTo(email.trim());
    } catch (err) {
      console.error("[growth-register] Error:", err);
      setErrors({ form: friendlyError(err) });
    } finally {
      setBusy(false);
      setCaptchaToken("");
      setCaptchaVersion((v) => v + 1);
    }
  }

  if (sentTo) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-background">
        <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
        <div className="grid-lines pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" aria-hidden />
        <div className="relative mx-auto max-w-md px-6 py-12 text-center">
          <h1 className="text-2xl font-bold">Check your inbox</h1>
          <p className="mt-2 text-muted-foreground">
            We've sent a verification link to{" "}
            <span className="font-medium text-foreground">{sentTo}</span>. Open it to activate your
            Growth Partner account.
          </p>
          <Link to="/login" className="mt-6 inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground">
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div className="grid-lines pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" aria-hidden />
      <div className="relative mx-auto max-w-2xl px-6 py-12">
        <h1 className="text-3xl font-bold">Register as a Growth Partner</h1>
        <p className="mt-2 text-muted-foreground">
          Fill in your details. Your account will be reviewed and approved by an admin before
          activation.
        </p>
        <form className="mt-8 space-y-6" onSubmit={onSubmit} noValidate>
          <div className="space-y-4">
            <div>
              <Label htmlFor="fullName">Full name</Label>
              <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              {errors["fullName"] && <p className="mt-1 text-sm text-destructive">{errors["fullName"]}</p>}
            </div>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              {errors["email"] && <p className="mt-1 text-sm text-destructive">{errors["email"]}</p>}
            </div>
            <div>
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="whatsapp">WhatsApp</Label>
              <Input id="whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="address">Residential address</Label>
              <Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="state">State</Label>
                <Input id="state" value={stateVal} onChange={(e) => setStateVal(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="lga">LGA / area</Label>
                <LocationPicker id="lga" value={lga} onChange={setLga} options={LAGOS_LOCATIONS} placeholder="Select or type an LGA / area" />
              </div>
            </div>
            <div>
              <Label htmlFor="territory">Preferred territory</Label>
              <LocationPicker id="territory" value={territory} onChange={setTerritory} options={LAGOS_LOCATIONS} placeholder="Select or type a territory" />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              {errors["password"] && <p className="mt-1 text-sm text-destructive">{errors["password"]}</p>}
            </div>
            <div>
              <Label htmlFor="confirmPassword">Confirm password</Label>
              <Input
                id="confirmPassword"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              {errors["confirmPassword"] && (
                <p className="mt-1 text-sm text-destructive">{errors["confirmPassword"]}</p>
              )}
            </div>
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

          {errors["form"] && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {errors["form"]}
            </p>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={busy || Boolean(config.data?.turnstileSiteKey && !captchaToken)}
          >
            {busy && <span className="animate-spin mr-2">⏳</span>} Register as partner
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already registered?{" "}
            <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}