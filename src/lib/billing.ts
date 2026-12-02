import { addMonths } from "date-fns";

import {
  DEFAULT_PRICING,
  quoteSubscription,
  tierFor,
  type PricingPlanId,
  type SubscriptionQuote,
} from "@/lib/pricing-engine";

/**
 * GoGuard subscription rules for schools, in naira, billed monthly.
 *
 * The whole billing model lives here so the pricing page, the signup form, the
 * school's own invoice and the Paystack checkout all read the same numbers.
 *
 *   Basic      8,500  1 school, up to 100 pupils, no buses
 *   Standard  13,500  1 school, up to 100 pupils, 3 buses: 1 paid, 2 free
 *   Pro       26,000  two schools of up to 100 pupils each, five buses: two
 *                     are paid at 5,000 each inside the base.
 *
 * Every pupil after a school's first 100 is charged by band, on every plan:
 * 80 from 101 to 250, 75 to 500, 70 to 750 and 60 to 1,000. Each rate covers
 * only the pupils inside its band, so 565 pupils are 150 at 80, 250 at 75 and
 * 65 at 70: 30,800 on top of the 100-pupil price. Billing never drops below
 * 100 pupils, and above 1,000 we agree a tailored quote. Bigger schools also
 * get free pupil slots: above 200 pupils 10, above 500 15, above 750 20.
 *
 * Pro is for schools running more than one branch, so it is always billed from
 * two schools up. Each school is priced on its own pupils.
 *
 * A proprietor whose schools run no buses buys Pro No-Bus instead. The main
 * school pays 8,500 and the second 7,500 for its first 100 pupils, so two
 * schools are 16,000, no bus is covered or charged, and no administrator gets
 * fleet tools. Pupils above 100 are charged on the same bands, and it is still
 * one Pro bill.
 *
 * Add-ons, identical on every plan that allows them:
 *   each extra bus     5,000 / month (Standard's first three are included, and
 *                     so are the five buses of Pro's two schools)
 *   second school      7,500 / month for its first 100 pupils with 2 buses
 *   third school on    12,500 / month for its first 100 pupils with 3 buses,
 *                     one of them paid for
 *
 * Pro carries one free month, and only after the first payment: the paid month
 * starts when the free one ends.
 */

/** Buses included with one campus on Standard. */
export const MAIN_BUSES = 3;
/** Every extra school on Pro brings two buses with it. */
export const CAMPUS_BUSES = 2;
/**
 * Schools a Pro office must run to be on Pro. Pro exists for schools with more
 * than one branch, so a one-branch school that pays for Pro is billed for the
 * second school too and can add it straight away.
 */
export const MIN_PRO_CAMPUSES = 2;
/** Monthly price of one bus above the plan's allowance. */
export const EXTRA_BUS_NAIRA = DEFAULT_PRICING.extraBusNaira;
/** Monthly price of the second school on Pro, for its first 100 pupils. */
export const EXTRA_CAMPUS_NAIRA = DEFAULT_PRICING.extraSchoolNaira;
/** Monthly price of a third or further school on Pro, for its first 100 pupils. */
export const EXTRA_BRANCH_NAIRA = DEFAULT_PRICING.extraBranchNaira;
/** Buses each additional Pro school brings with it. */
export const EXTRA_SCHOOL_BUSES = DEFAULT_PRICING.extraSchoolBuses;
/**
 * Base monthly price per plan at the smallest pupil band (1–100 pupils). The
 * full table lives in the pricing engine and in the database; this is only the
 * entry price used for "from" copy.
 */
const ENTRY_AMOUNTS = { basic: 33_300, standard: 38_300, pro: 33_300 };
/** Free months that come with the first Pro payment. */
export const TRIAL_MONTHS = 1;
/** The same free month, in days, for copy that speaks in days. */
export const TRIAL_DAYS = 30;

