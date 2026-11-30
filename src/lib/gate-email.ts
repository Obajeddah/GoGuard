/** Pure content for the parent email sent after a gate scan. */
import type { GateRecipient } from "./notification-recipients";
import { telHref } from "./ride-email";
import {
  EMAIL,
  emailButton,
  emailDetails,
  emailFooter,
  emailLayout,
  emailNote,
  emailParagraph,
  escapeHtml,
} from "./email-template";

export function gateEmail(input: {
  action: "check_in" | "check_out";
  memberName: string;
  guardianName: string;
  orgName: string;
  emergencyPhone: string | null | undefined;
  siteUrl: string;
  recipient: GateRecipient;
  /** Direct link to the child's live status in the parent app. */
  parentAppLink?: string | undefined;
}): { subject: string; text: string; html: string } {
  const child = input.memberName.trim() || "your child";
  const guardian = input.guardianName.trim() || "a guardian";
  const arrived = input.action === "check_in";
  const subject = `${child} ${arrived ? "arrived at" : "left"} ${input.orgName}`;
  const action = arrived ? "arrived at school" : "left school";
  // "Sat 29 Nov, 8:12 am" reads like a person wrote it; an ISO string does not.
  const when = new Date().toLocaleString("en-GB", {
    timeZone: "Africa/Lagos",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const lines = [
    `Hello ${input.recipient.name.trim() || "there"},`,
    "",
    `${child} ${action} at ${input.orgName} at ${when}. The gate checked ${guardian}'s pass before letting them through.`,
    "",
    "Nothing for you to do — this note is just so you always know where your child is.",
  ];
  if (input.emergencyPhone?.trim())
    lines.push("", `If this wasn't expected, call the school on ${input.emergencyPhone}.`);
  if (input.parentAppLink) lines.push("", `See live status: ${input.parentAppLink}`);
  const text = lines.join("\n");

  const rows: [string, string][] = [
    ["Student", child],
    ["Action", arrived ? "Arrived at school" : "Left school"],
    ["Time", when],
    ["Scanned by", guardian],
  ];
  const phone = input.emergencyPhone?.trim();
  const phoneRow = phone
    ? `<p style="margin:0 0 14px;font:400 14px/21px ${EMAIL.font};color:${EMAIL.text};">Something unexpected? Call the school on <a href="${escapeHtml(
        telHref(phone),
      )}" style="color:${EMAIL.ink};font-weight:700;text-decoration:none;">${escapeHtml(
        phone,
      )}</a>.</p>`
    : "";

  const html = emailLayout({
    orgName: input.orgName,
    label: arrived ? "Arrival" : "Pick-up",
    preheader: `${child} ${action} at ${input.orgName} at ${when}.`,
    heading: arrived ? `${child} arrived safely` : `${child} has been picked up`,
    intro: arrived
      ? `The gate scanned ${guardian}'s pass and ${child} came in at ${when}.`
      : `The gate scanned ${guardian}'s pass and ${child} left at ${when}.`,
    body: `${emailDetails(rows)}
${phoneRow}
${
  input.parentAppLink
    ? `${emailButton("See live status", input.parentAppLink)}${emailNote(
        "Gate, bus and guardian updates for your child in one place.",
      )}`
    : ""
}
${emailParagraph(
  "Nothing for you to do — this note is just so you always know where your child is.",
)}`,
    footerNote: emailFooter(input.orgName),
    siteUrl: input.siteUrl,
  });

  return { subject, text, html };
}
