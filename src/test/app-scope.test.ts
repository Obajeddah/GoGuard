import { describe, expect, it } from "vitest";

import { phoneAppForPath } from "@/lib/app-scope";

describe("Phone app scope", () => {
  it("keeps the bus sign-in and console inside the bus app", () => {
    expect(phoneAppForPath("/bus-app")).toBe("bus");
    expect(phoneAppForPath("/bus-app/signin")).toBe("bus");
  });
  it("does not treat the public bus tracking page as the driver app", () => {
    expect(phoneAppForPath("/bus/abc123")).toBeNull();
  });
  it("recognises both guard scanner addresses", () => {
    expect(phoneAppForPath("/gate-scanner")).toBe("guard");
    expect(phoneAppForPath("/gate-scanner/signin")).toBe("guard");
    expect(phoneAppForPath("/scanner")).toBe("guard");
  });
  it("leaves the rest of the site on the main app", () => {
    expect(phoneAppForPath("/")).toBeNull();
    expect(phoneAppForPath("/auth")).toBeNull();
  });
});