export const PLANS = {
  basic: {
    id: "basic",
    label: "Basic",
    amountNaira: ENTRY_AMOUNTS.basic,
    campuses: 1,
    maxCampuses: 1,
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
    amountNaira: ENTRY_AMOUNTS.standard,
    campuses: 1,
    maxCampuses: 1,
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
    amountNaira: ENTRY_AMOUNTS.pro,
    campuses: 1,
    /** null: as many schools as the office runs, each extra one priced. */
    maxCampuses: null,
    minCampuses: MIN_PRO_CAMPUSES,
    // Three buses at the main school plus two at each extra school: five for
    // the two schools Pro starts with.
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

export const TRIAL_LOCK_MESSAGE = "Transport and extra schools need Standard or Pro.";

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
  /** Active enrolled pupils; decides the price band. */
  pupils?: number;
  /** Active pupils in each extra school, in branch order. */
  branchPupils?: number[];
  /** Pro bought by a school that runs no buses: no fleet tools, no bus charge. */
  noBuses?: boolean;
  /** Billing cycle; termly is only charged when a school asks for it. */
  cycle?: "monthly" | "termly";
}

export interface Quote {
  plan: PlanId;
  /** What the school is buying: Basic, Standard, Pro, or Pro No-Bus. */
  name: string;
  /** Pro bought without school buses: nothing is covered for buses. */
  noBuses: boolean;
  /** Schools counted on the bill: at least 1, and at least 2 on Pro. */
  campuses: number;
  buses: number;
  pupils: number;
  /** The pupil band the school is priced in. */
  tier: { id: string; label: string; minPupils: number; maxPupils: number };
  baseNaira: number;
  campusNaira: number;
  busNaira: number;
  pupilNaira: number;
  totalNaira: number;
  /** Monthly amount, before any termly discount. */
  monthlyNaira: number;
  /** Amount for the selected billing cycle, after any termly discount. */
  cycleNaira: number;
  cycle: "monthly" | "termly";
  /** Schools the plan covers without an add-on (always the main one). */
  includedCampuses: number;
  extraCampuses: number;
  /** Buses the plan covers without an add-on, at this school count. */
  includedBuses: number;
  extraBuses: number;
  /** Full itemised quote from the pricing engine. */
  detail: SubscriptionQuote;
}

const whole = (n: number | undefined, fallback: number) =>
  Number.isFinite(n) ? Math.max(0, Math.trunc(n as number)) : fallback;

/**
 * Buses the plan pays for on its own. Standard covers three at its one campus.
 * Pro covers three at the main school, two at the second school and three at
 * every branch after that, so two campuses come with five buses.
 */
export function includedBuses(plan: PlanId, campuses = 1): number {
  const p = PLANS[plan];
  const covered = Math.max(1, whole(campuses, 1));
  if (plan !== "pro" || covered <= 1) return p.mainBuses;
  return (
    p.mainBuses +
    DEFAULT_PRICING.extraSchoolBuses +
    (covered - 2) * DEFAULT_PRICING.extraBranchBuses
  );
}

/**
 * The monthly bill for a plan with a given number of campuses and buses. Every
 * screen and the checkout call this, so what a school is shown is what it pays.
 */
export function quote(plan: PlanId, fleet: Partial<FleetSize> = {}): Quote {
  const p = PLANS[plan];
  const pupils = Math.max(1, whole(fleet.pupils, 1));
  const detail = quoteSubscription(DEFAULT_PRICING, {
    plan: plan as PricingPlanId,
    pupils,
    schools: fleet.campuses,
    buses: fleet.buses,
    branchPupils: fleet.branchPupils,
    noBuses: fleet.noBuses,
    cycle: fleet.cycle,
  });

  // Basic is one school and no buses, whatever the office happens to run. Those
  // buses are shown as an upgrade, never as a charge the school never agreed to.
  // Pro starts at two schools, so an office with one is billed for the second
  // school it is about to open. Pro has no upper limit. The engine above owns
  // the same rules, so the numbers can never drift apart.
  const billedCampuses = Math.min(detail.schools, p.maxCampuses ?? detail.schools);

  return {
    plan,
    name: detail.planName,
    noBuses: detail.noBuses,
    campuses: billedCampuses,
    buses: detail.activeBuses,
    pupils,
    tier: detail.tier,
    baseNaira: detail.baseNaira,
    campusNaira: detail.extraSchoolNaira,
    busNaira: detail.extraBusNaira + detail.transportNaira,
    pupilNaira: detail.pupilChargeNaira,
    totalNaira: detail.monthlyNaira,
    monthlyNaira: detail.monthlyNaira,
    cycleNaira: detail.totalNaira,
    cycle: detail.cycle,
    includedCampuses: 1,
    extraCampuses: detail.extraSchools,
    includedBuses: detail.includedBuses,
    extraBuses: detail.extraBuses,
    detail,
  };
}

/** Monthly price in naira for a plan and fleet size. */
export function planPriceNaira(plan: PlanId, fleet: Partial<FleetSize> = {}): number {
  return quote(plan, fleet).totalNaira;
}

/** The amount for one payment: monthly, or a term once termly billing is on. */
export function planCycleNaira(plan: PlanId, fleet: Partial<FleetSize> = {}): number {
  return quote(plan, fleet).cycleNaira;
}

/** Paystack charges in kobo (1 naira = 100 kobo). */
export function planAmountKobo(plan: PlanId, fleet: Partial<FleetSize> = {}): number {
  return planPriceNaira(plan, fleet) * 100;
}

/** The pupil band a school is priced in, for display beside its bill. */
export function pupilBand(pupils: number) {
  return tierFor(pupils);
}

/** True when the plan can be bought at all for this school's size. */
export function planFits(plan: PlanId, fleet: Partial<FleetSize> = {}): boolean {
  const p = PLANS[plan];
  if (p.maxCampuses !== null && Math.max(1, whole(fleet.campuses, 1)) > p.maxCampuses) return false;
  return p.transport || whole(fleet.buses, 0) === 0;
}

/**
 * A Pro school that bought its plan without buses. Its subscription row carries
 * the choice (Pro, with no bus included), and it keeps fleet tools off for every
 * one of its administrators until the school pays for a plan with buses.
 */
export function isNoBusPro(
  subscription: { plan?: string | null; included_buses?: number | null } | null | undefined,
): boolean {
  return subscription?.plan === "pro" && (subscription.included_buses ?? 0) === 0;
}

/* ------------------------------- Subscription ----------------------------- */

const time = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0);

