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

/**
 * Pro bought by a school that runs no buses. It is still Pro (several schools,
 * one bill): 8,500 for the main school and 7,500 for the second, both for their
 * first 100 pupils, and nobody on the plan gets fleet tools.
 */
export const NO_BUS_PRO_NAME = "Pro No-Bus";

export type BillingCycle = "monthly" | "termly";

export interface PupilTier {
  id: string;
  minPupils: number;
  maxPupils: number;
  label: string;
  /** Monthly price for a school on this pupil band, per plan. */
  amounts: Record<PricingPlanId, number>;
}

/**
 * Commission configuration for the Growth Partner Platform. Stored in
 * `pricing_settings` under the `commission` key, following the same pattern
 * as `extras` and `cost_rates`. Admin-editable; changes are audited via
 * `pricing_change_log`.
 */
export interface CommissionConfig {
  /** The subscription amount that commissions are calculated against. */
  commissionBase: "subscription_amount" | "net_revenue";
  /** Percentage paid on the initial acquisition (0–100). */
  initialPercentage: number;
  /** Percentage paid on recurring renewals (0–100). */
  recurringPercentage: number;
  /** How many renewal cycles earn a recurring commission. */
  recurringCycles: number;
  /** Minimum subscription value (in naira) to qualify for commission. */
  minimumQualifyingSubscription: number;
  /** ISO date from which new commissions are calculated. */
  activationDate: string;
  /** Configuration version, incremented on each change. */
  version: number;
  /** ISO date the current version became effective. */
  effectiveDate: string;
}

export const DEFAULT_COMMISSION: CommissionConfig = {
  commissionBase: "subscription_amount",
  initialPercentage: 10,
  recurringPercentage: 5,
  recurringCycles: 3,
  minimumQualifyingSubscription: 0,
  activationDate: "2026-12-01",
  version: 1,
  effectiveDate: "2026-12-01",
};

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

/** Free pupil slots a bigger school gets on top of what it pays for. */
export interface FreePupilSlotRule {
  /** The school must have more pupils than this to get the slots. */
  abovePupils: number;
  slots: number;
}

/**
 * One pupil band above the free 100. The rate only applies to the pupils
 * inside the band, so a school never pays less for admitting one more child.
 */
export interface PupilBand {
  /** The last pupil count the rate covers. */
  upToPupils: number;
  /** Monthly price of each pupil inside the band. */
  rateNaira: number;
}

