import { describe, expect, it } from "vitest";

import {
  alwaysAskRecord,
  rememberRecord,
  shouldEndSession,
  shouldSignOutForAlwaysAsk,
} from "@/lib/remember-me";

const now = new Date("2026-11-01T08:00:00Z").getTime();
const day = 86_400_000;
const open = { aliveMarker: true, markersSupported: true };
const reopened = { aliveMarker: false, markersSupported: true };

describe("Keep me signed in", () => {
  it("keeps a ticked sign-in for 29 days, even after the browser is closed", () => {
    expect(shouldEndSession(rememberRecord(true, now), now + 29 * day, reopened)).toBe(false);
  });
  it("ends a ticked sign-in after 30 days", () => {
    expect(shouldEndSession(rememberRecord(true, now), now + 30 * day, open)).toBe(true);
  });
  it("ends an unticked sign-in once the browser has been closed", () => {
    expect(shouldEndSession(rememberRecord(false, now), now + 60_000, reopened)).toBe(true);
  });
  it("keeps an unticked sign-in while the browser stays open", () => {
    expect(shouldEndSession(rememberRecord(false, now), now + 3_600_000, open)).toBe(false);
  });
});

describe("Always ask on this device", () => {
  it("ends a remembered sign-in when the browser is opened again", () => {
    expect(shouldSignOutForAlwaysAsk(alwaysAskRecord(true, now), now + day, reopened)).toBe(true);
  });
  it("keeps the sign-in while the browser stays open", () => {
    expect(shouldSignOutForAlwaysAsk(alwaysAskRecord(true, now), now + 3_600_000, open)).toBe(false);
  });
  it("does nothing when the device is set to stay signed in", () => {
    expect(shouldSignOutForAlwaysAsk(alwaysAskRecord(false, now), now + day, reopened)).toBe(false);
    expect(shouldSignOutForAlwaysAsk(null, now + day, reopened)).toBe(false);
  });
  it("forgets the choice after 30 days", () => {
    expect(shouldSignOutForAlwaysAsk(alwaysAskRecord(true, now), now + 31 * day, reopened)).toBe(
      false,
    );
  });
});
