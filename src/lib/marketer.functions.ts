import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createHash } from "node:crypto";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { encryptText, decryptText } from "@/lib/crypto.server";
import {
  resolveBankCode,
  createTransferRecipient,
  initiateTransfer,
  verifyTransfer,
} from "@/lib/paystack.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { PARTNER_SUPPORT_EMAIL } from "@/lib/partner-support";
import { payoutRequestEmail } from "@/lib/payout-email";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Untyped client for the newer marketer tables, which are not in the generated Supabase types yet. */
export type MarketerDb = typeof supabaseAdmin;
export function marketerDb() {
  return supabaseAdmin as unknown as SupabaseClient;
}

const MARKETER_SIGNUP_SCHEMA = z.object({
  email: z.string().trim().email().max(255),
  captchaToken: z.string().max(4096).optional().default(""),
});

/** Public sign-up config (reuse existing). */
export const getMarketerSignupConfig = createServerFn({ method: "GET" }).handler(async () => {
  const turnstileSiteKey = process.env["TURNSTILE_SITE_KEY"];
  const turnstileSecret = process.env["TURNSTILE_SECRET_KEY"];
  const configured = !!turnstileSiteKey && !!turnstileSecret;
  return { turnstileSiteKey: configured ? turnstileSiteKey : null };
});

async function captchaOk(token: string): Promise<boolean> {
  const secret = process.env["TURNSTILE_SECRET_KEY"];
  if (!process.env["TURNSTILE_SITE_KEY"] || !secret) return false;
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
    });
    const body = (await res.json()) as { success?: boolean };
    return res.ok && body.success === true;
  } catch {
    return false;
  }
}

/**
 * Validates a marketer's email before account creation. Issues a one-time
 * signup ticket so the captcha can't be skipped by calling sign-up directly.
 */
export const checkMarketerEmail = createServerFn({ method: "POST" })
  .validator((input: unknown) => MARKETER_SIGNUP_SCHEMA.parse(input))
  .handler(
    async ({ data }): Promise<{ ok: true; ticket: string } | { ok: false; error: string; captcha?: boolean }> => {
      const captchaEnabled = !!process.env["TURNSTILE_SITE_KEY"] && !!process.env["TURNSTILE_SECRET_KEY"];
      if (captchaEnabled && !(await captchaOk(data.captchaToken)))
        return { ok: false, error: "Please complete the security check.", captcha: true };

      // Check for duplicate marketer email
      const db = marketerDb();
      const { data: existing } = await db
        .from("marketer_profiles")
        .select("id")
        .eq("email", data.email.toLowerCase())
        .maybeSingle();
      if (existing) return { ok: false, error: "An account with this email already exists." };

      // Issue a signup ticket
      const { data: ticket, error } = await supabaseAdmin
        .from("signup_tickets")
        .insert({ email: data.email.toLowerCase(), plan: "basic" })
        .select("id")
        .single();
      if (error || !ticket) {
        console.error("[marketer-signup] ticket insert failed", error);
        return { ok: false, error: "Something went wrong. Please try again." };
      }
      return { ok: true, ticket: ticket.id };
    },
  );

/**
 * Creates a marketer profile after email verification. Reads registration
 * data from the auth user's metadata (set during signUp). Called by the client
 * after the user verifies their email and signs in. Uses the service role to
 * bypass RLS since the profile doesn't exist yet.
 */
export const createMarketerProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userId = context.userId;

    // Get user email and metadata from auth
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
    const userEmail = authUser?.user?.email;
    const meta = (authUser?.user?.user_metadata ?? {}) as Record<string, string>;
    if (!userEmail) throw new Error("Could not determine user email.");

    // Check if profile already exists
    const db = marketerDb();
    const { data: existing } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    if (existing) {
      // Ensure role is assigned even if profile already exists.
      await supabaseAdmin.from("user_roles").upsert(
        { user_id: userId, role: "marketer" },
        { onConflict: "user_id,role" },
      );
      return { ok: true, alreadyExists: true };
    }

    const { error } = await db.from("marketer_profiles").insert({
      user_id: userId,
      full_name: meta["full_name"] || "Marketer",
      email: userEmail,
      phone: meta["phone"] || null,
      whatsapp: meta["whatsapp"] || null,
      residential_address: meta["residential_address"] || null,
      state: meta["state"] || null,
      lga: meta["lga"] || null,
      preferred_territory: meta["preferred_territory"] || null,
      status: "pending",
    });

    if (error) {
      console.error("[marketer-profile] insert failed", error);
      throw new Error("Failed to create marketer profile.");
    }
    // Assign the marketer role so isMarketer() works.
    await supabaseAdmin.from("user_roles").upsert(
      { user_id: userId, role: "marketer" },
      { onConflict: "user_id,role" },
    );
    return { ok: true, alreadyExists: false };
  });

/**
 * Reads the current marketer's profile.
 */
export const getMarketerProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data, error } = await db
      .from("marketer_profiles")
      .select("*")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error("Failed to load marketer profile.");
    if (!data) return data;
    // Decrypt bank details at rest.
    const row = data as Record<string, unknown>;
    if (typeof row["bank_name"] === "string") row["bank_name"] = decryptText(row["bank_name"] as string);
    if (typeof row["bank_account_number"] === "string") row["bank_account_number"] = decryptText(row["bank_account_number"] as string);
    if (typeof row["bank_account_name"] === "string") row["bank_account_name"] = decryptText(row["bank_account_name"] as string);
    return row;
  });

/**
 * Normalises a name so casing, punctuation and double spaces cannot block a
 * match between the bank account name and the partner's profile name.
 */
function normalizeName(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A bank account is verified only while its account name still matches the profile name. */
export function accountNameMatchesProfile(
  accountName: string | null | undefined,
  profileName: string | null | undefined,
): boolean {
  const account = normalizeName(accountName);
  const profile = normalizeName(profileName);
  return account.length > 0 && account === profile;
}

/**
 * Reads the partner's payout bank account and whether its name still matches
 * their profile name. Editing the profile name therefore un-verifies the bank
 * until it is saved again.
 */
export const getPayoutBankAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data } = await db
      .from("marketer_profiles")
      .select("full_name, bank_name, bank_account_number, bank_account_name")
      .eq("user_id", context.userId)
      .maybeSingle();
    const row = (data ?? {}) as Record<string, string | null>;
    const profileName = row["full_name"] ?? "";
    const bankName = row["bank_name"] ? decryptText(row["bank_name"]) : null;
    const accountNumber = row["bank_account_number"] ? decryptText(row["bank_account_number"]) : null;
    const accountName = row["bank_account_name"] ? decryptText(row["bank_account_name"]) : null;

    return {
      profileName,
      bankName,
      accountNumber,
      accountName,
      verified: !!bankName && !!accountNumber && accountNameMatchesProfile(accountName, profileName),
    };
  });

/**
 * Saves the bank account commissions are paid into. The account name must
 * match the name on the partner's profile, so a payout cannot be sent to
 * somebody else's account.
 */
export const savePayoutBankAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        bankName: z.string().trim().min(2, "Enter the bank name").max(100),
        accountNumber: z
          .string()
          .trim()
          .regex(/^\d{10}$/, "Enter the 10-digit account number"),
        accountName: z.string().trim().min(2, "Enter the account name").max(120),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("full_name")
      .eq("user_id", context.userId)
      .maybeSingle();
    const profileName = ((profile as { full_name?: string } | null)?.full_name ?? "").trim();

    if (!accountNameMatchesProfile(data.accountName, profileName)) {
      throw new Error(
        `The account name must match the name on your profile (${profileName || "your full name"}). If your profile name is wrong, edit it here first, then save the bank again.`,
      );
    }

    const { error } = await db
      .from("marketer_profiles")
      .update({
        bank_name: encryptText(data.bankName),
        bank_account_number: encryptText(data.accountNumber),
        bank_account_name: encryptText(data.accountName),
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", context.userId);
    if (error) throw new Error("Failed to save bank account.");

    return { ok: true, verified: true };
  });

/**
 * Admin approves a marketer.
 */
export const approveMarketer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ marketerProfileId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    // Verify caller is admin or super_admin
    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    const db = marketerDb();
    // Get marketer email and name for notification.
    const { data: marketer } = await db
      .from("marketer_profiles")
      .select("email, full_name")
      .eq("id", data.marketerProfileId)
      .single();

    const { error } = await db
      .from("marketer_profiles")
      .update({
        status: "approved",
        approved_by: context.userId,
        approved_at: new Date().toISOString(),
      })
      .eq("id", data.marketerProfileId);
    if (error) throw new Error("Failed to approve marketer.");

    // Send approval email (fire-and-forget).
    if (marketer?.email) {
      try {
        const { sendEmail } = await import("./email.server");
        await sendEmail({
          to: marketer.email as string,
          subject: "Your GoGuard Growth Partner account has been approved",
          text: `Hi ${marketer.full_name},\n\nYour Growth Partner account has been approved. You can now log in and start sharing your referral link.\n\nLog in at: https://growth.goguard.ng/login\n\nBest regards,\nGoGuard Team`,
          html: `<p>Hi ${marketer.full_name},</p><p>Your Growth Partner account has been approved. You can now log in and start sharing your referral link.</p><p><a href="https://growth.goguard.ng/login">Log in to your dashboard</a></p><p>Best regards,<br/>GoGuard Team</p>`,
        });
      } catch (e) {
        console.error("[email] approval notification failed", e);
      }
    }
    return { ok: true };
  });

/**
 * Admin suspends a marketer.
 */
/**
 * Returns the marketer's referral code, link, and acquisition stats.
 * The referral code is the marketer's unique ID (GG-MKT-XXXX).
 */
export const getMarketerReferralInfo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile, error } = await db
      .from("marketer_profiles")
      .select("marketer_id, schools_acquired, total_commission_naira, pending_commission_naira, status")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error || !profile) throw new Error("Marketer profile not found.");
    const marketerId = profile.marketer_id as string;
    // Referral links point to the main site where schools register.
    const origin = typeof window === "undefined"
      ? "https://goguard.ng"
      : window.location.origin.replace(/^https?:\/\/growth\./, "https://");
    const referralLink = `${origin}/signup?ref=${encodeURIComponent(marketerId)}&mk=1`;
    return {
      marketerId,
      referralLink,
      status: profile.status as string,
      schoolsAcquired: (profile.schools_acquired as number) ?? 0,
      totalCommissionNaira: (profile.total_commission_naira as number) ?? 0,
      pendingCommissionNaira: (profile.pending_commission_naira as number) ?? 0,
    };
  });

