/**
 * GoGuard pupil-based pricing engine.
 *
 * Pure functions and plain data only, so it can run on the server (checkout,
 * profitability, snapshots) and in the browser (pricing page, calculator) with
 * identical numbers. The public pricing page, the school's billing panel, the
 * Paystack checkout and the finance dashboard all read their prices from one
 * place: a price typed once is the price everywhere.
 *
 * The values below are the proposed launch prices. They are stored in the
 * database (pricing_tiers, pricing_settings) and can be changed by a GoGuard
 * finance administrator without editing source code; these defaults are only
 * the fallback used before the database has been configured.
 */

export type PricingPlanId = "basic" | "standard" | "pro";
export const PRICING_PLAN_IDS: PricingPlanId[] = ["basic", "standard", "pro"];

export type BillingCycle = "monthly" | "termly";

export interface PupilTier {
  id: string;
  minPupils: number;
  maxPupils: number;
  label: string;
  /** Monthly price for a school on this pupil band, per plan. */
  amounts: Record<PricingPlanId, number>;
}

/** What one unit of usage costs GoGuard. Super Admin editable. */
export interface CostRates {
  gpsPerHourNaira: number;
  journeyNaira: number;
  pushNaira: number;
  smsNaira: number;
  whatsappNaira: number;
  storagePerGbNaira: number;
  paymentProcessingPercent: number;
}

export interface PricingConfig {
  currency: string;
  tiers: PupilTier[];
  /** Buses covered by the plan on the main school. */
  includedBuses: Record<PricingPlanId, number>;
  extraBusNaira: number;
  extraSchoolNaira: number;
  extraSchoolBuses: number;
  /** Price of each pupil above the highest band. 0 = ask for a tailored quote. */
  overagePupilNaira: number;
  termlyMonths: number;
  termlyDiscountPercent: number;
  graceDays: number;
  trialDays: number;
  costRates: CostRates;
}

export const DEFAULT_PRICING: PricingConfig = {
  currency: "NGN",
  tiers: [
    {
      id: "pupils-1-100",
      minPupils: 1,
      maxPupils: 100,
      label: "1–100 pupils",
      amounts: { basic: 8_500, standard: 17_500, pro: 17_500 },
    },
    {
      id: "pupils-101-200",
      minPupils: 101,
      maxPupils: 200,
      label: "101–200 pupils",
      amounts: { basic: 10_500, standard: 20_000, pro: 20_000 },
    },
    {
      id: "pupils-201-300",
      minPupils: 201,
      maxPupils: 300,
      label: "201–300 pupils",
      amounts: { basic: 13_500, standard: 22_500, pro: 22_500 },
    },
    {
      id: "pupils-301-500",
      minPupils: 301,
      maxPupils: 500,
      label: "301–500 pupils",
      amounts: { basic: 17_500, standard: 27_500, pro: 27_500 },
    },
    {
      id: "pupils-501-750",
      minPupils: 501,
      maxPupils: 750,
      label: "501–750 pupils",
      amounts: { basic: 22_500, standard: 35_000, pro: 35_000 },
    },
    {
      id: "pupils-751-1000",
      minPupils: 751,
      maxPupils: 1_000,
      label: "751–1,000 pupils",
      amounts: { basic: 27_500, standard: 45_000, pro: 45_000 },
    },
  ],
  includedBuses: { basic: 0, standard: 3, pro: 3 },
  extraBusNaira: 5_000,
  extraSchoolNaira: 14_000,
  extraSchoolBuses: 2,
  overagePupilNaira: 0,
  termlyMonths: 3,
  termlyDiscountPercent: 0,
  graceDays: 14,
  trialDays: 30,
  costRates: {
    gpsPerHourNaira: 0,
    journeyNaira: 0,
    pushNaira: 0,
    smsNaira: 0,
    whatsappNaira: 0,
    storagePerGbNaira: 0,
    paymentProcessingPercent: 0,
  },
};

/** A positive whole number, or the fallback. */
export function wholeNumber(value: number | null | undefined, fallback: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value as number)) : fallback;
}

