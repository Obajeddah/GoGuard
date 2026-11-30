import { describe, expect, it } from "vitest";
import {
  billingState,
  includedBuses,
  isCompedAccount,
  nextPaidUntil,
  planAmountKobo,
  planFits,
  planPriceNaira,
  PLANS,
  quote,
  TRIAL_DAYS,
  TRIAL_MONTHS,
} from "@/lib/billing";

const signup = new Date("2026-11-01T09:00:00Z");
const at = (days: number) => new Date(signup.getTime() + days * 86_400_000);
const trialEnd = at(14).toISOString();
const unpaid = { trial_ends_at: trialEnd, paid_until: null };

describe("Plan prices", () => {
  it("charges Basic ₦8,500 monthly for 1–100 pupils", () => {
    expect(planAmountKobo("basic")).toBe(850_000);
    expect(PLANS.basic.amountNaira).toBe(8_500);
  });
  it("charges Standard ₦17,500 monthly", () => {
    expect(planAmountKobo("standard")).toBe(1_750_000);
  });
  it("charges Pro ₦17,500 for the main campus, billed from two campuses up", () => {
    expect(PLANS.pro.amountNaira).toBe(17_500);
    expect(planAmountKobo("pro", { campuses: 2 })).toBe(3_150_000);
  });
  it("includes no buses on Basic and three on Standard", () => {
    expect(includedBuses("basic", 1)).toBe(0);
    expect(includedBuses("standard", 1)).toBe(3);
  });
  it("gives Pro three buses on the main campus and two per extra campus", () => {
    expect(includedBuses("pro", 2)).toBe(5);
    expect(includedBuses("pro", 3)).toBe(7);
  });
  it("never sells Pro for a single campus", () => {
    // Pro is for schools with more than one campus, so one campus is billed as
    // the two it is on Pro for, and the school can add the second straight away.
    const one = quote("pro", { campuses: 1 });
    expect(one.campuses).toBe(2);
    expect(one.extraCampuses).toBe(1);
    expect(one.includedBuses).toBe(5);
    expect(one.totalNaira).toBe(31_500);
  });
  it("never charges Basic for buses it does not provide", () => {
    expect(quote("basic", { campuses: 1, buses: 5 }).totalNaira).toBe(8_500);
  });
  it("offers the free month only on Pro", () => {
    expect(PLANS.basic.trial).toBe(false);
    expect(PLANS.standard.trial).toBe(false);
    expect(PLANS.pro.trial).toBe(true);
    expect(TRIAL_MONTHS).toBe(1);
    expect(TRIAL_DAYS).toBe(30);
  });
  it("has no ceiling on Pro schools or buses", () => {
    // Four schools and 7 buses: the main school, three extra schools and the
    // two buses each of them brings, so only the schools are charged.
    expect(planPriceNaira("pro", { campuses: 4, buses: 7 })).toBe(17_500 + 3 * 14_000);
    // Four schools bring nine buses, so an eleventh is just another add-on.
    expect(planPriceNaira("pro", { campuses: 4, buses: 11 })).toBe(17_500 + 3 * 14_000 + 2 * 5_000);
  });
});

describe("Bills for a real school", () => {
  const cases: [Parameters<typeof quote>[0], number, number, number][] = [
    ["basic", 1, 0, 8_500],
    ["standard", 1, 3, 17_500],
    ["standard", 1, 4, 22_500],
    ["standard", 1, 6, 32_500],
    ["pro", 1, 3, 31_500],
    ["pro", 2, 5, 31_500],
    ["pro", 3, 7, 45_500],
    ["pro", 3, 8, 50_500],
  ];
  for (const [plan, campuses, buses, expected] of cases) {
    it(`${plan}, ${campuses} campuses, ${buses} buses is ₦${expected.toLocaleString("en-NG")}`, () => {
      expect(planPriceNaira(plan, { campuses, buses })).toBe(expected);
    });
  }
  it("splits the bill into plan, campuses and buses", () => {
    const priced = quote("pro", { campuses: 3, buses: 8 });
    expect(priced.baseNaira).toBe(17_500);
    expect(priced.campusNaira).toBe(28_000);
    expect(priced.busNaira).toBe(5_000);
    expect(priced.extraCampuses).toBe(2);
    expect(priced.extraBuses).toBe(1);
  });
  it("does not charge for buses the extra campuses already cover", () => {
    // Two campuses bring five buses, so a school with three pays only for Pro.
    expect(planPriceNaira("pro", { campuses: 2, buses: 3 })).toBe(31_500);
  });
  it("adds ₦5,000 for each bus past the allowance", () => {
    expect(planPriceNaira("pro", { campuses: 3, buses: 9 })).toBe(
      planPriceNaira("pro", { campuses: 3, buses: 7 }) + 2 * 5_000,
    );
  });
});