/**
 * Claims a marketer referral for a newly registered school.
 * Links the school's organization to the marketer profile.
 */
export const claimMarketerReferral = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        marketerCode: z.string().trim().min(4).max(20),
        email: z.string().trim().email(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const db = marketerDb();
    // Find the marketer by their referral code (marketer_id).
    const { data: marketer } = await db
      .from("marketer_profiles")
      .select("id, status")
      .eq("marketer_id", data.marketerCode.toUpperCase())
      .maybeSingle();
    if (!marketer || marketer.status !== "approved") {
      return { ok: false, reason: "Marketer not found or not approved." };
    }
    // Find the organization by the admin email (created by the trigger).
    const { data: org } = await db
      .from("organizations")
      .select("id")
      .eq("admin_email", data.email.toLowerCase())
      .maybeSingle();
    if (!org) return { ok: false, reason: "Organization not found." };
    // Link the organization to the marketer (only if not already linked).
    const { error } = await db
      .from("organizations")
      .update({ referred_by_marketer_id: marketer.id })
      .eq("id", org.id)
      .is("referred_by_marketer_id", null);
    if (error) return { ok: false, reason: "Failed to link organization." };
    // Increment the marketer's schools_acquired count.
    const { data: currentMarketer } = await db
      .from("marketer_profiles")
      .select("schools_acquired")
      .eq("id", marketer.id)
      .single();
    await db
      .from("marketer_profiles")
      .update({ schools_acquired: ((currentMarketer?.schools_acquired as number) ?? 0) + 1 })
      .eq("id", marketer.id);
    return { ok: true };
  });

/**
 * Lists schools acquired by the current marketer.
 */
export const getMarketerSchools = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");
    const { data: schools, error } = await db
      .from("organizations")
      .select("id, name, type, plan, created_at, admin_email")
      .eq("referred_by_marketer_id", profile.id)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load schools.");
    return (schools ?? []) as Array<{
      id: string;
      name: string;
      type: string;
      plan: string;
      created_at: string;
      admin_email: string | null;
    }>;
  });

/**
 * Admin: list the schools a partner has acquired. Used to attribute a reward.
 */
export const listMarketerSchools = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ marketerId: z.string().uuid().optional().or(z.literal("")) }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");
    if (!data.marketerId) return [];
    const { data: schools, error } = await db
      .from("organizations")
      .select("id, name, plan")
      .eq("referred_by_marketer_id", data.marketerId)
      .order("name");
    if (error) throw new Error("Failed to load schools.");
    return ((schools ?? []) as Array<{ id: string; name: string; plan: string }>).map((s) => ({
      id: s.id,
      name: s.name,
      plan: s.plan,
    }));
  });

/**
 * Lists all marketer profiles (admin only).
 */
export const listMarketers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        status: z.enum(["all", "pending", "approved", "suspended", "terminated"]).optional().default("all"),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    // Verify caller is admin or super_admin.
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    let query = db.from("marketer_profiles").select("*").order("created_at", { ascending: false });
    if (data.status !== "all") query = query.eq("status", data.status);
    const { data: marketers, error } = await query;
    if (error) throw new Error("Failed to load marketers.");
    return ((marketers ?? []) as MarketerListRow[]).map((m) => ({
      id: m.id as string,
      user_id: m.user_id as string,
      marketer_id: m.marketer_id as string,
      full_name: m.full_name as string,
      email: m.email as string,
      phone: (m.phone as string) ?? null,
      status: m.status as string,
      created_at: m.created_at as string,
      schools_acquired: (m.schools_acquired as number) ?? 0,
    }));
  });

/**
 * Updates a marketer's own profile (contact details, bank info, territory).
 */
export const uploadMarketerPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        photo: z
          .string()
          .max(2_000_000, "Photo is too large")
          .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Invalid photo"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const path = `marketer/${profile.id}/profile.jpg`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { uploadPhoto } = await import("@/lib/photo-storage.server");
    await uploadPhoto(supabaseAdmin, path, data.photo);

    const { error } = await db
      .from("marketer_profiles")
      .update({ profile_photo_url: path })
      .eq("user_id", userId);
    if (error) throw new Error("Photo uploaded but could not be saved.");
    return { path };
  });

/**
 * Signs the marketer's stored profile photo, falling back to the picture on
 * their sign-in account when they have not uploaded one yet.
 */
export const getMarketerPhotoUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data } = await db
      .from("marketer_profiles")
      .select("profile_photo_url")
      .eq("user_id", context.userId)
      .maybeSingle();
    const stored = (data as { profile_photo_url?: string | null } | null)?.profile_photo_url ?? null;

    if (stored) {
      if (/^https?:\/\//i.test(stored)) return { url: stored };
      const { data: signed } = await supabaseAdmin.storage
        .from("photos")
        .createSignedUrl(stored, 60 * 60);
      if (signed?.signedUrl) return { url: signed.signedUrl };
    }

    const claims = context.claims as {
      user_metadata?: { avatar_url?: string; picture?: string };
    };
    const fromSignup = claims.user_metadata?.avatar_url ?? claims.user_metadata?.picture ?? null;
    return { url: fromSignup };
  });

export const updateMarketerProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        fullName: z.string().trim().min(2).max(120).optional(),
        phone: z.string().trim().max(30).optional(),
        whatsapp: z.string().trim().max(30).optional(),
        residentialAddress: z.string().trim().max(500).optional(),
        state: z.string().trim().max(100).optional(),
        lga: z.string().trim().max(100).optional(),
        preferredTerritory: z.string().trim().max(200).optional(),
        profilePhotoUrl: z.string().trim().max(500).optional(),
        bankName: z.string().trim().max(100).optional(),
        bankAccountNumber: z.string().trim().max(20).optional(),
        bankAccountName: z.string().trim().max(120).optional(),
        notificationPreferences: z.record(z.string(), z.boolean()).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const updates: Record<string, unknown> = {};
    if (data.fullName !== undefined) updates["full_name"] = data.fullName;
    if (data.phone !== undefined) updates["phone"] = data.phone || null;
    if (data.whatsapp !== undefined) updates["whatsapp"] = data.whatsapp || null;
    if (data.residentialAddress !== undefined) updates["residential_address"] = data.residentialAddress || null;
    if (data.state !== undefined) updates["state"] = data.state || null;
    if (data.lga !== undefined) updates["lga"] = data.lga || null;
    if (data.preferredTerritory !== undefined) updates["preferred_territory"] = data.preferredTerritory || null;
    if (data.profilePhotoUrl !== undefined) updates["profile_photo_url"] = data.profilePhotoUrl || null;
    if (data.bankName !== undefined) updates["bank_name"] = data.bankName ? encryptText(data.bankName) : null;
    if (data.bankAccountNumber !== undefined) updates["bank_account_number"] = data.bankAccountNumber ? encryptText(data.bankAccountNumber) : null;
    if (data.bankAccountName !== undefined) updates["bank_account_name"] = data.bankAccountName ? encryptText(data.bankAccountName) : null;
    if (data.notificationPreferences !== undefined) updates["notification_preferences"] = data.notificationPreferences;

    if (Object.keys(updates).length === 0) return { ok: true };
    updates["updated_at"] = new Date().toISOString();

    const { error } = await db
      .from("marketer_profiles")
      .update(updates)
      .eq("user_id", context.userId);
    if (error) throw new Error("Failed to update profile.");
    return { ok: true };
  });

/**
 * Calculates and records commission for a marketer when a school they referred pays.
 * Called after payment settlement. Reads commission config from pricing_settings.
 */
/**
 * Core commission calculation logic (plain function, callable from server code).
 */
export async function calculateCommissionCore(input: {
  orgId: string;
  paymentAmountNaira: number;
  isNewSubscription?: boolean;
}): Promise<{ ok: boolean; commissionNaira?: number; reason?: string }> {
  const db = marketerDb();
  // Check if the org was referred by a marketer.
  const { data: org } = await db
    .from("organizations")
    .select("referred_by_marketer_id")
    .eq("id", input.orgId)
    .maybeSingle();
  if (!org?.referred_by_marketer_id) return { ok: false, reason: "No marketer attribution." };

  const marketerId = org.referred_by_marketer_id as string;

  // Load commission config.
  const { data: configRow } = await db
    .from("pricing_settings")
    .select("value")
    .eq("key", "commission")
    .maybeSingle();
  const config = (configRow?.value ?? {}) as Record<string, unknown>;
      const newSchoolCommission = (config["newSchoolCommissionNaira"] as number) ?? 5000;
    const renewalPercent = (config["renewalCommissionPercent"] as number) ?? 0.1;

  let commissionNaira = 0;
  if (input.isNewSubscription !== false) {
    commissionNaira = newSchoolCommission;
  } else {
    commissionNaira = Math.round(input.paymentAmountNaira * renewalPercent);
  }

  if (commissionNaira <= 0) return { ok: true, commissionNaira: 0 };

  // Update the marketer's pending commission.
  const { data: marketer } = await db
    .from("marketer_profiles")
    .select("pending_commission_naira, total_commission_naira")
    .eq("id", marketerId)
    .single();
  const currentPending = (marketer?.pending_commission_naira as number) ?? 0;
  const currentTotal = (marketer?.total_commission_naira as number) ?? 0;
  await db
    .from("marketer_profiles")
    .update({
      pending_commission_naira: currentPending + commissionNaira,
      total_commission_naira: currentTotal + commissionNaira,
    })
    .eq("id", marketerId);

  // Log the commission in the change log for audit.
  await db.from("commission_change_log").insert({
    actor_id: null,
    actor_email: null,
    subject: `commission:${marketerId}:${input.orgId}`,
    previous_value: { pending: currentPending, total: currentTotal },
    new_value: { pending: currentPending + commissionNaira, total: currentTotal + commissionNaira },
    reason: input.isNewSubscription !== false ? "New school acquisition commission" : "Renewal commission",
  });

  // Ledger entry for the commission (best-effort).
  try {
    await db.from("marketer_commissions").insert({
      marketer_id: marketerId,
      organization_id: input.orgId,
      amount_naira: commissionNaira,
      commission_type: input.isNewSubscription !== false ? "new" : "renewal",
      status: "pending",
      notes: input.isNewSubscription !== false ? "New school acquisition commission" : "Renewal commission",
    });
  } catch (e) {
    console.error("[calculateCommissionCore] ledger insert failed", e);
  }

  return { ok: true, commissionNaira };
}

