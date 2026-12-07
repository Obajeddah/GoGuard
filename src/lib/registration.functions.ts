import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/integrations/supabase/types";
import { MAX_EXTRA_GUARDIANS } from "./org-terms";
import { isAllowedClass } from "./classes";
import { createParentPwaToken } from "./parent-pwa.functions";

const photoDataUrl = z
  .string()
  .max(2_000_000, "Photo is too large")
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Invalid photo");

const tokenSchema = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{16,64}$/i, "Invalid link");

/** Children in one registration must share the same guardians and the same
 * bus. A different guardian or a different bus means a separate registration. */
export const MAX_CHILDREN_PER_REGISTRATION = 5;

export const getRegistrationOrg = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ token: tokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
    const sb = createClient<Database>(process.env["SUPABASE_URL"]!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const h = new Headers(init?.headers);
          if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
            h.delete("Authorization");
          h.set("apikey", key);
          return fetch(input, { ...init, headers: h });
        },
      },
    });
    const { data: rows, error } = await sb.rpc("get_registration_branch", { _token: data.token });
    if (error) {
      console.error(
        "[registration] public link lookup failed",
        JSON.stringify({ message: error.message, code: error.code, details: error.details }),
      );
      throw new Error("We couldn't open this registration link right now. Please refresh and try again.");
    }
    const row = rows?.[0];
    return row
      ? {
          id: row.org_id,
          name: row.org_name,
          type: row.org_type,
          // Never send the school's contact details to a public page. The form
          // only needs to know whether an emergency line exists.
          hasEmergencyPhone: row.has_emergency_phone === true,
          // Branch name only matters when the school has more than one campus.
          branchName: row.branch_count > 1 ? row.branch_name : null,
          classes: row.classes ?? [],
          transport: row.transport === true,
        }
      : null;
  });

const guardianSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  relationship: z.string().trim().min(1, "Relationship is required").max(60),
  email: z.string().trim().email("Enter a valid email").max(255),
  photo: photoDataUrl,
  receive_general_notifications: z.boolean(),
});

const childSchema = z.object({
  full_name: z.string().trim().min(1).max(120),
  identifier_code: z.string().trim().max(60).optional().default(""),
  photo: photoDataUrl,
});

const registrationSchema = z.object({
  token: tokenSchema,
  website: z.string().max(0).optional(), // honeypot
  siteUrl: z.string().url(), // Client's origin for email links
  // Two or three children can go in one form when the same guardians collect
  // them and they ride the same bus.
  members: z.array(childSchema).min(1).max(MAX_CHILDREN_PER_REGISTRATION),
  uses_bus: z.boolean().optional().default(false),
  parent: z.object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(255),
    phone: z.string().trim().max(30).optional().default(""),
    // The parent is the main account and usually the person who collects the
    // child too, so their own face gives them a guardian pass of their own.
    photo: photoDataUrl.optional(),
  }),
  // The parent is guardian 1 and gets their own pass. These are the extra
  // trusted people, so the whole family never goes over MAX_GUARDIANS.
  guardians: z.array(guardianSchema).max(MAX_EXTRA_GUARDIANS).default([]),
});

export type RegistrationInput = z.input<typeof registrationSchema>;

/**
 * Public submission from the shared registration link. Anonymous parents can't
 * write to the database or storage directly, so after validating the link
 * token this uses the privileged client to store the wards, guardians and
 * photos. Every child in one submission shares a family link, which is what the
 * parent app uses to show them all under one sign-in.
 */
