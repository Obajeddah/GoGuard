/**
 * Camera access helpers shared by the gate scanner and the bus handover sheet.
 *
 * Browsers only show the "Allow camera" question when the page asks for the
 * camera while it still has the tap that started the flow. Safari on iPhone in
 * particular refuses a silent request on page load and never prompts, which
 * looked like the app simply did not ask. Asking here first, from the button
 * tap, is what makes the permission question appear.
 */

export type CameraPermission = "granted" | "denied" | "prompt" | "unknown";

/**
 * What the browser says about the camera, used only to decide whether the
 * scanner may open the camera on page load without asking. Some phones, an
 * iPhone home-screen app in particular, say "denied" even after the camera was
 * allowed, so this is never used to tell someone the camera is blocked. Only a
 * failed getUserMedia request does that.
 */
export async function cameraPermission(): Promise<CameraPermission> {
  try {
    if (!navigator.mediaDevices || !("permissions" in navigator)) return "unknown";
    const status = await navigator.permissions.query({ name: "camera" as PermissionName });
    const state = status.state;
    if (state === "granted" || state === "denied" || state === "prompt") return state;
    return "unknown";
  } catch {
    // Firefox and some in-app browsers do not report the camera state.
    return "unknown";
  }
}

/** True when the app is shown inside another page, such as a preview frame. */
export function inEmbeddedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** True inside the built-in browsers that social apps open instead of Safari or Chrome. */
export function inAppBrowser(): boolean {
  try {
    const ua = navigator.userAgent || "";
    return /FBAN|FBAV|FB_IAB|Instagram|Line\/|LinkedInApp|Snapchat|TikTok|Twitter|WhatsApp|; wv\)/i.test(
      ua,
    );
  } catch {
    return false;
  }
}

/** How to let the camera back in once it has been refused. */
export const CAMERA_BLOCKED_HELP =
  "Camera access is turned off for this site. On iPhone open Settings > Safari > Camera (or tap the aA in the address bar) and allow it. On Android tap the lock or tune icon next to the address, open Permissions and allow camera. Then tap Try again.";

/** A page opened inside WhatsApp, Instagram and similar apps cannot use the camera. */
export const CAMERA_IN_APP_HELP =
  "This page opened inside another app, which is not allowed to use the camera. Open the menu and choose Open in Safari or Open in Chrome, or open goguard.ng in your browser, then tap Try again.";

/** The plain reason and the fix for a failed camera request. */
export function cameraProblemMessage(problem: "denied" | "busy" | "missing"): string {
  if (problem === "busy") return "Another app is using the camera. Close it, then tap Try again.";
  if (problem === "missing")
    return "This browser can't open the camera. Try Safari or Chrome, or type the pass code instead.";
  if (inAppBrowser()) return CAMERA_IN_APP_HELP;
  return CAMERA_BLOCKED_HELP;
}

/** html5-qrcode turns getUserMedia errors into a string, so read the name out of either form. */
export function cameraErrorName(error: unknown): string {
  if (error && typeof error === "object" && "name" in error) {
    const name = String((error as { name?: unknown }).name ?? "");
    if (name) return name;
  }
  const text =
    typeof error === "string" ? error : error instanceof Error ? error.message : String(error ?? "");
  const match =
    /(NotAllowedError|SecurityError|NotReadableError|AbortError|OverconstrainedError|NotFoundError|DevicesNotFoundError|TrackStartError)/.exec(
      text,
    );
  return match?.[1] ?? "";
}

export type CameraRequest = "ok" | "denied" | "missing" | "busy";

/** Wait for the phone to release the permission-check camera before reusing it. */
export function cameraRelease(ms = 250): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Ask for the camera once, then hand the phone back a free camera for the
 * scanner to use. Call this straight from a tap so the browser shows its
 * permission question instead of refusing silently.
 */
export async function requestCamera(): Promise<CameraRequest> {
  if (!navigator.mediaDevices?.getUserMedia) return "missing";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
    });
    for (const track of stream.getTracks()) track.stop();
    return "ok";
  } catch (error) {
    const name = cameraErrorName(error);
    if (name === "NotAllowedError" || name === "SecurityError") return "denied";
    if (name === "NotReadableError" || name === "AbortError" || name === "TrackStartError") {
      return "busy";
    }
    return "missing";
  }
}