/**
 * Server function wrapper for commission calculation (callable from client).
 */
export const calculateCommission = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        paymentAmountNaira: z.number().positive(),
        isNewSubscription: z.boolean().optional().default(true),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    return calculateCommissionCore({
      orgId: data.orgId,
      paymentAmountNaira: data.paymentAmountNaira,
      isNewSubscription: data.isNewSubscription,
    });
  });

/**
 * Marketer requests a payout of their pending commission.
 */
export const requestPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        amountNaira: z.number().int().positive(),
        notes: z.string().trim().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select(
        "id, marketer_id, full_name, email, bank_name, bank_account_number, bank_account_name, pending_commission_naira, status",
      )
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");
    if (profile.status !== "approved") throw new Error("Only approved marketers can request payouts.");

    if (!profile.bank_name || !profile.bank_account_number || !profile.bank_account_name)
      throw new Error("Add your bank account in Wallet before requesting a payout.");

    const pending = (profile.pending_commission_naira as number) ?? 0;
    if (data.amountNaira > pending) throw new Error("Requested amount exceeds pending commission.");

    // Load commission config for minimum payout.
    const { data: configRow } = await db
      .from("pricing_settings")
      .select("value")
      .eq("key", "commission")
      .maybeSingle();
    const config = (configRow?.value ?? {}) as Record<string, unknown>;
    const minimumPayout = (config["minimumPayoutNaira"] as number) ?? 5000;
    if (data.amountNaira < minimumPayout) throw new Error(`Minimum payout is ₦${minimumPayout.toLocaleString()}.`);

    // Decrypt bank details for the payout record.
    const bankName = profile.bank_name ? decryptText(profile.bank_name as string) : null;
    const bankAccountNumber = profile.bank_account_number ? decryptText(profile.bank_account_number as string) : null;
    const bankAccountName = profile.bank_account_name ? decryptText(profile.bank_account_name as string) : null;

    if (!accountNameMatchesProfile(bankAccountName, profile.full_name as string))
      throw new Error(
        "Your bank account name does not match your profile name. Verify your bank account in Wallet before requesting a payout.",
      );

    const { error } = await db.from("payout_requests").insert({
      marketer_id: profile.id,
      amount_naira: data.amountNaira,
      bank_name: bankName,
      bank_account_number: bankAccountNumber,
      bank_account_name: bankAccountName,
      notes: data.notes || null,
    });
    if (error) throw new Error("Failed to create payout request.");

    // Alert the GoGuard inbox. A mail hiccup must never lose the request, so
    // the failure is logged and the partner still sees their request.
    try {
      const { emailConfigured, sendEmail } = await import("./email.server");
      if (emailConfigured()) {
        const mail = payoutRequestEmail(
          {
            partnerName: (profile.full_name as string) ?? "Partner",
            partnerCode: (profile.marketer_id as string) ?? "",
            partnerEmail: (profile.email as string) ?? "",
            amountNaira: data.amountNaira,
            bankName: bankName ?? "",
            accountNumber: bankAccountNumber ?? "",
            accountName: bankAccountName ?? "",
            notes: data.notes || null,
          },
          process.env["URL"] || "https://goguard.ng",
        );
        await sendEmail({ to: PARTNER_SUPPORT_EMAIL, ...mail });
      }
    } catch (mailError) {
      console.error(
        "[payout] request alert email failed",
        mailError instanceof Error ? mailError.message : mailError,
      );
    }

    return { ok: true };
  });

/**
 * Lists the current marketer's payout requests.
 */
export const listMyPayouts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");
    const { data, error } = await db
      .from("payout_requests")
      .select("*")
      .eq("marketer_id", profile.id)
      .order("requested_at", { ascending: false });
    if (error) throw new Error("Failed to load payout requests.");
    return ((data ?? []) as PayoutListRow[]).map((p) => ({
      id: p.id as string,
      amount_naira: p.amount_naira as number,
      status: p.status as string,
      bank_name: (p.bank_name as string) ?? null,
      bank_account_number: (p.bank_account_number as string) ?? null,
      bank_account_name: (p.bank_account_name as string) ?? null,
      notes: (p.notes as string) ?? null,
      admin_notes: (p.admin_notes as string) ?? null,
      requested_at: p.requested_at as string,
      reviewed_at: (p.reviewed_at as string) ?? null,
      paid_at: (p.paid_at as string) ?? null,
    }));
  });

/**
 * Admin: list all payout requests.
 */
export const listAllPayouts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        status: z.enum(["all", "pending", "approved", "paid", "rejected"]).optional().default("all"),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    let query = db.from("payout_requests").select("*, marketer_profiles(full_name, marketer_id, email)").order("requested_at", { ascending: false });
    if (data.status !== "all") query = query.eq("status", data.status);
    const { data: payouts, error } = await query;
    if (error) throw new Error("Failed to load payout requests.");
    return ((payouts ?? []) as PayoutListRow[]).map((p) => ({
      id: p.id as string,
      marketer_id: p.marketer_id as string,
      marketer_name: (p.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (p.marketer_profiles?.marketer_id as string) ?? "",
      marketer_email: (p.marketer_profiles?.email as string) ?? "",
      amount_naira: p.amount_naira as number,
      status: p.status as string,
      bank_name: p.bank_name as string | null,
      bank_account_number: p.bank_account_number as string | null,
      bank_account_name: p.bank_account_name as string | null,
      notes: p.notes as string | null,
      admin_notes: p.admin_notes as string | null,
      requested_at: p.requested_at as string,
      reviewed_at: p.reviewed_at as string | null,
      paid_at: p.paid_at as string | null,
    }));
  });

/**
 * Finalises a payout as paid and deducts it from pending commission.
 * Safe to call more than once.
 */
async function finalizePayoutPaid(
  db: ReturnType<typeof marketerDb>,
  payoutId: string,
  marketerId: string,
  amount: number,
): Promise<void> {
  const { data: payout } = await db
    .from("payout_requests")
    .select("status")
    .eq("id", payoutId)
    .maybeSingle();
  if (payout?.status === "paid") return;
  const { data: marketer } = await db
    .from("marketer_profiles")
    .select("pending_commission_naira")
    .eq("id", marketerId)
    .single();
  const currentPending = (marketer?.pending_commission_naira as number) ?? 0;
  await db
    .from("marketer_profiles")
    .update({ pending_commission_naira: Math.max(0, currentPending - amount), updated_at: new Date().toISOString() })
    .eq("id", marketerId);
  await db
    .from("payout_requests")
    .update({ status: "paid", paid_at: new Date().toISOString(), transfer_status: "success", updated_at: new Date().toISOString() })
    .eq("id", payoutId);
}

/**
 * Runs the Paystack transfer for an approved payout. Returns the outcome so
 * the admin page can show it. Never throws: failures are stored on the row.
 */
async function runPayoutTransfer(payoutId: string): Promise<{ transferStatus: string; message: string }> {
  const db = marketerDb();
  const { data: payout } = await db
    .from("payout_requests")
    .select("*")
    .eq("id", payoutId)
    .maybeSingle();
  if (!payout) return { transferStatus: "failed", message: "Payout not found." };
  const amount = (payout.amount_naira as number) ?? 0;
  const bankName = (payout.bank_name as string) ?? "";
  const accountNumber = (payout.bank_account_number as string) ?? "";
  const accountName = (payout.bank_account_name as string) ?? "";
  const marketerId = (payout.marketer_id as string) ?? "";
  const reference = (payout.transfer_reference as string) || `po_${payoutId}`;
  const now = new Date().toISOString();

  // If a reference already exists, check Paystack first.
  if (payout.transfer_reference) {
    try {
      const verified = await verifyTransfer(payout.transfer_reference as string);
      if (verified.status === "success") {
        await finalizePayoutPaid(db, payoutId, marketerId, amount);
        return { transferStatus: "success", message: "Transfer confirmed by Paystack." };
      }
      if (verified.status === "pending" || verified.status === "otp") {
        await db
          .from("payout_requests")
          .update({ transfer_status: verified.status, transfer_attempted_at: now })
          .eq("id", payoutId);
        return {
          transferStatus: verified.status,
          message: "Transfer is still processing in Paystack.",
        };
      }
    } catch (error) {
      console.error("[payout] verify failed", error);
    }
  }

  let recipientCode = (payout.transfer_recipient_code as string) || null;
  if (!recipientCode) {
    const bank = await resolveBankCode(bankName).catch((error) => {
      console.error("[payout] bank lookup failed", error);
      return null;
    });
    if (!bank) {
      const message = `Bank "${bankName}" was not found on Paystack. Ask the partner to re-enter the bank name exactly as Paystack lists it.`;
      await db
        .from("payout_requests")
        .update({ transfer_status: "failed", transfer_error: message, transfer_attempted_at: now })
        .eq("id", payoutId);
      return { transferStatus: "failed", message };
    }
    try {
      const recipient = await createTransferRecipient({
        name: accountName,
        accountNumber,
        bankCode: bank.code,
      });
      recipientCode = recipient.recipient_code;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create the Paystack recipient.";
      await db
        .from("payout_requests")
        .update({ transfer_status: "failed", transfer_error: message, transfer_attempted_at: now })
        .eq("id", payoutId);
      return { transferStatus: "failed", message };
    }
  }

  try {
    const transfer = await initiateTransfer({
      amountKobo: amount * 100,
      recipientCode: recipientCode!,
      reason: "GoGuard partner payout",
      reference,
    });
    const status =
      transfer.status === "success"
        ? "success"
        : transfer.status === "otp"
          ? "otp"
          : "pending";
    await db
      .from("payout_requests")
      .update({
        transfer_recipient_code: recipientCode,
        transfer_code: transfer.transfer_code,
        transfer_reference: reference,
        transfer_status: status,
        transfer_error: null,
        transfer_attempted_at: now,
      })
      .eq("id", payoutId);
    if (status === "success") {
      await finalizePayoutPaid(db, payoutId, marketerId, amount);
      return { transferStatus: "success", message: "Transfer sent by Paystack." };
    }
    if (status === "otp") {
      return {
        transferStatus: "otp",
        message: "Paystack requires an OTP to complete this transfer. Finish it in the Paystack dashboard, then refresh here.",
      };
    }
    return { transferStatus: "pending", message: "Transfer started and is processing in Paystack." };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transfer failed.";
    if (/duplicate|already exists/i.test(message) && reference) {
      try {
        const verified = await verifyTransfer(reference);
        if (verified.status === "success") {
          await db
            .from("payout_requests")
            .update({ transfer_status: "success", transfer_attempted_at: now })
            .eq("id", payoutId);
          await finalizePayoutPaid(db, payoutId, marketerId, amount);
          return { transferStatus: "success", message: "Transfer confirmed by Paystack." };
        }
      } catch (verifyError) {
        console.error("[payout] verify after duplicate failed", verifyError);
      }
    }
    await db
      .from("payout_requests")
      .update({ transfer_status: "failed", transfer_error: message, transfer_attempted_at: now })
      .eq("id", payoutId);
    return { transferStatus: "failed", message };
  }
}