export interface PricingConfig {
  currency: string;
  tiers: PupilTier[];
  /** Buses covered by the plan on the main school. */
  includedBuses: Record<PricingPlanId, number>;
  extraBusNaira: number;
  /** Monthly price of the second school on Pro for its first 100 pupils. */
  extraSchoolNaira: number;
  /** Monthly price of a third or further school on Pro for its first 100 pupils. */
  extraBranchNaira: number;
  /** Buses included with the second school on Pro. */
  extraSchoolBuses: number;
  /** Buses included with each third or further school on Pro. */
  extraBranchBuses: number;
  /** What each pupil costs inside each band after the first 100. */
  pupilBands: PupilBand[];
  /** Pupils every school is billed for, however small it is. */
  minimumPupils: number;
  /** Pupil slots a bigger school may fill without paying for them. */
  freePupilSlots: FreePupilSlotRule[];
  /** Price of each pupil above the highest band. 0 = ask for a tailored quote. */
  overagePupilNaira: number;
  /**
   * The smallest monthly bill on a plan, whatever it runs. Pro starts at
   * 26,000 for two schools of up to 100 pupils each with five buses, so its
   * bill never sits below that figure.
   */
  minimumMonthlyNaira: Partial<Record<PricingPlanId, number>>;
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
      amounts: { basic: 33_300, standard: 38_300, pro: 33_300 },
    },
    {
      id: "pupils-101-200",
      minPupils: 101,
      maxPupils: 200,
      label: "101–200 pupils",
      amounts: { basic: 10_500, standard: 16_000, pro: 11_000 },
    },
    {
      id: "pupils-201-300",
      minPupils: 201,
      maxPupils: 300,
      label: "201–300 pupils",
      amounts: { basic: 38_300, standard: 43_300, pro: 38_300 },
    },
    {
      id: "pupils-301-500",
      minPupils: 301,
      maxPupils: 500,
      label: "301–500 pupils",
      amounts: { basic: 42_300, standard: 48_300, pro: 43_300 },
    },
    {
      id: "pupils-501-750",
      minPupils: 501,
      maxPupils: 750,
      label: "501–750 pupils",
      amounts: { basic: 47_300, standard: 55_800, pro: 50_800 },
    },
    {
      id: "pupils-751-1000",
      minPupils: 751,
      maxPupils: 1_000,
      label: "751–1,000 pupils",
      amounts: { basic: 52_300, standard: 65_800, pro: 60_800 },
    },
  ],
  // Standard carries three buses, and Pro gives the main school the same three
  // plus two at every extra school: five for two schools.
  includedBuses: { basic: 0, standard: 3, pro: 3 },
  extraBusNaira: 5_000,
  // The second school on Pro is 7,500 for its first 100 pupils with two buses.
  // Every school after that is 12,500 with three buses, one of them paid for.
  // Pupils above 100 are charged on the same bands at every school.
  extraSchoolNaira: 7_500,
  extraBranchNaira: 12_500,
  extraSchoolBuses: 2,
  extraBranchBuses: 3,
  // Every pupil after the plan's first 100 is charged by band, and each rate
  // only covers the pupils inside its own band: 565 pupils are 150 at 80, 250
  // at 75 and 65 at 70, which is 30,800 on top of the 100-pupil price.
  pupilBands: [
    { upToPupils: 250, rateNaira: 314 },
    { upToPupils: 500, rateNaira: 309 },
    { upToPupils: 750, rateNaira: 304 },
    { upToPupils: 1_000, rateNaira: 300 },
  ],
  minimumPupils: 100,
  freePupilSlots: [
    { abovePupils: 200, slots: 10 },
    { abovePupils: 500, slots: 15 },
    { abovePupils: 750, slots: 20 },
  ],
  overagePupilNaira: 0,
  // Pro is sold from two schools: 8,500 for the main school and 7,500 for the
  // second, plus two paid buses at 5,000 each. Five buses come with the two
  // schools, so 26,000 covers both schools at 100 pupils and five buses.
  minimumMonthlyNaira: { pro: 50_800 },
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
      amounts: { basic: 33_300, standard: 38_300, pro: 33_300 },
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

/** Pupils a school is billed for: never fewer than the plan's minimum. */
export function chargedPupils(config: PricingConfig, pupils: number): number {
  return Math.min(
    maxBandPupils(config),
    Math.max(1, Math.max(wholeNumber(config.minimumPupils, 100), wholeNumber(pupils, 1))),
  );
}

/** The entry price of a plan: what its first 100 pupils cost. */
export function entryPriceNaira(config: PricingConfig, plan: PricingPlanId): number {
  const first = [...config.tiers].sort((a, b) => a.minPupils - b.minPupils)[0];
  return first?.amounts[plan] ?? DEFAULT_PRICING.tiers[0]?.amounts[plan] ?? 0;
}

/** The configured pupil bands, smallest first, with any junk values dropped. */
export function sortedPupilBands(config: PricingConfig): PupilBand[] {
  return [...(config.pupilBands ?? [])]
    .map((band) => ({
      upToPupils: wholeNumber(band.upToPupils, 0),
      rateNaira: wholeNumber(band.rateNaira, 0),
    }))
    .filter((band) => band.upToPupils > 0)
    .sort((a, b) => a.upToPupils - b.upToPupils);
}