/** The pupil band a school falls in. Above the top band, the top band applies. */
export function tierFor(pupils: number, config: PricingConfig = DEFAULT_PRICING): PupilTier {
  const count = Math.max(1, wholeNumber(pupils, 1));
  const tiers = [...config.tiers].sort((a, b) => a.minPupils - b.minPupils);
  const match = tiers.find((t) => count >= t.minPupils && count <= t.maxPupils);
  const fallback: PupilTier = tiers[tiers.length - 1] ??
    DEFAULT_PRICING.tiers[0] ?? {
      id: "pupils-1-100",
      minPupils: 1,
      maxPupils: 100,
      label: "1–100 pupils",
      amounts: { basic: 8_500, standard: 17_500, pro: 17_500 },
    };
  return match ?? fallback;
}

/** Monthly base price for a plan at a pupil count. */
export function tierPriceNaira(
  plan: PricingPlanId,
  pupils: number,
  config: PricingConfig = DEFAULT_PRICING,
): number {
  return tierFor(pupils, config).amounts[plan];
}

/** Highest pupil count covered by the configured bands. */
export function maxBandPupils(config: PricingConfig = DEFAULT_PRICING): number {
  return config.tiers.reduce((max, tier) => Math.max(max, tier.maxPupils), 1);
}

export interface SubscriptionInput {
  plan: PricingPlanId;
  /** Active enrolled pupils, never logins or parent accounts. */
  pupils: number;
  /** Schools on the bill: 1 normally, 2 or more on Pro. */
  schools?: number | undefined;
  /** Active buses on the road (inactive buses are not billed). */
  buses?: number | undefined;
  cycle?: BillingCycle | undefined;
}

export interface QuoteLine {
  label: string;
  detail?: string;
  amountNaira: number;
}

export interface SubscriptionQuote {
  plan: PricingPlanId;
  cycle: BillingCycle;
  pupils: number;
  schools: number;
  activeBuses: number;
  tier: { id: string; label: string; minPupils: number; maxPupils: number };
  includedPupilCapacity: number;
  billingMonths: number;
  baseNaira: number;
  extraSchools: number;
  extraSchoolNaira: number;
  includedBuses: number;
  extraBuses: number;
  extraBusNaira: number;
  overagePupils: number;
  overageNaira: number;
  monthlyNaira: number;
  listNaira: number;
  discountNaira: number;
  totalNaira: number;
  needsCustomQuote: boolean;
  lines: QuoteLine[];
}

/**
 * The whole bill for a school, transparent and itemised.
 *
 * Basic: one school, no buses. Standard: one school with its included buses.
 * Pro: the main school at the Standard price plus each additional school,
 * and every school brings its own included buses.
 */
export function quoteSubscription(
  config: PricingConfig,
  input: SubscriptionInput,
): SubscriptionQuote {
  const plan = input.plan;
  const cycle: BillingCycle = input.cycle === "termly" ? "termly" : "monthly";
  const pupils = Math.max(1, wholeNumber(input.pupils, 1));

  const requestedSchools = Math.max(1, wholeNumber(input.schools, 1));
  const schools = plan === "pro" ? Math.max(2, requestedSchools) : 1;
  const activeBuses = plan === "basic" ? 0 : wholeNumber(input.buses, 0);

  const tier = tierFor(pupils, config);
  const topBand = maxBandPupils(config);
  const overagePupils = Math.max(0, pupils - topBand);
  const overageNaira = overagePupils * Math.max(0, config.overagePupilNaira);

  const baseNaira = tier.amounts[plan];
  const extraSchools = plan === "pro" ? Math.max(0, schools - 1) : 0;
  const extraSchoolNaira = extraSchools * config.extraSchoolNaira;

  const includedBuses =
    config.includedBuses[plan] +
    (plan === "pro" ? config.extraSchoolBuses * Math.max(0, schools - 1) : 0);
  const extraBuses = Math.max(0, activeBuses - includedBuses);
  const extraBusNaira = extraBuses * config.extraBusNaira;

  const monthlyNaira = baseNaira + extraSchoolNaira + extraBusNaira + overageNaira;
  const billingMonths = cycle === "termly" ? Math.max(1, config.termlyMonths) : 1;
  const listNaira = monthlyNaira * billingMonths;
  const discountNaira = Math.round(
    (listNaira * Math.max(0, Math.min(100, config.termlyDiscountPercent))) / 100,
  );
  const totalNaira = Math.max(0, listNaira - discountNaira);

  const lines: QuoteLine[] = [
    {
      label: `${planLabel(plan)} plan`,
      detail: tier.label,
      amountNaira: baseNaira,
    },
  ];
  if (extraSchools > 0)
    lines.push({
      label: `${extraSchools} extra ${extraSchools === 1 ? "school" : "schools"}`,
      detail: "Additional school on Pro",
      amountNaira: extraSchoolNaira,
    });
  if (plan !== "basic")
    lines.push({
      label: "Buses included",
      detail: `${includedBuses} ${includedBuses === 1 ? "bus" : "buses"} covered by the plan`,
      amountNaira: 0,
    });
  if (extraBuses > 0)
    lines.push({
      label: `${extraBuses} extra ${extraBuses === 1 ? "bus" : "buses"}`,
      detail: "Above the buses included in your plan",
      amountNaira: extraBusNaira,
    });
  if (overagePupils > 0 && overageNaira > 0)
    lines.push({
      label: `${overagePupils} pupils above ${topBand}`,
      detail: "Pupils beyond the highest configured band",
      amountNaira: overageNaira,
    });
  if (discountNaira > 0)
    lines.push({
      label: "Termly discount",
      detail: `${config.termlyDiscountPercent}% off ${billingMonths} months`,
      amountNaira: -discountNaira,
    });

  return {
    plan,
    cycle,
    pupils,
    schools,
    activeBuses,
    tier: {
      id: tier.id,
      label: tier.label,
      minPupils: tier.minPupils,
      maxPupils: tier.maxPupils,
    },
    includedPupilCapacity: tier.maxPupils,
    billingMonths,
    baseNaira,
    extraSchools,
    extraSchoolNaira,
    includedBuses,
    extraBuses,
    extraBusNaira,
    overagePupils,
    overageNaira,
    monthlyNaira,
    listNaira,
    discountNaira,
    totalNaira,
    needsCustomQuote: overagePupils > 0 && config.overagePupilNaira <= 0,
    lines,
  };
}

