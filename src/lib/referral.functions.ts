import { createServerFn } from "@tanstack/react-start";
import { addMonths } from "date-fns";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { planOf } from "@/lib/billing";

/**
 * Referrals and the onboarding free month.
 *
 * Points are earned from use, never from signing up, because a sign-up costs
 * nothing to fake. A school that runs the gate or the bus in a month has used
 * GoGuard that month, and that month is what earns.
 *
 * A session is three months of real use, and three sessions are one point, so
 * one point is one free term (three months).
 *  - Your own school: one session = 0.33 point. Three sessions, nine months of
 *    running the gate or the bus, earn a free term.
 *  - A school you brought: one session = 0.33 point too. One school doing three
 *    sessions, or three schools doing one session each, pays the same point.
 *    Each school you brought can do three sessions for you once, then it stops.
 *
 * Two things keep it honest. Only a school on Standard or Pro counts: a Basic
 * school earns nothing, because the reward is for bringing a school that pays
 * for the product. And points start from the day a school was invited, so its
 * earlier activity can never be claimed afterwards. A school on the referrer's
 * own email domain earns nothing either, which stops a group paying itself.
 *
 * Points, codes and the ledger live in the settings block every school already
 * has (`organizations.school_calendar.referrals`), so no migration is needed.
 * The ledger holds one row per school-month, which is what makes a number
 * impossible to mint twice by refreshing a page.
 */

const SESSION_MONTHS = 3;
const OWN_PER_SESSION = 1 / 3;
const INVITE_PER_SESSION = 1 / 3;
/** Points a month of use is worth, per school. */
const OWN_PER_MONTH = OWN_PER_SESSION / SESSION_MONTHS;
const INVITE_PER_MONTH = INVITE_PER_SESSION / SESSION_MONTHS;
/** One school you brought pays for three sessions once, then it stops. */
const INVITED_MONTHS_CAP = SESSION_MONTHS * 3;
/** What one point buys. */
const TERM_MONTHS = 3;
const LOOKBACK_MONTHS = 24;