/**
 * The monthly pupil charge for one school, band by band. Each rate covers only
 * the pupils inside its own band, the way income tax works, so the bill never
 * drops when a school admits one more child. 565 pupils are 150 at 80, 250 at
 * 75 and 65 at 70: 30,800. Nothing is charged for the first 100 pupils, whose
 * price is already inside the plan's base.
 */
export function bandChargeNaira(config: PricingConfig, pupils: number): number {
  const charged = chargedPupils(config, pupils);
  const start = Math.max(1, wholeNumber(config.minimumPupils, 100));
  let total = 0;
  let cursor = start;
  for (const band of sortedPupilBands(config)) {
    if (charged <= cursor) break;
    const upTo = Math.min(charged, band.upToPupils);
    if (upTo > cursor) total += (upTo - cursor) * band.rateNaira;
    cursor = upTo;
  }
  return total;
}

/** The rate the very next pupil after this count would cost. */
export function nextPupilRateNaira(config: PricingConfig, pupils: number): number {
  const charged = chargedPupils(config, pupils);
  return sortedPupilBands(config).find((band) => charged < band.upToPupils)?.rateNaira ?? 0;
}

/**
 * Monthly pupil price for one school: the 100-pupil entry price plus the
 * banded charge above it. A school with 565 pupils on Basic pays
 * 8,500 + 30,800 = 39,300, and the count never reaches back below 100.
 */
export function pupilPriceNaira(
  config: PricingConfig,
  plan: PricingPlanId,
  pupils: number,
): number {
  return entryPriceNaira(config, plan) + bandChargeNaira(config, pupils);
}

/** The pupil bands in one sentence, ready for pricing copy. */
export function pupilBandSentence(config: PricingConfig): string {
  const bands = sortedPupilBands(config);
  const start = Math.max(1, wholeNumber(config.minimumPupils, 100));
  return bands
    .map((band, index) => {
      const from = index === 0 ? start + 1 : Math.max(start, bands[index - 1]?.upToPupils ?? start) + 1;
      return `₦${band.rateNaira.toLocaleString("en-NG")} for pupils ${from.toLocaleString(
        "en-NG",
      )} to ${band.upToPupils.toLocaleString("en-NG")}`;
    })
    .join(", ");
}

/** Free pupil slots a school of this size gets on top of what it pays for. */
export function freePupilSlotsFor(config: PricingConfig, pupils: number): number {
  const count = chargedPupils(config, pupils);
  return [...(config.freePupilSlots ?? [])]
    .sort((a, b) => a.abovePupils - b.abovePupils)
    .reduce((slots, rule) => (count > rule.abovePupils ? Math.max(slots, rule.slots) : slots), 0);
}

/**
 * One extra school on Pro. Each school brings its own 100-pupil base and then
 * the same pupil bands: the second school is 7,500 with two buses, and a third
 * or further school is 12,500 with three buses, one of them paid for. Basic and
 * Standard cannot buy an extra school.
 */
export function extraSchoolPriceNaira(
  config: PricingConfig,
  plan: PricingPlanId,
  pupils: number,
  index = 0,
): number {
  if (plan !== "pro") return 0;
  const base = index === 0 ? config.extraSchoolNaira : config.extraBranchNaira;
  return Math.max(0, base) + bandChargeNaira(config, pupils);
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
  /**
   * Active pupils at the main school. When it is left out, the extra schools'
   * pupils are taken off `pupils`, so a caller that only knows the total still
   * gets the right main-school band.
   */
  mainPupils?: number | undefined;
  /** Active pupils in each extra school, in branch order. */
  branchPupils?: number[] | undefined;
  /** Pro only: the school runs no buses, so none is covered or charged. */
  noBuses?: boolean | undefined;
  cycle?: BillingCycle | undefined;
}

export interface QuoteLine {
  label: string;
  detail?: string;
  amountNaira: number;
}

