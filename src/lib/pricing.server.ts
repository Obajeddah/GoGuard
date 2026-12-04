// Server-only: pricing configuration, school counts and subscription rows.
// Load with `await import()` from server function handlers.
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  DEFAULT_PRICING,
  DEFAULT_COMMISSION,
  normalisePricingConfig,
  normaliseCommissionConfig,
  quoteSubscription,
  type BillingCycle,
  type CommissionConfig,
  type CostRates,
  type PricingConfig,
  type PupilTier,
  type SubscriptionQuote,
} from "@/lib/pricing-engine";

/**
 * An untyped client for the newer finance tables, which are not in the
 * generated Supabase types yet. Rows are narrowed by hand below.
 */
export type FinanceDb = SupabaseClient;

export function financeDb(): FinanceDb {
  return supabaseAdmin as unknown as FinanceDb;
}

interface TierRow {
  plan: string;
  min_pupils: number;
  max_pupils: number;
  label: string;
  amount_naira: number;
}

interface SettingRow {
  key: string;
  value: Record<string, unknown>;
}

/**
 * Reads the live price table. Falls back to the proposed launch prices when the
 * table is missing or empty, so a bill is never blocked by a database issue.
 */
export async function loadPricingConfig(db: FinanceDb = financeDb()): Promise<PricingConfig> {
  try {
    const [tiers, settings] = await Promise.all([
      db
        .from("pricing_tiers")
        .select("plan,min_pupils,max_pupils,label,amount_naira")
        .eq("is_active", true),
      db.from("pricing_settings").select("key,value"),
    ]);
    const rows = ((tiers.data ?? []) as TierRow[]).filter(
      (row) => row.plan === "basic" || row.plan === "standard" || row.plan === "pro",
    );
    if (rows.length === 0) return normalisePricingConfig(null, null);

    const byBand = new Map<string, PupilTier>();
    for (const row of rows) {
      const key = `${row.min_pupils}-${row.max_pupils}`;
      const existing = byBand.get(key) ?? {
        id: `pupils-${key}`,
        minPupils: row.min_pupils,
        maxPupils: row.max_pupils,
        label: row.label,
        amounts: { ...(DEFAULT_PRICING.tiers[0]?.amounts ?? { basic: 0, standard: 0, pro: 0 }) },
      };
      existing.amounts[row.plan as keyof PupilTier["amounts"]] = row.amount_naira;
      byBand.set(key, existing);
    }

    const extras = ((settings.data ?? []) as SettingRow[]).find((s) => s.key === "extras")?.value;
    const rates = ((settings.data ?? []) as SettingRow[]).find(
      (s) => s.key === "cost_rates",
    )?.value;
    const stored: Partial<PricingConfig> = { ...(extras as Partial<PricingConfig> | undefined) };
    if (rates) stored.costRates = rates as unknown as CostRates;
    return normalisePricingConfig(stored, [...byBand.values()]);
  } catch {
    return normalisePricingConfig(null, null);
  }
}

/**
 * Reads the live commission configuration from `pricing_settings`.
 * Falls back to defaults when the row is missing or unreadable.
 */
export async function loadCommissionConfig(
  db: FinanceDb = financeDb(),
): Promise<CommissionConfig> {
  try {
    const { data } = await db
      .from("pricing_settings")
      .select("key,value")
      .eq("key", "commission")
      .maybeSingle();
    const row = data as { key: string; value: Record<string, unknown> } | null;
    return normaliseCommissionConfig((row?.value ?? null) as Partial<CommissionConfig> | null);
  } catch {
    return normaliseCommissionConfig(null);
  }
}

/**
 * Writes a new commission configuration and logs the change via
 * `pricing_change_log`, following the existing audit pattern.
 */
export async function saveCommissionConfig(
  db: FinanceDb,
  config: CommissionConfig,
  actor: { id: string | null; email: string | null },
  reason: string | null,
  previous: CommissionConfig | null,
): Promise<void> {
  const { error } = await db.from("pricing_settings").upsert(
    { key: "commission", value: config as unknown as Record<string, unknown>, updated_at: new Date().toISOString() },
    { onConflict: "key" },
  );
  if (error) throw new Error(`Failed to save commission config: ${error.message}`);
  await logPricingChange(db, {
    actorId: actor.id,
    actorEmail: actor.email,
    subject: "commission_config",
    previous: previous ?? null,
    next: config,
    reason,
  });
}

export interface OrgFleetCounts {
  branches: number;
  pupilsTotal: number;
  pupilsActive: number;
  busesTotal: number;
  busesActive: number;
}

/**
 * Counts what a school actually runs. Pupils are counted from enrolment
 * records: withdrawn, graduated and archived pupils are excluded, and parents
 * are never counted as pupils. A missing pupil_status column (older database)
 * simply counts every enrolment.
 */
export async function countOrgFleet(db: FinanceDb, orgId: string): Promise<OrgFleetCounts> {
  const [branches, buses, pupils, activePupils, activeBuses] = await Promise.all([
    db.from("branches").select("id", { count: "exact", head: true }).eq("org_id", orgId),
    db.from("buses").select("id", { count: "exact", head: true }).eq("org_id", orgId),
    db.from("members").select("id", { count: "exact", head: true }).eq("org_id", orgId),
    db
      .from("members")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("pupil_status", "active"),
    db
      .from("buses")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", true),
  ]);

  const pupilsTotal = pupils.count ?? 0;
  const busesTotal = buses.count ?? 0;
  return {
    branches: Math.max(1, branches.count ?? 1),
    pupilsTotal,
    // Falls back to every enrolment when the status column is not there yet.
    pupilsActive: activePupils.error ? pupilsTotal : (activePupils.count ?? pupilsTotal),
    busesTotal,
    busesActive: activeBuses.error ? busesTotal : (activeBuses.count ?? busesTotal),
  };
}