export function planLabel(plan: PricingPlanId): string {
  if (plan === "basic") return "Basic";
  if (plan === "standard") return "Standard";
  return "Pro";
}

export function planNote(plan: PricingPlanId): string {
  if (plan === "basic")
    return "School administration and pupil management, without school transport.";
  if (plan === "standard") return "Complete school management with transport safety.";
  return "For proprietors who run more than one school.";
}

/** Monthly amount only, whichever billing cycle is selected. */
export function monthlyPriceNaira(
  plan: PricingPlanId,
  pupils: number,
  options: { schools?: number; buses?: number; config?: PricingConfig } = {},
): number {
  return quoteSubscription(options.config ?? DEFAULT_PRICING, {
    plan,
    pupils,
    schools: options.schools,
    buses: options.buses,
  }).monthlyNaira;
}

/* ------------------------------ Capacity ------------------------------ */

export type CapacityLevel = "ok" | "notice" | "warning" | "at_limit" | "over";

export function capacityLevel(
  activePupils: number,
  capacity: number,
): { level: CapacityLevel; percent: number } {
  const used = Math.max(0, wholeNumber(activePupils, 0));
  const cap = Math.max(0, wholeNumber(capacity, 0));
  const percent = cap > 0 ? Math.round((used / cap) * 100) : used > 0 ? 100 : 0;
  if (percent > 100) return { level: "over", percent };
  if (percent >= 100) return { level: "at_limit", percent };
  if (percent >= 90) return { level: "warning", percent };
  if (percent >= 80) return { level: "notice", percent };
  return { level: "ok", percent };
}

/* --------------------------- Profitability ---------------------------- */

export interface UsageNumbers {
  gpsMinutes: number;
  journeys: number;
  pushSent: number;
  smsSent: number;
  whatsappSent: number;
  fileBytes: number;
}

export function directCostsNaira(usage: UsageNumbers, rates: CostRates): number {
  const gb = Math.max(0, usage.fileBytes) / 1024 ** 3;
  return Math.round(
    (usage.gpsMinutes / 60) * Math.max(0, rates.gpsPerHourNaira) +
      usage.journeys * Math.max(0, rates.journeyNaira) +
      usage.pushSent * Math.max(0, rates.pushNaira) +
      usage.smsSent * Math.max(0, rates.smsNaira) +
      usage.whatsappSent * Math.max(0, rates.whatsappNaira) +
      gb * Math.max(0, rates.storagePerGbNaira),
  );
}