export interface SubscriptionQuote {
  plan: PricingPlanId;
  /** What the school is buying: Pro, or Pro No-Bus without school buses. */
  planName: string;
  /** Pro bought without school buses: nothing is covered or charged for buses. */
  noBuses: boolean;
  cycle: BillingCycle;
  pupils: number;
  schools: number;
  activeBuses: number;
  tier: { id: string; label: string; minPupils: number; maxPupils: number };
  /** Pupils at the main school, priced in the main pupil band. */
  mainPupils: number;
  /** Pupils in each extra school, in branch order. */
  extraBranchPupils: number[];
  /** Monthly price of each extra school, in branch order. */
  extraBranchPrices: number[];
  includedPupilCapacity: number;
  billingMonths: number;
  baseNaira: number;
  extraSchools: number;
  extraSchoolNaira: number;
  includedBuses: number;
  extraBuses: number;
  extraBusNaira: number;
  /** Pro's two paid buses inside the base for its first two schools. */
  transportNaira: number;
  /** Pupils charged at the per-pupil rate, above each school's first 100. */
  pupilChargeNaira: number;
  /** Free pupil slots included on top of the paid pupil capacity. */
  freePupilSlots: number;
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
  // Pro can be bought without school buses: the main school pays 8,500 and the
  // second 7,500 for its first 100 pupils, with each school after that at
  // 12,500. No bus is covered or charged, and the plan carries no fleet tools.
  const noBuses = plan === "pro" && input.noBuses === true;
  const activeBuses = plan === "basic" || noBuses ? 0 : wholeNumber(input.buses, 0);

  // Each extra school is priced on its own pupils, so a branch with 400 pupils
  // pays for the 301–500 band rather than riding on the main school's band.
  const extraCount = plan === "pro" ? Math.max(0, schools - 1) : 0;
  const extraBranchPupils = Array.from({ length: extraCount }, (_, index) =>
    Math.max(1, wholeNumber(input.branchPupils?.[index], 1)),
  );
  const branchPupilTotal = extraBranchPupils.reduce((sum, count) => sum + count, 0);
  // A caller that sends the extra schools' pupils separately is sending the
  // total as well, so the main school's share is what is left. A caller with
  // no per-school figures is pricing one school, so the total is its own.
  const mainPupils = Math.max(
    1,
    wholeNumber(
      input.mainPupils ??
        (input.branchPupils?.length ? pupils - branchPupilTotal : pupils),
      1,
    ),
  );

  const tier = tierFor(mainPupils, config);
  const topBand = maxBandPupils(config);
  const needsCustomQuote = pupils > topBand;

  // Every school pays the banded rate for each pupil after its first 100, so a
  // school that grows by one pupil pays for exactly that pupil. The minimum
  // keeps a small school on the 100-pupil price instead of shrinking below it.
  // Without buses the main school is 8,500 and the second 7,500, so two schools
  // start at 16,000 instead of Pro's 26,000 with its buses. Pupils above 100
  // are charged on the same bands at every school.
  const baseNaira = pupilPriceNaira(config, plan, mainPupils);
  const extraBranchPrices = extraBranchPupils.map((count, index) =>
    extraSchoolPriceNaira(config, plan, count, index),
  );
  const extraSchools = extraBranchPrices.length;
  const extraSchoolNaira = extraBranchPrices.reduce((sum, price) => sum + price, 0);
  // What the bill pays for, plus the free slots a bigger school gets.
  const billedPupilCapacity =
    chargedPupils(config, mainPupils) +
    extraBranchPupils.reduce((sum, count) => sum + chargedPupils(config, count), 0);
  const freePupilSlots =
    freePupilSlotsFor(config, mainPupils) +
    extraBranchPupils.reduce((sum, count) => sum + freePupilSlotsFor(config, count), 0);
  // The pupil part of the bill, added up school by school: what the bands
  // charge at every school, none of the 100-pupil bases and no buses.
  const pupilChargeNaira =
    bandChargeNaira(config, mainPupils) +
    extraBranchPupils.reduce((sum, count) => sum + bandChargeNaira(config, count), 0);