export interface BranchPupilCounts {
  /** Active pupils at the headquarters (main) branch. */
  main: number;
  /** Active pupils at each branch after the main one, in branch order. */
  extras: number[];
}

/**
 * Active pupils per branch. Each branch of a Pro school is priced on its own
 * pupils, and the plan's pupil capacity is the sum of those bands.
 */
export async function countBranchPupils(
  db: FinanceDb,
  orgId: string,
): Promise<BranchPupilCounts> {
  try {
    const [{ data: branches }, members] = await Promise.all([
      db.from("branches").select("id,is_main").eq("org_id", orgId),
      db.from("members").select("branch_id,pupil_status").eq("org_id", orgId),
    ]);
    const list = (branches ?? []) as { id: string; is_main: boolean }[];
    const rows = (members.data ?? []) as {
      branch_id: string | null;
      pupil_status?: string | null;
    }[];
    // A missing pupil_status column counts every enrolment, as countOrgFleet does.
    const active = members.error
      ? rows
      : rows.filter((row) => (row.pupil_status ?? "active") === "active");
    const countFor = (id: string | null) =>
      active.filter((row) => row.branch_id === id).length;
    const mainBranch = list.find((branch) => branch.is_main) ?? list[0] ?? null;
    const unassigned = active.filter((row) => !row.branch_id).length;
    return {
      main: (mainBranch ? countFor(mainBranch.id) : 0) + unassigned,
      extras: list
        .filter((branch) => branch.id !== mainBranch?.id)
        .map((branch) => countFor(branch.id)),
    };
  } catch {
    return { main: 0, extras: [] };
  }
}

export interface OrgSubscriptionRow {
  org_id: string;
  plan: string;
  pupil_capacity: number;
  included_buses: number;
  extra_schools: number;
  monthly_naira: number;
  termly_naira: number;
  billing_cycle: BillingCycle;
  status: string;
  current_period_start: string | null;
  current_period_end: string | null;
  next_billing_date: string | null;
  grace_until: string | null;
  notes: string | null;
}

export async function loadSubscription(
  db: FinanceDb,
  orgId: string,
): Promise<OrgSubscriptionRow | null> {
  try {
    const { data } = await db
      .from("org_subscriptions")
      .select(
        "org_id,plan,pupil_capacity,included_buses,extra_schools,monthly_naira,termly_naira,billing_cycle,status,current_period_start,current_period_end,next_billing_date,grace_until,notes",
      )
      .eq("org_id", orgId)
      .maybeSingle();
    return (data as OrgSubscriptionRow | null) ?? null;
  } catch {
    return null;
  }
}

/** The price a school should be paying now, from the configured table. */
export function currentSubscriptionPrice(
  config: PricingConfig,
  input: {
    plan: "basic" | "standard" | "pro";
    pupils: number;
    branches: number;
    buses: number;
    cycle?: BillingCycle;
  },
): SubscriptionQuote {
  return quoteSubscription(config, {
    plan: input.plan,
    pupils: input.pupils,
    schools: input.branches,
    buses: input.buses,
    cycle: input.cycle,
  });
}

/** Writes one audit line. Failures never block the change that was saved. */
export async function logPricingChange(
  db: FinanceDb,
  entry: {
    actorId: string | null;
    actorEmail: string | null;
    subject: string;
    previous: unknown;
    next: unknown;
    reason: string | null;
  },
): Promise<void> {
  try {
    await db.from("pricing_change_log").insert({
      actor_id: entry.actorId,
      actor_email: entry.actorEmail,
      subject: entry.subject,
      previous_value: entry.previous ?? null,
      new_value: entry.next ?? null,
      reason: entry.reason,
    });
  } catch (error) {
    console.error("[pricing] audit log", error);
  }
}

/**
 * Whether a new enrolment may be added. A school past its purchased capacity
 * keeps working: existing children, gate scanning and transport alerts are
 * never touched. New pupils wait only after the configured grace period.
 */
export async function checkEnrolmentCapacity(
  orgId: string,
  adding: number,
): Promise<{ allowed: boolean; message: string }> {
  try {
    const db = financeDb();
    const sub = await loadSubscription(db, orgId);
    if (!sub) return { allowed: true, message: "" };
    if (sub.status === "cancelled") return { allowed: true, message: "" };
    const fleet = await countOrgFleet(db, orgId);
    if (fleet.pupilsActive + Math.max(1, adding) <= sub.pupil_capacity)
      return { allowed: true, message: "" };
    const graceEnds = sub.grace_until ? new Date(`${sub.grace_until}T23:59:59`).getTime() : null;
    if (graceEnds === null || graceEnds > Date.now())
      return {
        allowed: true,
        message:
          "This school is at its pupil capacity. Please contact the school office about the plan.",
      };
    return {
      allowed: false,
      message:
        "This school has reached the number of pupils its plan covers, so new registration is paused. Please ask the school office to upgrade the plan. Children already registered are not affected.",
    };
  } catch {
    // Never block a family because a billing table could not be read.
    return { allowed: true, message: "" };
  }
}
