/**
 * OTP attempt rules for the parent app.
 *
 * A six-digit code is only safe if guessing has a hard stop. The database keeps
 * the counter and the lock instant; this module holds the arithmetic so it is
 * testable without a database.
 */

export const OTP_MAX_ATTEMPTS = 5;
export const OTP_LOCK_MS = 15 * 60_000;

export function otpLocked(lockedUntil: string | null | undefined, now = Date.now()): boolean {
  if (!lockedUntil) return false;
  const at = new Date(lockedUntil).getTime();
  return Number.isFinite(at) && at > now;
}

export interface OtpFailure {
  attempts: number;
  /** Null while the family may still try; set when this failure locks them out. */
  lockedUntil: string | null;
}

/** Count one wrong code, locking the link when the budget is spent. */
export function registerOtpFailure(attempts: number, now = Date.now()): OtpFailure {
  const next = Math.max(0, Math.floor(attempts)) + 1;
  return {
    attempts: next,
    lockedUntil: next >= OTP_MAX_ATTEMPTS ? new Date(now + OTP_LOCK_MS).toISOString() : null,
  };
}

/**
 * Attempts to carry into the next try. An expired lock starts fresh; an active
 * lock is handled by `otpLocked` before the code is even compared.
 */
export function attemptsAfterExpiredLock(
  attempts: number,
  lockedUntil: string | null | undefined,
  now = Date.now(),
): number {
  if (!lockedUntil) return Math.max(0, Math.floor(attempts));
  return otpLocked(lockedUntil, now) ? Math.max(0, Math.floor(attempts)) : 0;
}

export function otpLockMessage(now = Date.now(), lockedUntil?: string | null): string {
  const ms = lockedUntil ? new Date(lockedUntil).getTime() - now : OTP_LOCK_MS;
  const minutes = Math.max(1, Math.ceil((Number.isFinite(ms) ? ms : OTP_LOCK_MS) / 60_000));
  return `Too many incorrect codes. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or request a new link.`;
}