export const submitRegistration = createServerFn({ method: "POST" })
  .validator((input: unknown) => registrationSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const {
      encryptContact,
      emailIndex,
      CONTACT_MEMBER_EMAIL,
      CONTACT_MEMBER_PHONE,
      CONTACT_GUARDIAN_EMAIL,
      decryptGuardianRow,
    } = await import("@/lib/contact-crypto.server");

    const { data: rows, error: linkError } = await supabaseAdmin.rpc("get_registration_branch", {
      _token: data.token,
    });
    if (linkError) {
      // A backend failure is not a cancelled link. Log the real reason and ask
      // the parent to retry, so a temporary problem never tells them the link
      // is dead.
      console.error(
        "[registration] link lookup failed",
        JSON.stringify({
          message: linkError.message,
          code: linkError.code,
          details: linkError.details,
        }),
      );
      throw new Error(
        "We couldn't check this registration link right now. Please refresh the page and try again.",
      );
    }
    const link = rows?.[0];
    const org = link
      ? {
          id: link.org_id,
          name: link.org_name,
          type: link.org_type,
          classes: link.classes,
          transport: link.transport === true,
          branchId: link.branch_id,
        }
      : null;
    if (!org)
      throw new Error(
        "This registration link is no longer active. Please ask the school for the current link.",
      );
    const classes = org.classes ?? [];
    for (const child of data.members) {
      if (classes.length && !child.identifier_code)
        throw new Error("Please choose each child's class.");
      if (!isAllowedClass(classes, child.identifier_code))
        throw new Error("Please choose each child's class from the list.");
    }
    const chosenClass = (code: string) =>
      classes.find((c) => c.toLowerCase() === code.toLowerCase()) ?? code;

    const parentEmail = data.parent.email.toLowerCase();
    const parentHash = emailIndex(parentEmail);
    const emailEnc = encryptContact(parentEmail, CONTACT_MEMBER_EMAIL);
    const phoneEnc = encryptContact(data.parent.phone, CONTACT_MEMBER_PHONE);
    // When the parent is already typed in as one of the guardians below, that
    // entry is theirs and no extra pass is made for them.
    const parentIsGuardian = data.guardians.some(
      (g) => g.email.trim().toLowerCase() === parentEmail,
    );

    // Every child belongs to the branch whose link the parent used. There is
    // deliberately no fallback to the main branch: a missing branch would file
    // the child somewhere the branch staff cannot see them.
    const branchId: string | null = org.branchId;
    if (!branchId)
      throw new Error(
        "This school has not finished setting up yet. Please ask the school office for help.",
      );

    // Pupil capacity is checked only after the grace period, and only for new
    // enrolments. Existing children and safety alerts are never affected.
    const { checkEnrolmentCapacity } = await import("@/lib/pricing.server");
    const capacity = await checkEnrolmentCapacity(org.id, data.members.length);
    if (!capacity.allowed) throw new Error(capacity.message);

    // One address belongs to one person. The same guardian looking after
    // siblings passes, but an address already used by a different guardian is
    // refused so no family receives another family's updates.
    const guardianClashes = await (
      await import("./email-rules.server")
    ).findEmailClashes([
      { email: data.parent.email, name: data.parent.name },
      ...data.guardians.map((g) => ({ email: g.email, name: g.name })),
    ]);
    if (guardianClashes.length)
      throw new Error(
        `${guardianClashes[0]} is already registered with GoGuard by someone else. Please use a different email address, or ask the school office for help.`,
      );

    // A family registering another child keeps the link they already use, so
    // the parent app never splits siblings across two invitations.
    // Matched on the blind index, so the address itself is never compared in
    // the database. Rows from before the backfill have no index yet, so the
    // legacy column is tried second until step 2 empties it.
    let existingFamily: { parent_link_token: string | null } | null = null;
    if (parentHash) {
      const { data } = await supabaseAdmin
        .from("members")
        .select("parent_link_token")
        .eq("org_id", org.id)
        .eq("parent_email_hash", parentHash)
        .not("parent_link_token", "is", null)
        .limit(1)
        .maybeSingle();
      existingFamily = data;
    }
    if (!existingFamily) {
      const { data } = await supabaseAdmin
        .from("members")
        .select("parent_link_token")
        .eq("org_id", org.id)
        .ilike("primary_email", parentEmail)
        .not("parent_link_token", "is", null)
        .limit(1)
        .maybeSingle();
      existingFamily = data;
    }
    const parentLinkToken = existingFamily?.parent_link_token ?? crypto.randomUUID();

    const createdIds: string[] = [];

    try {
      const { uploadPhoto } = await import("./photo-storage.server");
      const upload = (path: string, dataUrl: string) => uploadPhoto(supabaseAdmin, path, dataUrl);

      const members: {
        id: string;
        full_name: string;
        uses_bus: boolean;
        bus_track_token: string | null;
      }[] = [];

      for (const child of data.members) {
        // The child's own row is saved first with only the fields the table has
        // always had. The family link and encrypted contacts are added after,
        // so one unavailable column can never stop a family registering.
        const childRow = {
          org_id: org.id,
          branch_id: branchId,
          full_name: child.full_name,
          identifier_code: chosenClass(child.identifier_code) || null,
          parent_or_owner_name: data.parent.name,
          uses_bus: org.transport && data.uses_bus,
        };
        const { data: member, error: memberErr } = await supabaseAdmin
          .from("members")
          .insert(childRow)
          .select("id, full_name, uses_bus, bus_track_token")
          .single();
        if (member && !memberErr) {
          const { error: contactErr } = await supabaseAdmin
            .from("members")
            .update({
              // Plaintext columns are written empty on purpose: the encrypted
              // value and its blind index are the only copies.
              primary_email: null,
              primary_email_enc: emailEnc,
              parent_email_hash: parentHash,
              primary_phone: null,
              primary_phone_enc: phoneEnc,
              parent_link_token: parentLinkToken,
            })
            .eq("id", member.id);
          if (contactErr)
            console.error(
              "[registration] contacts not saved",
              JSON.stringify({
                message: contactErr.message,
                code: contactErr.code,
                orgId: org.id,
                memberId: member.id,
              }),
            );
        }
        if (memberErr || !member) {
          // The parent only ever sees the plain message, so the database's own
          // reason goes to the server log where it can be diagnosed.
          console.error(
            "[registration] member insert failed",
            JSON.stringify({
              message: memberErr?.message,
              code: memberErr?.code,
              details: memberErr?.details,
              hint: memberErr?.hint,
              hasRow: Boolean(member),
              orgId: org.id,
              branchId: org.branchId,
              className: child.identifier_code || null,
            }),
          );
          throw new Error("We couldn't save your registration. Please try again.");
        }
        createdIds.push(member.id);
        members.push(member);

        const path = await upload(`${org.id}/${member.id}/member.jpg`, child.photo);
        await supabaseAdmin.from("members").update({ photo_path: path }).eq("id", member.id);
      }

      // The guardians are the same people for every child in this form, so each
      // face is uploaded once and reused on each child's guardian record.
      const guardianPhotos: string[] = [];
      for (const [i, g] of data.guardians.entries()) {
        guardianPhotos.push(await upload(`${org.id}/${createdIds[0]}/guardian-${i}.jpg`, g.photo));
      }
      // The parent's own face, used on their guardian pass when they are not
      // already listed as one of the guardians above.
      const parentFacePath =
        !parentIsGuardian && data.parent.photo
          ? await upload(`${org.id}/${createdIds[0]}/parent.jpg`, data.parent.photo)
          : null;

      const passesByMember: {
        id: string;
        name: string;
        relationship: string;
        email: string;
        hash: string;
      }[][] = [];

      for (const member of members) {
        const passes: {
          id: string;
          name: string;
          relationship: string;
          email: string;
          hash: string;
        }[] = [];
        // The parent goes first, since they are the one who will collect the
        // child most days.
        if (parentFacePath) {
          const { data: row, error } = await supabaseAdmin
            .from("guardians")
            .insert({
              member_id: member.id,
              org_id: org.id,
              name: data.parent.name,
              relationship: "Parent",
              email: null,
              email_enc: encryptContact(parentEmail, CONTACT_GUARDIAN_EMAIL),
              email_hash: emailIndex(parentEmail),
              receive_general_notifications: true,
            })
            .select("id, name, relationship, email, email_enc, unique_qr_hash")
            .single();
          if (error || !row) {
            console.error(
              "[registration] parent pass failed",
              JSON.stringify({ message: error?.message, code: error?.code }),
            );
            throw new Error("We couldn't save one of the guardians. Please try again.");
          }
          await supabaseAdmin
            .from("guardians")
            .update({ photo_path: parentFacePath })
            .eq("id", row.id);
          const { data: freshParent } = await supabaseAdmin
            .from("guardians")
            .select("unique_qr_hash")
            .eq("id", row.id)
            .single();
          passes.push({
            id: row.id,
            name: row.name,
            relationship: row.relationship,
            email: parentEmail,
            hash: freshParent?.unique_qr_hash ?? row.unique_qr_hash,
          });
        }

        for (const [i, g] of data.guardians.entries()) {
          const { data: row, error } = await supabaseAdmin
            .from("guardians")
            .insert({
              member_id: member.id,
              org_id: org.id,
              name: g.name,
              relationship: g.relationship,
              email: null,
              email_enc: encryptContact(g.email.toLowerCase(), CONTACT_GUARDIAN_EMAIL),
              email_hash: emailIndex(g.email),
              // If the parent listed themselves as an extra, that row is their
              // own pass, so it must keep the "every update" setting the main
              // account always has.
              receive_general_notifications:
                g.email.trim().toLowerCase() === parentEmail
                  ? true
                  : g.receive_general_notifications,
            })
            .select("id, name, relationship, email, email_enc, unique_qr_hash")
            .single();
          if (error || !row) {
            console.error(
              "[registration] guardian insert failed",
              JSON.stringify({
                message: error?.message,
                code: error?.code,
                details: error?.details,
                hint: error?.hint,
                hasRow: Boolean(row),
                memberId: member.id,
              }),
            );
            throw new Error("We couldn't save one of the guardians. Please try again.");
          }
          await supabaseAdmin
            .from("guardians")
            .update({ photo_path: guardianPhotos[i] ?? null })
            .eq("id", row.id);
          // Saving the photo re-issues the guardian's pass code, so read the
          // code back after the upload: the one from the insert is stale and
          // would show a barcode the gate scanner rejects.
          const { data: fresh } = await supabaseAdmin
            .from("guardians")
            .select("unique_qr_hash")
            .eq("id", row.id)
            .single();
          passes.push({
            id: row.id,
            name: row.name,
            relationship: row.relationship,
            email: decryptGuardianRow(row).email ?? g.email,
            hash: fresh?.unique_qr_hash ?? row.unique_qr_hash,
          });
        }
        passesByMember.push(passes);
      }

      // One parent app link for the whole family.
      const pwaUrl = (
        await createParentPwaToken({
          data: {
            memberId: members[0]!.id,
            orgId: org.id,
            parentLinkToken,
            siteUrl: data.siteUrl,
          },
        })
      ).pwaUrl;

      // Every guardian gets their own barcode by email, for every child. A mail
      // failure never undoes a registration.
      let passesEmailed = 0;
      for (const member of members) {
        const mailed = await (
          await import("./pass-email.server")
        ).sendPassEmailsForMember({
          memberId: member.id,
          siteUrl: data.siteUrl,
          parentAppUrl: pwaUrl,
        });
        passesEmailed += mailed.sent;
        if (mailed.failed || mailed.error)
          console.error("[registration] pass emails:", mailed.failed, mailed.error);
      }

      return {
        orgName: org.name,
        orgType: org.type,
        members: members.map((member, idx) => ({
          id: member.id,
          name: member.full_name,
          passes: passesByMember[idx] ?? [],
        })),
        pwaToken: pwaUrl,
        passesEmailed,
        busTrackToken: members[0]?.uses_bus ? (members[0]?.bus_track_token ?? null) : null,
      };
    } catch (e) {
      console.error(
        "[registration] submit failed",
        e instanceof Error ? e.message : JSON.stringify(e),
        JSON.stringify({ orgId: org.id, createdIds: createdIds.length }),
      );
      if (createdIds.length) {
        await supabaseAdmin.from("guardians").delete().in("member_id", createdIds);
        await supabaseAdmin.from("members").delete().in("id", createdIds);
      }
      throw e instanceof Error ? e : new Error("Registration didn't go through. Please try again.");
    }
  });

