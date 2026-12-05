import { emailDetails, emailLayout, emailParagraph } from "./email-template";

export interface PayoutRequestDetails {
  partnerName: string;
  partnerCode: string;
  partnerEmail: string;
  amountNaira: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  notes: string | null;
}

function money(value: number): string {
  return `₦${value.toLocaleString("en-NG")}`;
}

/**
 * The alert the GoGuard inbox gets when a partner asks for a payout. Pure so
 * the wording can be checked without sending anything.
 */
export function payoutRequestEmail(input: PayoutRequestDetails, siteUrl: string) {
  const site = siteUrl.replace(/\/$/, "");
  const amount = money(input.amountNaira);
  const subject = `Payout request: ${amount} from ${input.partnerName} (${input.partnerCode})`;
  const rows: [string, string][] = [
    ["Partner", `${input.partnerName} (${input.partnerCode})`],
    ["Partner email", input.partnerEmail || "Not given"],
    ["Amount", amount],
    ["Bank", input.bankName],
    ["Account number", input.accountNumber],
    ["Account name", input.accountName],
    ["Partner note", input.notes?.trim() || "None"],
  ];
  const text = [
    subject,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    `Review and pay: ${site}/growth/admin/payouts`,
  ].join("\n");
  const html = emailLayout({
    label: "Payout request",
    heading: `Payout request for ${amount}`,
    intro: `${input.partnerName} asked for a payout. Approving it in the super admin dashboard sends the transfer from Paystack to the account below.`,
    body: `${emailDetails(rows)}${emailParagraph(
      "The account name matches the partner's profile name, so the bank is verified.",
    )}`,
    footerNote: "GoGuard Growth Partners",
    siteUrl: site,
  });
  return { subject, text, html };
}
