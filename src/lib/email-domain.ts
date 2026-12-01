import type { OrgType } from "./org-terms";

// Keep in sync with public.is_free_email_domain() in the database.
export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "ymail.com",
  "rocketmail.com",
  "hotmail.com",
  "hotmail.co.uk",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "gmx.net",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "tutanota.com",
  "fastmail.com",
  "hey.com",
  "qq.com",
  "163.com",
  "126.com",
  "mail.ru",
  "inbox.com",
  "pm.me",
  "duck.com",
  "mailinator.com",
  "tempmail.com",
  "10minutemail.com",
  "guerrillamail.com",
]);

export function emailDomain(email: string): string {
  return (email.trim().toLowerCase().split("@")[1] ?? "").trim();
}

export function isFreeEmailDomain(domain: string): boolean {
  return FREE_EMAIL_DOMAINS.has(domain.trim().toLowerCase());
}

/**
 * The domain a school's own sign-ins live on. Staff and bus accounts are made
 * on it, never on whatever address the person happens to have, so the same
 * short name at two schools (bus2@greenfield.edu.ng, bus2@bright.edu.ng) is two
 * separate accounts and never one shared login with a password fight.
 */
export function schoolSignInDomain(
  org: { email_domain?: string | null; admin_email?: string | null } | null | undefined,
): string {
  const stored = (org?.email_domain ?? "").trim().toLowerCase();
  if (stored.includes(".")) return stored;
  return emailDomain(org?.admin_email ?? "");
}

/**
 * Returns why an address can't be a sign-in for this school, or null when it
 * is on the school's own domain.
 */
export function schoolSignInProblem(email: string, domain: string): string | null {
  const wanted = domain.trim().toLowerCase();
  if (!wanted) return null; // No domain on file yet: nothing to hold it to.
  if (!email.includes("@")) return "Enter the name for this sign-in.";
  if (emailDomain(email) === wanted) return null;
  return `Sign-ins for this school end with @${wanted}. Use the school's own domain.`;
}

/** "greenfield" from "Greenfield Academy", for building a sign-in name. */
export function orgSlug(name: string | null | undefined): string {
  const slug = (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 24).replace(/-+$/, "") || "school";
}

/**
 * Returns an error message when the email is not allowed for the given
 * organization type, or null when it is acceptable.
 * Schools must use an email on their own institution domain.
 */
// Platform owner accounts that are allowed to register a school with a
// personal email address (used for the GoGuard finance / super admin). Keep in
// sync with the handle_new_org_admin trigger in the database.
export const DOMAIN_CHECK_BYPASS_EMAILS = new Set(["goguard00@gmail.com"]);

// PRE-LAUNCH ONLY. Personal addresses on these domains may register a school
// for now; every other free mailbox domain is still rejected. Keep in sync with
// c_allowed_personal_domains in the handle_new_org_admin trigger, and empty this
// set (plus the matching DB entries) when school-domain-only signup resumes.
export const TEMP_ALLOWED_PERSONAL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

export function orgEmailPolicyError(email: string, type: OrgType): string | null {
  const domain = emailDomain(email);
  if (!domain || !domain.includes(".")) return "Enter a valid email address.";
  // Platform owner accounts may use a personal address to run a school org.
  if (DOMAIN_CHECK_BYPASS_EMAILS.has(email.trim().toLowerCase())) return null;
  if (
    type === "school" &&
    isFreeEmailDomain(domain) &&
    !TEMP_ALLOWED_PERSONAL_DOMAINS.has(domain)
  ) {
    return `Please use your school's official email address, such as admin@yourschool.edu.ng. Personal addresses (@${domain}) can't be used.`;
  }
  return null;
}
