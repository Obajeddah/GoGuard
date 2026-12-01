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

/** What the browser will do when the page asks for the camera. */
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

/** How to let the camera back in once it has been refused. */
export const CAMERA_BLOCKED_HELP =
  "Camera access is turned off for this site. On iPhone open Settings > Safari > Camera (or tap the aA in the address bar) and allow it. On Android tap the lock or tune icon next to the address, open Permissions and allow camera. Then tap Try again.";

/**
 * Ask for the camera once, then hand the phone back a free camera for the
 * scanner to use. Call this straight from a tap so the browser shows its
 * permission question instead of refusing silently.
 */
export async function requestCamera(): Promise<"ok" | "denied" | "missing" | "busy"> {
  if (!navigator.mediaDevices?.getUserMedia) return "missing";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
    });
    for (const track of stream.getTracks()) track.stop();
    return "ok";
  } catch (error) {
    const name = (error as { name?: string } | null)?.name ?? "";
    if (name === "NotAllowedError" || name === "SecurityError") return "denied";
    if (name === "NotReadableError" || name === "AbortError") return "busy";
    return "missing";
  }
}