const round2 = (value: number) => Math.round(value * 100) / 100;
const monthOf = (value: string | Date): string => {
  const d = new Date(value);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

interface LedgerEntry {
  /** `own:<org>:<month>`, `invite:<org>:<month>` or `legacy`. */
  key: string;
  at: string;
  points: number;
}

interface ReferralState {
  code?: string;
  /** Balance, kept in step so older screens still read a sensible number. */
  points?: number;
  invites?: { email: string; at: string }[];
  ledger?: LedgerEntry[];
  spent?: number;
  redeemed?: { at: string; months: number }[];
}

type Calendar = Record<string, unknown>;

function calendarOf(value: unknown): Calendar {
  return (value ?? {}) as Calendar;
}

function referralsOf(calendar: Calendar): ReferralState {
  return (calendar["referrals"] ?? {}) as ReferralState;
}

function newCode(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
}

/** Public shape of a school's referral summary. */
export interface ReferralSummary {
  code: string;
  points: number;
  invited: number;
  /** Months of real use that counted, for the progress line. */
  ownMonths: number;
  inviteMonths: number;
  termMonths: number;
}

async function adminTools(context: { supabase: any; userId: string; claims: unknown }) {
  const { requireAdmin } = await import("@/lib/staff-guard.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = await requireAdmin(context.supabase, context.userId, context.claims);
  return { admin, supabaseAdmin };
}

type OrgRow = {
  id: string;
  name: string;
  admin_email: string | null;
  created_at: string;
  email_domain?: string | null;
  plan?: string;
};

/**
 * Which months each school actually used GoGuard: a month with at least one
 * gate scan or one bus log. Reading the logs once for every school involved
 * keeps this to two queries, whatever the number of referrals.
 */
async function monthsInUse(orgIds: string[]): Promise<Map<string, Set<string>>> {
  const months = new Map<string, Set<string>>();
  if (!orgIds.length) return months;
  const from = new Date();
  from.setUTCMonth(from.getUTCMonth() - LOOKBACK_MONTHS, 1);
  from.setUTCHours(0, 0, 0, 0);
  const since = from.toISOString();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const [{ data: gates }, { data: rides }] = await Promise.all([
    supabaseAdmin
      .from("gate_logs")
      .select("org_id, timestamp")
      .in("org_id", orgIds)
      .gte("timestamp", since)
      .order("timestamp", { ascending: false })
      .limit(5000),
    supabaseAdmin
      .from("pupil_bus_logs")
      .select("org_id, timestamp")
      .in("org_id", orgIds)
      .gte("timestamp", since)
      .order("timestamp", { ascending: false })
      .limit(5000),
  ]);

  for (const row of [...(gates ?? []), ...(rides ?? [])]) {
    if (!row.org_id || !row.timestamp) continue;
    const set = months.get(row.org_id) ?? new Set<string>();
    set.add(monthOf(row.timestamp));
    months.set(row.org_id, set);
  }
  return months;
}

/**
 * Works out the school's points from the ledger plus this month's activity, and
 * writes anything new back. Anything already credited is skipped by key, so the
 * same month can never pay twice.
 */
async function computePoints(input: {
  org: OrgRow & { school_calendar?: unknown };
  referrals: ReferralState;
  supabaseAdmin: any;
}): Promise<{ referrals: ReferralState; summary: Omit<ReferralSummary, "code">; changed: boolean }> {
  const { org, supabaseAdmin } = input;
  const stored = input.referrals;
  const invites = stored.invites ?? [];

  // Only schools that registered with an invite, and only from the day of the
  // invite, so activity from before it never counts.
  const emails = [...new Set(invites.map((invite) => invite.email.trim().toLowerCase()))];
  const invited: { org: OrgRow; from: string }[] = [];
  if (emails.length) {
    const { data } = await supabaseAdmin
      .from("organizations")
      .select("id, name, admin_email, created_at, email_domain, plan")
      .in("admin_email", emails)
      .limit(50);
    const ownDomain = (
      org.email_domain ??
      org.admin_email?.split("@")[1] ??
      ""
    ).toLowerCase();
    for (const row of (data ?? []) as OrgRow[]) {
      if (row.id === org.id) continue;
      const invite = invites.find(
        (entry) => entry.email.trim().toLowerCase() === (row.admin_email ?? "").toLowerCase(),
      );
      if (!invite) continue;
      // A school on your own email domain is your group, not a referral.
      const domain = (row.admin_email?.split("@")[1] ?? "").toLowerCase();
      if (ownDomain && domain === ownDomain) continue;
      // Basic is the entry plan, so it earns the school that shared the link
      // nothing. Standard, Pro and Pro without buses all count.
      if (planOf((row as OrgRow & { plan?: string }).plan) === "basic") continue;
      if (new Date(row.created_at).getTime() < new Date(invite.at).getTime() - 86_400_000) continue;
      // Count from whichever came later: the invite, or the school's first day.
      const from = new Date(invite.at) > new Date(row.created_at) ? invite.at : row.created_at;
      invited.push({ org: row, from: monthOf(from) });
    }
  }

  const months = await monthsInUse([org.id, ...invited.map((entry) => entry.org.id)]);
  const ledger: LedgerEntry[] = [...(stored.ledger ?? [])];
  const seen = new Set(ledger.map((entry) => entry.key));
  let changed = false;

  const credit = (key: string, points: number) => {
    if (seen.has(key) || points <= 0) return;
    seen.add(key);
    ledger.push({ key, at: new Date().toISOString(), points: Math.round(points * 10_000) / 10_000 });
    changed = true;
  };

  // First run after launch: whatever the old scheme had banked stays banked.
  if (!stored.ledger && Number(stored.points) > 0) credit("legacy", Math.max(0, Number(stored.points)));

  const ownMonths = [...(months.get(org.id) ?? [])].sort();
  for (const month of ownMonths) credit(`own:${org.id}:${month}`, OWN_PER_MONTH);

  let inviteMonths = 0;
  for (const entry of invited) {
    const usable = [...(months.get(entry.org.id) ?? [])]
      .filter((month) => month >= entry.from)
      .sort()
      .slice(0, INVITED_MONTHS_CAP);
    inviteMonths += usable.length;
    for (const month of usable) credit(`invite:${entry.org.id}:${month}`, INVITE_PER_MONTH);
  }

  const earned = ledger.reduce((sum, entry) => sum + entry.points, 0);
  const spent = Math.max(0, Number(stored.spent) || 0);
  const points = Math.max(0, round2(earned - spent));
  const next: ReferralState = { ...stored, ledger, spent, points };

  return {
    referrals: next,
    changed: changed || !stored.ledger,
    summary: {
      points,
      invited: invited.length,
      ownMonths: ownMonths.length,
      inviteMonths,
      termMonths: TERM_MONTHS,
    },
  };
}

/**
 * The school's referral code and points. Any administrator can see it and share
 * it; the code is made the first time it is needed and then never changes.
 */
export const getReferral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReferralSummary> => {
    const { admin, supabaseAdmin } = await adminTools(context);
    const { data: org, error } = await supabaseAdmin
      .from("organizations")
      .select("*")
      .eq("id", admin.orgId)
      .maybeSingle();
    if (error || !org) throw new Error("Couldn't load your referral link. Please try again.");
    const row = org as unknown as OrgRow & { school_calendar?: unknown };
    const calendar = calendarOf(row?.school_calendar);
    const referrals = referralsOf(calendar);

    let code = referrals.code;
    if (!code || !/^[A-Z0-9]{6,12}$/.test(code)) code = newCode();

    const computed = await computePoints({ org: row, referrals, supabaseAdmin });
    const next = computed.referrals;
    const codeChanged = referrals.code !== code;
    if (computed.changed || codeChanged) {
      const { error: saveError } = await supabaseAdmin
        .from("organizations")
        .update({ school_calendar: { ...calendar, referrals: { ...next, code } } } as never)
        .eq("id", admin.orgId);
      if (saveError) throw new Error("Couldn't save your points just now. Please try again.");
    }

    return { code, ...computed.summary };
  });

/**
 * A school that registered with a code simply joins the referrer's list. It
 * earns nothing yet: points start the first month the new school actually runs
 * the gate or the bus. A wrong code never blocks a sign-up.
 */
export const claimReferral = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        code: z.string().trim().min(6).max(12),
        email: z.string().trim().email(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const code = data.code.trim().toUpperCase();
    const email = data.email.trim().toLowerCase();
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: rows, error } = await supabaseAdmin
        .from("organizations")
        .select("id, admin_email, school_calendar")
        .eq("school_calendar->referrals->>code", code)
        .limit(1);
      if (error || !rows?.length) return { ok: false };
      const row = rows[0] as unknown as {
        id: string;
        admin_email: string | null;
        school_calendar?: unknown;
      };
      // A school cannot bring itself.
      if ((row.admin_email ?? "").toLowerCase() === email) return { ok: false };
      const calendar = calendarOf(row.school_calendar);
      const referrals = referralsOf(calendar);
      const invites = referrals.invites ?? [];
      if (invites.some((invite) => invite.email.toLowerCase() === email)) return { ok: true };
      const { error: saveError } = await supabaseAdmin
        .from("organizations")
        .update({
          school_calendar: {
            ...calendar,
            referrals: {
              ...referrals,
              invites: [...invites, { email, at: new Date().toISOString() }],
            },
          },
        } as never)
        .eq("id", row.id);
      return { ok: !saveError };
    } catch {
      return { ok: false };
    }
  });

