import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { encryptText, decryptText } from "@/lib/crypto.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** Untyped client for the newer marketer tables, which are not in the generated Supabase types yet. */
export type MarketerDb = typeof supabaseAdmin;
export function marketerDb() {
  return supabaseAdmin as unknown as any;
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
    return (marketers ?? []).map((m: any) => ({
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
      .select("id, bank_name, bank_account_number, bank_account_name, pending_commission_naira, status")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!profile) throw new Error("Marketer profile not found.");
    if (profile.status !== "approved") throw new Error("Only approved marketers can request payouts.");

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

    const { error } = await db.from("payout_requests").insert({
      marketer_id: profile.id,
      amount_naira: data.amountNaira,
      bank_name: bankName,
      bank_account_number: bankAccountNumber,
      bank_account_name: bankAccountName,
      notes: data.notes || null,
    });
    if (error) throw new Error("Failed to create payout request.");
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
    return (data ?? []).map((p: any) => ({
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
    return (payouts ?? []).map((p: any) => ({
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
 * Admin: approve a payout request.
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

    // Get the payout to find marketer and amount.
    const { data: payout } = await db
      .from("payout_requests")
      .select("marketer_id, amount_naira, status")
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
    return { ok: true };
  });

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