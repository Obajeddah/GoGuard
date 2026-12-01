import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, PhoneCall, Plus, Send, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/use-me";
import { useBranch } from "@/hooks/use-branch";
import { termsFor } from "@/lib/org-terms";
import { GateStaff } from "@/components/gate-staff";
import { SchoolSecurity } from "@/components/school-security";
import { AppShell } from "@/components/app-shell";
import { Schools } from "@/components/schools";
import { UsageAndPayments } from "@/components/usage-and-payments";
import { Referral } from "@/components/referral";
import { saveOrgEmergencyLine } from "@/lib/org-contact.functions";
import { renameSchool, saveParentAppSettings } from "@/lib/school-profile.functions";
import { askSupport } from "@/lib/support.functions";
import { Field } from "@/components/auth-frame";
import { friendlyError, passwordProblem } from "@/lib/form-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { MAX_CLASSES, normaliseClasses, PRESET_CLASSES } from "@/lib/classes";
import { alwaysAskEnabled, saveAlwaysAsk } from "@/lib/remember-me";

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
 * find one switch. Plan and usage live together under "Usage & payments"; old
 * links to #billing still open it.
 */
const SECTIONS = [
  { id: "profile", label: "School profile", hint: "Name, classes, parent app" },
  { id: "usage", label: "Usage & payments", hint: "Plan, limits and receipts" },
  { id: "schools", label: "Schools", hint: "Add a school or branch" },
  { id: "team", label: "Team", hint: "Gate and office accounts" },
  { id: "referrals", label: "Referrals", hint: "Invite and earn free months" },
  { id: "security", label: "Security", hint: "Password and edit code" },
  { id: "support", label: "Support", hint: "Ask the GoGuard assistant" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

const isSection = (value: string): value is SectionId => SECTIONS.some((s) => s.id === value);

/** Old billing links open the merged usage screen. */
const sectionFromHash = (hash: string): SectionId => {
  const value = hash === "billing" ? "usage" : hash;
  return isSection(value) ? value : "profile";
};

function SettingsPage() {
  const [section, setSection] = useState<SectionId>(() =>
    sectionFromHash(typeof window === "undefined" ? "" : window.location.hash.replace("#", "")),
  );
  // Plan, prices, receipts and paying all belong to the main school account, so
  // a branch administrator is never shown them.
  const { data: me } = useMe();
  const branchOnly = !!me?.isAdmin && !!me.branchId;
  const sections = branchOnly ? SECTIONS.filter((s) => s.id !== "usage") : SECTIONS;

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (hash) setSection(sectionFromHash(hash));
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

      <nav
        aria-label="Settings categories"
        className="scroll-thin flex gap-2 overflow-x-auto pb-2"
      >
        {sections.map((s) => {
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
          </>
        )}
        {section === "usage" && (branchOnly ? <BranchPayments /> : <UsageAndPayments />)}
        {section === "schools" && <Schools />}
        {section === "team" && <GateStaff />}
        {section === "referrals" && <Referral />}
        {section === "security" && (
          <>
            <ChangePassword />
            <SchoolSecurity />
            <ThisDevice />
          </>
        )}
        {section === "support" && <Support />}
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
      const problem = passwordProblem(password);
      if (problem) throw new Error(problem);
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
      if (error) throw new Error(friendlyError(error));
    },
    onSuccess: () => {
      setCurrent("");
      setPassword("");
      setConfirm("");
      toast.success("Password changed");
    },
    onError: (e) => toast.error(friendlyError(e)),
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

/** Branch administrators never see or start payments: the main school pays. */
function BranchPayments() {
  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">Payments are handled by your main school</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Your branch is on the main school's plan, and only the main administrator chooses a plan,
        sees receipts or pays. Nothing is missing for your branch: pupils, attendance, the gate and
        your team keep working. Ask your main administrator when the next payment is due, or to
        change the plan.
      </p>
    </section>
  );
}

/**
 * A choice kept on this device: stay signed in for 30 days, or ask for the
 * password each time the browser is opened. The choice itself lasts 30 days.
 */
function ThisDevice() {
  const [stay, setStay] = useState(() =>
    typeof window === "undefined" ? true : !alwaysAskEnabled(),
  );
  const change = (next: boolean) => {
    setStay(next);
    saveAlwaysAsk(!next);
    toast.success(
      next
        ? "This device will stay signed in for 30 days."
        : "This device will ask for your password each time GoGuard is opened.",
    );
  };
  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">This device</h2>
      <p className="text-sm text-muted-foreground">
        What opening goguard.ng does on this browser.
      </p>
      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl bg-muted/60 p-4">
        <Checkbox
          checked={stay}
          onCheckedChange={(v) => change(v === true)}
          className="mt-0.5 size-5"
        />
        <span className="text-sm">
          <span className="block font-medium">Stay signed in on this device for 30 days</span>
          <span className="text-muted-foreground">
            On: opening goguard.ng goes straight to your dashboard for 30 days. Off: the password is
            asked each time the browser is opened. The choice is kept for 30 days either way.
          </span>
        </span>
      </label>
    </section>
  );
}

function OrgProfile() {
  const { data: me } = useMe();
  const org = me!.org!;
  const terms = termsFor(org.type);
  const queryClient = useQueryClient();
  const branchState = useBranch();
  // This follows the branch picked in the header, so a campus keeps the name it
  // was created with instead of always showing the school name. The main
  // campus is the school itself, so there the school name is edited.
  const pickedBranch = branchState.branch;
  const otherBranch = branchState.multi && pickedBranch && !pickedBranch.is_main ? pickedBranch : null;
  const editingBranch = !!otherBranch;
  const shownName = otherBranch ? otherBranch.name : org.name;
  const [name, setName] = useState(shownName);
  const [pin, setPin] = useState("");
  const [phone, setPhone] = useState(org.emergency_phone ?? "");
  useEffect(() => setName(shownName), [shownName]);
  useEffect(() => setPhone(org.emergency_phone ?? ""), [org.emergency_phone]);

  const saveEmergencyLine = useServerFn(saveOrgEmergencyLine);
  const rename = useServerFn(renameSchool);
  const nameChanged = name.trim() !== shownName;
  const save = useMutation({
    mutationFn: async () => {
      if (nameChanged) {
        if (name.trim().length < 2) throw new Error("Enter the school's name.");
        await rename({
          data: {
            name: name.trim(),
            pin,
            branchId: otherBranch ? otherBranch.id : null,
          },
        });
      }
      // The line is encrypted server-side, so it never travels to the database
      // as plain text from the browser.
      await saveEmergencyLine({ data: { phone: phone.trim() } });
    },
    onSuccess: () => {
      setPin("");
      queryClient.invalidateQueries({ queryKey: ["me"] });
      queryClient.invalidateQueries({ queryKey: ["schools"] });
      toast.success(nameChanged ? "Name updated" : "Profile updated");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  const dirty = nameChanged || (phone.trim() || null) !== (org.emergency_phone ?? null);

  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg font-bold">
        {editingBranch ? "Branch profile" : `${terms.label} profile`}
      </h2>
      {editingBranch && (
        <p className="text-sm text-muted-foreground">
          Showing {otherBranch!.name}, the branch you picked in the header.
        </p>
      )}
      {branchState.multi && !pickedBranch && (
        <p className="text-sm text-muted-foreground">
          This is the school name. Pick one of your branches in the header to see and rename that
          branch on its own.
        </p>
      )}
      <form
        className="mt-4 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field
          label={editingBranch ? "Branch name" : `${terms.label} name`}
          hint={
            nameChanged
              ? "A name change needs the 4-digit code from Security. Change it as often as you need."
              : undefined
          }
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        {nameChanged && (
          <Field label="4-digit edit code" hint="The code you set under Settings, Security.">
            <Input
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
        )}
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
          <Button
            type="submit"
            disabled={!dirty || save.isPending || (nameChanged && pin.length !== 4)}
          >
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
          parent_app?: {
            allow_driver_calls?: boolean;
            allow_attendant_calls?: boolean;
            physical_card_price?: number;
          };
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
        cardPrice:
          typeof savedCalls?.physical_card_price === "number"
            ? savedCalls.physical_card_price
            : 0,
        calendar: row?.school_calendar ?? {},
        available: row?.school_calendar != null,
      };
    },
  });

  const [allowDriver, setAllowDriver] = useState(true);
  const [allowAttendant, setAllowAttendant] = useState(true);
  const [closesAt, setClosesAt] = useState("15:00");
  const [cardPrice, setCardPrice] = useState(0);
  useEffect(() => {
    if (!settings.data) return;
    setAllowDriver(settings.data.allowDriver);
    setAllowAttendant(settings.data.allowAttendant);
    setClosesAt(settings.data.closesAt);
    setCardPrice(settings.data.cardPrice);
  }, [settings.data]);

  const saveParentApp = useServerFn(saveParentAppSettings);
  const save = useMutation({
    mutationFn: () =>
      saveParentApp({
        data: {
          allowDriver,
          allowAttendant,
          closesAt,
          cardPrice,
        },
      }),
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

      <div className="mt-4 max-w-xs space-y-1.5">
        <Field label="Physical card price (₦)">
          <Input
            type="number"
            min={0}
            step={100}
            inputMode="numeric"
            value={cardPrice}
            onChange={(e) => setCardPrice(Math.max(0, Number(e.target.value) || 0))}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          Parents ask for a physical GoGuard Pass from their Settings, for anyone who has no phone
          or cannot always carry one. The amount shows on the request button, so tapping it means
          the parent agrees to this price. Set 0 to not offer physical cards.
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
    onError: (e) => toast.error(friendlyError(e)),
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

/* -------------------------------- Support -------------------------------- */

type ChatTurn = { role: "user" | "assistant"; content: string };

const SUPPORT_STARTERS = [
  "How do I add a new pupil?",
  "Why can't I add another bus?",
  "How does the gate scanner work?",
  "What does my plan include?",
  "How do parents get alerts?",
];

/**
 * The support chat. It answers from GoGuard's own product map plus this
 * school's plan and counts, and it cannot change anything: billing, deletions
 * and account changes stay with the administrator. That limit is stated to the
 * admin and enforced on the server (the function has no write path).
 */
function Support() {
  const ask = useServerFn(askSupport);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns, pending]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || pending) return;
    const next: ChatTurn[] = [...turns, { role: "user", content: question }];
    setTurns(next);
    setDraft("");
    setPending(true);
    try {
      const res = await ask({ data: { message: question, history: turns.slice(-12) } });
      setTurns([
        ...next,
        {
          role: "assistant",
          content: res.ok ? res.reply : res.error,
        },
      ]);
    } catch {
      setTurns([
        ...next,
        {
          role: "assistant",
          content: "I couldn't reach support just now. Please try again, or email admin@goguard.ng.",
        },
      ]);
    }
    setPending(false);
  };

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-bold">Support</h2>
        <p className="text-sm text-muted-foreground">
          Ask anything about GoGuard or your school's plan. The assistant can see this school's plan
          and usage, but it can't change anything. Billing, deletions and accounts stay with you.
        </p>
      </div>

      <div className="rounded-3xl border bg-card">
        <div className="max-h-[26rem] min-h-40 space-y-3 overflow-y-auto p-5">
          {turns.length === 0 && !pending && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Hello. What would you like to do today? Try one of these:
              </p>
              <div className="flex flex-wrap gap-2">
                {SUPPORT_STARTERS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => void send(question)}
                    className="rounded-full border px-3 py-1.5 text-sm hover:bg-accent"
                  >
                    {question}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn, index) => (
            <div
              key={`${turn.role}-${index}`}
              className={cn("flex", turn.role === "user" ? "justify-end" : "justify-start")}
            >
              <p
                className={cn(
                  "max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm",
                  turn.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-foreground",
                )}
              >
                {turn.content}
              </p>
            </div>
          ))}

          {pending && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Guard is typing…
            </p>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
          className="flex items-center gap-2 border-t p-3"
        >
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask about pupils, buses, billing, alerts…"
            aria-label="Your question"
            maxLength={1500}
          />
          <Button type="submit" disabled={pending || !draft.trim()} aria-label="Send question">
            <Send className="size-4" />
          </Button>
        </form>
      </div>

      <p className="text-xs text-muted-foreground">
        Answers come from GoGuard's help information and your own figures. For account problems the
        assistant cannot fix, email admin@goguard.ng.
      </p>
    </section>
  );
}
