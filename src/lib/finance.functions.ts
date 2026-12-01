import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { includedBuses } from "@/lib/billing";
import {
  allocatedCostsNaira,
  addMonthsToMonth,
  capacityLevel,
  directCostsNaira,
  monthStart,
  normalisePricingConfig,
  planLabel,
  profitability,
  quoteSubscription,
  tierFor,
  type BillingCycle,
  type CostRates,
  type PricingConfig,
  type PricingPlanId,
} from "@/lib/pricing-engine";
import type { FinanceDb, OrgSubscriptionRow } from "@/lib/pricing.server";

/* ------------------------------- Types -------------------------------- */

type Ok<T> = { ok: true; data: T };
type Fail = { ok: false; error: string };
type Result<T> = Ok<T> | Fail;

type Plan = PricingPlanId;
const PLAN_VALUES = ["basic", "standard", "pro"] as const;

interface OrgRow {
  id: string;
  name: string;
  plan: string;
  paid_until: string | null;
  trial_ends_at: string | null;
}
interface BranchRow {
  org_id: string;
}
interface BusRow {
  org_id: string;
  is_active?: boolean;
}
interface MemberRow {
  org_id: string;
  pupil_status?: string;
}
interface PaymentRow {
  org_id: string;
  amount_kobo: number;
  paid_at: string | null;
  plan: string;
}
interface ExpenseRow {
  id: string;
  name: string;
  category: "fixed" | "variable";
  provider: string | null;
  amount_naira: number;
  currency: string;
  paid_on: string;
  period_start: string | null;
  period_end: string | null;
  is_recurring: boolean;
  description: string | null;
  archived_at: string | null;
  created_at: string;
}
interface UsageRow {
  org_id: string;
  month: string;
  pupils_active: number;
  parent_accounts: number;
  buses_active: number;
  buses_total: number;
  gps_minutes: number;
  gps_updates: number;
  journeys: number;
  journey_minutes: number;
  tracking_interruptions: number;
  push_sent: number;
  sms_sent: number;
  whatsapp_sent: number;
  notification_failures: number;
  db_bytes: number;
  file_bytes: number;
  api_requests: number;
  background_jobs: number;
}
interface SnapshotRow {
  org_id: string;
  month: string;
  plan: string | null;
  pupils_active: number;
  buses_active: number;
  invoiced_naira: number;
  collected_naira: number;
  outstanding_naira: number;
  recognised_revenue_naira: number;
  direct_costs_naira: number;
  allocated_costs_naira: number;
  operating_contribution_naira: number;
  operating_result_naira: number;
  contribution_margin: number;
  operating_margin: number;
}

export interface SchoolFinance {
  orgId: string;
  name: string;
  plan: Plan;
  planLabel: string;
  pupils: number;
  pupilsTotal: number;
  capacity: number;
  capacityPercent: number;
  buses: number;
  branches: number;
  monthlyNaira: number;
  invoicedNaira: number;
  collectedNaira: number;
  outstandingNaira: number;
  recognisedNaira: number;
  directNaira: number;
  allocatedNaira: number;
  contributionNaira: number;
  operatingResultNaira: number;
  operatingMargin: number;
  paymentStatus: "paid" | "partial" | "outstanding" | "free";
  billingCycle: BillingCycle;
  graceUntil: string | null;
  /** Date the school is paid up to on its own record, plan or not. */
  paidUntil: string | null;
  nextBillingDate: string | null;
  snapshot: boolean;
}

export interface FinanceOverview {
  month: string;
  configured: boolean;
  cards: {
    schools: number;
    pupils: number;
    buses: number;
    mrrNaira: number;
    collectedNaira: number;
    outstandingNaira: number;
    expensesNaira: number;
    contributionNaira: number;
    operatingMargin: number;
    avgRevenuePerSchoolNaira: number;
  };
  trends: {
    month: string;
    collectedNaira: number;
    expensesNaira: number;
    contributionNaira: number;
  }[];
  planMix: { plan: Plan; label: string; schools: number; revenueNaira: number }[];
  pupilGrowth: { month: string; pupils: number }[];
  busGrowth: { month: string; buses: number }[];
  schools: SchoolFinance[];
}

/* --------------------- Lazy server-only access ------------------------ */

// The finance tables and the service-role client are server-only, so they are
// loaded on demand inside handlers and never bundled for the browser.
type PricingServer = typeof import("@/lib/pricing.server");
let pricingModule: Promise<PricingServer> | undefined;
function pricingServer(): Promise<PricingServer> {
  pricingModule ??= import("@/lib/pricing.server");
  return pricingModule;
}
const financeClient = async (): Promise<FinanceDb> => (await pricingServer()).financeDb();
const loadConfig = async (db: FinanceDb): Promise<PricingConfig> =>
  (await pricingServer()).loadPricingConfig(db);
const loadOrgSubscription = async (db: FinanceDb, orgId: string) =>
  (await pricingServer()).loadSubscription(db, orgId);
const countFleet = async (db: FinanceDb, orgId: string) =>
  (await pricingServer()).countOrgFleet(db, orgId);
const writePricingChange = async (
  db: FinanceDb,
  entry: Parameters<PricingServer["logPricingChange"]>[1],
): Promise<void> => (await pricingServer()).logPricingChange(db, entry);
const pricedNow = (
  config: PricingConfig,
  input: {
    plan: Plan;
    pupils: number;
    branches: number;
    buses: number;
    cycle?: BillingCycle;
  },
) =>
  quoteSubscription(config, {
    plan: input.plan,
    pupils: input.pupils,
    schools: input.branches,
    buses: input.buses,
    cycle: input.cycle,
  });

/* ------------------------------ Helpers ------------------------------- */

const planOf = (plan: string | null | undefined): Plan =>
  plan === "standard" || plan === "pro" ? plan : "basic";

const monthRange = (month: string) => {
  const start = monthStart(month);
  const next = addMonthsToMonth(start, 1);
  return { start, next };
};

async function guard(context: {
  supabase: SupabaseClient;
  userId: string;
  claims: unknown;
}): Promise<{ ok: true; email: string } | Fail> {
  try {
    const { requireSuperAdmin } = await import("@/lib/super-admin.server");
    const admin = await requireSuperAdmin(context.supabase, context.userId, context.claims);
    return { ok: true, email: admin.email };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Access denied." };
  }
}

