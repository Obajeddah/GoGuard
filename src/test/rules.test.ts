import { describe, expect, it } from "vitest";

import {
  orgEmailPolicyError,
  orgSlug,
  schoolSignInDomain,
  schoolSignInProblem,
} from "@/lib/email-domain";
import { gateRecipients, type RecipientGuardian } from "@/lib/notification-recipients";

describe("School signup email must be on the school's own domain", () => {
  it("rejects a personal address that is not on the pre-launch allow list", () => {
    expect(orgEmailPolicyError("head@yahoo.com", "school")).not.toBeNull();
  });
  it("allows gmail for a school while the pre-launch allowance is in place", () => {
    expect(orgEmailPolicyError("head@gmail.com", "school")).toBeNull();
  });
  it("accepts an institution domain for a school", () => {
    expect(orgEmailPolicyError("admin@greenfield.edu.ng", "school")).toBeNull();
  });
  it("does not apply the school rule to estates", () => {
    expect(orgEmailPolicyError("manager@gmail.com", "estate")).toBeNull();
  });
});

describe("Staff and bus sign-ins live on the school's own domain", () => {
  const greenfield = { email_domain: "greenfield.edu.ng", admin_email: "head@greenfield.edu.ng" };

  it("reads the school domain from the organisation, not from the person's inbox", () => {
    expect(schoolSignInDomain(greenfield)).toBe("greenfield.edu.ng");
    // Even when the office signs in with a personal address, the school's own
    // domain is the one every staff and bus login is made on.
    expect(
      schoolSignInDomain({ email_domain: null, admin_email: "head@greenfield.edu.ng" }),
    ).toBe("greenfield.edu.ng");
    expect(schoolSignInDomain(null)).toBe("");
  });

  it("accepts an address on that domain and refuses any other", () => {
    expect(schoolSignInProblem("bus2@greenfield.edu.ng", "greenfield.edu.ng")).toBeNull();
    expect(schoolSignInProblem("bus2@bright.edu.ng", "greenfield.edu.ng")).toMatch(
      /@greenfield\.edu\.ng/,
    );
    expect(schoolSignInProblem("bus2@gmail.com", "greenfield.edu.ng")).not.toBeNull();
    expect(schoolSignInProblem("bus2", "greenfield.edu.ng")).not.toBeNull();
  });

  it("gives two schools different sign-ins even when they pick the same name", () => {
    const greenfieldAddress = `bus2@${schoolSignInDomain(greenfield)}`;
    const brightAddress = `bus2@${schoolSignInDomain({ email_domain: "bright.edu.ng" })}`;
    expect(greenfieldAddress).not.toBe(brightAddress);
  });

  it("builds a readable prefix from the school name", () => {
    expect(orgSlug("Greenfield Academy")).toBe("greenfield-academy");
    expect(orgSlug("  St. Mary's  ")).toBe("st-mary-s");
    expect(orgSlug(null)).toBe("school");
  });
});

const guardians: RecipientGuardian[] = [
  { id: "g1", name: "Aunt Ada", email: "ada@example.com", receive_general_notifications: false },
  {
    id: "g2",
    name: "Driver Tunde",
    email: "tunde@example.com",
    receive_general_notifications: true,
  },
  { id: "g3", name: "Grandma", email: "grandma@example.com", receive_general_notifications: false },
];

describe("Gate scan notification recipients", () => {
  const emails = (actingGuardianId: string) =>
    gateRecipients({ parentEmail: "Parent@Example.com", actingGuardianId, guardians }).map(
      (r) => r.email,
    );

  it("always notifies the registering parent", () => {
    expect(emails("g1")).toContain("parent@example.com");
  });
  it("notifies the guardian who was scanned even if they opted out of general notifications", () => {
    expect(emails("g1")).toContain("ada@example.com");
  });
  it("notifies other guardians only when they opted in", () => {
    expect(emails("g1")).toEqual(["parent@example.com", "ada@example.com", "tunde@example.com"]);
  });
  it("does not email the same address twice", () => {
    const list = gateRecipients({
      parentEmail: "ada@example.com",
      actingGuardianId: "g1",
      guardians,
    });
    expect(list.filter((r) => r.email === "ada@example.com")).toHaveLength(1);
  });
});
