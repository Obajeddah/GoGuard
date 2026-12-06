import {
  OTP_LOCK_MS,
  OTP_MAX_ATTEMPTS,
  attemptsAfterExpiredLock,
  otpLocked,
  otpLockMessage,
  registerOtpFailure,
} from "@/lib/otp";

const now = 1_800_000_000_000;

describe("OTP attempt rules", () => {
  it("locks the link on the last allowed failure", () => {
    for (let i = 0; i < OTP_MAX_ATTEMPTS - 1; i++) {
      const failure = registerOtpFailure(i, now);
      expect(failure.lockedUntil).toBeNull();
      expect(failure.attempts).toBe(i + 1);
    }
    const last = registerOtpFailure(OTP_MAX_ATTEMPTS - 1, now);
    expect(last.attempts).toBe(OTP_MAX_ATTEMPTS);
    expect(last.lockedUntil).toBe(new Date(now + OTP_LOCK_MS).toISOString());
    expect(otpLocked(last.lockedUntil, now)).toBe(true);
  });

  it("reports an expired lock as unlocked", () => {
    const lockedUntil = new Date(now - 1).toISOString();
    expect(otpLocked(lockedUntil, now)).toBe(false);
  });

  it("starts a fresh budget after the lock expires", () => {
    expect(attemptsAfterExpiredLock(5, new Date(now - 1).toISOString(), now)).toBe(0);
    expect(attemptsAfterExpiredLock(2, null, now)).toBe(2);
    expect(attemptsAfterExpiredLock(5, new Date(now + 60_000).toISOString(), now)).toBe(5);
  });

  it("tells the parent how long is left", () => {
    const message = otpLockMessage(now, new Date(now + 60_000).toISOString());
    expect(message).toContain("1 minute");
    expect(message).toContain("request a new link");
  });
});