async function safeSelect<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  try {
    const { data, error } = await query;
    if (error) return [];
    return (data ?? []) as T[];
  } catch {
    return [];
  }
}

async function loadOrgs(db: FinanceDb, orgId?: string) {
  const query = db
    .from("organizations")
    .select("id,name,plan,paid_until,trial_ends_at")
    .order("name");
  const rows = await safeSelect<OrgRow>(orgId ? query.eq("id", orgId) : query);
  return rows;
}

async function loadSubscriptions(db: FinanceDb): Promise<OrgSubscriptionRow[]> {
  return safeSelect<OrgSubscriptionRow>(
    db
      .from("org_subscriptions")
      .select(
        "org_id,plan,pupil_capacity,included_buses,extra_schools,monthly_naira,termly_naira,billing_cycle,status,current_period_start,current_period_end,next_billing_date,grace_until,notes",
      ),
  );
}

async function loadMembers(db: FinanceDb): Promise<MemberRow[]> {
  const withStatus = await db.from("members").select("org_id,pupil_status");
  if (withStatus.error) return safeSelect<MemberRow>(db.from("members").select("org_id"));
  return (withStatus.data ?? []) as MemberRow[];
}

async function loadBuses(db: FinanceDb): Promise<BusRow[]> {
  const withStatus = await db.from("buses").select("org_id,is_active");
  if (withStatus.error) return safeSelect<BusRow>(db.from("buses").select("org_id"));
  return (withStatus.data ?? []) as BusRow[];
}

interface MonthData {
  orgs: OrgRow[];
  subs: Map<string, OrgSubscriptionRow>;
  branchCount: Map<string, number>;
  pupilsActive: Map<string, number>;
  pupilsTotal: Map<string, number>;
  busesActive: Map<string, number>;
  collected: Map<string, number>;
  paymentsByOrg: Map<string, PaymentRow[]>;
  usage: Map<string, UsageRow>;
  snapshots: Map<string, SnapshotRow>;
  fixedExpensesNaira: number;
  variableExpensesNaira: number;
}

function tally(rows: { org_id: string }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) map.set(row.org_id, (map.get(row.org_id) ?? 0) + 1);
  return map;
}

async function loadMonth(db: FinanceDb, month: string): Promise<MonthData> {
  const { start, next } = monthRange(month);
  const [orgs, subs, branches, members, buses, payments, expenses, usage, snapshots] =
    await Promise.all([
      loadOrgs(db),
      loadSubscriptions(db),
      safeSelect<BranchRow>(db.from("branches").select("org_id")),
      loadMembers(db),
      loadBuses(db),
      safeSelect<PaymentRow>(
        db
          .from("payments")
          .select("org_id,amount_kobo,paid_at,plan")
          .eq("status", "success")
          .gte("paid_at", `${start}T00:00:00.000Z`)
          .lt("paid_at", `${next}T00:00:00.000Z`),
      ),
      safeSelect<ExpenseRow>(
        db
          .from("expenses")
          .select(
            "id,name,category,provider,amount_naira,currency,paid_on,period_start,period_end,is_recurring,description,archived_at,created_at",
          )
          .gte("paid_on", start)
          .lt("paid_on", next),
      ),
      safeSelect<UsageRow>(db.from("usage_months").select("*").eq("month", start)),
      safeSelect<SnapshotRow>(db.from("financial_snapshots").select("*").eq("month", start)),
    ]);

  const activeMembers = members.filter((row) => !row.pupil_status || row.pupil_status === "active");
  const collected = new Map<string, number>();
  const paymentsByOrg = new Map<string, PaymentRow[]>();
  for (const payment of payments) {
    collected.set(
      payment.org_id,
      (collected.get(payment.org_id) ?? 0) + Math.round(payment.amount_kobo / 100),
    );
    const list = paymentsByOrg.get(payment.org_id) ?? [];
    list.push(payment);
    paymentsByOrg.set(payment.org_id, list);
  }

  const liveExpenses = expenses.filter((row) => !row.archived_at);
  return {
    orgs,
    subs: new Map(subs.map((row) => [row.org_id, row])),
    branchCount: tally(branches),
    pupilsActive: tally(activeMembers),
    pupilsTotal: tally(members),
    busesActive: tally(buses.filter((bus) => bus.is_active !== false)),
    collected,
    paymentsByOrg,
    usage: new Map(usage.map((row) => [row.org_id, row])),
    snapshots: new Map(snapshots.map((row) => [row.org_id, row])),
    fixedExpensesNaira: liveExpenses
      .filter((row) => row.category === "fixed")
      .reduce((sum, row) => sum + row.amount_naira, 0),
    variableExpensesNaira: liveExpenses
      .filter((row) => row.category === "variable")
      .reduce((sum, row) => sum + row.amount_naira, 0),
  };
}