/**
 * Admin: approve a payout request and start the Paystack transfer.
 */
export const approvePayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ payoutId: z.string().uuid(), adminNotes: z.string().trim().max(500).optional() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    const { data: payout } = await db
      .from("payout_requests")
      .select("id, status")
      .eq("id", data.payoutId)
      .single();
    if (!payout || payout.status !== "pending") throw new Error("Payout not found or not pending.");

    const { error } = await db
      .from("payout_requests")
      .update({
        status: "approved",
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
        admin_notes: data.adminNotes || null,
      })
      .eq("id", data.payoutId);
    if (error) throw new Error("Failed to approve payout.");

    const result = await runPayoutTransfer(data.payoutId);
    return { ok: true, transferStatus: result.transferStatus, message: result.message };
  });

/**
 * Admin: retry or refresh a payout transfer.
 */
export const retryPayoutTransfer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ payoutId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");
    const { data: payout } = await db
      .from("payout_requests")
      .select("status")
      .eq("id", data.payoutId)
      .single();
    if (!payout || payout.status !== "approved") throw new Error("Payout must be approved first.");
    const result = await runPayoutTransfer(data.payoutId);
    return { ok: true, transferStatus: result.transferStatus, message: result.message };
  });

/**
 * Settles a payout transfer from a Paystack webhook or a manual check.
 * Exported as a plain function so the webhook route can call it.
 */
export async function settlePayoutTransferByReference(reference: string): Promise<"paid" | "pending" | "unknown"> {
  const db = marketerDb();
  const { data: payout } = await db
    .from("payout_requests")
    .select("id, marketer_id, amount_naira")
    .eq("transfer_reference", reference)
    .maybeSingle();
  if (!payout) return "unknown";
  try {
    const verified = await verifyTransfer(reference);
    if (verified.status === "success") {
      await finalizePayoutPaid(db, payout.id as string, payout.marketer_id as string, payout.amount_naira as number);
      return "paid";
    }
    await db
      .from("payout_requests")
      .update({ transfer_status: verified.status, transfer_attempted_at: new Date().toISOString() })
      .eq("id", payout.id);
    return "pending";
  } catch (error) {
    console.error("[payout] settle by reference failed", error);
    return "unknown";
  }
}

/**
 * Marks a failed transfer on a payout row.
 */
export async function markPayoutTransferFailed(reference: string, message: string): Promise<void> {
  const db = marketerDb();
  await db
    .from("payout_requests")
    .update({ transfer_status: "failed", transfer_error: message, transfer_attempted_at: new Date().toISOString() })
    .eq("transfer_reference", reference);
}

/**
 * Admin: mark a payout as paid (deducts from pending commission).
 */
export const markPayoutPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ payoutId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    const { data: payout } = await db
      .from("payout_requests")
      .select("marketer_id, amount_naira, status")
      .eq("id", data.payoutId)
      .single();
    if (!payout || payout.status !== "approved") throw new Error("Payout not found or not approved.");

    // Deduct from pending commission.
    const { data: marketer } = await db
      .from("marketer_profiles")
      .select("pending_commission_naira")
      .eq("id", payout.marketer_id)
      .single();
    const currentPending = (marketer?.pending_commission_naira as number) ?? 0;
    await db
      .from("marketer_profiles")
      .update({ pending_commission_naira: Math.max(0, currentPending - (payout.amount_naira as number)) })
      .eq("id", payout.marketer_id);

    const { error } = await db
      .from("payout_requests")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("id", data.payoutId);
    if (error) throw new Error("Failed to mark payout as paid.");
    return { ok: true };
  });

/**
 * Admin: reject a payout request.
 */
export const rejectPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ payoutId: z.string().uuid(), adminNotes: z.string().trim().max(500).optional() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    const { error } = await db
      .from("payout_requests")
      .update({
        status: "rejected",
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
        admin_notes: data.adminNotes || null,
      })
      .eq("id", data.payoutId);
    if (error) throw new Error("Failed to reject payout.");
    return { ok: true };
  });

/**
 * Gets the commission configuration from pricing_settings.
 */
export const getCommissionConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    const { data: configRow } = await db
      .from("pricing_settings")
      .select("value")
      .eq("key", "commission")
      .maybeSingle();
    const val = (configRow?.value ?? {}) as Record<string, unknown>;
    return {
      newSchoolCommissionNaira: (val["newSchoolCommissionNaira"] as number) ?? 5000,
      renewalCommissionPercent: (val["renewalCommissionPercent"] as number) ?? 0.1,
      minimumPayoutNaira: (val["minimumPayoutNaira"] as number) ?? 5000,
      commissionBasis: (val["commissionBasis"] as string) ?? "subscription_amount",
    };
  });

/**
 * Updates the commission configuration in pricing_settings.
 */
export const updateCommissionConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        newSchoolCommissionNaira: z.number().int().min(0).optional(),
        renewalCommissionPercent: z.number().min(0).max(1).optional(),
        minimumPayoutNaira: z.number().int().min(0).optional(),
        commissionBasis: z.string().trim().max(100).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    // Load existing config.
    const { data: configRow } = await db
      .from("pricing_settings")
      .select("value")
      .eq("key", "commission")
      .maybeSingle();
    const existing = (configRow?.value ?? {}) as Record<string, unknown>;
    const updated = { ...existing };
    if (data.newSchoolCommissionNaira !== undefined) updated["newSchoolCommissionNaira"] = data.newSchoolCommissionNaira;
    if (data.renewalCommissionPercent !== undefined) updated["renewalCommissionPercent"] = data.renewalCommissionPercent;
    if (data.minimumPayoutNaira !== undefined) updated["minimumPayoutNaira"] = data.minimumPayoutNaira;
    if (data.commissionBasis !== undefined) updated["commissionBasis"] = data.commissionBasis;

    const { error } = await db
      .from("pricing_settings")
      .upsert({ key: "commission", value: updated }, { onConflict: "key" });
    if (error) throw new Error("Failed to update commission config.");

    // Audit log.
    await db.from("commission_change_log").insert({
      actor_id: context.userId,
      subject: "commission_config",
      previous_value: existing,
      new_value: updated,
      reason: "Admin updated commission configuration",
    });

    return { ok: true };
  });

export const suspendMarketer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        marketerProfileId: z.string().uuid(),
        reason: z.string().trim().max(500).optional().default(""),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = roles?.some((r: { role: string }) => r.role === "admin" || r.role === "super_admin");
    if (!isAdmin) throw new Error("Unauthorized: admin access required.");

    const db = marketerDb();
    const { data: marketer } = await db
      .from("marketer_profiles")
      .select("email, full_name")
      .eq("id", data.marketerProfileId)
      .single();

    const { error } = await db
      .from("marketer_profiles")
      .update({
        status: "suspended",
        suspended_at: new Date().toISOString(),
        suspension_reason: data.reason || null,
      })
      .eq("id", data.marketerProfileId);
    if (error) throw new Error("Failed to suspend marketer.");

    // Send suspension email (fire-and-forget).
    if (marketer?.email) {
      try {
        const { sendEmail } = await import("./email.server");
        await sendEmail({
          to: marketer.email as string,
          subject: "Your GoGuard Growth Partner account has been suspended",
          text: `Hi ${marketer.full_name},\n\nYour Growth Partner account has been suspended. Reason: ${data.reason || "Not specified"}.\n\nPlease contact support if you have questions.\n\nBest regards,\nGoGuard Team`,
          html: `<p>Hi ${marketer.full_name},</p><p>Your Growth Partner account has been suspended.</p><p>Reason: ${data.reason || "Not specified"}</p><p>Please contact support if you have questions.</p><p>Best regards,<br/>GoGuard Team</p>`,
        });
      } catch (e) {
        console.error("[email] suspension notification failed", e);
      }
    }
    return { ok: true };
  });
// ============================================================
// Phase 3 row shapes (untyped Supabase client returns untyped rows)
// ============================================================
interface MarketerListRow {
  id: string;
  user_id: string;
  marketer_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  status: string;
  created_at: string;
  schools_acquired: number | null;
}

interface PayoutListRow {
  id: string;
  marketer_id: string;
  amount_naira: number;
  status: string;
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
  notes: string | null;
  admin_notes: string | null;
  requested_at: string;
  reviewed_at: string | null;
  paid_at: string | null;
  marketer_profiles?: { full_name: string | null; marketer_id: string | null; email: string | null } | null;
}

interface AcquisitionListRow {
  id: string;
  marketer_id: string;
  school_name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  territory_id: string | null;
  pipeline_stage: string;
  status: string;
  notes: string | null;
  is_duplicate: boolean | null;
  duplicate_of_id: string | null;
  fraud_flag: boolean | null;
  fraud_reason: string | null;
  commission_naira: number | null;
  commission_status: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  ip_address: string | null;
  device_fingerprint: string | null;
  created_at: string;
  updated_at: string;
  marketer_profiles?: { full_name: string | null; marketer_id: string | null; email: string | null } | null;
  territories?: { name: string | null } | null;
}

// ============================================================
// Phase 3: territories + school acquisition pipeline (app layer)
// ============================================================

function isAdminRole(roles: { role: string }[] | null | undefined): boolean {
  return !!roles?.some((r) => r.role === "admin" || r.role === "super_admin");
}

function normalizeHash(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Lists all territories (active). */
export const listTerritories = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const db = marketerDb();
    const { data, error } = await db
      .from("territories")
      .select("id, name, state, lga, center_lat, center_lng, is_active")
      .eq("is_active", true)
      .order("name", { ascending: true });
    if (error) throw new Error("Failed to load territories.");
    return (data ?? []) as Array<{
      id: string;
      name: string;
      state: string;
      lga: string | null;
      center_lat: number | null;
      center_lng: number | null;
      is_active: boolean;
    }>;
  });

