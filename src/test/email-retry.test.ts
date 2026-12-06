import { emailRetryDelayMs, isRetryableEmailStatus } from "@/lib/email.server";

describe("email retry rules", () => {
  it("retries rate limits and provider faults, not bad addresses", () => {
    expect(isRetryableEmailStatus(429)).toBe(true);
    expect(isRetryableEmailStatus(500)).toBe(true);
    expect(isRetryableEmailStatus(503)).toBe(true);
    expect(isRetryableEmailStatus(400)).toBe(false);
    expect(isRetryableEmailStatus(422)).toBe(false);
  });

  it("backs off further on each attempt", () => {
    const first = emailRetryDelayMs(0);
    const second = emailRetryDelayMs(1);
    expect(first).toBeGreaterThanOrEqual(500);
    expect(second).toBeGreaterThanOrEqual(1000);
    expect(second).toBeGreaterThan(first - 250);
  });

  it("honours a provider Retry-After, capped", () => {
    expect(emailRetryDelayMs(0, 2)).toBe(2_000);
    expect(emailRetryDelayMs(0, 60)).toBe(8_000);
  });
});