/** Every school's month, computed from recorded figures only. */
function schoolRows(config: PricingConfig, month: string, data: MonthData): SchoolFinance[] {
  const totalPupils = [...data.pupilsActive.values()].reduce((sum, n) => sum + n, 0);
  return data.orgs.map((org) => {
    const sub = data.subs.get(org.id);
    const plan = planOf(sub?.plan ?? org.plan);
    const pupils = data.pupilsActive.get(org.id) ?? 0;
    const pupilsTotal = data.pupilsTotal.get(org.id) ?? 0;
    const branches = Math.max(1, data.branchCount.get(org.id) ?? 1);
    const buses = data.busesActive.get(org.id) ?? 0;
    const cycle: BillingCycle = sub?.billing_cycle === "termly" ? "termly" : "monthly";

    const priced = quoteSubscription(config, {
      plan,
      pupils: Math.max(1, pupils),
      schools: branches,
      buses,
      cycle,
    });
    const monthlyNaira = sub?.monthly_naira ?? priced.monthlyNaira;
    const collectedNaira = data.collected.get(org.id) ?? 0;
    const usage = data.usage.get(org.id);
    const direct = usage
      ? directCostsNaira(
          {
            gpsMinutes: usage.gps_minutes,
            journeys: usage.journeys,
            pushSent: usage.push_sent,
            smsSent: usage.sms_sent,
            whatsappSent: usage.whatsapp_sent,
            fileBytes: usage.file_bytes,
          },
          config.costRates,
        ) + Math.round((collectedNaira * config.costRates.paymentProcessingPercent) / 100)
      : Math.round((collectedNaira * config.costRates.paymentProcessingPercent) / 100);
    const allocated = allocatedCostsNaira(data.fixedExpensesNaira, pupils, totalPupils);
    const result = profitability({
      invoicedNaira: monthlyNaira,
      collectedNaira,
      recognisedRevenueNaira: monthlyNaira,
      directCostsNaira: direct,
      allocatedCostsNaira: allocated,
    });

    const stored = data.snapshots.get(org.id);
    const capacity = sub?.pupil_capacity ?? priced.includedPupilCapacity;
    const paymentStatus: SchoolFinance["paymentStatus"] =
      monthlyNaira <= 0
        ? "free"
        : collectedNaira >= monthlyNaira
          ? "paid"
          : collectedNaira > 0
            ? "partial"
            : "outstanding";

    return {
      orgId: org.id,
      name: org.name,
      plan,
      planLabel: planLabel(plan),
      pupils,
      pupilsTotal,
      capacity,
      capacityPercent: capacityLevel(pupils, capacity).percent,
      buses,
      branches,
      monthlyNaira: stored?.invoiced_naira ?? monthlyNaira,
      invoicedNaira: stored?.invoiced_naira ?? monthlyNaira,
      collectedNaira: stored?.collected_naira ?? collectedNaira,
      outstandingNaira: stored?.outstanding_naira ?? result.outstandingNaira,
      recognisedNaira: stored?.recognised_revenue_naira ?? monthlyNaira,
      directNaira: stored?.direct_costs_naira ?? direct,
      allocatedNaira: stored?.allocated_costs_naira ?? allocated,
      contributionNaira: stored?.operating_contribution_naira ?? result.operatingContributionNaira,
      operatingResultNaira: stored?.operating_result_naira ?? result.operatingResultNaira,
      operatingMargin: stored ? Number(stored.operating_margin) : result.operatingMargin,
      paymentStatus,
      billingCycle: cycle,
      graceUntil: sub?.grace_until ?? null,
      paidUntil: org.paid_until ?? null,
      nextBillingDate: sub?.next_billing_date ?? null,
      snapshot: !!stored,
    };
  });
}

async function buildOverview(month: string): Promise<FinanceOverview> {
  const db = await financeClient();
  const config = await loadConfig(db);
  const data = await loadMonth(db, month);
  const schools = schoolRows(config, month, data);

  const mrrNaira = schools.reduce((sum, row) => sum + row.monthlyNaira, 0);
  const collectedNaira = schools.reduce((sum, row) => sum + row.collectedNaira, 0);
  const outstandingNaira = schools.reduce((sum, row) => sum + row.outstandingNaira, 0);
  const contributionNaira = schools.reduce((sum, row) => sum + row.contributionNaira, 0);
  const expenseTotal = data.fixedExpensesNaira + data.variableExpensesNaira;
  const recognised = schools.reduce((sum, row) => sum + row.recognisedNaira, 0);

  // Six months of real figures for the trends.
  const months = Array.from({ length: 6 }, (_, i) => addMonthsToMonth(month, i - 5));
  const history = await Promise.all(
    months.map(async (m) => {
      const range = monthRange(m);
      const [payments, expenses, snapshots] = await Promise.all([
        safeSelect<PaymentRow>(
          db
            .from("payments")
            .select("org_id,amount_kobo,paid_at,plan")
            .eq("status", "success")
            .gte("paid_at", `${range.start}T00:00:00.000Z`)
            .lt("paid_at", `${range.next}T00:00:00.000Z`),
        ),
        safeSelect<{ amount_naira: number; category: string }>(
          db
            .from("expenses")
            .select("amount_naira,category")
            .is("archived_at", null)
            .gte("paid_on", range.start)
            .lt("paid_on", range.next),
        ),
        safeSelect<SnapshotRow>(
          db
            .from("financial_snapshots")
            .select("pupils_active,buses_active,recognised_revenue_naira,direct_costs_naira")
            .eq("month", range.start),
        ),
      ]);
      const collected = payments.reduce((sum, row) => sum + Math.round(row.amount_kobo / 100), 0);
      const spend = expenses.reduce((sum, row) => sum + row.amount_naira, 0);
      return {
        month: range.start,
        collectedNaira: collected,
        expensesNaira: spend,
        contributionNaira: collected - spend,
        pupils: snapshots.reduce((sum, row) => sum + row.pupils_active, 0),
        buses: snapshots.reduce((sum, row) => sum + row.buses_active, 0),
        direct: snapshots.reduce((sum, row) => sum + row.direct_costs_naira, 0),
      };
    }),
  );

  const planMix = (["basic", "standard", "pro"] as Plan[]).map((plan) => {
    const matching = schools.filter((row) => row.plan === plan);
    return {
      plan,
      label: planLabel(plan),
      schools: matching.length,
      revenueNaira: matching.reduce((sum, row) => sum + row.monthlyNaira, 0),
    };
  });

  const currentPupils = schools.reduce((sum, row) => sum + row.pupils, 0);
  const currentBuses = schools.reduce((sum, row) => sum + row.buses, 0);
  const latest = history[history.length - 1];
  const pupilGrowth = history.map((point, index) => ({
    month: point.month,
    pupils: point.pupils > 0 ? point.pupils : index === history.length - 1 ? currentPupils : 0,
  }));
  const busGrowth = history.map((point, index) => ({
    month: point.month,
    buses: point.buses > 0 ? point.buses : index === history.length - 1 ? currentBuses : 0,
  }));

  return {
    month,
    configured: config.tiers.length > 0,
    cards: {
      schools: schools.length,
      pupils: currentPupils,
      buses: currentBuses,
      mrrNaira,
      collectedNaira,
      outstandingNaira,
      expensesNaira: expenseTotal,
      contributionNaira,
      operatingMargin:
        recognised > 0 ? Math.round((contributionNaira / recognised) * 1000) / 10 : 0,
      avgRevenuePerSchoolNaira: schools.length > 0 ? Math.round(mrrNaira / schools.length) : 0,
    },
    trends: history.map((point) => ({
      month: point.month,
      collectedNaira: point.collectedNaira,
      expensesNaira: point.expensesNaira,
      contributionNaira: point.contributionNaira,
    })),
    planMix,
    pupilGrowth,
    busGrowth,
    schools: schools.sort((a, b) => b.monthlyNaira - a.monthlyNaira),
  };
}

