import { addMonths } from "date-fns";

/**
 * GoGuard subscription rules for schools, in naira, billed monthly.
 *
 * The whole billing model lives here so the pricing page, the signup form, the
 * school's own invoice and the Paystack checkout all read the same numbers.
 *
 *   Basic     10,500  1 campus, no buses
 *   Standard  17,500  1 campus, 3 buses
 *   Pro       17,500  for the main campus, 3 buses, plus 14,000 for the first
 *                     extra campus, so a Pro school starts at 31,500 for two
 *                     campuses. Up to 3 campuses in all.
 *
 * Pro is for schools running more than one campus, so it is always billed from
 * two campuses up: a single-campus school stays on Standard and moves to Pro in
 * Settings when it opens its second campus.
 *
 * Add-ons, identical on every plan that allows them:
 *   each extra bus     5,000 / month
 *   each extra campus  14,000 / month (Pro only), and it brings 2 buses with it
 *
 * Only Pro carries the 14-day free trial.
 */

/** Buses included with one campus on Standard and Pro. */
export const MAIN_BUSES = 3;
/** Buses each additional Pro campus brings with it. */
export const CAMPUS_BUSES = 2;
/** Campuses one Pro subscription covers. */
export const MAX_CAMPUSES = 3;
/**
 * Campuses a Pro school must run to be on Pro. Pro exists for schools with more
 * than one campus, so a one-campus school that pays for Pro is billed for the
 * second campus too and can add it straight away.
 */
export const MIN_PRO_CAMPUSES = 2;
/** Monthly price of one bus above the plan's allowance. */
export const EXTRA_BUS_NAIRA = 5_000;
/** Monthly price of one campus above Pro's main campus. */
export const EXTRA_CAMPUS_NAIRA = 14_000;
export const TRIAL_DAYS = 14;

export const PLANS = {
  basic: {
    id: "basic",
    label: "Basic",
    amountNaira: 10_500,
    campuses: 1,
    minCampuses: 1,
    mainBuses: 0,
    campusBuses: 0,
    transport: false,
    multiCampus: false,
    trial: false,
  },
  standard: {
    id: "standard",
    label: "Standard",
    amountNaira: 17_500,
    campuses: 1,
    minCampuses: 1,
    mainBuses: MAIN_BUSES,
    campusBuses: 0,
    transport: true,
    multiCampus: false,
    trial: false,
  },
  pro: {
    id: "pro",
    label: "Pro",
    amountNaira: 17_500,
    campuses: MAX_CAMPUSES,
    minCampuses: MIN_PRO_CAMPUSES,
    mainBuses: MAIN_BUSES,
    campusBuses: CAMPUS_BUSES,
    transport: true,
    multiCampus: true,
    trial: true,
  },
} as const;

export type PlanId = keyof typeof PLANS;
/** In display order. */
export const PLAN_IDS = ["basic", "standard", "pro"] as PlanId[];

export const TRIAL_LOCK_MESSAGE = "Transport and extra campuses need Standard or Pro.";

export function isPlanId(plan: string | null | undefined): plan is PlanId {
  return !!plan && plan in PLANS;
}

/**
 * Plan ids that may still sit on old payment rows and old organisations.
 * `group` was the multi-campus plan before it was renamed Pro; the features and
 * the price are the same, so old rows keep working untouched.
 */
const LEGACY: Record<string, { plan: PlanId; months: number }> = {
  group: { plan: "pro", months: 1 },
  monthly: { plan: "basic", months: 1 },
  yearly: { plan: "basic", months: 12 },
  transport: { plan: "standard", months: 1 },
  session: { plan: "standard", months: 12 },
};

/** The current plan id for any plan id ever stored on a payment or school. */
export function normalisePlan(plan: string): PlanId {
  return isPlanId(plan) ? plan : (LEGACY[plan]?.plan ?? "basic");
}

/** Reads a stored plan value, always answering with a current plan id. */
export function planOf(plan: string | null | undefined): PlanId {
  return normalisePlan(plan ?? "basic");
}

function monthsOf(plan: string): number {
  return isPlanId(plan) ? 1 : (LEGACY[plan]?.months ?? 1);
}

/* --------------------------------- Pricing -------------------------------- */

export interface FleetSize {
  /** Campuses (branches) the school runs. */
  campuses: number;
  /** School buses the school owns, on all campuses together. */
  buses: number;
}

export interface Quote {
  plan: PlanId;
  /** Campuses counted on the bill: at least 1, and at least 2 on Pro. */
  campuses: number;
  buses: number;
  baseNaira: number;
  campusNaira: number;
  busNaira: number;
  totalNaira: number;
  /** Campuses the plan covers without an add-on. */
  includedCampuses: number;
  extraCampuses: number;
  /** Buses the plan covers without an add-on, at this campus count. */
  includedBuses: number;
  extraBuses: number;
  /** Campuses beyond what the standard subscription can cover at all. */
  campusesOverMaximum: number;
}

const whole = (n: number | undefined, fallback: number) =>
  Number.isFinite(n) ? Math.max(0, Math.trunc(n as number)) : fallback;

/**
 * Buses the plan pays for on its own. Standard always covers one campus, Pro
 * covers the main campus plus two buses for every additional campus.
 */
