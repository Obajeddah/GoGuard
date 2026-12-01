// "Keep me signed in" on the Sign in page. Browser-only helpers plus pure rules (tested).

export const REMEMBER_DAYS = 30;
/** Used only when the browser blocks the "until the browser closes" marker. */
export const SESSION_FALLBACK_HOURS = 24;

const KEY = "gp_remember";
const COOKIE = "gp_alive";
const ALWAYS_KEY = "gp_signin_always";

export type RememberRecord = { mode: "remember" | "session"; until: number };

export function rememberRecord(remember: boolean, now: number): RememberRecord {
  return remember
    ? { mode: "remember", until: now + REMEMBER_DAYS * 86_400_000 }
    : { mode: "session", until: now + SESSION_FALLBACK_HOURS * 3_600_000 };
}

/**
 * Whether a saved sign-in must end now.
 * - Kept sign-ins end after 30 days.
 * - Others end when the browser was closed (marker gone), or after the fallback window
 *   if the browser can't keep the marker at all.
 */
export function shouldEndSession(
  record: RememberRecord | null,
  now: number,
  browser: { aliveMarker: boolean; markersSupported: boolean },
): boolean {
  if (!record) return false; // signed in before this option existed
  if (now >= record.until) return true;
  if (record.mode === "session" && browser.markersSupported && !browser.aliveMarker) return true;
  return false;
}

function hasAliveCookie() {
  return document.cookie.split("; ").some((c) => c === `${COOKIE}=1`);
}

function setAliveCookie() {
  // No expiry: the browser drops it when it is closed.
  document.cookie = `${COOKIE}=1; path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

function readRecord(): RememberRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as RememberRecord;
    return (r.mode === "remember" || r.mode === "session") && typeof r.until === "number"
      ? r
      : null;
  } catch {
    return null;
  }
}

/** Call right after a successful password sign-in. */
export function saveRememberChoice(remember: boolean) {
  const record = rememberRecord(remember, Date.now());
  setAliveCookie();
  const markersSupported = hasAliveCookie();
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...record, markersSupported }));
  } catch {
    /* storage unavailable: the sign-in simply follows the default session */
  }
}

export type AlwaysAskRecord = { on: boolean; until: number };

/**
 * "Always ask for my password on this device". The choice itself is kept for the
 * same 30 days as a remembered sign-in, and while it is on a sign-in only lasts
 * as long as the browser stays open, so opening GoGuard again asks for the
 * password instead of going straight in.
 */
export function alwaysAskRecord(on: boolean, now: number): AlwaysAskRecord {
  return { on, until: now + REMEMBER_DAYS * 86_400_000 };
}

export function shouldSignOutForAlwaysAsk(
  record: AlwaysAskRecord | null,
  now: number,
  browser: { aliveMarker: boolean; markersSupported: boolean },
): boolean {
  if (!record?.on) return false;
  if (now >= record.until) return false; // the choice itself has lapsed
  return browser.markersSupported && !browser.aliveMarker;
}

function readAlwaysAsk(): AlwaysAskRecord | null {
  try {
    const raw = localStorage.getItem(ALWAYS_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as AlwaysAskRecord;
    return typeof r.on === "boolean" && typeof r.until === "number" ? r : null;
  } catch {
    return null;
  }
}

/** Turn the device setting on or off. Off removes it completely. */
export function saveAlwaysAsk(on: boolean) {
  try {
    if (on) localStorage.setItem(ALWAYS_KEY, JSON.stringify(alwaysAskRecord(true, Date.now())));
    else localStorage.removeItem(ALWAYS_KEY);
  } catch {
    /* storage unavailable: the sign-in follows the remembered choice */
  }
}

/** Whether this device asks for a password whenever the browser is opened. */
export function alwaysAskEnabled(now = Date.now()): boolean {
  const record = readAlwaysAsk();
  return !!record?.on && now < record.until;
}

/** Call on app start. Returns true when the stored sign-in should be ended. */
export function sessionShouldEnd(): boolean {
  const record = readRecord();
  const aliveMarker = hasAliveCookie();
  const markersSupported = record
    ? (record as RememberRecord & { markersSupported?: boolean }).markersSupported !== false
    : false;
  const now = Date.now();
  if (record && shouldEndSession(record, now, { aliveMarker, markersSupported })) return true;
  return shouldSignOutForAlwaysAsk(readAlwaysAsk(), now, { aliveMarker, markersSupported });
}

export function clearRememberChoice() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
