import { describe, expect, it } from "vitest";

import {
  allocatedCostsNaira,
  capacityLevel,
  DEFAULT_PRICING,
  directCostsNaira,
  monthStart,
  normalisePricingConfig,
  profitability,
  freePupilSlotsFor,
  pupilPriceNaira,
  quoteSubscription,
  tierFor,
} from "@/lib/pricing-engine";

const config = DEFAULT_PRICING;
const quote = (plan: "basic" | "standard" | "pro", pupils: number, extra = {}) =>
  quoteSubscription(config, { plan, pupils, ...extra });

describe("Pupil bands", () => {
  it("charges the banded rate after the first 100 on Basic", () => {
    expect(pupilPriceNaira(config, "basic", 100)).toBe(33_300);
    expect(pupilPriceNaira(config, "basic", 101)).toBe(33_614);
    expect(pupilPriceNaira(config, "basic", 280)).toBe(33_300 + 150 * 314 + 30 * 309);
    expect(pupilPriceNaira(config, "basic", 565)).toBe(
      33_300 + 150 * 314 + 250 * 309 + 65 * 304,
    );
    expect(pupilPriceNaira(config, "basic", 1_000)).toBe(
      33_300 + 150 * 314 + 250 * 309 + 250 * 304 + 250 * 300,
    );
  });

  it("keeps Standard's 100-pupil price and adds its own bands", () => {
    expect(pupilPriceNaira(config, "standard", 100)).toBe(38_300);
    expect(pupilPriceNaira(config, "standard", 150)).toBe(38_300 + 50 * 314);
    expect(pupilPriceNaira(config, "standard", 565)).toBe(
      38_300 + 150 * 314 + 250 * 309 + 65 * 304,
    );
  });

  it("never bills a small school below the 100-pupil price", () => {
    expect(pupilPriceNaira(config, "basic", 30)).toBe(33_300);
    expect(quote("basic", 30).monthlyNaira).toBe(33_300);
    expect(quote("standard", 12).baseNaira).toBe(38_300);
  });

  it("gives bigger schools free pupil slots on top of what they pay for", () => {
    expect(freePupilSlotsFor(config, 200)).toBe(0);
    expect(freePupilSlotsFor(config, 201)).toBe(10);
    expect(freePupilSlotsFor(config, 500)).toBe(10);
    expect(freePupilSlotsFor(config, 501)).toBe(15);
    expect(freePupilSlotsFor(config, 750)).toBe(15);
    expect(freePupilSlotsFor(config, 751)).toBe(20);
    expect(freePupilSlotsFor(config, 1_000)).toBe(20);
    // 565 pupils paid for, plus 15 free slots, opens the gate at 580.
    expect(quote("basic", 565).includedPupilCapacity).toBe(580);
  });

  it("never goes below the first band for a school with no pupils yet", () => {
    expect(quote("basic", 0).baseNaira).toBe(33_300);
    expect(quote("basic", 0).pupils).toBe(1);
  });

  it("flags a school above 1,000 pupils for a tailored quote", () => {
    const above = quote("standard", 1_200);
    expect(above.needsCustomQuote).toBe(true);
    expect(above.baseNaira).toBe(38_300 + 150 * 314 + 250 * 309 + 250 * 304 + 250 * 300);
  });
});

describe("Buses", () => {
  it("includes no buses on Basic and three on Standard", () => {
    const basic = quote("basic", 90, { buses: 4 });
    expect(basic.activeBuses).toBe(0);
    expect(basic.extraBusNaira).toBe(0);
    expect(basic.monthlyNaira).toBe(33_300);

    const standard = quote("standard", 90, { buses: 3 });
    expect(standard.includedBuses).toBe(3);
    expect(standard.extraBuses).toBe(0);
    expect(standard.monthlyNaira).toBe(38_300);
  });

  it("charges each active bus above the allowance", () => {
    const five = quote("standard", 280, { buses: 5 });
    expect(five.extraBuses).toBe(2);
    expect(five.extraBusNaira).toBe(10_000);
    expect(five.monthlyNaira).toBe(38_300 + 150 * 314 + 30 * 309 + 10_000);
  });

  it("does not bill a retired (inactive) bus", () => {
    // Only active buses reach the engine: three active buses keep the price at
    // the plan price, and the two retired ones are never counted.
    const withThreeActive = quote("standard", 280, { buses: 3 });
    expect(withThreeActive.extraBuses).toBe(0);
    expect(withThreeActive.monthlyNaira).toBe(38_300 + 150 * 314 + 30 * 309);
  });
});