/* ---------------------------- Public price ---------------------------- */

export const getPublishedPricing = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ config: PricingConfig; currency: string }> => {
    const config = await loadConfig(await financeClient());
    return { config, currency: config.currency };
  },
);

/* --------------------------- School billing --------------------------- */

export interface MySubscription {
  orgId: string;
  plan: Plan;
  planLabel: string;
  pupils: number;
  capacity: number;
  capacityPercent: number;
  capacityLevel: string;
  buses: number;
  branches: number;
  /** Bus slots the school bought beyond its plan allowance. */
  extraBuses: number;
  /** Total buses the plan plus bought slots allow, across all its schools. */
  busAllowance: number;
  monthlyNaira: number;
  termlyNaira: number;
  cycle: BillingCycle;
  status: string;
  graceUntil: string | null;
  nextBillingDate: string | null;
  band: string;
  plans: {
    plan: Plan;
    label: string;
    monthlyNaira: number;
    termlyNaira: number;
    fits: boolean;
  }[];
  usage: UsageRow | null;
}

/** A school sees only its own subscription and usage, and only its admins. */
export interface MySchoolFleet {
  /** Schools on the account, including the main one. */
  branches: number;
  /** Active buses on the road. */
  buses: number;
  /** Active pupils across every school. */
  pupils: number;
  /** Active pupils at the main school. */
  mainPupils: number;
  /** Active pupils at each extra school, in branch order. */
  branchPupils: number[];
  /** Names of the extra schools, so the calculator can name them. */
  branchNames: string[];
}

/**
 * What the signed-in school runs today. The pricing calculator opens with these
 * numbers, so a school that added branches and pupils on its dashboard sees them
 * already filled in and priced before it touches the calculator.
 */
export const getMyFleet = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Result<MySchoolFleet>> => {
    try {
      const { requireAdmin } = await import("@/lib/staff-guard.server");
      const admin = await requireAdmin(context.supabase, context.userId, context.claims);
      const db = await financeClient();
      const { countOrgFleet, countBranchPupils } = await import("@/lib/pricing.server");
      const [fleet, byBranch, branches] = await Promise.all([
        countOrgFleet(db, admin.orgId),
        countBranchPupils(db, admin.orgId),
        db.from("branches").select("id,name,is_main").eq("org_id", admin.orgId),
      ]);
      const list = (branches.data ?? []) as { id: string; name: string; is_main: boolean }[];
      const main = list.find((branch) => branch.is_main) ?? list[0] ?? null;
      const extras = list.filter((branch) => branch.id !== main?.id);
      return {
        ok: true,
        data: {
          branches: Math.max(1, fleet.branches),
          buses: fleet.busesActive,
          pupils: fleet.pupilsActive,
          mainPupils: Math.max(0, byBranch.main),
          branchPupils: byBranch.extras,
          branchNames: extras.map((branch) => branch.name),
        },
      };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Couldn't read your school's numbers.",
      };
    }
  });

export const getMySubscription = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Result<MySubscription>> => {
    try {
      const { requireAdmin } = await import("@/lib/staff-guard.server");
      const admin = await requireAdmin(context.supabase, context.userId, context.claims);
      const db = await financeClient();
      const config = await loadConfig(db);
      const fleet = await countFleet(db, admin.orgId);
      const sub = await loadOrgSubscription(db, admin.orgId);
      const orgPlan = planOf(sub?.plan ?? admin.plan.effectivePlan);
      const cycle: BillingCycle = sub?.billing_cycle === "termly" ? "termly" : "monthly";
      const priced = pricedNow(config, {
        plan: orgPlan,
        pupils: Math.max(1, fleet.pupilsActive),
        branches: fleet.branches,
        buses: fleet.busesActive,
        cycle,
      });
      const rows = await safeSelect<OrgRow>(
        db
          .from("organizations")
          .select("id,name,plan,paid_until,trial_ends_at")
          .eq("id", admin.orgId),
      );
      const org = rows[0];
      const usage =
        (
          await safeSelect<UsageRow>(
            db
              .from("usage_months")
              .select("*")
              .eq("org_id", admin.orgId)
              .order("month", {
                ascending: false,
              })
              .limit(1),
          )
        )[0] ?? null;
      const capacity = sub?.pupil_capacity ?? priced.includedPupilCapacity;
      // Bus slots bought from the Fleet screen are part of the school's plan
      // allowance, so the usage view counts them in.
      const extraBuses =
        (
          await safeSelect<{ extra_buses?: number }>(
            db.from("organizations").select("extra_buses").eq("id", admin.orgId),
          )
        )[0]?.extra_buses ?? 0;
      const busAllowance =
        includedBuses(orgPlan, Math.max(1, fleet.branches)) + Math.max(0, extraBuses);
      const plans = PLAN_VALUES.map((plan) => {
        const quote = pricedNow(config, {
          plan,
          pupils: Math.max(1, fleet.pupilsActive),
          branches: fleet.branches,
          buses: fleet.busesActive,
          cycle,
        });
        return {
          plan,
          label: planLabel(plan),
          monthlyNaira: quote.monthlyNaira,
          termlyNaira: quoteSubscription(config, {
            plan,
            pupils: Math.max(1, fleet.pupilsActive),
            schools: fleet.branches,
            buses: fleet.busesActive,
            cycle: "termly",
          }).totalNaira,
          fits: plan !== "basic" || fleet.busesActive === 0,
        };
      });
      const caps = capacityLevel(fleet.pupilsActive, capacity);
      return {
        ok: true,
        data: {
          orgId: admin.orgId,
          plan: orgPlan,
          planLabel: planLabel(orgPlan),
          pupils: fleet.pupilsActive,
          capacity,
          capacityPercent: caps.percent,
          capacityLevel: caps.level,
          buses: fleet.busesActive,
          branches: fleet.branches,
          extraBuses: Math.max(0, extraBuses),
          busAllowance,
          monthlyNaira: sub?.monthly_naira ?? priced.monthlyNaira,
          termlyNaira: sub?.termly_naira ?? priced.totalNaira,
          cycle,
          status: sub?.status ?? admin.plan.status,
          graceUntil: sub?.grace_until ?? null,
          nextBillingDate: sub?.next_billing_date ?? org?.paid_until ?? null,
          band: tierFor(Math.max(1, fleet.pupilsActive), config).label,
          plans,
          usage,
        },
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Could not load billing.",
      };
    }
  });