  // The second school brings two buses and each further school brings three.
  const extraSchoolsBuses =
    extraCount === 0
      ? 0
      : config.extraSchoolBuses + (extraCount - 1) * config.extraBranchBuses;
  const includedBuses = noBuses
    ? 0
    : config.includedBuses[plan] + (plan === "pro" ? extraSchoolsBuses : 0);
  const extraBuses = Math.max(0, activeBuses - includedBuses);
  const extraBusNaira = extraBuses * config.extraBusNaira;

  // Two of the five buses that come with Pro's first two schools are paid for
  // inside the base. Charging them explicitly keeps Pro above Standard at every
  // fleet size, instead of only topping the bill up to a minimum.
  const transportNaira =
    plan === "pro" && !noBuses
      ? Math.max(0, config.extraSchoolBuses) * config.extraBusNaira
      : 0;

  const rawMonthlyNaira = baseNaira + extraSchoolNaira + transportNaira + extraBusNaira;
  // A plan can have a floor: Pro with buses is sold from two schools with five
  // buses, so nothing on it is billed below that figure.
  // Pro without buses has no floor: two schools of 100 pupils are billed 16,000,
  // 8,500 for the main school and 7,500 for the second.
  const minimum = noBuses
    ? 0
    : Math.max(0, wholeNumber(config.minimumMonthlyNaira[plan] ?? 0, 0));
  const minimumTopUp = Math.max(0, minimum - rawMonthlyNaira);
  const monthlyNaira = rawMonthlyNaira + minimumTopUp;
  const billingMonths = cycle === "termly" ? Math.max(1, config.termlyMonths) : 1;
  const listNaira = monthlyNaira * billingMonths;
  const discountNaira = Math.round(
    (listNaira * Math.max(0, Math.min(100, config.termlyDiscountPercent))) / 100,
  );
  const totalNaira = Math.max(0, listNaira - discountNaira);

  const lines: QuoteLine[] = [
    {
      label: `${planName(plan, noBuses)} plan`,
      detail: `${chargedPupils(config, mainPupils).toLocaleString("en-NG")} pupils`,
      amountNaira: baseNaira,
    },
  ];
  extraBranchPupils.forEach((count, index) => {
    const buses = noBuses ? 0 : index === 0 ? config.extraSchoolBuses : config.extraBranchBuses;
    lines.push({
      label: extraCount === 1 ? "Extra school" : `Extra school ${index + 2}`,
      detail: `${chargedPupils(config, count).toLocaleString("en-NG")} pupils${
        buses > 0 ? `, ${buses} buses included` : ""
      }`,
      amountNaira: extraBranchPrices[index] ?? 0,
    });
  });
  if (noBuses)
    lines.push({
      label: "No buses",
      detail: "This plan has no school transport, so no bus is charged",
      amountNaira: 0,
    });
  else if (plan !== "basic")
    lines.push({
      label: plan === "pro" ? "Buses" : "Buses included",
      detail:
        plan === "pro"
          ? `${includedBuses} buses in total, ${config.extraSchoolBuses} paid for inside the base`
          : `${includedBuses} ${includedBuses === 1 ? "bus" : "buses"} covered by the plan`,
      amountNaira: transportNaira,
    });
  if (extraBuses > 0)
    lines.push({
      label: `${extraBuses} extra ${extraBuses === 1 ? "bus" : "buses"}`,
      detail: "Above the buses included in your plan",
      amountNaira: extraBusNaira,
    });
  if (minimumTopUp > 0)
    lines.push({
      label: `${planLabel(plan)} minimum`,
      detail: "The smallest bill on this plan, with its first schools and buses",
      amountNaira: minimumTopUp,
    });
  if (discountNaira > 0)
    lines.push({
      label: "Termly discount",
      detail: `${config.termlyDiscountPercent}% off ${billingMonths} months`,
      amountNaira: -discountNaira,
    });