/** Admin: create a territory. */
export const createTerritory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(2).max(120),
        state: z.string().trim().max(100).optional().default("Lagos"),
        lga: z.string().trim().max(100).optional(),
        centerLat: z.number().min(-90).max(90).optional(),
        centerLng: z.number().min(-180).max(180).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { error } = await db.from("territories").insert({
      name: data.name,
      state: data.state,
      lga: data.lga || null,
      center_lat: data.centerLat ?? null,
      center_lng: data.centerLng ?? null,
    });
    if (error) throw new Error("Failed to create territory.");
    return { ok: true };
  });

/** Admin: update a territory. */
export const updateTerritory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        name: z.string().trim().min(2).max(120).optional(),
        state: z.string().trim().max(100).optional(),
        lga: z.string().trim().max(100).optional(),
        isActive: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const updates: Record<string, unknown> = {};
    if (data.name !== undefined) updates["name"] = data.name;
    if (data.state !== undefined) updates["state"] = data.state;
    if (data.lga !== undefined) updates["lga"] = data.lga || null;
    if (data.isActive !== undefined) updates["is_active"] = data.isActive;
    updates["updated_at"] = new Date().toISOString();

    const { error } = await db.from("territories").update(updates).eq("id", data.id);
    if (error) throw new Error("Failed to update territory.");
    return { ok: true };
  });

const PIPELINE_STAGES = [
  "lead_identified",
  "contacted",
  "demo_scheduled",
  "demo_done",
  "proposal_sent",
  "negotiation",
  "verbal_commit",
  "registered",
  "payment_received",
  "onboarded",
  "active",
] as const;

/** Marketer: create a school acquisition lead. Runs duplicate/fraud checks. */
export const createSchoolAcquisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        schoolName: z.string().trim().min(2).max(200),
        contactName: z.string().trim().max(200).optional(),
        contactEmail: z.string().trim().email().max(255).optional().or(z.literal("")),
        contactPhone: z.string().trim().max(30).optional(),
        territoryId: z.string().uuid().optional().or(z.literal("")),
        notes: z.string().trim().max(2000).optional(),
        gpsLat: z.number().optional(),
        gpsLng: z.number().optional(),
        gpsAccuracyM: z.number().optional(),
        deviceFingerprint: z.string().trim().max(255).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id, status")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");
    if (profile.status !== "approved") throw new Error("Only approved marketers can create acquisitions.");

    // Duplicate detection hash (name + contact).
    const hashInput = [
      data.schoolName.trim().toLowerCase(),
      (data.contactEmail || "").trim().toLowerCase(),
      (data.contactPhone || "").trim(),
    ].join("|");
    const duplicateCheckHash = normalizeHash(hashInput);

    // Check for existing attribution with same hash (any marketer).
    const { data: existing, error: dupCheckError } = await db
      .from("school_acquisition_attributions")
      .select("id, marketer_id")
      .eq("duplicate_check_hash", duplicateCheckHash)
      .maybeSingle();
    if (dupCheckError) console.error("[createSchoolAcquisition] duplicate check failed", dupCheckError);

    const isDuplicate = !!existing;
    const duplicateOfId = existing?.id ?? null;

    // Cross-marketer conflict: same school name claimed by another marketer.
    let fraudFlag = false;
    let fraudReason: string | null = null;
    if (existing && existing.marketer_id !== profile.id) {
      fraudFlag = true;
      fraudReason = "School/contact matches an attribution owned by another marketer.";
    }

    const { data: created, error } = await db
      .from("school_acquisition_attributions")
      .insert({
        marketer_id: profile.id,
        school_name: data.schoolName.trim(),
        contact_name: data.contactName?.trim() || null,
        contact_email: data.contactEmail?.trim() || null,
        contact_phone: data.contactPhone?.trim() || null,
        territory_id: data.territoryId ? data.territoryId : null,
        notes: data.notes?.trim() || null,
        duplicate_check_hash: duplicateCheckHash,
        is_duplicate: isDuplicate,
        duplicate_of_id: duplicateOfId,
        gps_lat: data.gpsLat ?? null,
        gps_lng: data.gpsLng ?? null,
        gps_accuracy_m: data.gpsAccuracyM ?? null,
        gps_captured_at: data.gpsLat != null ? new Date().toISOString() : null,
        device_fingerprint: data.deviceFingerprint || null,
        fraud_flag: fraudFlag,
        fraud_reason: fraudReason,
        created_by: context.userId,
      })
      .select("id")
      .single();

    if (error || !created) throw new Error("Failed to create school acquisition.");

    // Increment schools_acquired + recompute performance tier (best-effort).
    try {
      const { data: mp } = await db
        .from("marketer_profiles")
        .select("schools_acquired")
        .eq("id", profile.id)
        .single();
      const newCount = ((mp?.schools_acquired as number) ?? 0) + 1;
      const tier =
        newCount >= 30 ? "platinum" : newCount >= 15 ? "gold" : newCount >= 5 ? "silver" : "standard";
      await db
        .from("marketer_profiles")
        .update({ schools_acquired: newCount, performance_tier: tier, updated_at: new Date().toISOString() })
        .eq("id", profile.id);
    } catch (e) {
      console.error("[createSchoolAcquisition] tier update failed", e);
    }

    // Audit log (best-effort; never fail the create on audit error).
    try {
      await db.from("marketer_activity_logs").insert({
        marketer_id: profile.id,
        actor_id: context.userId,
        action: "school_acquisition_created",
        entity_type: "school_acquisition_attribution",
        entity_id: created.id,
        metadata: { school_name: data.schoolName.trim(), is_duplicate: isDuplicate, fraud_flag: fraudFlag },
      });
    } catch (e) {
      console.error("[createSchoolAcquisition] audit log failed", e);
    }

    return { ok: true, id: created.id as string, isDuplicate, fraudFlag };
  });

/** Marketer: list own school acquisitions. */
export const listMySchoolAcquisitions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data, error } = await db
      .from("school_acquisition_attributions")
      .select("*, territories(name)")
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load acquisitions.");
    return ((data ?? []) as AcquisitionListRow[]).map((a) => ({
      id: a.id as string,
      school_name: a.school_name as string,
      contact_name: (a.contact_name as string) ?? null,
      contact_email: (a.contact_email as string) ?? null,
      contact_phone: (a.contact_phone as string) ?? null,
      territory_id: (a.territory_id as string) ?? null,
      territory_name: (a.territories?.name as string) ?? null,
      pipeline_stage: a.pipeline_stage as string,
      status: a.status as string,
      notes: (a.notes as string) ?? null,
      is_duplicate: !!a.is_duplicate,
      fraud_flag: !!a.fraud_flag,
      fraud_reason: (a.fraud_reason as string) ?? null,
      commission_naira: (a.commission_naira as number) ?? null,
      commission_status: (a.commission_status as string) ?? null,
      created_at: a.created_at as string,
      updated_at: a.updated_at as string,
    }));
  });

/** Marketer: advance pipeline stage for own acquisition. */
export const updateSchoolAcquisitionStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        stage: z.enum(PIPELINE_STAGES as unknown as [string, ...string[]]),
        notes: z.string().trim().max(2000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id, status")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");
    if (profile.status !== "approved") throw new Error("Only approved marketers can update acquisitions.");

    // Verify ownership.
    const { data: existing } = await db
      .from("school_acquisition_attributions")
      .select("id, pipeline_stage")
      .eq("id", data.id)
      .eq("marketer_id", profile.id)
      .maybeSingle();
    if (!existing) throw new Error("Acquisition not found.");

    const updates: Record<string, unknown> = {
      pipeline_stage: data.stage,
      updated_at: new Date().toISOString(),
    };
    if (data.notes !== undefined) updates["notes"] = data.notes || null;
    // Auto-set status to won when reaching 'active'.
    if (data.stage === "active") updates["status"] = "won";

    const { error } = await db
      .from("school_acquisition_attributions")
      .update(updates)
      .eq("id", data.id)
      .eq("marketer_id", profile.id);
    if (error) throw new Error("Failed to update stage.");

    try {
      await db.from("marketer_activity_logs").insert({
        marketer_id: profile.id,
        actor_id: context.userId,
        action: "pipeline_stage_updated",
        entity_type: "school_acquisition_attribution",
        entity_id: data.id,
        metadata: { from: existing.pipeline_stage, to: data.stage },
      });
    } catch (e) {
      console.error("[updateSchoolAcquisitionStage] audit log failed", e);
    }

    return { ok: true };
  });

/** Admin: list all school acquisitions (with marketer + territory). */
export const listAllSchoolAcquisitions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        status: z.enum(["all", "open", "won", "lost", "duplicate", "disputed"]).optional().default("all"),
        stage: z.enum([...PIPELINE_STAGES, "all"] as unknown as [string, ...string[]]).optional().default("all"),
        marketerId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    let query = db
      .from("school_acquisition_attributions")
      .select("*, marketer_profiles(full_name, marketer_id, email), territories(name)")
      .order("created_at", { ascending: false });
    if (data.status !== "all") query = query.eq("status", data.status);
    if (data.stage !== "all") query = query.eq("pipeline_stage", data.stage);
    if (data.marketerId) query = query.eq("marketer_id", data.marketerId);

    const { data: rows, error } = await query;
    if (error) throw new Error("Failed to load acquisitions.");
    return ((rows ?? []) as AcquisitionListRow[]).map((a) => ({
      id: a.id as string,
      marketer_id: a.marketer_id as string,
      marketer_name: (a.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (a.marketer_profiles?.marketer_id as string) ?? "",
      marketer_email: (a.marketer_profiles?.email as string) ?? "",
      school_name: a.school_name as string,
      contact_name: (a.contact_name as string) ?? null,
      contact_email: (a.contact_email as string) ?? null,
      contact_phone: (a.contact_phone as string) ?? null,
      territory_id: (a.territory_id as string) ?? null,
      territory_name: (a.territories?.name as string) ?? null,
      pipeline_stage: a.pipeline_stage as string,
      status: a.status as string,
      notes: (a.notes as string) ?? null,
      is_duplicate: !!a.is_duplicate,
      duplicate_of_id: (a.duplicate_of_id as string) ?? null,
      fraud_flag: !!a.fraud_flag,
      fraud_reason: (a.fraud_reason as string) ?? null,
      commission_naira: (a.commission_naira as number) ?? null,
      commission_status: (a.commission_status as string) ?? null,
      gps_lat: (a.gps_lat as number) ?? null,
      gps_lng: (a.gps_lng as number) ?? null,
      created_at: a.created_at as string,
      updated_at: a.updated_at as string,
    }));
  });