/* ------------------------- Super Admin: overview ---------------------- */

export const getFinanceOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        month: z
          .string()
          .regex(/^\d{4}-\d{2}(-\d{2})?$/)
          .optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<Result<FinanceOverview>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    try {
      return { ok: true, data: await buildOverview(monthStart(data.month ?? new Date())) };
    } catch (error) {
      console.error("[finance] overview", error);
      return { ok: false, error: "Could not load the financial overview." };
    }
  });

export const getSchoolFinance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: z.string().uuid(), month: z.string().optional() }).parse(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<Result<SchoolFinance & { history: (SchoolFinance & { month: string })[] }>> => {
      const access = await guard(context);
      if (!access.ok) return access;
      const month = monthStart(data.month ?? new Date());
      const overview = await buildOverview(month);
      const school = overview.schools.find((row) => row.orgId === data.orgId);
      if (!school) return { ok: false, error: "School not found." };
      // History comes from frozen monthly snapshots, so a later pupil or price
      // change cannot rewrite a past month.
      const stored = await safeSelect<SnapshotRow>(
        (await financeClient())
          .from("financial_snapshots")
          .select("*")
          .eq("org_id", data.orgId)
          .order("month", { ascending: false })
          .limit(6),
      );
      const history: (SchoolFinance & { month: string })[] = stored
        .map((row) => ({
          ...school,
          month: row.month,
          plan: planOf(row.plan),
          planLabel: planLabel(planOf(row.plan)),
          pupils: row.pupils_active,
          buses: row.buses_active,
          monthlyNaira: row.invoiced_naira,
          invoicedNaira: row.invoiced_naira,
          collectedNaira: row.collected_naira,
          outstandingNaira: row.outstanding_naira,
          recognisedNaira: row.recognised_revenue_naira,
          directNaira: row.direct_costs_naira,
          allocatedNaira: row.allocated_costs_naira,
          contributionNaira: row.operating_contribution_naira,
          operatingResultNaira: row.operating_result_naira,
          operatingMargin: Number(row.operating_margin),
          snapshot: true,
          capacityPercent:
            school.capacity > 0 ? Math.round((row.pupils_active / school.capacity) * 100) : 0,
        }))
        .reverse();
      return { ok: true, data: { ...school, history } };
    },
  );

/* -------------------------- Super Admin: expenses --------------------- */

export type ExpenseListRow = ExpenseRow;

export const listExpenses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        from: z.string().optional(),
        to: z.string().optional(),
        includeArchived: z.boolean().optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<Result<ExpenseListRow[]>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    let query = db
      .from("expenses")
      .select(
        "id,name,category,provider,amount_naira,currency,paid_on,period_start,period_end,is_recurring,description,archived_at,created_at",
      )
      .order("paid_on", { ascending: false })
      .limit(500);
    if (!data.includeArchived) query = query.is("archived_at", null);
    if (data.from) query = query.gte("paid_on", data.from);
    if (data.to) query = query.lte("paid_on", data.to);
    return { ok: true, data: await safeSelect<ExpenseListRow>(query) };
  });

const expenseInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  category: z.enum(["fixed", "variable"]),
  provider: z.string().trim().max(120).optional(),
  amountNaira: z.number().int().min(0).max(1_000_000_000),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodStart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  periodEnd: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  isRecurring: z.boolean().optional(),
  description: z.string().trim().max(500).optional(),
});

export const saveExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => expenseInput.parse(input))
  .handler(async ({ data, context }): Promise<Result<{ id: string }>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    const row = {
      name: data.name,
      category: data.category,
      provider: data.provider || null,
      amount_naira: data.amountNaira,
      currency: "NGN",
      paid_on: data.paidOn,
      period_start: data.periodStart || null,
      period_end: data.periodEnd || null,
      is_recurring: data.isRecurring ?? false,
      description: data.description || null,
      updated_at: new Date().toISOString(),
    };
    if (data.id) {
      const { error } = await db.from("expenses").update(row).eq("id", data.id);
      if (error) return { ok: false, error: "Could not save the expense." };
      await writePricingChange(db, {
        actorId: context.userId,
        actorEmail: access.email,
        subject: `expense:${data.id}`,
        previous: null,
        next: row,
        reason: "Expense edited",
      });
      return { ok: true, data: { id: data.id } };
    }
    const { data: created, error } = await db
      .from("expenses")
      .insert({ ...row, created_by: context.userId })
      .select("id")
      .single();
    if (error || !created) return { ok: false, error: "Could not save the expense." };
    await writePricingChange(db, {
      actorId: context.userId,
      actorEmail: access.email,
      subject: `expense:${(created as { id: string }).id}`,
      previous: null,
      next: row,
      reason: "Expense added",
    });
    return { ok: true, data: { id: (created as { id: string }).id } };
  });

export const archiveExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<Result<{ archived: true }>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    // Financial history is archived, never deleted.
    const { error } = await db
      .from("expenses")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) return { ok: false, error: "Could not archive the expense." };
    await writePricingChange(db, {
      actorId: context.userId,
      actorEmail: access.email,
      subject: `expense:${data.id}`,
      previous: { archived_at: null },
      next: { archived_at: new Date().toISOString() },
      reason: "Expense archived",
    });
    return { ok: true, data: { archived: true } };
  });

/* --------------------------- Super Admin: usage ----------------------- */

const usageInput = z.object({
  orgId: z.string().uuid(),
  month: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/),
  gpsMinutes: z.number().int().min(0).max(100_000_000).optional(),
  gpsUpdates: z.number().int().min(0).max(1_000_000_000).optional(),
  journeys: z.number().int().min(0).max(10_000_000).optional(),
  journeyMinutes: z.number().int().min(0).max(100_000_000).optional(),
  trackingInterruptions: z.number().int().min(0).max(10_000_000).optional(),
  pushSent: z.number().int().min(0).max(100_000_000).optional(),
  smsSent: z.number().int().min(0).max(100_000_000).optional(),
  whatsappSent: z.number().int().min(0).max(100_000_000).optional(),
  notificationFailures: z.number().int().min(0).max(100_000_000).optional(),
  dbBytes: z.number().int().min(0).optional(),
  fileBytes: z.number().int().min(0).optional(),
  apiRequests: z.number().int().min(0).optional(),
  backgroundJobs: z.number().int().min(0).optional(),
  notes: z.string().trim().max(500).optional(),
});

