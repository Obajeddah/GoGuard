/**
 * The optional app PIN. It is a lock for the phone that already holds the
 * parent link, so it never leaves the device: only a salted hash is kept in
 * local storage, and the open session is remembered only until the tab closes.
 */
const PIN_KEY = "goguard_parent_pin_v1";
const UNLOCK_KEY = "goguard_parent_pin_unlocked";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasParentPin(): boolean {
  if (typeof window === "undefined") return false;
  return !!storage()?.getItem(PIN_KEY);
}

export async function hashParentPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`goguard-pin:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function saveParentPin(pin: string): Promise<void> {
  const hash = await hashParentPin(pin);
  storage()?.setItem(PIN_KEY, hash);
  unlockParentSession();
}

export function clearParentPin(): void {
  storage()?.removeItem(PIN_KEY);
  try {
    window.sessionStorage.removeItem(UNLOCK_KEY);
  } catch {
    // private browsing can block storage
  }
}

export function isParentUnlocked(): boolean {
  try {
    return window.sessionStorage.getItem(UNLOCK_KEY) === "1";
  } catch {
    return true;
  }
}

export function unlockParentSession(): void {
  try {
    window.sessionStorage.setItem(UNLOCK_KEY, "1");
  } catch {
    // the app still opens; the PIN is asked again on the next visit
  }
}

export async function parentPinMatches(pin: string): Promise<boolean> {
  const stored = storage()?.getItem(PIN_KEY);
  if (!stored) return true;
  return stored === (await hashParentPin(pin));
}