/** Admin: update an acquisition (stage/status/fraud/notes/commission). */
export const updateSchoolAcquisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        pipelineStage: z.enum(PIPELINE_STAGES as unknown as [string, ...string[]]).optional(),
        status: z.enum(["open", "won", "lost", "duplicate", "disputed"]).optional(),
        fraudFlag: z.boolean().optional(),
        fraudReason: z.string().trim().max(500).optional(),
        notes: z.string().trim().max(2000).optional(),
        commissionNaira: z.number().int().min(0).optional(),
        commissionStatus: z.enum(["pending", "approved", "paid", "clawed_back", "cancelled"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (data.pipelineStage !== undefined) updates["pipeline_stage"] = data.pipelineStage;
    if (data.status !== undefined) updates["status"] = data.status;
    if (data.fraudFlag !== undefined) updates["fraud_flag"] = data.fraudFlag;
    if (data.fraudReason !== undefined) updates["fraud_reason"] = data.fraudReason || null;
    if (data.notes !== undefined) updates["notes"] = data.notes || null;
    if (data.commissionNaira !== undefined) updates["commission_naira"] = data.commissionNaira;
    if (data.commissionStatus !== undefined) updates["commission_status"] = data.commissionStatus;

    const { error } = await db
      .from("school_acquisition_attributions")
      .update(updates)
      .eq("id", data.id);
    if (error) throw new Error("Failed to update acquisition.");
    return { ok: true };
  });

/** Admin: list marketers (for filter dropdown reuse). Already exists as listMarketers. */

// ============================================================
// Phase 3: fraud review (app layer)
// ============================================================

/** Admin: list acquisitions flagged for fraud review. */
export const listFraudFlaggedAcquisitions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data, error } = await db
      .from("school_acquisition_attributions")
      .select("*, marketer_profiles(full_name, marketer_id, email), territories(name)")
      .eq("fraud_flag", true)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load flagged acquisitions.");
    return ((data ?? []) as AcquisitionListRow[]).map((a) => ({
      id: a.id as string,
      marketer_id: a.marketer_id as string,
      marketer_name: (a.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (a.marketer_profiles?.marketer_id as string) ?? "",
      school_name: a.school_name as string,
      pipeline_stage: a.pipeline_stage as string,
      status: a.status as string,
      fraud_reason: (a.fraud_reason as string) ?? null,
      ip_address: (a.ip_address as string) ?? null,
      device_fingerprint: (a.device_fingerprint as string) ?? null,
      gps_lat: (a.gps_lat as number) ?? null,
      gps_lng: (a.gps_lng as number) ?? null,
      created_at: a.created_at as string,
    }));
  });

/** Admin: resolve (clear) a fraud flag. */
export const resolveFraudFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        acquisitionId: z.string().uuid(),
        resolution: z.string().trim().min(2).max(500),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data: acq } = await db
      .from("school_acquisition_attributions")
      .select("marketer_id, notes")
      .eq("id", data.acquisitionId)
      .single();

    const { error } = await db
      .from("school_acquisition_attributions")
      .update({
        fraud_flag: false,
        fraud_reason: null,
        notes: `${acq?.notes ? acq.notes + "\n" : ""}Fraud resolved: ${data.resolution}`,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.acquisitionId);
    if (error) throw new Error("Failed to resolve fraud flag.");

    // Audit log.
    try {
      await db.from("marketer_activity_logs").insert({
        marketer_id: acq?.marketer_id ?? null,
        action: "fraud_resolved",
        entity_type: "school_acquisition",
        entity_id: data.acquisitionId,
        ip_address: null,
        user_agent: null,
        metadata: { resolution: data.resolution, resolved_by: context.userId },
      });
    } catch (e) {
      console.error("[resolveFraudFlag] audit log failed", e);
    }

    return { ok: true };
  });

/** Admin: log a generic activity entry (best-effort). */
export const logMarketerActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        action: z.string().trim().min(2).max(100),
        entityType: z.string().trim().max(50).optional(),
        entityId: z.string().uuid().optional(),
        metadata: z.record(z.string(), z.unknown()).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();

    const { error } = await db.from("marketer_activity_logs").insert({
      marketer_id: profile?.id ?? null,
      action: data.action,
      entity_type: data.entityType ?? null,
      entity_id: data.entityId ?? null,
      ip_address: null,
      user_agent: null,
      metadata: data.metadata ?? null,
    });
    if (error) throw new Error("Failed to log activity.");
    return { ok: true };
  });

// ============================================================
// Phase 3: school size rewards (app layer)
// ============================================================

interface RewardListRow {
  id: string;
  marketer_id: string;
  organization_id: string | null;
  attribution_id: string | null;
  pupil_count: number;
  reward_tier: string | null;
  reward_amount_naira: number;
  status: string;
  created_at: string;
  marketer_profiles?: { full_name: string | null; marketer_id: string | null } | null;
  organizations?: { name: string | null } | null;
}

/** Marketer: list own school-size rewards. */
export const listMySchoolSizeRewards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data, error } = await db
      .from("marketer_school_size_rewards")
      .select("*, marketer_profiles(full_name, marketer_id), organizations(name)")
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load rewards.");
    return (data ?? []).map((r: RewardListRow) => ({
      id: r.id,
      marketer_id: r.marketer_id,
      organization_id: r.organization_id,
      school_name: (r.organizations?.name as string) ?? "-",
      pupil_count: r.pupil_count,
      reward_tier: r.reward_tier,
      reward_amount_naira: r.reward_amount_naira,
      status: r.status,
      created_at: r.created_at,
    }));
  });

/** Admin: list all school-size rewards. */
export const listAllSchoolSizeRewards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data, error } = await db
      .from("marketer_school_size_rewards")
      .select("*, marketer_profiles(full_name, marketer_id), organizations(name)")
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load rewards.");
    return (data ?? []).map((r: RewardListRow) => ({
      id: r.id,
      marketer_id: r.marketer_id,
      marketer_name: (r.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (r.marketer_profiles?.marketer_id as string) ?? "",
      organization_id: r.organization_id,
      school_name: (r.organizations?.name as string) ?? "-",
      pupil_count: r.pupil_count,
      reward_tier: r.reward_tier,
      reward_amount_naira: r.reward_amount_naira,
      status: r.status,
      created_at: r.created_at,
    }));
  });

/** Admin: create a school-size reward. */
export const createSchoolSizeReward = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        marketerId: z.string().uuid(),
        organizationId: z.string().uuid().optional().or(z.literal("")),
        attributionId: z.string().uuid().optional().or(z.literal("")),
        pupilCount: z.number().int().min(0),
        rewardTier: z.string().trim().max(50).optional(),
        rewardAmountNaira: z.number().int().min(0),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { error } = await db.from("marketer_school_size_rewards").insert({
      marketer_id: data.marketerId,
      organization_id: data.organizationId ? data.organizationId : null,
      attribution_id: data.attributionId ? data.attributionId : null,
      pupil_count: data.pupilCount,
      reward_tier: data.rewardTier || null,
      reward_amount_naira: data.rewardAmountNaira,
      status: "pending",
    });
    if (error) throw new Error("Failed to create reward.");
    return { ok: true };
  });

/** Admin: update reward status. Approved rewards are credited to commission. */
export const updateSchoolSizeRewardStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        rewardId: z.string().uuid(),
        status: z.enum(["pending", "approved", "paid", "cancelled"]),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data: reward } = await db
      .from("marketer_school_size_rewards")
      .select("id, marketer_id, organization_id, reward_amount_naira, reward_tier, status")
      .eq("id", data.rewardId)
      .maybeSingle();
    if (!reward) throw new Error("Reward not found.");
    const previous = reward.status as string;
    const next = data.status;
    if (previous === next) return { ok: true };
    const amount = (reward.reward_amount_naira as number) ?? 0;
    const now = new Date().toISOString();
    const ref = `reward:${reward.id}`;

    if (next === "approved" && previous !== "approved") {
      const { data: existing } = await db
        .from("marketer_commissions")
        .select("id")
        .eq("payment_reference", ref)
        .maybeSingle();
      if (!existing) {
        const { data: marketer } = await db
          .from("marketer_profiles")
          .select("pending_commission_naira, total_commission_naira")
          .eq("id", reward.marketer_id)
          .single();
        const curPending = (marketer?.pending_commission_naira as number) ?? 0;
        const curTotal = (marketer?.total_commission_naira as number) ?? 0;
        await db
          .from("marketer_profiles")
          .update({
            pending_commission_naira: curPending + amount,
            total_commission_naira: curTotal + amount,
            updated_at: now,
          })
          .eq("id", reward.marketer_id);
        await db.from("marketer_commissions").insert({
          marketer_id: reward.marketer_id,
          organization_id: reward.organization_id,
          amount_naira: amount,
          commission_type: "bonus",
          status: "pending",
          payment_reference: ref,
          notes: `School size reward${reward.reward_tier ? ` (${reward.reward_tier})` : ""}`,
        });
      }
    }

    if (next === "paid" && previous === "approved") {
      const { data: marketer } = await db
        .from("marketer_profiles")
        .select("pending_commission_naira")
        .eq("id", reward.marketer_id)
        .single();
      const cur = (marketer?.pending_commission_naira as number) ?? 0;
      await db
        .from("marketer_profiles")
        .update({ pending_commission_naira: Math.max(0, cur - amount), updated_at: now })
        .eq("id", reward.marketer_id);
      await db
        .from("marketer_commissions")
        .update({ status: "paid", paid_at: now, updated_at: now })
        .eq("payment_reference", ref);
    }

    if (next === "cancelled" && (previous === "approved" || previous === "paid")) {
      if (previous === "approved") {
        const { data: marketer } = await db
          .from("marketer_profiles")
          .select("pending_commission_naira")
          .eq("id", reward.marketer_id)
          .single();
        const cur = (marketer?.pending_commission_naira as number) ?? 0;
        await db
          .from("marketer_profiles")
          .update({ pending_commission_naira: Math.max(0, cur - amount), updated_at: now })
          .eq("id", reward.marketer_id);
      }
      await db
        .from("marketer_commissions")
        .update({ status: "clawed_back", clawed_back_at: now, updated_at: now, notes: "Reward cancelled" })
        .eq("payment_reference", ref);
    }

    const { error } = await db
      .from("marketer_school_size_rewards")
      .update({ status: data.status, updated_at: now })
      .eq("id", data.rewardId);
    if (error) throw new Error("Failed to update reward.");
    return { ok: true };
  });

// ============================================================
// Phase 3: notifications (app layer)
// ============================================================