  return {
    plan,
    planName: planName(plan, noBuses),
    noBuses,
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
    mainPupils,
    extraBranchPupils,
    extraBranchPrices,
    // The gate opens for every pupil the bill pays for, plus the free slots a
    // bigger school gets, so a school can always register what it bought.
    includedPupilCapacity: billedPupilCapacity + freePupilSlots,
    billingMonths,
    baseNaira,
    extraSchools,
    extraSchoolNaira,
    includedBuses,
    extraBuses,
    extraBusNaira,
    transportNaira,
    pupilChargeNaira,
    freePupilSlots,
    monthlyNaira,
    listNaira,
    discountNaira,
    totalNaira,
    needsCustomQuote,
    lines,
  };
}

export function planLabel(plan: PricingPlanId): string {
  if (plan === "basic") return "Basic";
  if (plan === "standard") return "Standard";
  return "Pro";
}

/** The name a school sees for what it is buying. */
export function planName(plan: PricingPlanId, noBuses = false): string {
  return plan === "pro" && noBuses ? NO_BUS_PRO_NAME : planLabel(plan);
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

/**
 * Normalises a stored commission configuration, falling back to defaults for
 * any missing or invalid field so a half-filled settings row can never produce
 * a wrong commission.
 */
export function normaliseCommissionConfig(
  stored: Partial<CommissionConfig> | null | undefined,
): CommissionConfig {
  const base = DEFAULT_COMMISSION;
  if (!stored) return { ...base };
  const initialPercentage = Math.max(
    0,
    Math.min(100, Number(stored.initialPercentage) || base.initialPercentage),
  );
  const recurringPercentage = Math.max(
    0,
    Math.min(100, Number(stored.recurringPercentage) || base.recurringPercentage),
  );
  const recurringCycles = Math.max(1, Math.trunc(Number(stored.recurringCycles) || base.recurringCycles));
  const minimumQualifyingSubscription = Math.max(
    0,
    Math.trunc(Number(stored.minimumQualifyingSubscription) || base.minimumQualifyingSubscription),
  );
  const commissionBase =
    stored.commissionBase === "net_revenue" ? "net_revenue" : "subscription_amount";
  const version = Math.max(1, Math.trunc(Number(stored.version) || base.version));
  return {
    commissionBase,
    initialPercentage,
    recurringPercentage,
    recurringCycles,
    minimumQualifyingSubscription,
    activationDate: stored.activationDate || base.activationDate,
    version,
    effectiveDate: stored.effectiveDate || base.effectiveDate,
  };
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
    extraBranchNaira: wholeNumber(stored?.extraBranchNaira, base.extraBranchNaira),
    extraSchoolBuses: wholeNumber(stored?.extraSchoolBuses, base.extraSchoolBuses),
    extraBranchBuses: wholeNumber(stored?.extraBranchBuses, base.extraBranchBuses),
    pupilBands:
      Array.isArray(stored?.pupilBands) && stored.pupilBands.length > 0
        ? sortedPupilBands({ ...base, pupilBands: stored.pupilBands })
        : base.pupilBands,
    minimumPupils: Math.max(1, wholeNumber(stored?.minimumPupils, base.minimumPupils)),
    freePupilSlots:
      Array.isArray(stored?.freePupilSlots) && stored.freePupilSlots.length > 0
        ? stored.freePupilSlots
        : base.freePupilSlots,
    overagePupilNaira: wholeNumber(stored?.overagePupilNaira, base.overagePupilNaira),
    termlyMonths: Math.max(1, wholeNumber(stored?.termlyMonths, base.termlyMonths)),
    termlyDiscountPercent: Math.max(
      0,
      Math.min(100, Number(stored?.termlyDiscountPercent) || base.termlyDiscountPercent),
    ),
    minimumMonthlyNaira: {
      ...base.minimumMonthlyNaira,
      ...(stored?.minimumMonthlyNaira ?? {}),
    },
    graceDays: wholeNumber(stored?.graceDays, base.graceDays),
    trialDays: wholeNumber(stored?.trialDays, base.trialDays),
    costRates: { ...base.costRates, ...(stored?.costRates ?? {}) },
  };
}