/** Shared fixed costs split by each school's share of pupils. */
export function allocatedCostsNaira(
  sharedFixedNaira: number,
  schoolPupils: number,
  allPupils: number,
): number {
  const total = Math.max(0, allPupils);
  if (total <= 0) return 0;
  return Math.round((Math.max(0, sharedFixedNaira) * Math.max(0, schoolPupils)) / total);
}

export interface ProfitabilityInput {
  invoicedNaira: number;
  collectedNaira: number;
  recognisedRevenueNaira: number;
  refundsNaira?: number;
  discountsNaira?: number;
  taxesNaira?: number;
  directCostsNaira: number;
  allocatedCostsNaira: number;
}

export interface ProfitabilityResult {
  outstandingNaira: number;
  totalOperatingCostsNaira: number;
  operatingContributionNaira: number;
  operatingResultNaira: number;
  contributionMargin: number;
  operatingMargin: number;
}

/**
 * Revenue is recognised for the billing period; cash collected is separate.
 * Margins are 0 when there is no revenue, never a division error.
 */
export function profitability(input: ProfitabilityInput): ProfitabilityResult {
  const recognised = Math.max(0, input.recognisedRevenueNaira);
  const direct = Math.max(0, input.directCostsNaira);
  const allocated = Math.max(0, input.allocatedCostsNaira);
  const totalOperatingCostsNaira = direct + allocated;
  const operatingContributionNaira = recognised - direct;
  const operatingResultNaira = recognised - totalOperatingCostsNaira;
  const contributionMargin =
    recognised > 0 ? Math.round((operatingContributionNaira / recognised) * 1000) / 10 : 0;
  const operatingMargin =
    recognised > 0 ? Math.round((operatingResultNaira / recognised) * 1000) / 10 : 0;
  return {
    outstandingNaira: Math.max(
      0,
      Math.max(0, input.invoicedNaira) - Math.max(0, input.collectedNaira),
    ),
    totalOperatingCostsNaira,
    operatingContributionNaira,
    operatingResultNaira,
    contributionMargin,
    operatingMargin,
  };
}

/* ------------------------------- Months ------------------------------- */

/** First day of a month, as `YYYY-MM-01`, in UTC. */
export function monthStart(date: Date | string = new Date()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export function monthLabel(month: string): string {
  const d = new Date(`${monthStart(month)}T00:00:00Z`);
  return d.toLocaleDateString("en-NG", { month: "short", year: "numeric", timeZone: "UTC" });
}

export function addMonthsToMonth(month: string, months: number): string {
  const d = new Date(`${monthStart(month)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return monthStart(d);
}

/* --------------------------- Config reading --------------------------- */

/**
 * Reads a stored configuration safely: anything missing falls back to the
 * default, so a half-filled settings table can never produce a wrong bill.
 */
export function normalisePricingConfig(
  stored: Partial<PricingConfig> | null | undefined,
  tiers?: PupilTier[] | null,
): PricingConfig {
  const base = DEFAULT_PRICING;
  if (!stored && !tiers) return base;
  return {
    currency: stored?.currency || base.currency,
    tiers:
      tiers && tiers.length > 0
        ? [...tiers].sort((a, b) => a.minPupils - b.minPupils)
        : (stored?.tiers ?? base.tiers),
    includedBuses: { ...base.includedBuses, ...(stored?.includedBuses ?? {}) },
    extraBusNaira: wholeNumber(stored?.extraBusNaira, base.extraBusNaira),
    extraSchoolNaira: wholeNumber(stored?.extraSchoolNaira, base.extraSchoolNaira),
    extraSchoolBuses: wholeNumber(stored?.extraSchoolBuses, base.extraSchoolBuses),
    overagePupilNaira: wholeNumber(stored?.overagePupilNaira, base.overagePupilNaira),
    termlyMonths: Math.max(1, wholeNumber(stored?.termlyMonths, base.termlyMonths)),
    termlyDiscountPercent: Math.max(
      0,
      Math.min(100, Number(stored?.termlyDiscountPercent) || base.termlyDiscountPercent),
    ),
    graceDays: wholeNumber(stored?.graceDays, base.graceDays),
    trialDays: wholeNumber(stored?.trialDays, base.trialDays),
    costRates: { ...base.costRates, ...(stored?.costRates ?? {}) },
  };
}