/**
 * Accounts GoGuard keeps fully paid for as long as it runs: no trial countdown,
 * no expiry and every plan feature on. They are matched on the school's owner
 * email, so the screens and every server-side check that reads the plan treat
 * that school as paid. A comped school never needs a card or a renewal.
 */
export const COMPED_ACCOUNTS = new Set(["goguard00@gmail.com", "goguard@gmail.com"]);

export function isCompedAccount(email: string | null | undefined): boolean {
  return !!email && COMPED_ACCOUNTS.has(email.trim().toLowerCase());
}

export interface BillingInput {
  plan?: string | null;
  trial_ends_at: string | null;
  paid_until: string | null;
  /** The school's owner email; a comped account never expires. */
  admin_email?: string | null;
}

/**
 * New `paid_until` after a successful payment. Renewing the same plan adds a
 * month after the current paid period; paying during a trial keeps the unused
 * trial days. Switching to a different plan starts the new plan today.
 *
 * The first Pro payment also brings one free month, so the paid month it buys
 * starts when that free month ends.
 */
export function nextPaidUntil(org: BillingInput, plan: string, now: Date = new Date()): Date {
  const target = normalisePlan(plan);
  const samePlan = planOf(org.plan) === target;
  const paidActive = time(org.paid_until) > now.getTime();
  let start = now.getTime();
  if (samePlan && paidActive) start = time(org.paid_until);
  if (PLANS[target].trial) {
    const trialEnd = time(org.trial_ends_at);
    // A trial already running is finished first; its unused days are kept.
    if (trialEnd > now.getTime()) start = Math.max(start, trialEnd);
    // Otherwise the free month that comes with the first payment runs first.
    else if (!paidActive) start = addMonths(new Date(start), TRIAL_MONTHS).getTime();
  }
  return addMonths(new Date(start), monthsOf(plan));
}

export function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG")}`;
}

export type BillingStatus = "trial" | "active" | "expired";

export interface BillingState {
  status: BillingStatus;
  /** Pro bought without school buses: no fleet tools, while it is live. */
  noBuses: boolean;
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
  /** Several schools with their own administrators: Pro, live. */
  multiCampus: boolean;
  /** Plan in force, even during the trial; Basic when the school never chose one. */
  effectivePlan: PlanId;
  /** A GoGuard comped account: fully paid for good, so it never expires. */
  comped: boolean;
}

const DAY = 86_400_000;

export function billingState(
  org: BillingInput,
  now: Date = new Date(),
  options: { noBuses?: boolean } = {},
): BillingState {
  // Comped schools are paid on every plan, with no end date, before any date
  // is looked at.
  if (isCompedAccount(org.admin_email))
    return {
      status: "active",
      plan: "pro",
      effectivePlan: "pro",
      daysLeft: 0,
      canSendEmails: true,
      canExport: true,
      transportActive: !options.noBuses,
      multiCampus: true,
      noBuses: !!options.noBuses,
      comped: true,
    };
  const t = now.getTime();
  const paid = time(org.paid_until);
  const trial = time(org.trial_ends_at);
  // A trial is the free month after a payment, so it is checked first: the
  // school already paid, but the app still shows the free month it is enjoying.
  if (trial > t)
    return {
      status: "trial",
      plan: "pro",
      effectivePlan: "pro",
      daysLeft: Math.ceil((trial - t) / DAY),
      canSendEmails: true,
      canExport: true,
      // The free month never adds fleet tools a no-bus school did not buy.
      transportActive: !options.noBuses,
      multiCampus: true,
      noBuses: !!options.noBuses,
      comped: false,
    };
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
      transportActive: p.transport && !options.noBuses,
      multiCampus: p.multiCampus,
      noBuses: !!options.noBuses,
      comped: false,
    };
  }
  return {
    status: "expired",
    plan: null,
    effectivePlan: planOf(org.plan),
    daysLeft: 0,
    canSendEmails: false,
    canExport: false,
    transportActive: false,
    multiCampus: false,
    noBuses: false,
    comped: false,
  };
}