export function includedBuses(plan: PlanId, campuses = 1): number {
  const p = PLANS[plan];
  const covered = Math.min(Math.max(1, whole(campuses, 1)), p.campuses);
  return p.mainBuses + p.campusBuses * (covered - 1);
}

/**
 * The monthly bill for a plan with a given number of campuses and buses. Every
 * screen and the checkout call this, so what a school is shown is what it pays.
 */
export function quote(plan: PlanId, fleet: Partial<FleetSize> = {}): Quote {
  const p = PLANS[plan];
  const campuses = Math.max(1, whole(fleet.campuses, 1));
  const buses = whole(fleet.buses, 0);

  // Basic is one campus and no buses, whatever the school happens to own. Those
  // buses are shown as an upgrade, never as a charge the school never agreed to.
  // Pro starts at two campuses, so a school with one is billed for the second
  // campus it is about to open.
  const billedCampuses = Math.min(Math.max(campuses, p.minCampuses), p.campuses);
  const included = includedBuses(plan, billedCampuses);
  const billedBuses = p.transport ? buses : 0;

  const extraCampuses = Math.max(0, billedCampuses - 1);
  const extraBuses = Math.max(0, billedBuses - included);

  const baseNaira = p.amountNaira;
  const campusNaira = extraCampuses * EXTRA_CAMPUS_NAIRA;
  const busNaira = extraBuses * EXTRA_BUS_NAIRA;

  return {
    plan,
    campuses: billedCampuses,
    buses: billedBuses,
    baseNaira,
    campusNaira,
    busNaira,
    totalNaira: baseNaira + campusNaira + busNaira,
    includedCampuses: p.campuses,
    extraCampuses,
    includedBuses: included,
    extraBuses,
    campusesOverMaximum: Math.max(0, campuses - p.campuses),
  };
}

/** Monthly price in naira for a plan and fleet size. */
export function planPriceNaira(plan: PlanId, fleet: Partial<FleetSize> = {}): number {
  return quote(plan, fleet).totalNaira;
}

/** Paystack charges in kobo (1 naira = 100 kobo). */
export function planAmountKobo(plan: PlanId, fleet: Partial<FleetSize> = {}): number {
  return planPriceNaira(plan, fleet) * 100;
}

/** True when the plan can be bought at all for this school's size. */
export function planFits(plan: PlanId, fleet: Partial<FleetSize> = {}): boolean {
  const p = PLANS[plan];
  if (Math.max(1, whole(fleet.campuses, 1)) > p.campuses) return false;
  return p.transport || whole(fleet.buses, 0) === 0;
}

/* ------------------------------- Subscription ----------------------------- */

const time = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0);

export interface BillingInput {
  plan?: string | null;
  trial_ends_at: string | null;
  paid_until: string | null;
}

/**
 * New `paid_until` after a successful payment. Renewing the same plan adds a
 * month after the current paid period; paying during a trial keeps the unused
 * trial days. Switching to a different plan starts the new plan today.
 */
export function nextPaidUntil(org: BillingInput, plan: string, now: Date = new Date()): Date {
  const target = normalisePlan(plan);
  const samePlan = planOf(org.plan) === target;
  const paidActive = time(org.paid_until) > now.getTime();
  let start = now.getTime();
  if (samePlan && paidActive) start = time(org.paid_until);
  if (PLANS[target].trial && (samePlan || !paidActive))
    start = Math.max(start, time(org.trial_ends_at));
  return addMonths(new Date(start), monthsOf(plan));
}

export function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG")}`;
}

export type BillingStatus = "trial" | "active" | "expired";

export interface BillingState {
  status: BillingStatus;
  /** The plan whose features are on right now; Pro during the trial, null when lapsed. */
  plan: PlanId | null;
  /** Whole days left in the trial or paid period (0 when expired). */
  daysLeft: number;
  /**
   * Parent emails and phone alerts go out only while a plan is live, which
   * means trialling or paid. A school whose plan lapsed still scans at the gate.
   */
  canSendEmails: boolean;
  /** Spreadsheet export works only while trialling or paid. */
  canExport: boolean;
  /** Buses and the bus app: Standard or Pro, live. */
  transportActive: boolean;
  /** Several campuses with their own administrators: Pro, live. */
  multiCampus: boolean;
  /** Plan in force, even during the trial; Basic when the school never chose one. */
  effectivePlan: PlanId;
}

const DAY = 86_400_000;

export function billingState(org: BillingInput, now: Date = new Date()): BillingState {
  const t = now.getTime();
  const paid = time(org.paid_until);
  const trial = time(org.trial_ends_at);
  if (paid > t) {
    const plan = planOf(org.plan);
    const p = PLANS[plan];
    return {
      status: "active",
      plan,
      effectivePlan: plan,
      daysLeft: Math.ceil((paid - t) / DAY),
      canSendEmails: true,
      canExport: true,
      transportActive: p.transport,
      multiCampus: p.multiCampus,
    };
  }
  if (trial > t)
    return {
      status: "trial",
      plan: "pro",
      effectivePlan: "pro",
      daysLeft: Math.ceil((trial - t) / DAY),
      canSendEmails: true,
      canExport: true,
      transportActive: true,
      multiCampus: true,
    };
  return {
    status: "expired",
    plan: null,
    effectivePlan: planOf(org.plan),
    daysLeft: 0,
    canSendEmails: false,
    canExport: false,
    transportActive: false,
    multiCampus: false,
  };
}