/** Public digital pass lookup. Possession of the 64-char pass code is the credential. */
export const getPass = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/i) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readContact, CONTACT_ORG_PHONE } = await import("@/lib/contact-crypto.server");
    const { data: g, error: passError } = await supabaseAdmin
      .from("guardians")
      .select(
        "name, relationship, photo_path, unique_qr_hash, member:members(full_name, identifier_code, branch:branches(name)), org:organizations(name, type, emergency_phone, emergency_phone_enc)",
      )
      .eq("unique_qr_hash", data.hash)
      .maybeSingle();
    if (passError) {
      // A failed lookup must not look like a deleted pass.
      console.error(
        "[pass] lookup failed",
        JSON.stringify({
          message: passError.message,
          code: passError.code,
          details: passError.details,
        }),
      );
      throw new Error("We couldn't load this pass right now. Please refresh and try again.");
    }
    if (!g) return null;
    let photoUrl: string | null = null;
    if (g.photo_path) {
      const { data: signed } = await supabaseAdmin.storage
        .from("photos")
        .createSignedUrl(g.photo_path, 60 * 60);
      photoUrl = signed?.signedUrl ?? null;
    }
    return {
      name: g.name,
      relationship: g.relationship,
      hash: g.unique_qr_hash,
      photoUrl,
      memberName: g.member?.full_name ?? "",
      identifier: g.member?.identifier_code ?? "",
      branch: g.member?.branch?.name ?? null,
      orgName: g.org?.name ?? "",
      orgType: g.org?.type ?? "school",
      emergencyPhone: readContact(
        g.org?.emergency_phone_enc,
        g.org?.emergency_phone,
        CONTACT_ORG_PHONE,
      ),
    };
  });