/**
 * Turns one point into one free term. A school that is paid up has the term
 * added to its paid period; a school inside a free month has it added to that;
 * a school whose plan has lapsed starts a free term from today.
 */
export const redeemReferralPoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ points: number; until: string }> => {
    const { admin, supabaseAdmin } = await adminTools(context);
    const { data: org, error } = await supabaseAdmin
      .from("organizations")
      .select("*")
      .eq("id", admin.orgId)
      .maybeSingle();
    if (error || !org) throw new Error("Couldn't load your points. Please try again.");
    const row = org as unknown as OrgRow & {
      trial_ends_at: string | null;
      paid_until: string | null;
      school_calendar?: unknown;
    };
    const calendar = calendarOf(row.school_calendar);
    const referrals = referralsOf(calendar);
    const computed = await computePoints({ org: row, referrals, supabaseAdmin });
    const points = computed.summary.points;
    if (points < 1)
      throw new Error(
        "One point is a free term. Keep using GoGuard, or bring a school along, until you reach it.",
      );

    const now = new Date();
    const paidUntil = row.paid_until ? new Date(row.paid_until) : null;
    const trialUntil = row.trial_ends_at ? new Date(row.trial_ends_at) : null;
    let update: Record<string, unknown>;
    let until: Date;
    if (paidUntil && paidUntil > now) {
      until = addMonths(paidUntil, TERM_MONTHS);
      update = { paid_until: until.toISOString() };
    } else if (trialUntil && trialUntil > now) {
      until = addMonths(trialUntil, TERM_MONTHS);
      update = { trial_ends_at: until.toISOString() };
    } else {
      until = addMonths(now, TERM_MONTHS);
      update = { trial_ends_at: until.toISOString() };
    }

    const next: ReferralState = {
      ...computed.referrals,
      spent: Math.max(0, Number(computed.referrals.spent) || 0) + 1,
      points: round2(points - 1),
      redeemed: [
        ...(computed.referrals.redeemed ?? []),
        { at: now.toISOString(), months: TERM_MONTHS },
      ],
    };
    const { error: saveError } = await supabaseAdmin
      .from("organizations")
      .update({
        ...update,
        school_calendar: { ...calendar, referrals: next },
      } as never)
      .eq("id", admin.orgId);
    if (saveError) throw new Error("Couldn't use that point just now. Please try again.");
    return { points: next.points ?? 0, until: until.toISOString() };
  });