/**
 * Records measured or provider-reported usage for one school and month. The
 * engine never invents a number: anything left out stays at its last value.
 */
export const recordUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => usageInput.parse(input))
  .handler(async ({ data, context }): Promise<Result<{ recorded: true }>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    const fleet = await countFleet(db, data.orgId);
    const row = {
      org_id: data.orgId,
      month: monthStart(data.month),
      pupils_active: fleet.pupilsActive,
      buses_active: fleet.busesActive,
      buses_total: fleet.busesTotal,
      gps_minutes: data.gpsMinutes ?? 0,
      gps_updates: data.gpsUpdates ?? 0,
      journeys: data.journeys ?? 0,
      journey_minutes: data.journeyMinutes ?? 0,
      tracking_interruptions: data.trackingInterruptions ?? 0,
      push_sent: data.pushSent ?? 0,
      sms_sent: data.smsSent ?? 0,
      whatsapp_sent: data.whatsappSent ?? 0,
      notification_failures: data.notificationFailures ?? 0,
      db_bytes: data.dbBytes ?? 0,
      file_bytes: data.fileBytes ?? 0,
      api_requests: data.apiRequests ?? 0,
      background_jobs: data.backgroundJobs ?? 0,
      source: "manual",
      recorded_by: context.userId,
      recorded_at: new Date().toISOString(),
      notes: data.notes ?? null,
    };
    const { error } = await db.from("usage_months").upsert(row, { onConflict: "org_id,month" });
    if (error) return { ok: false, error: "Could not record usage." };
    return { ok: true, data: { recorded: true } };
  });

/* ------------------------ Super Admin: snapshots ---------------------- */

/** Freezes a month's numbers so history never moves when prices change. */
export const captureSnapshots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        month: z
          .string()
          .regex(/^\d{4}-\d{2}(-\d{2})?$/)
          .optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<Result<{ saved: number }>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    const month = monthStart(data.month ?? new Date());
    try {
      const overview = await buildOverview(month);
      const rows = overview.schools.map((school) => ({
        org_id: school.orgId,
        month,
        plan: school.plan,
        pupils_active: school.pupils,
        buses_active: school.buses,
        invoiced_naira: school.invoicedNaira,
        collected_naira: school.collectedNaira,
        outstanding_naira: school.outstandingNaira,
        refunds_naira: 0,
        discounts_naira: 0,
        taxes_naira: 0,
        recognised_revenue_naira: school.recognisedNaira,
        direct_costs_naira: school.directNaira,
        allocated_costs_naira: school.allocatedNaira,
        operating_contribution_naira: school.contributionNaira,
        operating_result_naira: school.operatingResultNaira,
        operating_margin: school.operatingMargin,
        contribution_margin:
          school.recognisedNaira > 0
            ? Math.round((school.contributionNaira / school.recognisedNaira) * 1000) / 10
            : 0,
        captured_at: new Date().toISOString(),
      }));
      if (rows.length > 0) {
        const { error } = await db
          .from("financial_snapshots")
          .upsert(rows, { onConflict: "org_id,month" });
        if (error) return { ok: false, error: "Could not save the month's snapshots." };
      }
      await writePricingChange(db, {
        actorId: context.userId,
        actorEmail: access.email,
        subject: `snapshots:${month}`,
        previous: null,
        next: { schools: rows.length },
        reason: "Monthly figures frozen",
      });
      return { ok: true, data: { saved: rows.length } };
    } catch (error) {
      console.error("[finance] snapshots", error);
      return { ok: false, error: "Could not save the month's snapshots." };
    }
  });

/* ------------------------- Super Admin: pricing ----------------------- */

export interface PricingAdminView {
  config: PricingConfig;
  changes: {
    id: string;
    actor_email: string | null;
    subject: string;
    previous_value: string | null;
    new_value: string | null;
    reason: string | null;
    created_at: string;
  }[];
}

export const getPricingAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Result<PricingAdminView>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    const config = await loadConfig(db);
    const raw = await safeSelect<{
      id: string;
      actor_email: string | null;
      subject: string;
      previous_value: unknown;
      new_value: unknown;
      reason: string | null;
      created_at: string;
    }>(
      db
        .from("pricing_change_log")
        .select("id,actor_email,subject,previous_value,new_value,reason,created_at")
        .order("created_at", { ascending: false })
        .limit(40),
    );
    // Stored as JSON text so the audit history can be shown as-is.
    const changes = raw.map((row) => ({
      id: row.id,
      actor_email: row.actor_email,
      subject: row.subject,
      previous_value: row.previous_value ? JSON.stringify(row.previous_value) : null,
      new_value: row.new_value ? JSON.stringify(row.new_value) : null,
      reason: row.reason,
      created_at: row.created_at,
    }));
    return { ok: true, data: { config, changes } };
  });

const pricingInput = z.object({
  tiers: z
    .array(
      z.object({
        plan: z.enum(PLAN_VALUES),
        minPupils: z.number().int().min(1),
        maxPupils: z.number().int().min(1),
        label: z.string().trim().min(1).max(60),
        amountNaira: z.number().int().min(0).max(10_000_000),
      }),
    )
    .min(1),
  extras: z.object({
    includedBuses: z.object({
      basic: z.number().int().min(0).max(50),
      standard: z.number().int().min(0).max(50),
      pro: z.number().int().min(0).max(50),
    }),
    extraBusNaira: z.number().int().min(0).max(1_000_000),
    extraSchoolNaira: z.number().int().min(0).max(1_000_000),
    extraSchoolBuses: z.number().int().min(0).max(50),
    extraBranchNaira: z.number().int().min(0).max(1_000_000),
    extraBranchBuses: z.number().int().min(0).max(50),
    overagePupilNaira: z.number().int().min(0).max(100_000),
    termlyMonths: z.number().int().min(1).max(12),
    termlyDiscountPercent: z.number().min(0).max(100),
    graceDays: z.number().int().min(0).max(90),
    currency: z.string().trim().min(3).max(3),
  }),
  costRates: z.object({
    gpsPerHourNaira: z.number().min(0).max(1_000_000),
    journeyNaira: z.number().min(0).max(1_000_000),
    pushNaira: z.number().min(0).max(1_000_000),
    smsNaira: z.number().min(0).max(1_000_000),
    whatsappNaira: z.number().min(0).max(1_000_000),
    storagePerGbNaira: z.number().min(0).max(1_000_000),
    paymentProcessingPercent: z.number().min(0).max(100),
  }),
  reason: z.string().trim().max(300).optional(),
});

