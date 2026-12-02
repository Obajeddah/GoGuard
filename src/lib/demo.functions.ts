import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { sendEmail } from "@/lib/email.server";

const DEMO_EMAIL = "goguard00@gmail.com";

export const requestDemo = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(1, "Please enter your name.").max(120),
        school: z.string().trim().min(1, "Please enter your school name.").max(160),
        address: z.string().trim().min(1, "Please enter your school address.").max(300),
        email: z.string().trim().email("Please enter a valid email address."),
        phone: z.string().trim().max(40).optional().or(z.literal("")),
        message: z.string().trim().max(2000).optional().or(z.literal("")),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const subject = `Demo request: ${data.school}`;
    const lines = [
      `Name: ${data.name}`,
      `School: ${data.school}`,
      `Address: ${data.address}`,
      `Email: ${data.email}`,
      data.phone ? `Phone: ${data.phone}` : null,
      "",
      data.message ? data.message : "No extra message.",
    ].filter(Boolean);
    const text = lines.join("\n");
    const html = `<pre style="font-family:inherit;white-space:pre-wrap">${text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")}</pre>`;
    try {
      await sendEmail({
        to: DEMO_EMAIL,
        subject,
        text,
        html,
        fromName: data.school,
      });
      return { ok: true as const };
    } catch (error) {
      console.error("[demo] could not send request", error instanceof Error ? error.message : error);
      return {
        ok: false as const,
        error: "We could not send your request just now. Please email goguard00@gmail.com directly.",
      };
    }
  });