interface NotificationRow {
  id: string;
  marketer_id: string;
  title: string;
  body: string | null;
  notification_type: string;
  read_at: string | null;
  link: string | null;
  created_at: string;
}

/** Marketer: list own notifications. */
export const listMyNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data, error } = await db
      .from("marketer_notifications")
      .select("*")
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error("Failed to load notifications.");
    return (data ?? []) as NotificationRow[];
  });

/** Marketer: mark a notification as read. */
export const markNotificationRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { error } = await db
      .from("marketer_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("marketer_id", profile.id);
    if (error) throw new Error("Failed to mark read.");
    return { ok: true };
  });

/** Marketer: mark all notifications as read. */
export const markAllNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { error } = await db
      .from("marketer_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("marketer_id", profile.id)
      .is("read_at", null);
    if (error) throw new Error("Failed to mark all read.");
    return { ok: true };
  });

/** Admin: send a notification to a marketer (or all). */
export const sendNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        marketerId: z.string().uuid().optional().or(z.literal("")),
        title: z.string().trim().min(2).max(200),
        body: z.string().trim().max(2000).optional(),
        notificationType: z.string().trim().max(50).optional().default("info"),
        linkUrl: z.string().trim().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    if (data.marketerId) {
      const { error } = await db.from("marketer_notifications").insert({
        marketer_id: data.marketerId,
        title: data.title,
        body: data.body || null,
        notification_type: data.notificationType,
        link: data.linkUrl || null,
      });
      if (error) throw new Error("Failed to send notification.");
    } else {
      // Broadcast to all marketers.
      const { data: marketers } = await db.from("marketer_profiles").select("id");
      const rows = (marketers ?? []).map((m: { id: string }) => ({
        marketer_id: m.id,
        title: data.title,
        body: data.body || null,
        notification_type: data.notificationType,
        link: data.linkUrl || null,
      }));
      if (rows.length === 0) return { ok: true };
      const { error } = await db.from("marketer_notifications").insert(rows);
      if (error) throw new Error("Failed to send broadcast notification.");
    }
    return { ok: true };
  });

// ============================================================
// Phase 3: marketer tasks & submissions (app layer)
// ============================================================

interface TaskListRow {
  id: string;
  marketer_id: string | null;
  assigned_by: string | null;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  due_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  marketer_profiles?: { full_name: string | null; marketer_id: string | null } | null;
}

/** Marketer: list tasks assigned to me (or broadcast tasks). */
export const listMyTasks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data, error } = await db
      .from("marketer_tasks")
      .select("*, marketer_profiles(full_name, marketer_id)")
      .or(`marketer_id.eq.${profile.id},marketer_id.is.null`)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load tasks.");

    const { data: submissions } = await db
      .from("marketer_task_submissions")
      .select("task_id, status, created_at, review_notes")
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false });
    const latestByTask = new Map<string, { status: string; created_at: string; review_notes: string | null }>();
    for (const sub of (submissions ?? []) as Array<{
      task_id: string;
      status: string;
      created_at: string;
      review_notes: string | null;
    }>) {
      if (!latestByTask.has(sub.task_id)) latestByTask.set(sub.task_id, sub);
    }

    return ((data ?? []) as TaskListRow[]).map((t) => {
      const mine = latestByTask.get(t.id);
      return {
        id: t.id,
        marketer_id: t.marketer_id,
        title: t.title,
        description: t.description,
        priority: t.priority,
        status: t.status,
        due_at: t.due_at,
        completed_at: t.completed_at,
        created_at: t.created_at,
        marketer_name: (t.marketer_profiles?.full_name as string) ?? "All partners",
        my_submission_status: mine?.status ?? null,
        my_submission_at: mine?.created_at ?? null,
        my_review_notes: mine?.review_notes ?? null,
      };
    });
  });

/** Marketer: submit completion for a task. */
export const submitTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        taskId: z.string().uuid(),
        submissionText: z.string().trim().max(5000).optional(),
        fileUrl: z.string().trim().max(1000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data: existing } = await db
      .from("marketer_task_submissions")
      .select("id, status")
      .eq("task_id", data.taskId)
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(1);
    const latest = (existing ?? [])[0] as { id: string; status: string } | undefined;
    if (latest?.status === "pending")
      throw new Error("You already submitted this task and it is waiting for review.");

    const { error } = await db.from("marketer_task_submissions").insert({
      task_id: data.taskId,
      marketer_id: profile.id,
      submission_text: data.submissionText || null,
      file_url: data.fileUrl || null,
      status: "pending",
    });
    if (error) throw new Error("Failed to submit task.");

    return { ok: true };
  });

/** Marketer: list own submissions. */
export const listMySubmissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data, error } = await db
      .from("marketer_task_submissions")
      .select("*, marketer_tasks(title)")
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load submissions.");
    return (data ?? []).map((s: Record<string, unknown>) => ({
      id: s["id"] as string,
      task_id: s["task_id"] as string,
      task_title: (s["marketer_tasks"] as { title?: string } | null)?.title ?? "",
      submission_text: (s["submission_text"] as string) ?? null,
      file_url: (s["file_url"] as string) ?? null,
      status: s["status"] as string,
      review_notes: (s["review_notes"] as string) ?? null,
      reviewed_at: (s["reviewed_at"] as string) ?? null,
      created_at: s["created_at"] as string,
    }));
  });

/** Admin: list all tasks. */
export const listAllTasks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data, error } = await db
      .from("marketer_tasks")
      .select("*, marketer_profiles(full_name, marketer_id)")
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load tasks.");

    const { data: submissions } = await db
      .from("marketer_task_submissions")
      .select("task_id, status");
    const counts = new Map<string, { pending: number; approved: number }>();
    for (const sub of (submissions ?? []) as Array<{ task_id: string; status: string }>) {
      const current = counts.get(sub.task_id) ?? { pending: 0, approved: 0 };
      if (sub.status === "pending") current.pending += 1;
      if (sub.status === "approved") current.approved += 1;
      counts.set(sub.task_id, current);
    }

    return ((data ?? []) as TaskListRow[]).map((t) => {
      const c = counts.get(t.id) ?? { pending: 0, approved: 0 };
      return {
        id: t.id,
        marketer_id: t.marketer_id,
        title: t.title,
        description: t.description,
        priority: t.priority,
        status: t.status,
        due_at: t.due_at,
        created_at: t.created_at,
        marketer_name: (t.marketer_profiles?.full_name as string) ?? "All partners",
        pending_submissions: c.pending,
        approved_submissions: c.approved,
      };
    });
  });

/** Admin: create a task. */
export const createTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        title: z.string().trim().min(2).max(200),
        description: z.string().trim().max(2000).optional(),
        priority: z.enum(["low", "medium", "high", "urgent"]).optional().default("medium"),
        marketerId: z.string().uuid().optional().or(z.literal("")),
        dueAt: z.string().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data: inserted, error } = await db
      .from("marketer_tasks")
      .insert({
        title: data.title,
        description: data.description || null,
        priority: data.priority,
        marketer_id: data.marketerId ? data.marketerId : null,
        assigned_by: context.userId,
        due_at: data.dueAt ? new Date(data.dueAt).toISOString() : null,
        status: "open",
      })
      .select("id")
      .single();
    if (error) throw new Error("Failed to create task.");

    // Broadcast tasks do not trigger the per-partner notification, so fan out.
    if (!data.marketerId && inserted?.id) {
      const { data: marketers } = await db
        .from("marketer_profiles")
        .select("id")
        .eq("status", "approved");
      const rows = (marketers ?? []).map((m: { id: string }) => ({
        marketer_id: m.id,
        title: "New task for all partners",
        body: data.title,
        notification_type: "task",
        link: "/growth/tasks",
      }));
      if (rows.length) {
        await db.from("marketer_notifications").insert(rows);
      }
    }
    return { ok: true };
  });

/** Admin: list all submissions (with task + marketer info). */
export const listAllSubmissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data, error } = await db
      .from("marketer_task_submissions")
      .select("*, marketer_tasks(title), marketer_profiles(full_name, marketer_id)")
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load submissions.");
    return (data ?? []).map((s: Record<string, unknown>) => ({
      id: s["id"] as string,
      task_id: s["task_id"] as string,
      task_title: (s["marketer_tasks"] as { title?: string } | null)?.title ?? "",
      marketer_id: s["marketer_id"] as string,
      marketer_name: (s["marketer_profiles"] as { full_name?: string } | null)?.full_name ?? "Unknown",
      submission_text: (s["submission_text"] as string) ?? null,
      file_url: (s["file_url"] as string) ?? null,
      status: s["status"] as string,
      review_notes: (s["review_notes"] as string) ?? null,
      reviewed_at: (s["reviewed_at"] as string) ?? null,
      created_at: s["created_at"] as string,
    }));
  });

/** Admin: review a submission. */
export const reviewSubmission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        submissionId: z.string().uuid(),
        status: z.enum(["approved", "rejected"]),
        reviewNotes: z.string().trim().max(1000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data: submission } = await db
      .from("marketer_task_submissions")
      .select("task_id, marketer_id")
      .eq("id", data.submissionId)
      .maybeSingle();

    const { error } = await db
      .from("marketer_task_submissions")
      .update({
        status: data.status,
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
        review_notes: data.reviewNotes || null,
      })
      .eq("id", data.submissionId);
    if (error) throw new Error("Failed to review submission.");

    if (submission) {
      const { data: task } = await db
        .from("marketer_tasks")
        .select("marketer_id")
        .eq("id", submission.task_id)
        .maybeSingle();
      if (task?.marketer_id && task.marketer_id === submission.marketer_id) {
        await db
          .from("marketer_tasks")
          .update({
            status: data.status === "approved" ? "completed" : "open",
            completed_at: data.status === "approved" ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", submission.task_id);
      }
    }
    return { ok: true };
  });

// ============================================================
// Phase 3: commission ledger (app layer)
// ============================================================

interface CommissionListRow {
  id: string;
  marketer_id: string;
  organization_id: string | null;
  attribution_id: string | null;
  amount_naira: number;
  commission_type: string;
  status: string;
  payout_request_id: string | null;
  payment_reference: string | null;
  notes: string | null;
  approved_at: string | null;
  paid_at: string | null;
  clawed_back_at: string | null;
  created_at: string;
  updated_at: string;
  marketer_profiles?: { full_name: string | null; marketer_id: string | null; email: string | null } | null;
}