describe("Which plans fit a school", () => {
  it("keeps buses off Basic", () => {
    expect(planFits("basic", { campuses: 1, buses: 0 })).toBe(true);
    expect(planFits("basic", { campuses: 1, buses: 1 })).toBe(false);
  });
  it("keeps Standard to one campus", () => {
    expect(planFits("standard", { campuses: 1, buses: 9 })).toBe(true);
    expect(planFits("standard", { campuses: 2, buses: 3 })).toBe(false);
  });
  it("covers as many schools as a Pro office runs", () => {
    expect(planFits("pro", { campuses: 3, buses: 7 })).toBe(true);
    expect(planFits("pro", { campuses: 4, buses: 7 })).toBe(true);
    expect(planFits("pro", { campuses: 12, buses: 30 })).toBe(true);
  });
});

describe("Trial and feature locks", () => {
  it("runs the trial as Pro, with buses and extra campuses on", () => {
    const state = billingState(unpaid, at(13));
    expect(state.status).toBe("trial");
    expect(state.plan).toBe("pro");
    expect(state.transportActive).toBe(true);
    expect(state.multiCampus).toBe(true);
  });
  it("allows parent emails during the trial", () => {
    expect(billingState(unpaid, at(13)).canSendEmails).toBe(true);
  });
  it("halts emails and exports at trial expiry without payment", () => {
    const state = billingState(unpaid, at(14));
    expect(state.status).toBe("expired");
    expect(state.canSendEmails).toBe(false);
    expect(state.canExport).toBe(false);
    expect(state.transportActive).toBe(false);
  });
  it("keeps buses off paid Basic", () => {
    expect(
      billingState({ ...unpaid, plan: "basic", paid_until: at(45).toISOString() }, at(15))
        .transportActive,
    ).toBe(false);
  });
  it("gives paid Standard buses but one campus", () => {
    const state = billingState(
      { ...unpaid, plan: "standard", paid_until: at(45).toISOString() },
      at(15),
    );
    expect(state.transportActive).toBe(true);
    expect(state.multiCampus).toBe(false);
  });
  it("gives paid Pro buses and several campuses", () => {
    const state = billingState(
      { ...unpaid, plan: "pro", paid_until: at(45).toISOString() },
      at(15),
    );
    expect(state.transportActive).toBe(true);
    expect(state.multiCampus).toBe(true);
  });
  it("treats the old group plan as Pro so a school keeps its features", () => {
    const state = billingState(
      { ...unpaid, plan: "group", paid_until: at(45).toISOString() },
      at(15),
    );
    expect(state.plan).toBe("pro");
    expect(state.multiCampus).toBe(true);
  });
  it("restores emails and export after payment", () => {
    const state = billingState(
      { ...unpaid, plan: "basic", paid_until: at(45).toISOString() },
      at(15),
    );
    expect(state.canSendEmails).toBe(true);
    expect(state.canExport).toBe(true);
  });
});

describe("Payment periods", () => {
  it("keeps unused Pro trial days", () => {
    expect(nextPaidUntil(unpaid, "pro", at(3)).toISOString()).toBe("2026-12-15T09:00:00.000Z");
  });
  it("starts Standard immediately, since it has no trial", () => {
    expect(nextPaidUntil(unpaid, "standard", at(3)).toISOString()).toBe("2026-12-04T09:00:00.000Z");
  });
  it("gives Pro one free month before the paid month starts", () => {
    // No trial on file and nothing paid yet: the free month runs from today,
    // then the paid month it bought runs for another month.
    const fresh = { trial_ends_at: signup.toISOString(), paid_until: null };
    expect(nextPaidUntil(fresh, "pro", at(3)).toISOString()).toBe("2027-01-04T09:00:00.000Z");
  });
  it("does not give a second free month to a Pro school that already paid", () => {
    const paid = {
      trial_ends_at: at(14).toISOString(),
      paid_until: at(44).toISOString(),
      plan: "pro",
    };
    expect(nextPaidUntil(paid, "pro", at(20)).toISOString()).toBe("2027-01-15T09:00:00.000Z");
  });
  it("keeps a comped account fully paid years after every date has passed", () => {
    const state = billingState({ ...unpaid, admin_email: "GoGuard@gmail.com" }, at(3650));
    expect(state.status).toBe("active");
    expect(state.comped).toBe(true);
    expect(state.plan).toBe("pro");
    expect(state.canSendEmails).toBe(true);
    expect(state.canExport).toBe(true);
    expect(state.transportActive).toBe(true);
    expect(state.multiCampus).toBe(true);
  });
  it("leaves every other school on its own dates", () => {
    expect(isCompedAccount("head@school.edu.ng")).toBe(false);
    expect(billingState({ ...unpaid, admin_email: "head@school.edu.ng" }, at(14)).status).toBe(
      "expired",
    );
  });
  it("extends the same plan from its active paid period", () => {
    expect(
      nextPaidUntil(
        { ...unpaid, plan: "basic", paid_until: "2027-01-10T00:00:00.000Z" },
        "basic",
        at(20),
      ).toISOString(),
    ).toBe("2027-02-10T00:00:00.000Z");
  });
});
