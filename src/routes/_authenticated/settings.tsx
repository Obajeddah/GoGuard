import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, PhoneCall, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useMe, type Me } from "@/hooks/use-me";
import { termsFor } from "@/lib/org-terms";
import { GateStaff } from "@/components/gate-staff";
import { SchoolSecurity } from "@/components/school-security";
import { AppShell } from "@/components/app-shell";
import { PlanCards } from "@/components/plan-cards";
import {
  billingState,
  EXTRA_BUS_NAIRA,
  EXTRA_CAMPUS_NAIRA,
  formatNaira,
  MIN_PRO_CAMPUSES,
  PLANS,
  planFits,
  quote,
  type PlanId,
} from "@/lib/billing";
import { startCheckout } from "@/lib/payment.functions";
import { getMySubscription } from "@/lib/finance.functions";
import { saveOrgEmergencyLine } from "@/lib/org-contact.functions";
import { format } from "date-fns";
import { Field } from "@/components/auth-frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { MAX_CLASSES, normaliseClasses, PRESET_CLASSES } from "@/lib/classes";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings · GoGuard" },
      {
        name: "description",
        content: "Your school profile, plan and billing, team accounts and security, in one place.",
      },
      { property: "og:title", content: "Settings · GoGuard" },
      {
        property: "og:description",
        content: "Your school profile, plan and billing, team accounts and security, in one place.",
      },
    ],
  }),
  component: () => (
    <AppShell adminOnly>
      <SettingsPage />
    </AppShell>
  ),
});

/**
 * Settings is split into categories so a school never scrolls a long page to
 * find one switch. Links elsewhere in the app point at #billing, which opens the
 * billing category straight away.
 */
