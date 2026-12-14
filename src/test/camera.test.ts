import { afterEach, describe, expect, it } from "vitest";

import {
  CAMERA_BLOCKED_HELP,
  CAMERA_IN_APP_HELP,
  cameraErrorName,
  cameraProblemMessage,
  inAppBrowser,
} from "@/lib/camera";

const realAgent = navigator.userAgent;

function useAgent(value: string) {
  Object.defineProperty(navigator, "userAgent", { value, configurable: true });
}

afterEach(() => useAgent(realAgent));

describe("Camera help", () => {
  it("points a blocked phone at the browser settings", () => {
    useAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1",
    );
    expect(inAppBrowser()).toBe(false);
    expect(cameraProblemMessage("denied")).toBe(CAMERA_BLOCKED_HELP);
  });

  it("asks people inside WhatsApp to open a real browser", () => {
    useAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) WhatsApp/2.24.1");
    expect(inAppBrowser()).toBe(true);
    expect(cameraProblemMessage("denied")).toBe(CAMERA_IN_APP_HELP);
  });

  it("does not blame permission when another app holds the camera", () => {
    useAgent(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
    );
    expect(cameraProblemMessage("busy")).toMatch(/Another app/);
  });

  it("explains an old browser without a camera API", () => {
    expect(cameraProblemMessage("missing")).toMatch(/Safari or Chrome/);
  });
});

describe("Camera error names", () => {
  it("reads the name html5-qrcode leaves inside its message", () => {
    expect(
      cameraErrorName(
        "Error getting userMedia, error = NotReadableError: Could not start video source",
      ),
    ).toBe("NotReadableError");
  });

  it("reads a normal browser error", () => {
    const error = new Error("denied");
    error.name = "NotAllowedError";
    expect(cameraErrorName(error)).toBe("NotAllowedError");
  });

  it("returns nothing when there is no name to read", () => {
    expect(cameraErrorName("camera streaming not supported")).toBe("");
  });
});