/**
 * Gives a newly registered school its onboarding month. Runs once per school:
 * the settings block remembers it, so it can never be claimed twice, and a
 * school that has already paid is left alone.
 */
export const startOnboardingMonth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ started: boolean }> => {
    // Deliberately lighter than the other admin checks: a school straight out of
    // signup has not finished two-step yet, and the promo must not wait for it.
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) return { started: false };
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("org_id")
      .eq("id", context.userId)
      .maybeSingle();
    if (!profile?.org_id) return { started: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const orgId = profile.org_id;
    const { data: org, error } = await supabaseAdmin
      .from("organizations")
      .select("*")
      .eq("id", orgId)
      .maybeSingle();
    if (error || !org) return { started: false };
    const row = org as unknown as {
      trial_ends_at: string | null;
      paid_until: string | null;
      school_calendar?: unknown;
    };
    const calendar = calendarOf(row.school_calendar);
    if (calendar["onboarding_month_started_at"]) return { started: false };
    if (row.paid_until && new Date(row.paid_until) > new Date()) return { started: false };
    if (row.trial_ends_at && new Date(row.trial_ends_at) > new Date()) return { started: false };
    const until = addMonths(new Date(), 1);
    const { error: saveError } = await supabaseAdmin
      .from("organizations")
      .update({
        trial_ends_at: until.toISOString(),
        school_calendar: {
          ...calendar,
          onboarding_month_started_at: new Date().toISOString(),
        },
      } as never)
      .eq("id", orgId);
    return { started: !saveError };
  });

/** The link a school shares. Kept here so every screen builds the same one. */
export function referralLink(code: string, origin?: string): string {
  const base = (origin ?? (typeof window === "undefined" ? "" : window.location.origin)).replace(
    /\/$/,
    "",
  );
  return `${base}/signup?ref=${encodeURIComponent(code)}`;
}