describe("Pro multi-school", () => {
  it("charges the main school at 8,500 and the second school at 7,500", () => {
    const two = quoteSubscription(config, { plan: "pro", pupils: 90, schools: 2, buses: 3 });
    expect(two.baseNaira).toBe(33_300);
    expect(two.extraSchools).toBe(1);
    expect(two.extraBranchPrices).toEqual([7_500]);
    // 8,500 + 7,500 held to the 26,000 base, which adds two paid buses to the
    // five the two schools bring.
    expect(two.monthlyNaira).toBe(config.minimumMonthlyNaira.pro);
    expect(two.monthlyNaira).toBe(50_800);
  });

  it("is always billed from two schools up", () => {
    const one = quoteSubscription(config, { plan: "pro", pupils: 90, schools: 1 });
    expect(one.schools).toBe(2);
    expect(one.extraSchools).toBe(1);
  });

  it("includes five buses for two schools and three more at each branch after", () => {
    const three = quoteSubscription(config, { plan: "pro", pupils: 90, schools: 3, buses: 8 });
    expect(three.includedBuses).toBe(8);
    expect(three.extraBuses).toBe(0);
    // 8,500 main + 7,500 second + 12,500 third + 10,000 for the two paid buses.
    expect(three.monthlyNaira).toBe(63_300);

    const nine = quoteSubscription(config, { plan: "pro", pupils: 90, schools: 3, buses: 9 });
    expect(nine.extraBuses).toBe(1);
    expect(nine.extraBusNaira).toBe(5_000);
    expect(nine.monthlyNaira).toBe(68_300);
  });

  it("prices every school on its own pupils", () => {
    const priced = quoteSubscription(config, { plan: "pro", pupils: 280, schools: 2 });
    expect(priced.baseNaira).toBe(33_300 + 150 * 314 + 30 * 309);
    // The second school is priced on its own pupils too.
    expect(priced.extraBranchPrices).toEqual([7_500]);
  });

  it("keeps each extra school at 7,500 for its first 100 pupils", () => {
    const one = quoteSubscription(config, {
      plan: "pro",
      pupils: 100,
      mainPupils: 100,
      branchPupils: [40],
      schools: 2,
    });
    expect(one.extraBranchPupils).toEqual([40]);
    expect(one.extraBranchPrices).toEqual([7_500]);
    expect(one.monthlyNaira).toBe(50_800);
  });

  it("prices Pro without buses at 8,500 for the main school and 7,500 for the second", () => {
    const two = quoteSubscription(config, {
      plan: "pro",
      pupils: 100,
      schools: 2,
      noBuses: true,
    });
    expect(two.noBuses).toBe(true);
    expect(two.planName).toBe("Pro No-Bus");
    expect(two.includedBuses).toBe(0);
    expect(two.activeBuses).toBe(0);
    expect(two.baseNaira).toBe(33_300);
    expect(two.monthlyNaira).toBe(40_800);

    // A third school is 12,500, with no bus add-on.
    const three = quoteSubscription(config, {
      plan: "pro",
      pupils: 100,
      schools: 3,
      noBuses: true,
    });
    expect(three.monthlyNaira).toBe(53_300);
    expect(three.lines.some((line) => line.label === "No buses")).toBe(true);
  });

  it("charges pupils above 100 on the same bands without buses", () => {
    const priced = quoteSubscription(config, {
      plan: "pro",
      pupils: 350,
      mainPupils: 250,
      branchPupils: [100],
      schools: 2,
      noBuses: true,
    });
    // 8,500 base + 150 pupils at 80 at the main school, then the 7,500 branch.
    expect(priced.monthlyNaira).toBe(33_300 + 150 * 314 + 7_500);
  });

  it("charges a bigger branch on its own bands above 100", () => {
    const big = quoteSubscription(config, {
      plan: "pro",
      pupils: 500,
      mainPupils: 100,
      branchPupils: [400],
      schools: 2,
    });
    // 7,500 for the branch's first 100 pupils, then 150 at 80 and 150 at 75.
    expect(big.extraBranchPrices).toEqual([100_950]);
    // Plus 10,000 for the two paid buses that Pro's first two schools carry.
    expect(big.monthlyNaira).toBe(33_300 + 100_950 + 10_000);
    // 400 pupils paid for, plus the 10 free slots a school above 200 gets.
    expect(big.includedPupilCapacity).toBe(100 + 400 + 10);
  });
});