/**
 * Saves the price table. Existing subscriptions are never rewritten by this:
 * a school keeps the terms it is on until an administrator migrates it.
 */
export const savePricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => pricingInput.parse(input))
  .handler(async ({ data, context }): Promise<Result<{ saved: number }>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    const before = await loadConfig(db);
    const rows = data.tiers.map((tier) => ({
      id: `pupils-${tier.minPupils}-${tier.maxPupils}`,
      plan: tier.plan,
      min_pupils: tier.minPupils,
      max_pupils: tier.maxPupils,
      label: tier.label,
      amount_naira: tier.amountNaira,
      is_active: true,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await db
      .from("pricing_tiers")
      .upsert(rows, { onConflict: "plan,min_pupils" });
    if (error) return { ok: false, error: "Could not save the price table." };

    const extras = { ...data.extras };
    const { error: settingsError } = await db.from("pricing_settings").upsert(
      [
        { key: "extras", value: extras, updated_at: new Date().toISOString() },
        { key: "cost_rates", value: data.costRates, updated_at: new Date().toISOString() },
      ],
      { onConflict: "key" },
    );
    if (settingsError) return { ok: false, error: "Could not save the plan settings." };

    const after = normalisePricingConfig(
      { ...extras, costRates: data.costRates as CostRates },
      data.tiers.map((tier) => ({
        id: `pupils-${tier.minPupils}-${tier.maxPupils}`,
        minPupils: tier.minPupils,
        maxPupils: tier.maxPupils,
        label: tier.label,
        amounts: {
          ...(before.tiers.find(
            (t) => t.minPupils === tier.minPupils && t.maxPupils === tier.maxPupils,
          )?.amounts ?? { basic: 0, standard: 0, pro: 0 }),
          [tier.plan]: tier.amountNaira,
        },
      })),
    );
    await writePricingChange(db, {
      actorId: context.userId,
      actorEmail: access.email,
      subject: "pricing_table",
      previous: before,
      next: after,
      reason: data.reason || "Pricing updated",
    });
    return { ok: true, data: { saved: rows.length } };
  });

/* --------------------- Super Admin: subscriptions --------------------- */

const subscriptionInput = z.object({
  orgId: z.string().uuid(),
  plan: z.enum(PLAN_VALUES),
  pupilCapacity: z.number().int().min(0).max(100_000),
  includedBuses: z.number().int().min(0).max(500),
  extraSchools: z.number().int().min(0).max(200),
  billingCycle: z.enum(["monthly", "termly"]),
  monthlyNaira: z.number().int().min(0).max(100_000_000),
  status: z.enum(["active", "trialing", "grace", "past_due", "cancelled"]),
  graceUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  nextBillingDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  notes: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(300).optional(),
});

/**
 * Sets a school's commercial terms. This is the only path that can change an
 * existing school's agreement; checkout never overwrites a negotiated price.
 */
export const saveSchoolSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => subscriptionInput.parse(input))
  .handler(async ({ data, context }): Promise<Result<{ saved: true }>> => {
    const access = await guard(context);
    if (!access.ok) return access;
    const db = await financeClient();
    const previous = await loadOrgSubscription(db, data.orgId);
    const row = {
      org_id: data.orgId,
      plan: data.plan,
      pupil_capacity: data.pupilCapacity,
      included_buses: data.includedBuses,
      extra_schools: data.extraSchools,
      monthly_naira: data.monthlyNaira,
      termly_naira: data.monthlyNaira * 3,
      billing_cycle: data.billingCycle,
      status: data.status,
      grace_until: data.graceUntil ?? null,
      next_billing_date: data.nextBillingDate ?? null,
      notes: data.notes ?? null,
      updated_by: context.userId,
      updated_at: new Date().toISOString(),
    };
    const { error } = await db.from("org_subscriptions").upsert(row, { onConflict: "org_id" });
    if (error) return { ok: false, error: "Could not save the school's subscription." };
    await writePricingChange(db, {
      actorId: context.userId,
      actorEmail: access.email,
      subject: `subscription:${data.orgId}`,
      previous,
      next: row,
      reason: data.reason || "Subscription terms updated",
    });
    return { ok: true, data: { saved: true } };
  });

/* ------------------- Super Admin: manual plan override ------------------ */

const overrideInput = z.object({
  orgId: z.string().uuid(),
  plan: z.enum(PLAN_VALUES),
  months: z.number().int().min(1).max(36),
  reason: z.string().trim().max(300).optional(),
});

/**
 * Puts a school on a plan by hand, with no payment, for the support case where
 * a school has paid (or is waiting on a confirmation) and checkout got stuck.
 *
 * It writes the same school record a successful checkout writes — the plan and
 * the paid-until date — so buses, branches, parent emails and export all turn on
 * at once and the school is never stalled while the payment is sorted out. The
 * agreed price in the finance figures is left untouched, and every override is
 * logged with who did it and why so it can be matched to the payment later.
 */
export const overrideSchoolPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => overrideInput.parse(input))
  .handler(
    async ({ data, context }): Promise<Result<{ saved: true; paidUntil: string; plan: Plan }>> => {
      const access = await guard(context);
      if (!access.ok) return access;
      const db = await financeClient();
      const [org] = await safeSelect<OrgRow>(
        db
          .from("organizations")
          .select("id,name,plan,paid_until,trial_ends_at")
          .eq("id", data.orgId),
      );
      if (!org) return { ok: false, error: "That school could not be found." };

      const now = new Date();
      const paid = org.paid_until ? new Date(org.paid_until) : null;
      // Renewing the same plan adds the months on top of what is left; moving to
      // another plan starts the new term today.
      const end =
        paid && paid.getTime() > now.getTime() && planOf(org.plan) === data.plan
          ? new Date(paid)
          : new Date(now);
      end.setMonth(end.getMonth() + data.months);
      const paidUntil = end.toISOString();
      const transport = data.plan !== "basic";
      // The school record has always called the multi-branch plan `group`, and
      // the database only accepts that name on it. The app reads it as Pro, so
      // Pro is written as `group`; the subscription row takes the modern name.
      const storedPlan = data.plan === "pro" ? "group" : data.plan;
      const next = {
        plan: storedPlan,
        paid_until: paidUntil,
        // The school is paid from now, so any trial countdown ends here. The
        // column is required, so it gets today rather than an empty value.
        trial_ends_at: now.toISOString(),
        transport_enabled: transport,
        transport_paid_until: transport ? paidUntil : null,
      };

      const { error } = await db.from("organizations").update(next).eq("id", data.orgId);
      if (error) {
        console.error("[finance] plan override", error);
        return { ok: false, error: "Could not apply the override." };
      }

      // The finance screens read the plan and the next billing date from the
      // school's subscription row, so it follows the override when one exists.
      // The agreed monthly amount stays as it was quoted.
      const previousSub = await loadOrgSubscription(db, data.orgId);
      if (previousSub) {
        await db
          .from("org_subscriptions")
          .update({
            plan: data.plan,
            status: "active",
            next_billing_date: paidUntil.slice(0, 10),
            updated_by: context.userId,
            updated_at: now.toISOString(),
          })
          .eq("org_id", data.orgId);
      }

      await writePricingChange(db, {
        actorId: context.userId,
        actorEmail: access.email,
        subject: `plan_override:${data.orgId}`,
        previous: {
          plan: org.plan,
          paid_until: org.paid_until,
          trial_ends_at: org.trial_ends_at,
        },
        next,
        reason: data.reason
          ? `Manual override by ${access.email}: ${data.reason}`
          : `Manual override by ${access.email}`,
      });

      return { ok: true, data: { saved: true, paidUntil: paidUntil.slice(0, 10), plan: data.plan } };
    },
  );

