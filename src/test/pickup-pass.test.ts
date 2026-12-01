import { describe, expect, it } from "vitest";

import {
  parsePickupPassMessage,
  pickupPassCountdown,
  pickupPassExpiry,
  pickupPassProblem,
  pickupPassState,
  type PickupPassMeta,
} from "@/lib/pickup-pass";

const now = new Date("2026-12-01T10:00:00Z");

function meta(overrides: Partial<PickupPassMeta> = {}): PickupPassMeta {
  return {
    expiresAt: pickupPassExpiry(60, now),
    ttlMinutes: 60,
    status: "active",
    selfieToken: null,
    selfiePath: null,
    ...overrides,
  };
}

describe("one-time pickup passes", () => {
  it("accepts an active pass until its expiry", () => {
    expect(pickupPassState(meta(), now)).toBe("active");
    expect(pickupPassProblem(meta(), now)).toBeNull();
    expect(pickupPassState(meta(), new Date(now.getTime() + 59 * 60_000))).toBe("active");
    expect(pickupPassState(meta(), new Date(now.getTime() + 61 * 60_000))).toBe("expired");
  });

  it("never accepts a spent or cancelled pass", () => {
    expect(pickupPassProblem(meta({ status: "used" }), now)).toContain("already been used");
    expect(pickupPassProblem(meta({ status: "revoked" }), now)).toContain("cancelled");
    expect(pickupPassState(meta({ status: "used" }), new Date(now.getTime() + 10 * 3_600_000))).toBe(
      "used",
    );
  });

  it("waits for the parent before the collector's selfie can be used", () => {
    expect(pickupPassState(meta({ status: "awaiting_selfie" }), now)).toBe("awaiting_selfie");
    expect(pickupPassProblem(meta({ status: "selfie_ready" }), now)).toContain(
      "waiting for the parent",
    );
    expect(pickupPassProblem(meta({ status: "rejected" }), now)).toContain("rejected");
    expect(pickupPassProblem(meta({ status: "awaiting_selfie" }), now)).toContain("hasn't approved");
  });

  it("treats a broken or missing message as unusable", () => {
    expect(parsePickupPassMessage(null)).toBeNull();
    expect(parsePickupPassMessage("not json")).toBeNull();
    expect(parsePickupPassMessage('{"expiresAt":"later"}')).toBeNull();
    expect(pickupPassProblem(null, now)).toContain("can't be checked");
  });

  it("reads its own message back", () => {
    const saved = JSON.stringify(meta({ selfieToken: "abc", status: "selfie_ready" }));
    expect(parsePickupPassMessage(saved)).toMatchObject({
      status: "selfie_ready",
      selfieToken: "abc",
      ttlMinutes: 60,
    });
  });

  it("shows a short countdown", () => {
    expect(pickupPassCountdown(pickupPassExpiry(30, now), now)).toBe("30 min left");
    expect(pickupPassCountdown(pickupPassExpiry(120, now), now)).toBe("2h left");
    expect(pickupPassCountdown(pickupPassExpiry(30, now), new Date(now.getTime() + 31 * 60_000))).toBe(
      "Expired",
    );
  });
});