const SECTIONS = [
  { id: "profile", label: "School profile", hint: "Name, classes, parent app" },
  { id: "billing", label: "Billing", hint: "Plan, schools, buses" },
  { id: "team", label: "Team", hint: "Gate and office accounts" },
  { id: "security", label: "Security", hint: "Password, edit code, schools" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

const isSection = (value: string): value is SectionId => SECTIONS.some((s) => s.id === value);

function SettingsPage() {
  const [section, setSection] = useState<SectionId>(() => {
    const hash = typeof window === "undefined" ? "" : window.location.hash.replace("#", "");
    return isSection(hash) ? hash : "profile";
  });

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (isSection(hash)) setSection(hash);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (id: SectionId) => {
    setSection(id);
    window.history.replaceState(null, "", `#${id}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Settings</h1>
      </div>

      <nav aria-label="Settings categories" className="flex gap-2 overflow-x-auto pb-1">
        {SECTIONS.map((s) => {
          const active = s.id === section;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => go(s.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-2xl border px-4 py-2.5 text-left transition-colors",
                active
                  ? "border-transparent bg-primary text-primary-foreground"
                  : "bg-card hover:bg-accent",
              )}
            >
              <span className="block text-sm font-semibold">{s.label}</span>
              <span
                className={cn(
                  "block text-xs",
                  active ? "text-primary-foreground/80" : "text-muted-foreground",
                )}
              >
                {s.hint}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="space-y-6">
        {section === "profile" && (
          <>
            <OrgProfile />
            <Classes />
            <ParentAppSettings />
            <Transport />
          </>
        )}
        {section === "billing" && <Billing />}
        {section === "team" && <GateStaff />}
        {section === "security" && (
          <>
            <ChangePassword />
            <SchoolSecurity />
          </>
        )}
      </div>
    </div>
  );
}

/** The signed-in administrator changes their own sign-in password. */
function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (password.length < 8) throw new Error("Use at least 8 characters.");
      if (password !== confirm) throw new Error("The two passwords don't match.");
      const { data: userData } = await supabase.auth.getUser();
      const email = userData.user?.email;
      if (!email) throw new Error("Couldn't find your account.");
      // Prove the person at the keyboard knows the current password before
      // changing it.
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email,
        password: current,
      });
      if (verifyError) throw new Error("Current password is incorrect.");
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      setCurrent("");
      setPassword("");
      setConfirm("");
      toast.success("Password changed");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't change your password."),
  });

  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">Admin password</h2>
      <p className="text-sm text-muted-foreground">
        Your own sign-in password for this account. Other administrators change theirs from their
        own settings.
      </p>
      <form
        className="mt-4 grid max-w-md gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Current password">
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </Field>
        <Field label="New password" hint="At least 8 characters.">
          <Input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label="Confirm new password">
          <Input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <Button
          type="submit"
          className="w-fit"
          disabled={
            save.isPending || current.length === 0 || password.length < 8 || password !== confirm
          }
        >
          {save.isPending && <Loader2 className="animate-spin" />} Change password
        </Button>
      </form>
    </section>
  );
}

function OrgProfile() {
  const { data: me } = useMe();
  const org = me!.org!;
  const terms = termsFor(org.type);
  const queryClient = useQueryClient();
  const [name, setName] = useState(org.name);
  const [phone, setPhone] = useState(org.emergency_phone ?? "");
  useEffect(() => {
    setName(org.name);
    setPhone(org.emergency_phone ?? "");
  }, [org.name, org.emergency_phone]);

  const saveEmergencyLine = useServerFn(saveOrgEmergencyLine);
  const save = useMutation({
    mutationFn: async () => {
      if (name.trim().length < 2) throw new Error("Enter your organisation's name.");
      const { error } = await supabase
        .from("organizations")
        .update({ name: name.trim() })
        .eq("id", org.id);
      if (error) throw new Error("Couldn't save your changes. Please try again.");
      // The line is encrypted server-side, so it never travels to the database
      // as plain text from the browser.
      await saveEmergencyLine({ data: { phone: phone.trim() } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["me"] });
      toast.success("Profile updated");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save your changes."),
  });

  const dirty =
    name.trim() !== org.name || (phone.trim() || null) !== (org.emergency_phone ?? null);

  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">{terms.label} profile</h2>
      <form
        className="mt-4 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label={`${terms.label} name`}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <Field
          label="Emergency line"
          hint={`Included in every gate email so ${terms.owner.toLowerCase()}s can reach you about an unexpected ${terms.checkOutHint.toLowerCase()} or ${terms.checkInHint.toLowerCase()}.`}
        >
          <Input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+234 801 234 5678"
            maxLength={30}
          />
        </Field>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={!dirty || save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save changes
          </Button>
          {!org.emergency_phone && (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <PhoneCall className="size-4" /> Add an emergency line before sharing your
              registration link.
            </p>
          )}
        </div>
      </form>
    </section>
  );
}

function ParentAppSettings() {
  const { data: me } = useMe();
  const org = me!.org!;
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["parent-app-settings", org.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("organizations")
        .select("*")
        .eq("id", org.id)
        .maybeSingle();
      const row = data as unknown as {
        allow_parent_calls?: boolean | null;
        school_closes_at?: string | null;
        school_calendar?: {
          parent_app?: { allow_driver_calls?: boolean; allow_attendant_calls?: boolean };
        } | null;
      } | null;
      // The two switches are kept in the settings block every school already
      // has, so turning a call button off saves and reaches the parent app
      // straight away.
      const savedCalls = row?.school_calendar?.parent_app;
      const callsOn = row?.allow_parent_calls !== false;
      return {
        allowDriver: savedCalls?.allow_driver_calls ?? callsOn,
        allowAttendant: savedCalls?.allow_attendant_calls ?? callsOn,
        closesAt: (row?.school_closes_at ?? "15:00").slice(0, 5),
        calendar: row?.school_calendar ?? {},
        available: row?.school_calendar != null,
      };
    },
  });

  const [allowDriver, setAllowDriver] = useState(true);
  const [allowAttendant, setAllowAttendant] = useState(true);
  const [closesAt, setClosesAt] = useState("15:00");
  useEffect(() => {
    if (!settings.data) return;
    setAllowDriver(settings.data.allowDriver);
    setAllowAttendant(settings.data.allowAttendant);
    setClosesAt(settings.data.closesAt);
  }, [settings.data]);

  const save = useMutation({
    mutationFn: async () => {
      const calendar = (settings.data?.calendar ?? {}) as Record<string, unknown>;
      const { error } = await supabase
        .from("organizations")
        .update({
          allow_parent_calls: allowDriver || allowAttendant,
          school_closes_at: closesAt,
          school_calendar: {
            ...calendar,
            parent_app: {
              allow_driver_calls: allowDriver,
              allow_attendant_calls: allowAttendant,
            },
          },
        } as never)
        .eq("id", org.id);
      if (error) throw new Error("Couldn't save these settings. Please try again.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["parent-app-settings"] });
      toast.success("Parent app settings saved");
    },
    onError: (e) =>
      toast.error(
        e instanceof Error ? e.message : "Couldn't save these settings. Please try again.",
      ),
  });

  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">Parent app</h2>
      <p className="text-sm text-muted-foreground">
        What parents can do from their own screen, and when the school day ends.
      </p>

      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl bg-muted/60 p-4">
        <Checkbox
          checked={allowDriver}
          onCheckedChange={(v) => setAllowDriver(v === true)}
          className="mt-0.5 size-5"
        />
        <span className="text-sm">
          <span className="block font-medium">Let parents call the driver</span>
          <span className="text-muted-foreground">
            Shows a call button for the bus driver on the parent app.
          </span>
        </span>
      </label>

      <label className="mt-2 flex cursor-pointer items-start gap-3 rounded-2xl bg-muted/60 p-4">
        <Checkbox
          checked={allowAttendant}
          onCheckedChange={(v) => setAllowAttendant(v === true)}
          className="mt-0.5 size-5"
        />
        <span className="text-sm">
          <span className="block font-medium">Let parents call the attendant</span>
          <span className="text-muted-foreground">
            Shows a call button for the bus attendant on the parent app.
          </span>
        </span>
      </label>

      <div className="mt-4 max-w-xs space-y-1.5">
        <Field label="School closes at">
          <Input
            type="time"
            value={closesAt}
            onChange={(e) => e.target.value && setClosesAt(e.target.value)}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          If a pupil is still at school, parents get one warning an hour after this time and one two
          hours after, then no more.
        </p>
      </div>

      {!settings.data?.available && (
        <p className="mt-4 rounded-xl bg-signal/15 p-3 text-sm">
          One-time setup is still needed before these settings can be saved. Until then parents can
          call the crew and the school day is treated as ending at 15:00.
        </p>
      )}

      <Button
        className="mt-4"
        variant="signal"
        disabled={save.isPending}
        onClick={() => save.mutate()}
      >
        {save.isPending && <Loader2 className="animate-spin" />} Save parent app settings
      </Button>
    </section>
  );
}

function Classes() {
  const { data: me } = useMe();
  const org = me!.org!;
  const queryClient = useQueryClient();
  const saved = org.classes ?? [];
  const [list, setList] = useState<string[]>(saved);
  const [custom, setCustom] = useState("");
  useEffect(() => setList(org.classes ?? []), [org.classes]);

  const has = (c: string) => list.some((x) => x.toLowerCase() === c.toLowerCase());
  const toggle = (c: string, on: boolean) =>
    setList((l) =>
      on ? normaliseClasses([...l, c]) : l.filter((x) => x.toLowerCase() !== c.toLowerCase()),
    );
  const customs = list.filter(
    (c) => !PRESET_CLASSES.some((p) => p.toLowerCase() === c.toLowerCase()),
  );
  const dirty = JSON.stringify(normaliseClasses(list)) !== JSON.stringify(saved);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("organizations")
        .update({ classes: normaliseClasses(list) })
        .eq("id", org.id);
      if (error) throw new Error("Couldn't save your classes. Please try again.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["me"] });
      toast.success("Classes saved");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save your classes."),
  });

  const addCustom = () => {
    const c = custom.trim();
    if (!c) return;
    if (list.length >= MAX_CLASSES) {
      toast.error(`You can add up to ${MAX_CLASSES} classes.`);
      return;
    }
    setList((l) => normaliseClasses([...l, c]));
    setCustom("");
  };

  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">Classes</h2>
      <p className="text-sm text-muted-foreground">
        Tick the classes your school offers. Parents choose one when they register.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {PRESET_CLASSES.map((c) => (
          <label key={c} className="flex cursor-pointer items-center gap-2.5 text-sm">
            <Checkbox
              checked={has(c)}
              onCheckedChange={(v) => toggle(c, v === true)}
              className="size-5"
            />
            {c}
          </label>
        ))}
      </div>
      {customs.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {customs.map((c) => (
            <span
              key={c}
              className="inline-flex items-center gap-1 rounded-full bg-accent py-1 pl-3 pr-1 text-sm text-accent-foreground"
            >
              {c}
              <button
                type="button"
                aria-label={`Remove ${c}`}
                className="rounded-full p-0.5 hover:bg-background/60"
                onClick={() => toggle(c, false)}
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          addCustom();
        }}
      >
        <Input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Add your own, e.g. Primary 3A"
          maxLength={40}
          className="max-w-xs"
        />
        <Button type="submit" variant="outline" disabled={!custom.trim()}>
          <Plus /> Add
        </Button>
      </form>
      <div className="mt-5 flex items-center gap-3">
        <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" />} Save classes
        </Button>
        {saved.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Until you save classes, parents type their child's class.
          </p>
        )}
      </div>
    </section>
  );
}

function Transport() {
  const { data: me } = useMe();
  const org = me?.org;
  if (!org) return null;
  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">Transport</h2>
      <TransportStatus org={org} />
    </section>
  );
}

function TransportStatus({ org }: { org: NonNullable<Me["org"]> }) {
  const state = billingState(org);
  const text =
    state.status === "trial"
      ? `Buses and extra schools are on during your free month, until ${format(new Date(org.trial_ends_at), "d MMMM yyyy")}.`
      : state.transportActive && org.paid_until
        ? `Transport is on until ${format(new Date(org.paid_until), "d MMMM yyyy")}.`
        : state.status === "expired"
          ? "Pay to bring buses, extra schools and parent alerts back."
          : "Basic doesn't include school buses. Standard covers 3 buses on one school.";
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <p
        className={
          state.transportActive
            ? "text-sm text-muted-foreground"
            : "text-sm font-medium text-destructive"
        }
      >
        {text}
      </p>
      {state.transportActive ? (
        <Button asChild variant="outline">
          <Link to="/fleet">Open Fleet</Link>
        </Button>
      ) : (
        <Button asChild variant="signal">
          <Link to="/settings" hash="billing">
            Choose a plan
          </Link>
        </Button>
      )}
    </div>
  );
}

function Billing() {
  const { data: me } = useMe();
  const org = me!.org!;
  const state = billingState(org);
  const start = useServerFn(startCheckout);
  const fetchSubscription = useServerFn(getMySubscription);
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [cycle, setCycle] = useState<"monthly" | "termly">("monthly");

  // Active pupils decide the price band; the server counts them, never the browser.
  const mine = useQuery({
    queryKey: ["my-subscription", org.id],
    queryFn: () => fetchSubscription(),
  });
  const pupils = mine.data?.ok ? Math.max(1, mine.data.data.pupils) : 1;
  const capacity = mine.data?.ok ? mine.data.data.capacity : 0;

  // The bill follows what the school actually runs, so the numbers on this page
  // and the amount Paystack charges both come from the same quote.
  const fleet = useQuery({
    queryKey: ["billing-fleet", org.id],
    queryFn: async () => {
      const [campuses, buses] = await Promise.all([
        supabase.from("branches").select("id", { count: "exact", head: true }).eq("org_id", org.id),
        supabase.from("buses").select("id", { count: "exact", head: true }).eq("org_id", org.id),
      ]);
      if (campuses.error || buses.error) throw new Error("Couldn't count your schools and buses.");
      return { campuses: Math.max(1, campuses.count ?? 1), buses: buses.count ?? 0 };
    },
  });

  const pay = async (plan: PlanId) => {
    setBusy(plan);
    try {
      const res = await start({ data: { plan, cycle } });
      if ("url" in res) {
        window.location.href = res.url;
        return;
      }
      toast.error(res.error);
    } catch {
      toast.error("Couldn't start the payment. Please try again.");
    }
    setBusy(null);
  };

  const pricedFleet = { ...fleet.data, pupils, cycle };
  const current = quote(state.effectivePlan, pricedFleet);
  const summary =
    state.status === "active"
      ? `Your ${PLANS[state.effectivePlan].label} subscription is active until ${format(new Date(org.paid_until!), "d MMMM yyyy")}.`
      : state.status === "trial"
        ? `Your free month runs until ${format(new Date(org.trial_ends_at), "d MMMM yyyy")} (${state.daysLeft} ${state.daysLeft === 1 ? "day" : "days"} left).${
            org.paid_until && new Date(org.paid_until) > new Date(org.trial_ends_at)
              ? ` Your paid month then runs until ${format(new Date(org.paid_until), "d MMMM yyyy")}, with nothing to pay now.`
              : ""
          }`
        : "Your plan isn't running. Parent emails, alerts, downloads, buses and extra schools are paused until you pay. Scan at the gate as normal.";
  return (
    <section id="billing" className="scroll-mt-24 space-y-4">
      <div>
        <h2 className="text-xl font-bold">Plan and billing</h2>
        <p
          className={
            state.status === "expired" ? "font-medium text-destructive" : "text-muted-foreground"
          }
        >
          {summary}
        </p>
      </div>

      <div className="rounded-3xl border bg-card p-5 sm:p-6">
        <p className="font-display text-lg font-bold">What your school costs</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {fleet.data
            ? `${pupils} active ${pupils === 1 ? "pupil" : "pupils"} (${current.tier.label}), ${fleet.data.buses} ${fleet.data.buses === 1 ? "bus" : "buses"} and ${fleet.data.campuses} ${fleet.data.campuses === 1 ? "school" : "schools"} on ${PLANS[state.effectivePlan].label}.`
            : "Counting your pupils, schools and buses…"}
        </p>
        {capacity > 0 && (
          <p className="mt-1 text-sm text-muted-foreground">
            Your plan covers up to {capacity.toLocaleString("en-NG")} pupils. Withdrawn, graduated
            and archived pupils are not counted.
          </p>
        )}
        {mine.data?.ok && mine.data.data.capacityLevel !== "ok" && (
          <p className="mt-3 rounded-xl bg-signal/15 p-3 text-sm">
            {mine.data.data.capacityLevel === "notice"
              ? `You are using ${mine.data.data.capacityPercent}% of your pupil capacity. It is a good time to plan the next band.`
              : mine.data.data.capacityLevel === "warning"
                ? `You are using ${mine.data.data.capacityPercent}% of your pupil capacity. Please upgrade soon so registration is not paused.`
                : mine.data.data.capacityLevel === "at_limit"
                  ? "You have reached your pupil capacity. Upgrade your plan to keep registering new pupils; existing records and safety alerts keep working during the grace period."
                  : "You are enrolling more pupils than your plan covers. Please upgrade the plan; existing records and safety alerts keep working."}
          </p>
        )}
        <div className="mt-4 grid max-w-xs grid-cols-2 gap-2">
          {(["monthly", "termly"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setCycle(option)}
              aria-pressed={cycle === option}
              className={
                cycle === option
                  ? "rounded-xl border border-primary bg-primary/10 px-3 py-2 text-sm font-medium text-primary"
                  : "rounded-xl border px-3 py-2 text-sm font-medium hover:bg-secondary"
              }
            >
              {option === "monthly" ? "Monthly" : "Termly (3 months)"}
            </button>
          ))}
        </div>
        <dl className="mt-4 max-w-md space-y-1.5 text-sm">
          <div className="flex justify-between gap-4">
            <dt>{PLANS[state.effectivePlan].label} plan</dt>
            <dd className="font-medium">{formatNaira(current.baseNaira)}</dd>
          </div>
          {current.extraCampuses > 0 && (
            <div className="flex justify-between gap-4">
              <dt>
                {current.extraCampuses} extra {current.extraCampuses === 1 ? "school" : "schools"}
              </dt>
              <dd className="font-medium">{formatNaira(current.campusNaira)}</dd>
            </div>
          )}
          {current.extraBuses > 0 && (
            <div className="flex justify-between gap-4">
              <dt>
                {current.extraBuses} extra {current.extraBuses === 1 ? "bus" : "buses"}
              </dt>
              <dd className="font-medium">{formatNaira(current.busNaira)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4 border-t pt-2 text-base">
            <dt className="font-semibold">{cycle === "monthly" ? "Monthly" : "Each term"}</dt>
            <dd className="font-bold">{formatNaira(current.cycleNaira)}</dd>
          </div>
          {cycle === "termly" && (
            <div className="flex justify-between gap-4 text-sm text-muted-foreground">
              <dt>Monthly equivalent</dt>
              <dd>{formatNaira(current.monthlyNaira)}</dd>
            </div>
          )}
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          {PLANS[state.effectivePlan].label} includes {current.includedBuses}{" "}
          {current.includedBuses === 1 ? "bus" : "buses"} on your main school. Each bus beyond that
          is {formatNaira(EXTRA_BUS_NAIRA)} a month
          {state.effectivePlan === "pro"
            ? `, and each school beyond your main one is ${formatNaira(EXTRA_CAMPUS_NAIRA)} a month`
            : ""}
          .
        </p>
        {state.effectivePlan === "pro" && fleet.data && fleet.data.campuses < MIN_PRO_CAMPUSES && (
          <p className="mt-3 rounded-xl bg-signal/15 p-3 text-sm">
            Pro is for two schools or more, so this bill already covers a second school. Add it
            under Security, then add its pupils and buses as usual. Moving up from Standard is the
            same payment: nothing extra to pay for the school you have just opened.
          </p>
        )}
      </div>

      <PlanCards
        current={state.status === "active" || state.status === "trial" ? state.effectivePlan : null}
        action={(id) => {
          const forSchool = quote(id, pricedFleet);
          return (
            <Button
              variant={id === "pro" ? "signal" : "default"}
              size="lg"
              className="w-full"
              disabled={busy !== null || !fleet.data || !planFits(id, fleet.data)}
              onClick={() => pay(id)}
            >
              {busy === id && <Loader2 className="animate-spin" />}
              {!planFits(id, fleet.data)
                ? "Doesn't fit your school"
                : `${state.status === "active" ? "Extend" : "Pay"} ${formatNaira(forSchool.cycleNaira)} ${cycle === "monthly" ? "/month" : "/term"}`}
            </Button>
          );
        }}
      />
      <p className="text-sm text-muted-foreground">
        Card, bank transfer or USSD, through Paystack. Each payment covers one month, and Pro's
        first payment comes with a free month before billing starts.
      </p>
    </section>
  );
}