/* ----------------------------- Exports -------------------------------- */

const EXPORT_KINDS = [
  "revenue",
  "expenses",
  "profitability",
  "subscriptions",
  "pupils",
  "buses",
  "outstanding",
  "annual",
] as const;
type ExportKind = (typeof EXPORT_KINDS)[number];

const csvCell = (value: string | number | null | undefined): string => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const toCsv = (headers: string[], rows: (string | number | null | undefined)[][]): string =>
  [headers.map(csvCell).join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\n");

export const exportFinance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ kind: z.enum(EXPORT_KINDS), month: z.string().optional() }).parse(input),
  )
  .handler(
    async ({ data, context }): Promise<Result<{ filename: string; csv: string; rows: number }>> => {
      const access = await guard(context);
      if (!access.ok) return access;
      const month = monthStart(data.month ?? new Date());
      const overview = await buildOverview(month);
      const monthTag = month.slice(0, 7);
      let headers: string[] = [];
      let rows: (string | number)[][] = [];

      if (data.kind === "expenses") {
        const expenses = await safeSelect<ExpenseRow>(
          (await financeClient())
            .from("expenses")
            .select(
              "id,name,category,provider,amount_naira,currency,paid_on,period_start,period_end,is_recurring,description,archived_at,created_at",
            )
            .order("paid_on", { ascending: false }),
        );
        headers = [
          "Name",
          "Category",
          "Provider",
          "Amount (NGN)",
          "Currency",
          "Paid on",
          "Period start",
          "Period end",
          "Recurring",
          "Description",
          "Archived",
        ];
        rows = expenses.map((row) => [
          row.name,
          row.category,
          row.provider ?? "",
          row.amount_naira,
          row.currency,
          row.paid_on,
          row.period_start ?? "",
          row.period_end ?? "",
          row.is_recurring ? "Yes" : "No",
          row.description ?? "",
          row.archived_at ? "Yes" : "No",
        ]);
      } else if (data.kind === "revenue" || data.kind === "subscriptions") {
        headers = [
          "School",
          "Plan",
          "Pupils",
          "Capacity",
          "Buses",
          "Branches",
          "Billing cycle",
          "Monthly (NGN)",
          "Collected (NGN)",
          "Outstanding (NGN)",
          "Next billing",
        ];
        rows = overview.schools.map((row) => [
          row.name,
          row.planLabel,
          row.pupils,
          row.capacity,
          row.buses,
          row.branches,
          row.billingCycle,
          row.monthlyNaira,
          row.collectedNaira,
          row.outstandingNaira,
          row.nextBillingDate ?? "",
        ]);
      } else if (data.kind === "outstanding") {
        headers = ["School", "Plan", "Monthly (NGN)", "Collected (NGN)", "Outstanding (NGN)"];
        rows = overview.schools
          .filter((row) => row.outstandingNaira > 0)
          .map((row) => [
            row.name,
            row.planLabel,
            row.monthlyNaira,
            row.collectedNaira,
            row.outstandingNaira,
          ]);
      } else if (data.kind === "pupils") {
        headers = ["School", "Active pupils", "Total enrolments", "Capacity", "Capacity used %"];
        rows = overview.schools.map((row) => [
          row.name,
          row.pupils,
          row.pupilsTotal,
          row.capacity,
          row.capacityPercent,
        ]);
      } else if (data.kind === "buses") {
        headers = ["School", "Active buses", "Branches", "Plan"];
        rows = overview.schools.map((row) => [row.name, row.buses, row.branches, row.planLabel]);
      } else if (data.kind === "annual") {
        headers = ["Month", "Collected (NGN)", "Expenses (NGN)", "Contribution (NGN)"];
        rows = overview.trends.map((row) => [
          row.month,
          row.collectedNaira,
          row.expensesNaira,
          row.contributionNaira,
        ]);
      } else {
        headers = [
          "School",
          "Plan",
          "Revenue recognised (NGN)",
          "Direct costs (NGN)",
          "Allocated costs (NGN)",
          "Operating result (NGN)",
          "Operating margin %",
        ];
        rows = overview.schools.map((row) => [
          row.name,
          row.planLabel,
          row.recognisedNaira,
          row.directNaira,
          row.allocatedNaira,
          row.operatingResultNaira,
          row.operatingMargin,
        ]);
      }

      const suffix = data.kind === "expenses" ? "all-time" : monthTag;
      return {
        ok: true,
        data: {
          filename: `goguard-${data.kind}-${suffix}.csv`,
          csv: toCsv(headers, rows),
          rows: rows.length,
        },
      };
    },
  );

// Exported for the finance screen's export buttons.
export { EXPORT_KINDS };
export type { ExportKind };