/** Marketer: list own commission ledger. */
export const listMyCommissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data, error } = await db
      .from("marketer_commissions")
      .select("*, marketer_profiles(full_name, marketer_id, email)")
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load commissions.");
    return ((data ?? []) as CommissionListRow[]).map((c) => ({
      id: c.id,
      marketer_id: c.marketer_id,
      organization_id: c.organization_id,
      amount_naira: c.amount_naira,
      commission_type: c.commission_type,
      status: c.status,
      payout_request_id: c.payout_request_id,
      payment_reference: c.payment_reference,
      notes: c.notes,
      approved_at: c.approved_at,
      paid_at: c.paid_at,
      clawed_back_at: c.clawed_back_at,
      created_at: c.created_at,
      marketer_name: (c.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (c.marketer_profiles?.marketer_id as string) ?? "",
    }));
  });

/** Admin: list all commissions (with filters). */
export const listAllCommissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        status: z.enum(["all", "pending", "approved", "paid", "clawed_back", "cancelled"]).optional().default("all"),
        marketerId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    let query = db
      .from("marketer_commissions")
      .select("*, marketer_profiles(full_name, marketer_id, email)")
      .order("created_at", { ascending: false });
    if (data.status !== "all") query = query.eq("status", data.status);
    if (data.marketerId) query = query.eq("marketer_id", data.marketerId);

    const { data: rows, error } = await query;
    if (error) throw new Error("Failed to load commissions.");
    return ((rows ?? []) as CommissionListRow[]).map((c) => ({
      id: c.id,
      marketer_id: c.marketer_id,
      marketer_name: (c.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (c.marketer_profiles?.marketer_id as string) ?? "",
      marketer_email: (c.marketer_profiles?.email as string) ?? "",
      organization_id: c.organization_id,
      amount_naira: c.amount_naira,
      commission_type: c.commission_type,
      status: c.status,
      payout_request_id: c.payout_request_id,
      payment_reference: c.payment_reference,
      notes: c.notes,
      approved_at: c.approved_at,
      paid_at: c.paid_at,
      clawed_back_at: c.clawed_back_at,
      created_at: c.created_at,
    }));
  });

/** Admin: approve a commission. */
export const approveCommission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ commissionId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { error } = await db
      .from("marketer_commissions")
      .update({ status: "approved", approved_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", data.commissionId);
    if (error) throw new Error("Failed to approve commission.");
    return { ok: true };
  });

/** Admin: mark a commission as paid. */
export const markCommissionPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ commissionId: z.string().uuid(), payoutRequestId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const updates: Record<string, unknown> = {
      status: "paid",
      paid_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (data.payoutRequestId) updates["payout_request_id"] = data.payoutRequestId;

    const { error } = await db
      .from("marketer_commissions")
      .update(updates)
      .eq("id", data.commissionId);
    if (error) throw new Error("Failed to mark commission as paid.");
    return { ok: true };
  });

/** Admin: claw back a commission (reverses pending commission). */
export const clawbackCommission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ commissionId: z.string().uuid(), reason: z.string().trim().max(500).optional() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data: comm } = await db
      .from("marketer_commissions")
      .select("marketer_id, amount_naira, status")
      .eq("id", data.commissionId)
      .single();
    if (!comm) throw new Error("Commission not found.");

    // Reverse pending commission if still pending/approved.
    if (comm.status === "pending" || comm.status === "approved") {
      const { data: marketer } = await db
        .from("marketer_profiles")
        .select("pending_commission_naira")
        .eq("id", comm.marketer_id)
        .single();
      const currentPending = (marketer?.pending_commission_naira as number) ?? 0;
      await db
        .from("marketer_profiles")
        .update({ pending_commission_naira: Math.max(0, currentPending - (comm.amount_naira as number)) })
        .eq("id", comm.marketer_id);
    }

    const { error } = await db
      .from("marketer_commissions")
      .update({
        status: "clawed_back",
        clawed_back_at: new Date().toISOString(),
        notes: data.reason ? `Clawed back: ${data.reason}` : "Clawed back",
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.commissionId);
    if (error) throw new Error("Failed to claw back commission.");
    return { ok: true };
  });


// ============================================================
// Phase 3: Wallet transactions
// ============================================================

interface WalletTxRow {
  id: string;
  marketer_id: string;
  transaction_type: string;
  amount_naira: number;
  balance_after_naira: number | null;
  reference_type: string | null;
  reference_id: string | null;
  description: string | null;
  created_by: string | null;
  created_at: string;
  marketer_profiles?: { full_name: string; marketer_id: string; email: string } | null;
}

export const listMyWalletTransactions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = marketerDb();
    const { data: profile } = await db
      .from("marketer_profiles")
      .select("id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");

    const { data, error } = await db
      .from("marketer_wallet_transactions")
      .select("*")
      .eq("marketer_id", profile.id)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Failed to load wallet transactions.");
    return ((data ?? []) as WalletTxRow[]).map((t) => ({
      id: t.id,
      marketer_id: t.marketer_id,
      transaction_type: t.transaction_type,
      amount_naira: t.amount_naira,
      balance_after_naira: t.balance_after_naira,
      reference_type: t.reference_type,
      reference_id: t.reference_id,
      description: t.description,
      created_at: t.created_at,
    }));
  });

export const listAllWalletTransactions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ marketerId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    let query = db
      .from("marketer_wallet_transactions")
      .select("*, marketer_profiles(full_name, marketer_id, email)")
      .order("created_at", { ascending: false });
    if (data.marketerId) query = query.eq("marketer_id", data.marketerId);

    const { data: rows, error } = await query;
    if (error) throw new Error("Failed to load wallet transactions.");
    return ((rows ?? []) as WalletTxRow[]).map((t) => ({
      id: t.id,
      marketer_id: t.marketer_id,
      marketer_name: (t.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (t.marketer_profiles?.marketer_id as string) ?? "",
      transaction_type: t.transaction_type,
      amount_naira: t.amount_naira,
      balance_after_naira: t.balance_after_naira,
      reference_type: t.reference_type,
      reference_id: t.reference_id,
      description: t.description,
      created_at: t.created_at,
    }));
  });

export const createWalletTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        marketerId: z.string().uuid(),
        transactionType: z.enum(["credit", "debit", "adjustment", "clawback"]),
        amountNaira: z.number().int().positive(),
        description: z.string().trim().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data: marketer } = await db
      .from("marketer_profiles")
      .select("pending_commission_naira, total_paid_naira")
      .eq("id", data.marketerId)
      .single();
    if (!marketer) throw new Error("Marketer not found.");

    const { error } = await db.from("marketer_wallet_transactions").insert({
      marketer_id: data.marketerId,
      transaction_type: data.transactionType,
      amount_naira: data.amountNaira,
      description: data.description ?? null,
      created_by: context.userId,
    });
    if (error) throw new Error("Failed to create wallet transaction.");
    return { ok: true };
  });

// ============================================================
// Phase 3: Secondary referral codes
// ============================================================

interface ReferralCodeRow {
  id: string;
  marketer_id: string;
  code: string;
  is_primary: boolean;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  marketer_profiles?: { full_name: string; marketer_id: string } | null;
}

export const listReferralCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ marketerId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const isAdmin = isAdminRole(roles);

    // Marketers can list their own codes; admins can list any.
    let marketerId = data.marketerId;
    if (!isAdmin) {
      const { data: profile } = await db
        .from("marketer_profiles")
        .select("id")
        .eq("user_id", context.userId)
        .maybeSingle();
      if (!profile) throw new Error("Marketer profile not found.");
      marketerId = profile.id;
    }

    let query = db
      .from("marketer_referral_codes")
      .select("*, marketer_profiles(full_name, marketer_id)")
      .order("created_at", { ascending: false });
    if (marketerId) query = query.eq("marketer_id", marketerId);

    const { data: rows, error } = await query;
    if (error) throw new Error("Failed to load referral codes.");
    return ((rows ?? []) as ReferralCodeRow[]).map((r) => ({
      id: r.id,
      marketer_id: r.marketer_id,
      marketer_name: (r.marketer_profiles?.full_name as string) ?? "Unknown",
      marketer_code: (r.marketer_profiles?.marketer_id as string) ?? "",
      code: r.code,
      is_primary: r.is_primary,
      expires_at: r.expires_at,
      revoked_at: r.revoked_at,
      created_at: r.created_at,
    }));
  });

export const createReferralCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        marketerId: z.string().uuid(),
        code: z.string().trim().min(3).max(40),
        expiresAt: z.string().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { error } = await db.from("marketer_referral_codes").insert({
      marketer_id: data.marketerId,
      code: data.code,
      is_primary: false,
      expires_at: data.expiresAt ?? null,
    });
    if (error) throw new Error("Failed to create referral code (may already exist).");
    return { ok: true };
  });

export const revokeReferralCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ codeId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { error } = await db
      .from("marketer_referral_codes")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.codeId);
    if (error) throw new Error("Failed to revoke referral code.");
    return { ok: true };
  });

// ============================================================
// Phase 3: Performance tier recompute
// ============================================================

export const recomputePerformanceTier = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ marketerId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const { data: roles } = await db
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!isAdminRole(roles)) throw new Error("Unauthorized: admin access required.");

    const { data: m } = await db
      .from("marketer_profiles")
      .select("schools_acquired, total_paid_naira")
      .eq("id", data.marketerId)
      .single();
    if (!m) throw new Error("Marketer not found.");
    const schools = (m.schools_acquired as number) ?? 0;
    const tier =
      schools >= 30 ? "platinum" : schools >= 15 ? "gold" : schools >= 5 ? "silver" : "standard";
    const { error } = await db
      .from("marketer_profiles")
      .update({ performance_tier: tier, updated_at: new Date().toISOString() })
      .eq("id", data.marketerId);
    if (error) throw new Error("Failed to update performance tier.");
    return { ok: true, tier };
  });

export const listMarketerLeaderboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const db = marketerDb();
    const { data, error } = await db
      .from("marketer_profiles")
      .select("full_name, marketer_id, schools_acquired, performance_tier")
      .eq("status", "approved")
      .order("schools_acquired", { ascending: false })
      .limit(10);
    if (error) throw new Error("Failed to load leaderboard.");
    return ((data ?? []) as Array<{
      full_name: string;
      marketer_id: string;
      schools_acquired: number;
      performance_tier: string;
    }>).map((m, i) => ({
      rank: i + 1,
      full_name: m.full_name,
      marketer_id: m.marketer_id,
      schools_acquired: m.schools_acquired ?? 0,
      performance_tier: m.performance_tier ?? "standard",
    }));
  });