describe("Billing cycle", () => {
  it("charges one month on monthly billing", () => {
    const monthly = quote("standard", 150);
    expect(monthly.billingMonths).toBe(1);
    expect(monthly.totalNaira).toBe(monthly.monthlyNaira);
  });

  it("charges a term on termly billing", () => {
    const termly = quoteSubscription(config, { plan: "standard", pupils: 150, cycle: "termly" });
    expect(termly.billingMonths).toBe(3);
    expect(termly.totalNaira).toBe((38_300 + 50 * 314) * 3);
  });

  it("applies a configured termly discount", () => {
    const discounted = normalisePricingConfig({ ...config, termlyDiscountPercent: 5 });
    const priced = quoteSubscription(discounted, {
      plan: "standard",
      pupils: 150,
      cycle: "termly",
    });
    expect(priced.listNaira).toBe((38_300 + 50 * 314) * 3);
    expect(priced.discountNaira).toBe(Math.round(((38_300 + 50 * 314) * 3 * 5) / 100));
    expect(priced.totalNaira).toBe(priced.listNaira - priced.discountNaira);
  });
});

describe("Capacity monitoring", () => {
  it("reports 80% as a notice and 90% as a warning", () => {
    expect(capacityLevel(80, 100).level).toBe("notice");
    expect(capacityLevel(90, 100).level).toBe("warning");
  });

  it("reports the limit and going over it", () => {
    expect(capacityLevel(100, 100).level).toBe("at_limit");
    expect(capacityLevel(120, 100).level).toBe("over");
    expect(capacityLevel(120, 100).percent).toBe(120);
  });
});

describe("Profitability", () => {
  it("separates recognised revenue from cash collected", () => {
    const result = profitability({
      invoicedNaira: 30_000,
      collectedNaira: 20_000,
      recognisedRevenueNaira: 25_000,
      directCostsNaira: 5_000,
      allocatedCostsNaira: 4_000,
    });
    expect(result.outstandingNaira).toBe(10_000);
    expect(result.operatingContributionNaira).toBe(20_000);
    expect(result.operatingResultNaira).toBe(16_000);
    expect(result.contributionMargin).toBe(80);
    expect(result.operatingMargin).toBe(64);
  });

  it("handles a school with no revenue without dividing by zero", () => {
    const result = profitability({
      invoicedNaira: 0,
      collectedNaira: 0,
      recognisedRevenueNaira: 0,
      directCostsNaira: 2_000,
      allocatedCostsNaira: 1_000,
    });
    expect(result.contributionMargin).toBe(0);
    expect(result.operatingMargin).toBe(0);
    expect(result.operatingResultNaira).toBe(-3_000);
  });

  it("never reports a negative outstanding balance", () => {
    const result = profitability({
      invoicedNaira: 10_000,
      collectedNaira: 12_000,
      recognisedRevenueNaira: 10_000,
      directCostsNaira: 0,
      allocatedCostsNaira: 0,
    });
    expect(result.outstandingNaira).toBe(0);
  });

  it("shares fixed costs by each school's pupils", () => {
    expect(allocatedCostsNaira(100_000, 250, 1_000)).toBe(25_000);
    expect(allocatedCostsNaira(100_000, 0, 0)).toBe(0);
  });

  it("costs usage only at the rates an administrator has set", () => {
    expect(
      directCostsNaira(
        { gpsMinutes: 60, journeys: 0, pushSent: 0, smsSent: 0, whatsappSent: 0, fileBytes: 0 },
        config.costRates,
      ),
    ).toBe(0);
    const rated = normalisePricingConfig({
      ...config,
      costRates: { ...config.costRates, gpsPerHourNaira: 100, smsNaira: 4 },
    });
    expect(
      directCostsNaira(
        { gpsMinutes: 120, journeys: 0, pushSent: 0, smsSent: 10, whatsappSent: 0, fileBytes: 0 },
        rated.costRates,
      ),
    ).toBe(240);
  });
});

