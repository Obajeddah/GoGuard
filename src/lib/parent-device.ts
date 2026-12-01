/**
 * This phone's own name, kept on the phone. The family app needs to know which
 * phone is asking before it can list devices or say which one is the first.
 */
const KEY = "goguard_device_id";
const fallback = "phone-unknown-000000";

export function parentDeviceId(): string {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved && saved.length >= 6) return saved;
    const id = crypto.randomUUID().replace(/-/g, "");
    window.localStorage.setItem(KEY, id);
    return id;
  } catch {
    // A blocked storage still lets the app open; it just can't be remembered.
    return fallback;
  }
}

/** A short, human name: "iPhone · Safari", "Android phone · Chrome". */
export function parentDeviceName(userAgent: string | null = null): string {
  const ua = userAgent ?? (typeof navigator === "undefined" ? "" : navigator.userAgent);
  const phone = /iPhone/i.test(ua)
    ? "iPhone"
    : /iPad/i.test(ua)
      ? "iPad"
      : /Android/i.test(ua)
        ? "Android phone"
        : /Windows/i.test(ua)
          ? "Windows computer"
          : /Macintosh|Mac OS X/i.test(ua)
            ? "Mac"
            : "This phone";
  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /CriOS|Chrome/i.test(ua)
      ? "Chrome"
      : /FxiOS|Firefox/i.test(ua)
        ? "Firefox"
        : /Safari/i.test(ua)
          ? "Safari"
          : "";
  return browser && phone !== "This phone" ? `${phone} · ${browser}` : phone;
}
