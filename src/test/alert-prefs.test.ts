import { describe, expect, it } from "vitest";

import { alertAllowed, DEFAULT_ALERT_PREFS, normalizeAlertPrefs } from "@/lib/alert-prefs";

describe("normalizeAlertPrefs", () => {
  it("turns everything on when the family has never chosen", () => {
    expect(normalizeAlertPrefs(null)).toEqual(DEFAULT_ALERT_PREFS);
    expect(normalizeAlertPrefs({})).toEqual(DEFAULT_ALERT_PREFS);
  });

  it("reads the database's snake_case row", () => {
    expect(
      normalizeAlertPrefs({
        bus_approaching: false,
        ride_updates: true,
        gate_scans: false,
      }),
    ).toEqual({ busApproaching: false, rideUpdates: true, gateScans: false });
  });

  it("only treats an explicit false as off", () => {
    expect(normalizeAlertPrefs({ bus_approaching: null }).busApproaching).toBe(true);
  });
});

describe("alertAllowed", () => {
  it("keeps the three kinds independent", () => {
    const prefs = { busApproaching: false, rideUpdates: true, gateScans: true };

    expect(alertAllowed(prefs, "bus_approaching")).toBe(false);
    expect(alertAllowed(prefs, "ride_updates")).toBe(true);
    expect(alertAllowed(prefs, "gate_scans")).toBe(true);
  });

  it("never blocks a category that is not a preference", () => {
    const off = { busApproaching: false, rideUpdates: false, gateScans: false };
    expect(alertAllowed(off, "always")).toBe(true);
  });
});