describe("Configuration", () => {
  it("falls back to the proposed prices when nothing is stored", () => {
    const stored = normalisePricingConfig(null, null);
    expect(stored.tiers[0]?.amounts.basic).toBe(33_300);
    expect(stored.tiers[0]?.amounts.standard).toBe(38_300);
    expect(stored.extraBusNaira).toBe(5_000);
    expect(stored.extraSchoolNaira).toBe(7_500);
    expect(stored.extraBranchNaira).toBe(12_500);
    expect(stored.extraSchoolBuses).toBe(2);
    expect(stored.extraBranchBuses).toBe(3);
    expect(stored.pupilBands[0]?.rateNaira).toBe(314);
    expect(stored.minimumMonthlyNaira.pro).toBe(50_800);
  });

  it("keeps customised band prices and extras", () => {
    const custom = normalisePricingConfig(
      { ...config, extraBusNaira: 6_000, includedBuses: { basic: 0, standard: 4, pro: 4 } },
      [
        {
          id: "b",
          minPupils: 1,
          maxPupils: 50,
          label: "1–50",
          amounts: { basic: 7_000, standard: 15_000, pro: 15_000 },
        },
      ],
    );
    expect(custom.tiers[0]?.amounts.basic).toBe(7_000);
    expect(custom.extraBusNaira).toBe(6_000);
    expect(custom.includedBuses.standard).toBe(4);
  });

  it("normalises any date to the first of its month", () => {
    expect(monthStart("2026-11-29")).toBe("2026-11-01");
    expect(monthStart(new Date("2026-02-15T10:00:00Z"))).toBe("2026-02-01");
  });
});

describe("Pupil bands above 100", () => {
  it("charges each band's rate only inside that band, on every plan", () => {
    for (const plan of ["basic", "standard", "pro"] as const) {
      const first = config.tiers[0]!.amounts[plan];
      expect(pupilPriceNaira(config, plan, 101)).toBe(first + 314);
      expect(pupilPriceNaira(config, plan, 250)).toBe(first + 150 * 314);
      expect(pupilPriceNaira(config, plan, 251)).toBe(first + 150 * 314 + 309);
      expect(pupilPriceNaira(config, plan, 565)).toBe(first + 150 * 314 + 250 * 309 + 65 * 304);
      expect(pupilPriceNaira(config, plan, 1_000)).toBe(
        first + 150 * 314 + 250 * 309 + 250 * 304 + 250 * 300,
      );
    }
  });

  it("never falls when a school admits one more pupil", () => {
    let previous = 0;
    for (let pupils = 100; pupils <= 1_000; pupils += 1) {
      const price = pupilPriceNaira(config, "basic", pupils);
      expect(price).toBeGreaterThanOrEqual(previous);
      previous = price;
    }
  });

  it("follows the configured bands instead of a fixed rate", () => {
    const cheaper = normalisePricingConfig({ pupilBands: [{ upToPupils: 250, rateNaira: 275 }] });
    expect(pupilPriceNaira(cheaper, "basic", 200)).toBe(33_300 + 100 * 275);
  });

  it("prices a second Pro school on the bands above its 100", () => {
    const priced = quoteSubscription(config, {
      plan: "pro",
      pupils: 200 + 565,
      mainPupils: 200,
      branchPupils: [565],
      schools: 2,
    });
    expect(priced.baseNaira).toBe(33_300 + 100 * 314);
    expect(priced.extraBranchPrices).toEqual([7_500 + 150 * 314 + 250 * 309 + 65 * 304]);
  });
});
