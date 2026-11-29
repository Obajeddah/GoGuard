import { describe, expect, it } from "vitest";

import {
  allocatedCostsNaira,
  capacityLevel,
  DEFAULT_PRICING,
  directCostsNaira,
  monthStart,
  normalisePricingConfig,
  profitability,
  quoteSubscription,
  tierFor,
  tierPriceNaira,
} from "@/lib/pricing-engine";

const config = DEFAULT_PRICING;
const quote = (plan: "basic" | "standard" | "pro", pupils: number, extra = {}) =>
  quoteSubscription(config, { plan, pupils, ...extra });

describe("Pupil bands", () => {
  it("prices Basic by active pupil band", () => {
    expect(tierPriceNaira("basic", 1)).toBe(8_500);
    expect(tierPriceNaira("basic", 100)).toBe(8_500);
    expect(tierPriceNaira("basic", 101)).toBe(10_500);
    expect(tierPriceNaira("basic", 280)).toBe(13_500);
    expect(tierPriceNaira("basic", 1_000)).toBe(27_500);
  });

  it("prices Standard by active pupil band", () => {
    expect(tierPriceNaira("standard", 1)).toBe(17_500);
    expect(tierPriceNaira("standard", 150)).toBe(20_000);
    expect(tierPriceNaira("standard", 280)).toBe(22_500);
    expect(tierPriceNaira("standard", 900)).toBe(45_000);
  });

  it("puts the example school of 280 pupils on the 201–300 band", () => {
    expect(tierFor(280).label).toBe("201–300 pupils");
    expect(quote("standard", 280).baseNaira).toBe(22_500);
  });

  it("never goes below the first band for a school with no pupils yet", () => {
    expect(quote("basic", 0).baseNaira).toBe(8_500);
    expect(quote("basic", 0).pupils).toBe(1);
  });

  it("flags a school above the top band instead of inventing a price", () => {
    const above = quote("standard", 1_200);
    expect(above.needsCustomQuote).toBe(true);
    expect(above.baseNaira).toBe(45_000);
  });
});

describe("Buses", () => {
  it("includes no buses on Basic and three on Standard", () => {
    const basic = quote("basic", 90, { buses: 4 });
    expect(basic.activeBuses).toBe(0);
    expect(basic.extraBusNaira).toBe(0);
    expect(basic.monthlyNaira).toBe(8_500);

    const standard = quote("standard", 90, { buses: 3 });
    expect(standard.includedBuses).toBe(3);
    expect(standard.extraBuses).toBe(0);
    expect(standard.monthlyNaira).toBe(17_500);
  });

  it("charges each active bus above the allowance", () => {
    const five = quote("standard", 280, { buses: 5 });
    expect(five.extraBuses).toBe(2);
    expect(five.extraBusNaira).toBe(10_000);
    expect(five.monthlyNaira).toBe(32_500);
  });

  it("does not bill a retired (inactive) bus", () => {
    // Only active buses reach the engine: three active buses keep the price at
    // the plan price, and the two retired ones are never counted.
    const withThreeActive = quote("standard", 280, { buses: 3 });
    expect(withThreeActive.extraBuses).toBe(0);
    expect(withThreeActive.monthlyNaira).toBe(22_500);
  });
});

describe("Pro multi-school", () => {
  it("charges the main school at the Standard price and each extra school", () => {
    const two = quoteSubscription(config, { plan: "pro", pupils: 90, schools: 2, buses: 3 });
    expect(two.baseNaira).toBe(17_500);
    expect(two.extraSchools).toBe(1);
    expect(two.monthlyNaira).toBe(31_500);
    expect(two.monthlyNaira).toBe(two.baseNaira + config.extraSchoolNaira);
  });

  it("is always billed from two schools up", () => {
    const one = quoteSubscription(config, { plan: "pro", pupils: 90, schools: 1 });
    expect(one.schools).toBe(2);
    expect(one.extraSchools).toBe(1);
  });

  it("brings buses with each extra school", () => {
    const three = quoteSubscription(config, { plan: "pro", pupils: 90, schools: 3, buses: 7 });
    expect(three.includedBuses).toBe(3 + 2 * 2);
    expect(three.extraBuses).toBe(0);
    expect(three.monthlyNaira).toBe(17_500 + 2 * config.extraSchoolNaira);
  });

  it("prices every school on its own pupil band", () => {
    expect(quoteSubscription(config, { plan: "pro", pupils: 280, schools: 2 }).baseNaira).toBe(
      22_500,
    );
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
    expect(termly.totalNaira).toBe(20_000 * 3);
  });

  it("applies a configured termly discount", () => {
    const discounted = normalisePricingConfig({ ...config, termlyDiscountPercent: 5 });
    const priced = quoteSubscription(discounted, {
      plan: "standard",
      pupils: 150,
      cycle: "termly",
    });
    expect(priced.listNaira).toBe(60_000);
    expect(priced.discountNaira).toBe(3_000);
    expect(priced.totalNaira).toBe(57_000);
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
    expect(stored.tiers[0]?.amounts.basic).toBe(8_500);
    expect(stored.extraBusNaira).toBe(5_000);
    expect(stored.extraSchoolNaira).toBe(14_000);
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
