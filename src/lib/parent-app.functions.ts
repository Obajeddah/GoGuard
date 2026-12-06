import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { schoolDate } from "./attendance";
import { familyMemberIds } from "./parent-pwa.functions";
import {
  ABSENCE_KIND,
  ARRIVING_KIND,
  cardPriceFromCalendar,
  GUARDIAN_CODE_TTL_MINUTES,
  GUARDIAN_INVITE_KIND,
  newGuardianCode,
  PARENT_DEVICE_KIND,
  PARENT_INTERNAL_KINDS,
  PARENT_MESSAGE_KIND,
  parseGuardianInviteMessage,
  parseParentDeviceMessage,
  PASS_CARD_KIND,
  PICKUP_PASS_KIND,
  PICKUP_RELATIONSHIP,
  PICKUP_TTL_MINUTES,
  parsePassCardMessage,
  parsePickupPassMessage,
  pickupPassExpiry,
  pickupPassProblem,
  pickupPassState,
  SCHOOL_NOTE_KIND,
  type GuardianInviteMeta,
  type ParentDeviceMeta,
  type PassCardMeta,
  type PickupPassMeta,
  type PickupPassState,
} from "./pickup-pass";
import { normalizeAlertPrefs, type AlertPrefs } from "./alert-prefs";

const pwaTokenSchema = z.string().regex(/^[a-f0-9]{64}$/i, "Invalid token");
const photoDataUrl = z
  .string()
  .max(2_000_000, "Photo is too large")
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Invalid photo");
const uuid = z.string().uuid();

function lagosTodayStart(): string {
  return `${schoolDate(new Date())}T00:00:00+01:00`;
}

/**
 * A child who has already been scanned in today is in the school's care. The
 * parent screen locks its two quick actions then, so a late "I'm close" or an
 * absence can never contradict the gate record.
 */
async function childIsAtSchool(orgId: string, memberId: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from("gate_logs")
    .select("action_type")
    .eq("org_id", orgId)
    .eq("member_id", memberId)
    .gte("timestamp", lagosTodayStart())
    .order("timestamp", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.action_type === "check_in";
}

/** The signed-in parent's token row, or a refusal that says what to do. */
async function requireParent(pwaToken: string) {
  const { data: token } = await supabaseAdmin
    .from("parent_pwa_tokens")
    .select("id, member_id, org_id, parent_link_token, otp_verified_at, webauthn_credential_id")
    .eq("pwa_token", pwaToken)
    .maybeSingle();
  if (!token?.otp_verified_at) throw new Error("Open your parent app link and enter your code first.");
  return token;
}

/** Every child on this guardian's link, never a child from another family. */
async function familyIds(token: {
  member_id: string;
  org_id: string;
  parent_link_token: string | null;
}): Promise<string[]> {
  return familyMemberIds(token.member_id, token.org_id, token.parent_link_token);
}

function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return "Unknown phone";
  const phone = /iPhone/i.test(userAgent)
    ? "iPhone"
    : /iPad/i.test(userAgent)
      ? "iPad"
      : /Android/i.test(userAgent)
        ? "Android phone"
        : /Windows/i.test(userAgent)
          ? "Windows computer"
          : /Macintosh|Mac OS X/i.test(userAgent)
            ? "Mac"
            : /Linux/i.test(userAgent)
              ? "Linux computer"
              : "Device";
  const browser = /Edg\//i.test(userAgent)
    ? "Edge"
    : /CriOS|Chrome/i.test(userAgent)
      ? "Chrome"
      : /FxiOS|Firefox/i.test(userAgent)
        ? "Firefox"
        : /Safari/i.test(userAgent)
          ? "Safari"
          : "";
  return browser ? `${phone} · ${browser}` : phone;
}

async function signedUrls(paths: (string | null)[]): Promise<Record<string, string>> {
  const clean = [...new Set(paths.filter((p): p is string => !!p))];
  if (!clean.length) return {};
  const { data } = await supabaseAdmin.storage.from("photos").createSignedUrls(clean, 60 * 60);
  const out: Record<string, string> = {};
  for (const row of data ?? []) if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  return out;
}

export interface HubPickupPass {
  id: string;
  guardianId: string;
  hash: string;
  name: string;
  relationship: string | null;
  phone: string | null;
  photoUrl: string | null;
  selfieUrl: string | null;
  selfieToken: string | null;
  expiresAt: string;
  ttlMinutes: number;
  state: PickupPassState;
  createdAt: string;
}

export interface HubChild {
  id: string;
  name: string;
  class: string | null;
  branch: string | null;
  usesBus: boolean;
  photoUrl: string | null;
  guardians: {
    id: string;
    name: string;
    relationship: string;
    photoUrl: string | null;
    hash: string;
    oneTime: boolean;
  }[];
  passes: HubPickupPass[];
  absence: { id: string; reason: string; markedAt: string } | null;
  /** Scanned in today and not picked up yet. */
  atSchool: boolean;
  /** A physical card the school is printing, one per guardian who asked. */
  cardRequests: {
    id: string;
    guardianId: string;
    status: PassCardMeta["status"];
    price: number;
    requestedAt: string;
  }[];
}

export interface HubInboxItem {
  id: string;
  memberId: string | null;
  childName: string;
  kind: string;
  message: string;
  createdAt: string;
  /** A note the school office wrote, so it stands out from trip updates. */
  fromSchool: boolean;
}

export interface HubInvite {
  id: string;
  /** The shareable part of the link, so the parent can resend it later. */
  token: string;
  state: "open" | "claimed";
  /** Only while it is still valid; null once it has expired. */
  code: string | null;
  codeExpiresAt: string | null;
  claimedDeviceLabel: string | null;
  createdAt: string;
}

export interface HubDevice {
  id: string;
  deviceId: string;
  label: string;
  owner: boolean;
  joinedAt: string;
  by: "first" | "invite";
}

/**
 * Everything the parent app's Settings and Inbox need, in one round trip:
 * guardians and passes (read only), today's absence, the child's inbox, the
 * one-time passes still running, and the phones signed in for alerts.
 */
export const getParentHub = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ pwaToken: pwaTokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const { data: alertRow } = token.parent_link_token
      ? await supabaseAdmin
          .from("parent_alert_prefs")
          .select("bus_approaching, ride_updates, gate_scans")
          .eq("parent_link_token", token.parent_link_token)
          .maybeSingle()
      : { data: null };
    const alerts = normalizeAlertPrefs(alertRow);
    const todayIso = lagosTodayStart();
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 3_600_000).toISOString();

    const [{ data: members }, { data: guardianRows }, { data: passRows }, { data: absentRows }, {
      data: noteRows,
    }, { data: gateRows }, { data: deviceRows }, { data: cardRows }, { data: inviteRows }] =
      await Promise.all([
      supabaseAdmin
        .from("members")
        .select("id, full_name, identifier_code, uses_bus, photo_path, branch:branches(name)")
        .in("id", ids)
        .order("full_name"),
      supabaseAdmin
        .from("guardians")
        .select("id, member_id, name, relationship, photo_path, unique_qr_hash, created_at")
        .in("member_id", ids)
        .order("created_at"),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, guardian_id, message, created_at")
        .eq("org_id", token.org_id)
        .eq("kind", PICKUP_PASS_KIND)
        .in("member_id", ids)
        .order("created_at", { ascending: false })
        .limit(40),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, message, created_at")
        .eq("org_id", token.org_id)
        .eq("kind", ABSENCE_KIND)
        .in("member_id", ids)
        .gte("created_at", todayIso)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, kind, message, created_at")
        .eq("org_id", token.org_id)
        .in("member_id", ids)
        .gte("created_at", twoWeeksAgo)
        .order("created_at", { ascending: false })
        .limit(60),
      supabaseAdmin
        .from("gate_logs")
        .select("member_id, action_type, timestamp")
        .in("member_id", ids)
        .gte("timestamp", todayIso)
        .order("timestamp", { ascending: false }),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, message, created_at")
        .eq("org_id", token.org_id)
        .eq("kind", PARENT_DEVICE_KIND)
        .in("member_id", ids)
        .order("created_at", { ascending: true }),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, guardian_id, message, created_at")
        .eq("org_id", token.org_id)
        .eq("kind", PASS_CARD_KIND)
        .in("member_id", ids)
        .order("created_at", { ascending: false })
        .limit(40),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, message, created_at")
        .eq("org_id", token.org_id)
        .eq("kind", GUARDIAN_INVITE_KIND)
        .in("member_id", ids)
        .order("created_at", { ascending: false })
        .limit(10),
      ]);

    const now = new Date();
    const passMeta = new Map<string, PickupPassMeta>();
    for (const row of passRows ?? []) {
      const meta = parsePickupPassMessage(row.message);
      if (meta) passMeta.set(row.id, meta);
    }
    const photos = await signedUrls([
      ...(members ?? []).map((m) => m.photo_path),
      ...(guardianRows ?? []).map((g) => g.photo_path),
      ...[...passMeta.values()].map((m) => m.selfiePath),
    ]);
    const url = (path: string | null | undefined) => (path ? (photos[path] ?? null) : null);

    const guardianById = new Map((guardianRows ?? []).map((g) => [g.id, g]));
    const absentByMember = new Map<string, { id: string; reason: string; markedAt: string }>();
    for (const row of absentRows ?? []) {
      if (!row.member_id || absentByMember.has(row.member_id)) continue;
      absentByMember.set(row.member_id, {
        id: row.id,
        reason: row.message || "Absent today",
        markedAt: row.created_at,
      });
    }

    const latestGate = new Map<string, string>();
    for (const row of gateRows ?? []) {
      if (!row.member_id || latestGate.has(row.member_id)) continue;
      latestGate.set(row.member_id, row.action_type);
    }

    // Only the newest physical card request per guardian counts: each card
    // belongs to one registered guardian, so a family can hold one each.
    const cardsByChild = new Map<
      string,
      {
        id: string;
        guardianId: string;
        status: PassCardMeta["status"];
        price: number;
        requestedAt: string;
      }[]
    >();
    const seenCards = new Set<string>();
    for (const row of cardRows ?? []) {
      if (!row.member_id || !row.guardian_id) continue;
      const key = `${row.member_id}:${row.guardian_id}`;
      if (seenCards.has(key)) continue;
      const meta = parsePassCardMessage(row.message);
      if (!meta) continue;
      seenCards.add(key);
      const list = cardsByChild.get(row.member_id) ?? [];
      list.push({
        id: row.id,
        guardianId: row.guardian_id,
        status: meta.status,
        price: meta.price,
        requestedAt: meta.requestedAt || row.created_at,
      });
      cardsByChild.set(row.member_id, list);
    }

    const children: HubChild[] = (members ?? []).map((member) => {
      const passes: HubPickupPass[] = (passRows ?? [])
        .filter((row) => row.member_id === member.id && row.guardian_id)
        .flatMap((row) => {
          const meta = passMeta.get(row.id);
          const guardian = guardianById.get(row.guardian_id!);
          if (!meta || !guardian) return [];
          const state = pickupPassState(meta, now);
          // Spent, cancelled or expired passes are kept in the database for the
          // record but never clutter the parent's screen.
          if (state === "expired" || state === "used" || state === "revoked") return [];
          return [
            {
              id: row.id,
              guardianId: guardian.id,
              hash: guardian.unique_qr_hash,
              name: guardian.name,
              relationship: meta.relationship ?? null,
              phone: meta.phone ?? null,
              photoUrl: url(guardian.photo_path),
              selfieUrl: url(meta.selfiePath),
              selfieToken: meta.selfieToken,
              expiresAt: meta.expiresAt,
              ttlMinutes: meta.ttlMinutes,
              state,
              createdAt: row.created_at,
            },
          ];
        });

      return {
        id: member.id,
        name: member.full_name,
        class: member.identifier_code,
        branch: (member.branch as { name: string } | null)?.name ?? null,
        usesBus: !!member.uses_bus,
        photoUrl: url(member.photo_path),
        guardians: (guardianRows ?? [])
          .filter(
            (g) =>
              g.relationship !== PICKUP_RELATIONSHIP ||
              passes.some((p) => p.guardianId === g.id),
          )
          .filter((g) => g.member_id === member.id)
          .map((g) => ({
            id: g.id,
            name: g.name,
            relationship: g.relationship,
            photoUrl: url(g.photo_path),
            hash: g.unique_qr_hash,
            oneTime: g.relationship === PICKUP_RELATIONSHIP,
          })),
        passes,
        absence: absentByMember.get(member.id) ?? null,
        atSchool: latestGate.get(member.id) === "check_in",
        cardRequests: cardsByChild.get(member.id) ?? [],
      };
    });

    const childName = new Map(children.map((c) => [c.id, c.name]));
    const inbox: HubInboxItem[] = (noteRows ?? [])
      .filter((row) => !(PARENT_INTERNAL_KINDS as readonly string[]).includes(row.kind))
      .map((row) => ({
        id: row.id,
        memberId: row.member_id,
        childName: (row.member_id && childName.get(row.member_id)) || "Your child",
        kind: row.kind,
        message: row.message,
        createdAt: row.created_at,
        fromSchool: row.kind === SCHOOL_NOTE_KIND,
      }));

    const orgRow = (await supabaseAdmin
      .from("organizations")
      .select("name, type, school_calendar")
      .eq("id", token.org_id)
      .maybeSingle()).data as { name: string; school_calendar: unknown } | null;

    // The phone that joined first is the family's own phone, whatever a racing
    // second open may have written. Only that one may remove another device.
    const seenDevices = new Set<string>();
    const devices: HubDevice[] = (deviceRows ?? [])
      .flatMap((row) => {
        const meta = parseParentDeviceMessage(row.message);
        if (!meta || seenDevices.has(meta.deviceId)) return [];
        seenDevices.add(meta.deviceId);
        return [
          {
            id: row.id,
            deviceId: meta.deviceId,
            label: meta.label,
            owner: false,
            joinedAt: meta.joinedAt,
            by: meta.by,
          },
        ];
      })
      .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))
      .map((device, index) => ({ ...device, owner: index === 0 }));

    const invites: HubInvite[] = (inviteRows ?? []).flatMap((row) => {
      const meta = parseGuardianInviteMessage(row.message);
      if (!meta) return [];
      const live = !!meta.codeExpiresAt && Date.parse(meta.codeExpiresAt) > Date.now();
      return [
        {
          id: row.id,
          token: meta.token,
          state: meta.state,
          code: live ? meta.code : null,
          codeExpiresAt: live ? meta.codeExpiresAt : null,
          claimedDeviceLabel: meta.claimedDeviceLabel,
          createdAt: row.created_at,
        },
      ];
    });

    return {
      orgId: token.org_id,
      orgName: orgRow?.name ?? null,
      cardPrice: cardPriceFromCalendar(orgRow?.school_calendar),
      hasWebAuthn: !!token.webauthn_credential_id,
      children,
      inbox,
      devices,
      invites,
      alerts,
    };
  });

/**
 * Turn one kind of parent alert on or off for the whole family.
 *
 * A family can have more than one parent_link_token (one per child row), so
 * the choice is written to every token the family uses. The push sender then
 * checks the row for the token it is about to notify.
 */
export const setParentAlertPreferences = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        pwaToken: pwaTokenSchema,
        busApproaching: z.boolean(),
        rideUpdates: z.boolean(),
        gateScans: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ alerts: AlertPrefs }> => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const { data: rows } = await supabaseAdmin
      .from("members")
      .select("parent_link_token")
      .in("id", ids)
      .not("parent_link_token", "is", null);

    const tokens = new Set<string>();
    for (const row of rows ?? []) if (row.parent_link_token) tokens.add(row.parent_link_token);
    if (token.parent_link_token) tokens.add(token.parent_link_token);

    const values = {
      bus_approaching: data.busApproaching,
      ride_updates: data.rideUpdates,
      gate_scans: data.gateScans,
      updated_at: new Date().toISOString(),
    };
    for (const parentLinkToken of tokens) {
      const { error } = await supabaseAdmin
        .from("parent_alert_prefs")
        .upsert(
          { parent_link_token: parentLinkToken, ...values },
          { onConflict: "parent_link_token" },
        );
      if (error) throw new Error("Could not save your alert choice. Please try again.");
    }

    return {
      alerts: {
        busApproaching: data.busApproaching,
        rideUpdates: data.rideUpdates,
        gateScans: data.gateScans,
      },
    };
  });

/** Parent tells the school the child is absent today, or brings them back. */
export const setChildAbsence = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        pwaToken: pwaTokenSchema,
        memberId: uuid,
        absent: z.boolean(),
        reason: z.string().trim().max(300).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    if (!ids.includes(data.memberId)) throw new Error("That child isn't on your link.");
    const { data: member } = await supabaseAdmin
      .from("members")
      .select("id, org_id, branch_id, bus_id, full_name")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!member || member.org_id !== token.org_id) throw new Error("That child isn't in this school.");
    if (data.absent && (await childIsAtSchool(token.org_id, member.id)))
      throw new Error(
        "Your child is already checked in at school today. If they need to leave early, message the office.",
      );
    const todayIso = lagosTodayStart();

    const { data: existing } = await supabaseAdmin
      .from("transport_notices")
      .select("id")
      .eq("org_id", token.org_id)
      .eq("member_id", data.memberId)
      .eq("kind", ABSENCE_KIND)
      .gte("created_at", todayIso)
      .order("created_at", { ascending: false });

    // Two phones in one family used to be able to file the same absence, and
    // the class register then showed it twice. Only the newest notice counts;
    // anything else for today is removed on the way through.
    const sameDay = existing ?? [];
    if (sameDay.length > 1) {
      await supabaseAdmin
        .from("transport_notices")
        .delete()
        .in(
          "id",
          sameDay.slice(1).map((r) => r.id),
        );
      sameDay.length = 1;
    }

    // Every phone in the family hears about it now, not on its next poll.
    const tell = async () => {
      try {
        const { pingFamily } = await import("./realtime.server");
        await pingFamily(member.id);
      } catch {
        // A missed nudge is not a missed record: the notice is already saved.
      }
    };

    if (!data.absent) {
      const rows = sameDay;
      if (rows.length)
        await supabaseAdmin
          .from("transport_notices")
          .delete()
          .in(
            "id",
            rows.map((r) => r.id),
          );
      await tell();
      return { absent: false, reason: null };
    }

    const reason = (data.reason ?? "").trim() || "Absent today, marked by the parent";
    const body = member.bus_id
      ? `${reason} (school bus not needed today)`
      : reason;
    if (sameDay.length) {
      await supabaseAdmin
        .from("transport_notices")
        .update({ message: body })
        .eq("id", sameDay[0]!.id);
    } else {
      const { error } = await supabaseAdmin.from("transport_notices").insert({
        org_id: token.org_id,
        branch_id: member.branch_id,
        member_id: member.id,
        kind: ABSENCE_KIND,
        message: body,
        emailed_at: new Date().toISOString(),
      });
      if (error) throw new Error("That didn't save. Please try again.");
    }
    await tell();
    return { absent: true, reason: body };
  });

/** "I'm close": tells the office a parent is minutes from the gate. */
export const notifyParentArriving = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        pwaToken: pwaTokenSchema,
        memberIds: z.array(uuid).min(1).max(10),
        minutes: z.number().int().min(1).max(60).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const wanted = [...new Set(data.memberIds)].filter((id) => ids.includes(id));
    if (!wanted.length) throw new Error("That child isn't on your link.");
    const { data: members } = await supabaseAdmin
      .from("members")
      .select("id, org_id, branch_id, full_name, parent_or_owner_name")
      .in("id", wanted);

    const minutes = data.minutes ?? 5;
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const names: string[] = [];
    let recent = false;

    for (const member of members ?? []) {
      if (member.org_id !== token.org_id) continue;
      // Already scanned in: the gate does not need a heads up for them.
      if (await childIsAtSchool(token.org_id, member.id)) continue;
      const { data: existing } = await supabaseAdmin
        .from("transport_notices")
        .select("id")
        .eq("org_id", token.org_id)
        .eq("member_id", member.id)
        .eq("kind", ARRIVING_KIND)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing) {
        recent = true;
        names.push(member.full_name);
        continue;
      }
      const parent = member.parent_or_owner_name?.trim() || "A parent";
      const { error } = await supabaseAdmin.from("transport_notices").insert({
        org_id: token.org_id,
        branch_id: member.branch_id,
        member_id: member.id,
        kind: ARRIVING_KIND,
        message: `${parent} is about ${minutes} minutes from the gate for ${member.full_name}. Please have ${member.full_name.split(" ")[0]} ready.`,
        emailed_at: new Date().toISOString(),
      });
      if (error) throw new Error("That didn't reach the school. Please try again.");
      names.push(member.full_name);
    }

    if (!names.length)
      throw new Error("Your children are already at school today, so the gate is fine.");
    return { sent: true, recent, names, minutes };
  });

/** Parent writes to the school office from inside the app. */
export const sendSchoolMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        pwaToken: pwaTokenSchema,
        memberId: uuid,
        message: z.string().trim().min(2, "Write a short message").max(1000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    if (!ids.includes(data.memberId)) throw new Error("That child isn't on your link.");
    const { data: member } = await supabaseAdmin
      .from("members")
      .select("id, org_id, branch_id, full_name, parent_or_owner_name")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!member || member.org_id !== token.org_id) throw new Error("That child isn't in this school.");
    const parent = member.parent_or_owner_name?.trim() || "Parent";
    const { error } = await supabaseAdmin.from("transport_notices").insert({
      org_id: token.org_id,
      branch_id: member.branch_id,
      member_id: member.id,
      kind: PARENT_MESSAGE_KIND,
      message: `${parent} (${member.full_name}): ${data.message}`,
      emailed_at: new Date().toISOString(),
    });
    if (error) throw new Error("Your message didn't send. Please try again.");
    return { sent: true };
  });

/** A parent asks the school for one physical pass card, for one guardian. */
export const requestPhysicalCard = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ pwaToken: pwaTokenSchema, memberId: uuid, guardianId: uuid }).parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    if (!ids.includes(data.memberId)) throw new Error("That child isn't on your link.");
    const { data: member } = await supabaseAdmin
      .from("members")
      .select("id, org_id, branch_id, full_name")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!member || member.org_id !== token.org_id) throw new Error("That child isn't in this school.");

    // A physical card proves who is collecting, so it can only ever belong to a
    // guardian the school registered with a face. A one-time pick-up QR is a
    // short-lived code, never a card.
    const { data: guardian } = await supabaseAdmin
      .from("guardians")
      .select("id, member_id, name, relationship, photo_path")
      .eq("id", data.guardianId)
      .maybeSingle();
    if (!guardian || guardian.member_id !== member.id)
      throw new Error("That guardian isn't registered for this child.");
    if (guardian.relationship === PICKUP_RELATIONSHIP)
      throw new Error("A physical card is only for a registered guardian, not a one-time pass.");
    if (!guardian.photo_path)
      throw new Error(
        `The school needs a photo of ${guardian.name} before it can print a card. Ask the office to add one.`,
      );

    // The price is always the school's, read here rather than sent by the phone,
    // so tapping the button can only ever agree to what the school set.
    const { data: org } = await supabaseAdmin
      .from("organizations")
      .select("school_calendar")
      .eq("id", token.org_id)
      .maybeSingle();
    const price = cardPriceFromCalendar((org as { school_calendar: unknown } | null)?.school_calendar);
    if (!price)
      throw new Error("Your school hasn't set a price for a physical card yet.");

    const { data: existing } = await supabaseAdmin
      .from("transport_notices")
      .select("id, message")
      .eq("org_id", token.org_id)
      .eq("kind", PASS_CARD_KIND)
      .eq("member_id", data.memberId)
      .eq("guardian_id", guardian.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const previous = parsePassCardMessage(existing?.message);
    if (previous?.status === "printed")
      throw new Error(
        `${guardian.name} already has a physical card. Ask the school office if it needs replacing.`,
      );
    if (previous?.status === "requested")
      return { sent: false, already: true, price: previous.price };

    const meta: PassCardMeta = {
      price,
      status: "requested",
      requestedAt: new Date().toISOString(),
    };
    const { error } = await supabaseAdmin.from("transport_notices").insert({
      org_id: token.org_id,
      branch_id: member.branch_id,
      member_id: member.id,
      guardian_id: guardian.id,
      kind: PASS_CARD_KIND,
      message: JSON.stringify(meta),
      emailed_at: new Date().toISOString(),
    });
    if (error) throw new Error("That didn't send. Please try again.");
    return { sent: true, already: false, price, guardianName: guardian.name };
  });

/** Creates the temporary pass plus, if wanted, the collector's selfie link. */
export const createPickupPass = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        pwaToken: pwaTokenSchema,
        memberId: uuid,
        name: z.string().trim().min(2, "Add the collector's name").max(60),
        // How they know the child, their own phone and their face are all
        // required: a guard has to be able to check the person and call them.
        relationship: z.string().trim().min(2, "Choose how they know your child").max(40),
        phone: z.string().trim().min(7, "Add their phone number").max(20),
        ttlMinutes: z
          .number()
          .int()
          .refine(
            (n) => (PICKUP_TTL_MINUTES as readonly number[]).includes(n),
            "Choose how long the pass should work",
          ),
        photo: photoDataUrl,
        requestSelfie: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    if (!ids.includes(data.memberId)) throw new Error("That child isn't on your link.");
    const { data: member } = await supabaseAdmin
      .from("members")
      .select("id, org_id, branch_id, full_name")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!member || member.org_id !== token.org_id) throw new Error("That child isn't in this school.");

    // A runaway list of temporary adults would make the gate list unusable.
    const { data: live } = await supabaseAdmin
      .from("transport_notices")
      .select("id, message, created_at")
      .eq("org_id", token.org_id)
      .eq("member_id", data.memberId)
      .eq("kind", PICKUP_PASS_KIND)
      .gte("created_at", new Date(Date.now() - 6 * 3_600_000).toISOString());
    const now = new Date();
    const running = (live ?? []).filter((row) => {
      const meta = parsePickupPassMessage(row.message);
      const state = meta ? pickupPassState(meta, now) : "expired";
      return state !== "expired" && state !== "used" && state !== "revoked";
    });
    if (running.length >= 5)
      throw new Error("You already have several passes waiting. Cancel one before making another.");

    const { data: guardian, error } = await supabaseAdmin
      .from("guardians")
      .insert({
        org_id: token.org_id,
        branch_id: member.branch_id,
        member_id: member.id,
        name: data.name,
        phone: data.phone,
        relationship: PICKUP_RELATIONSHIP,
      })
      .select("id, unique_qr_hash")
      .single();
    if (error || !guardian) throw new Error("The pass couldn't be created. Please try again.");

    try {
      const path = `${member.org_id}/${member.id}/pickup-${guardian.id}.jpg`;
      const { uploadPhoto } = await import("@/lib/photo-storage.server");
      await uploadPhoto(supabaseAdmin, path, data.photo);
      await supabaseAdmin.from("guardians").update({ photo_path: path }).eq("id", guardian.id);

      const meta: PickupPassMeta = {
        expiresAt: pickupPassExpiry(data.ttlMinutes, now),
        ttlMinutes: data.ttlMinutes,
        status: data.requestSelfie ? "awaiting_selfie" : "active",
        relationship: data.relationship,
        phone: data.phone,
        selfieToken: data.requestSelfie
          ? crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "")
          : null,
        selfiePath: null,
      };
      const { data: notice, error: noticeError } = await supabaseAdmin
        .from("transport_notices")
        .insert({
          org_id: token.org_id,
          branch_id: member.branch_id,
          member_id: member.id,
          guardian_id: guardian.id,
          kind: PICKUP_PASS_KIND,
          message: JSON.stringify(meta),
          emailed_at: now.toISOString(),
        })
        .select("id")
        .single();
      if (noticeError || !notice) throw new Error("The pass couldn't be saved.");

      const { data: fresh } = await supabaseAdmin
        .from("guardians")
        .select("unique_qr_hash")
        .eq("id", guardian.id)
        .maybeSingle();
      return {
        passId: notice.id,
        guardianId: guardian.id,
        hash: fresh?.unique_qr_hash ?? guardian.unique_qr_hash,
        expiresAt: meta.expiresAt,
        selfieToken: meta.selfieToken,
        state: data.requestSelfie ? "awaiting_selfie" : "active",
      };
    } catch (err) {
      // Never leave a collector behind without a pass that explains itself.
      await supabaseAdmin.from("guardians").delete().eq("id", guardian.id);
      throw err;
    }
  });

/** The collector opens this from the link the parent sent them. */
export const getPickupSelfieRequest = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ passId: uuid, token: z.string().min(10) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { data: notice } = await supabaseAdmin
      .from("transport_notices")
      .select(
        "id, member_id, guardian_id, org_id, message, created_at, member:members(full_name), guardian:guardians(name), org:organizations(name)",
      )
      .eq("id", data.passId)
      .eq("kind", PICKUP_PASS_KIND)
      .maybeSingle();
    if (!notice) throw new Error("This link is not valid any more.");
    const meta = parsePickupPassMessage(notice.message);
    if (!meta || !meta.selfieToken || meta.selfieToken !== data.token)
      throw new Error("This link is not valid any more. Ask the parent for a new one.");
    const problem = pickupPassProblem(meta, new Date());
    const state = pickupPassState(meta, new Date());
    return {
      passId: notice.id,
      collectorName: (notice.guardian as { name: string } | null)?.name ?? "Collector",
      childName: (notice.member as { full_name: string } | null)?.full_name ?? "the child",
      orgName: (notice.org as { name: string } | null)?.name ?? "the school",
      expiresAt: meta.expiresAt,
      status: state,
      // Waiting for a selfie is the normal state on this page: the collector is
      // here to send one. Only an ended pass blocks the camera.
      problem:
        state === "expired" || state === "used" || state === "revoked" ? problem : null,
      hasSelfie: !!meta.selfiePath,
    };
  });

/** The collector takes their own photo, wherever they are. */
export const submitPickupSelfie = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ passId: uuid, token: z.string().min(10), photo: photoDataUrl }).parse(input),
  )
  .handler(async ({ data }) => {
    const { data: notice } = await supabaseAdmin
      .from("transport_notices")
      .select("id, member_id, org_id, message")
      .eq("id", data.passId)
      .eq("kind", PICKUP_PASS_KIND)
      .maybeSingle();
    if (!notice || !notice.member_id) throw new Error("This link is not valid any more.");
    const meta = parsePickupPassMessage(notice.message);
    if (!meta || !meta.selfieToken || meta.selfieToken !== data.token)
      throw new Error("This link is not valid any more. Ask the parent for a new one.");
    const state = pickupPassState(meta, new Date());
    if (state === "expired" || state === "used" || state === "revoked")
      throw new Error("This one-time pass has ended, so the photo can't be sent.");

    const path = `${notice.org_id}/${notice.member_id}/pickup-selfie-${notice.id}.jpg`;
    const { uploadPhoto } = await import("@/lib/photo-storage.server");
    await uploadPhoto(supabaseAdmin, path, data.photo);
    const next: PickupPassMeta = { ...meta, selfiePath: path, status: "selfie_ready" };
    await supabaseAdmin
      .from("transport_notices")
      .update({ message: JSON.stringify(next) })
      .eq("id", notice.id);
    return { sent: true };
  });

/** The parent decides whether the selfie is the person they are expecting. */
export const verifyPickupSelfie = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ pwaToken: pwaTokenSchema, passId: uuid, approve: z.boolean() }).parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const { data: notice } = await supabaseAdmin
      .from("transport_notices")
      .select("id, member_id, guardian_id, message")
      .eq("id", data.passId)
      .eq("kind", PICKUP_PASS_KIND)
      .maybeSingle();
    if (!notice?.member_id || !ids.includes(notice.member_id) || !notice.guardian_id)
      throw new Error("That pass isn't yours.");
    const meta = parsePickupPassMessage(notice.message);
    if (!meta) throw new Error("That pass can't be read.");
    if (!meta.selfiePath) throw new Error("No photo has been sent for this pass yet.");

    if (!data.approve) {
      const next: PickupPassMeta = { ...meta, status: "rejected" };
      await supabaseAdmin
        .from("transport_notices")
        .update({ message: JSON.stringify(next) })
        .eq("id", notice.id);
      return { state: "rejected" as PickupPassState };
    }

    // The collector's face must be what the guard sees, but only a missing
    // photo is filled in: replacing a photo re-issues the QR code.
    const { data: guardian } = await supabaseAdmin
      .from("guardians")
      .select("id, photo_path")
      .eq("id", notice.guardian_id)
      .maybeSingle();
    if (guardian && !guardian.photo_path) {
      await supabaseAdmin
        .from("guardians")
        .update({ photo_path: meta.selfiePath })
        .eq("id", guardian.id);
    }
    const next: PickupPassMeta = { ...meta, status: "active" };
    await supabaseAdmin
      .from("transport_notices")
      .update({ message: JSON.stringify(next) })
      .eq("id", notice.id);
    const { data: fresh } = await supabaseAdmin
      .from("guardians")
      .select("unique_qr_hash")
      .eq("id", notice.guardian_id)
      .maybeSingle();
    return {
      state: "active" as PickupPassState,
      hash: fresh?.unique_qr_hash ?? null,
    };
  });

export const revokePickupPass = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ pwaToken: pwaTokenSchema, passId: uuid }).parse(input))
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const { data: notice } = await supabaseAdmin
      .from("transport_notices")
      .select("id, member_id, message")
      .eq("id", data.passId)
      .eq("kind", PICKUP_PASS_KIND)
      .maybeSingle();
    if (!notice?.member_id || !ids.includes(notice.member_id)) throw new Error("That pass isn't yours.");
    const meta = parsePickupPassMessage(notice.message);
    if (!meta) throw new Error("That pass can't be read.");
    await supabaseAdmin
      .from("transport_notices")
      .update({ message: JSON.stringify({ ...meta, status: "revoked" }) })
      .eq("id", notice.id);
    return { revoked: true };
  });

export const removeParentWebAuthn = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ pwaToken: pwaTokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    await supabaseAdmin
      .from("parent_pwa_tokens")
      .update({ webauthn_credential_id: null })
      .eq("id", token.id);
    return { removed: true };
  });

/**
 * Registers the phone that just opened the family app. The first phone belongs
 * to the family; a phone that joined from an invite is a guest.
 */
export const registerParentDevice = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        pwaToken: pwaTokenSchema,
        deviceId: z.string().trim().min(6).max(64),
        label: z.string().trim().max(60).optional(),
        userAgent: z.string().max(400).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const anchor = ids[0];
    if (!anchor) return { owner: false };
    const { data: rows } = await supabaseAdmin
      .from("transport_notices")
      .select("id, message")
      .eq("org_id", token.org_id)
      .eq("kind", PARENT_DEVICE_KIND)
      .in("member_id", ids);
    const devices = (rows ?? []).flatMap((row) => {
      const meta = parseParentDeviceMessage(row.message);
      return meta ? [{ id: row.id, meta }] : [];
    });
    const mine = devices.find((d) => d.meta.deviceId === data.deviceId);
    if (mine) return { owner: mine.meta.owner };

    // The same phone can present a new id (Safari storage cleared, or the app
    // opened from the Home Screen instead of the browser). Recognising the
    // device by its own description keeps one line per phone instead of a new
    // "device" on every visit.
    const samePhone = data.userAgent
      ? devices.find((d) => d.meta.userAgent === data.userAgent)
      : undefined;
    if (samePhone) {
      await supabaseAdmin
        .from("transport_notices")
        .update({
          message: JSON.stringify({ ...samePhone.meta, deviceId: data.deviceId, lastSeenAt: new Date().toISOString() }),
        })
        .eq("id", samePhone.id);
      return { owner: samePhone.meta.owner };
    }

    const owner = devices.length === 0;
    const meta: ParentDeviceMeta = {
      deviceId: data.deviceId,
      label: data.label?.trim() || deviceLabel(data.userAgent ?? null),
      owner,
      joinedAt: new Date().toISOString(),
      userAgent: data.userAgent ?? null,
      by: "first",
    };
    await supabaseAdmin.from("transport_notices").insert({
      org_id: token.org_id,
      member_id: anchor,
      kind: PARENT_DEVICE_KIND,
      message: JSON.stringify(meta),
      emailed_at: new Date().toISOString(),
    });
    return { owner };
  });

/**
 * Stops a phone. Only the first phone on the account may do this, so a guardian
 * who joined later can never lock the family out of its own app.
 */
export const revokeParentDevice = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        pwaToken: pwaTokenSchema,
        deviceId: z.string().trim().min(6).max(64),
        requesterDeviceId: z.string().trim().min(6).max(64),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const { data: rows } = await supabaseAdmin
      .from("transport_notices")
      .select("id, message")
      .eq("org_id", token.org_id)
      .eq("kind", PARENT_DEVICE_KIND)
      .in("member_id", ids);
    const devices = (rows ?? []).flatMap((row) => {
      const meta = parseParentDeviceMessage(row.message);
      return meta ? [{ id: row.id, meta }] : [];
    });
    const first = [...devices].sort((a, b) => a.meta.joinedAt.localeCompare(b.meta.joinedAt))[0];
    const requester = devices.find((d) => d.meta.deviceId === data.requesterDeviceId);
    if (!requester || requester.meta.deviceId !== first?.meta.deviceId)
      throw new Error("Only the first phone on this account can remove devices.");
    const target = devices.find((d) => d.meta.deviceId === data.deviceId);
    if (!target) throw new Error("That phone isn't on this account.");
    if (target.meta.deviceId === first?.meta.deviceId)
      throw new Error("The first phone can't remove itself.");

    await supabaseAdmin.from("transport_notices").delete().eq("id", target.id);
    // Alerts that phone had switched on must stop too, not just the app.
    if (token.parent_link_token && target.meta.userAgent) {
      const { data: alerts } = await supabaseAdmin
        .from("push_subscriptions")
        .select("id, user_agent")
        .eq("parent_link_token", token.parent_link_token);
      const gone = (alerts ?? [])
        .filter((row) => row.user_agent === target.meta.userAgent)
        .map((row) => row.id);
      if (gone.length) await supabaseAdmin.from("push_subscriptions").delete().in("id", gone);
    }
    return { removed: true };
  });

/* ------------------------------------------------------------------------- */
/* Sharing the app with another guardian                                      */
/* ------------------------------------------------------------------------- */

const inviteTokenSchema = z.string().regex(/^[a-f0-9]{32}$/i, "Invalid link");

/** An invite is a notice, so no new table is needed to hold it. */
async function findGuardianInvite(token: string) {
  const since = new Date(Date.now() - 7 * 24 * 3_600_000).toISOString();
  const { data } = await supabaseAdmin
    .from("transport_notices")
    .select("id, org_id, member_id, message, created_at")
    .eq("kind", GUARDIAN_INVITE_KIND)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(200);
  for (const row of data ?? []) {
    const meta = parseGuardianInviteMessage(row.message);
    if (meta && meta.token === token) return { row, meta };
  }
  return null;
}

/** A parent makes a link for another guardian and sends it on WhatsApp. */
export const createGuardianInvite = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ pwaToken: pwaTokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const token = await requireParent(data.pwaToken);
    const ids = await familyIds(token);
    const anchor = ids[0];
    if (!anchor) throw new Error("No child is linked to this app yet.");
    const meta: GuardianInviteMeta = {
      token: Array.from(crypto.getRandomValues(new Uint8Array(16)))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(""),
      state: "open",
      code: null,
      codeExpiresAt: null,
      memberIds: ids,
      claimedAt: null,
      claimedDeviceLabel: null,
    };
    const { data: row, error } = await supabaseAdmin
      .from("transport_notices")
      .insert({
        org_id: token.org_id,
        member_id: anchor,
        kind: GUARDIAN_INVITE_KIND,
        message: JSON.stringify(meta),
        emailed_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (error || !row) throw new Error("That didn't work. Please try again.");
    return { id: row.id, token: meta.token };
  });

/** What the guardian sees when they open the link. */
export const getGuardianInvite = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ token: inviteTokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const found = await findGuardianInvite(data.token);
    if (!found) throw new Error("This link has ended. Ask the parent for a new one.");
    const [{ data: org }, { data: members }] = await Promise.all([
      supabaseAdmin.from("organizations").select("name").eq("id", found.row.org_id).maybeSingle(),
      found.meta.memberIds.length
        ? supabaseAdmin.from("members").select("full_name").in("id", found.meta.memberIds)
        : Promise.resolve({ data: [] as { full_name: string }[] }),
    ]);
    const live = !!found.meta.codeExpiresAt && Date.parse(found.meta.codeExpiresAt) > Date.now();
    return {
      orgName: (org as { name: string } | null)?.name ?? "Your school",
      childNames: (members ?? []).map((m) => m.full_name),
      state: found.meta.state,
      codeExpiresAt: live ? found.meta.codeExpiresAt : null,
    };
  });

/** The guardian asks for a 2-digit code; it shows up in the parent's app. */
export const requestGuardianJoinCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ token: inviteTokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const found = await findGuardianInvite(data.token);
    if (!found) throw new Error("This link has ended. Ask the parent for a new one.");
    if (found.meta.state === "claimed")
      throw new Error("This link has already been used. Ask the parent for a new one.");
    const expiresAt = new Date(Date.now() + GUARDIAN_CODE_TTL_MINUTES * 60_000).toISOString();
    const next: GuardianInviteMeta = {
      ...found.meta,
      code: newGuardianCode(),
      codeExpiresAt: expiresAt,
    };
    const { error } = await supabaseAdmin
      .from("transport_notices")
      .update({ message: JSON.stringify(next) })
      .eq("id", found.row.id);
    if (error) throw new Error("That didn't send. Please try again.");
    return { requested: true, expiresAt };
  });

/** The guardian types the two digits and their phone joins the family. */
export const claimGuardianInvite = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: inviteTokenSchema,
        code: z.string().regex(/^\d{2}$/, "Enter the two digits"),
        deviceId: z.string().trim().min(6).max(64),
        label: z.string().trim().max(60).optional(),
        userAgent: z.string().max(400).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const found = await findGuardianInvite(data.token);
    if (!found) throw new Error("This link has ended. Ask the parent for a new one.");
    if (found.meta.state === "claimed")
      throw new Error("This link has already been used. Ask the parent for a new one.");
    const live = !!found.meta.codeExpiresAt && Date.parse(found.meta.codeExpiresAt) > Date.now();
    if (!found.meta.code || !live)
      throw new Error("Ask for a fresh code first. A code lasts five minutes.");
    if (found.meta.code !== data.code)
      throw new Error("Those two digits are wrong. Check the parent's app and try again.");

    const anchorId = found.row.member_id ?? found.meta.memberIds[0] ?? null;
    if (!anchorId) throw new Error("This link has nothing to share yet.");
    const { data: anchor } = await supabaseAdmin
      .from("members")
      .select("id, org_id, parent_link_token")
      .eq("id", anchorId)
      .maybeSingle();
    if (!anchor?.parent_link_token)
      throw new Error("The family app isn't ready yet. Ask the parent to open it once, then try again.");
    const { data: pwa } = await supabaseAdmin
      .from("parent_pwa_tokens")
      .select("pwa_token, otp_verified_at")
      .eq("org_id", found.row.org_id)
      .eq("parent_link_token", anchor.parent_link_token)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!pwa?.pwa_token || !pwa.otp_verified_at)
      throw new Error("The family app isn't ready yet. Ask the parent to open it once, then try again.");

    const device: ParentDeviceMeta = {
      deviceId: data.deviceId,
      label: data.label?.trim() || deviceLabel(data.userAgent ?? null),
      owner: false,
      joinedAt: new Date().toISOString(),
      userAgent: data.userAgent ?? null,
      by: "invite",
    };
    await supabaseAdmin.from("transport_notices").insert({
      org_id: found.row.org_id,
      member_id: anchor.id,
      kind: PARENT_DEVICE_KIND,
      message: JSON.stringify(device),
      emailed_at: new Date().toISOString(),
    });

    const next: GuardianInviteMeta = {
      ...found.meta,
      state: "claimed",
      code: null,
      codeExpiresAt: null,
      claimedAt: new Date().toISOString(),
      claimedDeviceLabel: device.label,
    };
    await supabaseAdmin
      .from("transport_notices")
      .update({ message: JSON.stringify(next) })
      .eq("id", found.row.id);

    return { ok: true, pwaUrl: `/parent/app/${pwa.pwa_token}` };
  });

/* ------------------------------------------------------------------------- */
/* School side                                                                */
/* ------------------------------------------------------------------------- */

async function requireSchoolAdmin(userId: string): Promise<string> {
  const { data: role } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (!role) throw new Error("Only the school office can see family messages.");
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("org_id")
    .eq("id", userId)
    .maybeSingle();
  if (!profile?.org_id) throw new Error("Your account has no school yet.");
  return profile.org_id;
}

/** Messages, arrivals and absences from families, newest first. */
export const getFamilyInbox = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        /** Narrow the family picker without loading every child in the school. */
        q: z.string().trim().max(80).optional(),
        familyLimit: z.number().int().min(1).max(500).optional(),
        familyOffset: z.number().int().min(0).max(100_000).optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const orgId = await requireSchoolAdmin(context.userId);
    const todayIso = lagosTodayStart();
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 3_600_000).toISOString();
    const [{ data: messages }, { data: sent }, { data: arrivals }, { data: absences }] = await Promise.all([
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, message, created_at, member:members(full_name, identifier_code)")
        .eq("org_id", orgId)
        .eq("kind", PARENT_MESSAGE_KIND)
        .gte("created_at", twoWeeksAgo)
        .order("created_at", { ascending: false })
        .limit(30),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, message, created_at, member:members(full_name, identifier_code)")
        .eq("org_id", orgId)
        .eq("kind", SCHOOL_NOTE_KIND)
        .gte("created_at", twoWeeksAgo)
        .order("created_at", { ascending: false })
        .limit(30),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, message, created_at, member:members(full_name, identifier_code)")
        .eq("org_id", orgId)
        .eq("kind", ARRIVING_KIND)
        .gte("created_at", new Date(Date.now() - 2 * 3_600_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(30),
      supabaseAdmin
        .from("transport_notices")
        .select("id, member_id, message, created_at, member:members(full_name, identifier_code)")
        .eq("org_id", orgId)
        .eq("kind", ABSENCE_KIND)
        .gte("created_at", todayIso)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    const shape = (rows: typeof messages, direction: "received" | "sent") =>
      (rows ?? []).map((row) => ({
        id: row.id,
        memberId: row.member_id,
        childName: (row.member as { full_name: string } | null)?.full_name ?? "A child",
        className:
          (row.member as { identifier_code: string | null } | null)?.identifier_code ?? null,
        message: row.message,
        createdAt: row.created_at,
        direction,
      }));
    // The composer only needs one page of families. At a large school the old
    // 1,000-row list was rebuilt on every 30-second inbox poll; a search term
    // and a range keep the response small while still finding any child.
    const familyLimit = data.familyLimit ?? 100;
    const familyOffset = data.familyOffset ?? 0;
    let familyQuery = supabaseAdmin
      .from("members")
      .select("id, full_name, identifier_code", { count: "exact" })
      .eq("org_id", orgId)
      .not("parent_link_token", "is", null)
      .order("full_name")
      .range(familyOffset, familyOffset + familyLimit - 1);
    const search = (data.q ?? "").replace(/[%_,()]/g, " ").trim();
    if (search) {
      familyQuery = familyQuery.or(
        `full_name.ilike.%${search}%,identifier_code.ilike.%${search}%`,
      );
    }
    const { data: familyRows, count: familyCount } = await familyQuery;
    const families = (familyRows ?? []).map((row) => ({
      id: row.id,
      name: row.full_name,
      className: row.identifier_code,
    }));
    const familiesTotal = familyCount ?? families.length;
    return {
      messages: shape(messages, "received"),
      sent: shape(sent, "sent"),
      arrivals: shape(arrivals, "received"),
      absences: shape(absences, "received"),
      families,
      familiesTotal,
      familiesHasMore: familyOffset + families.length < familiesTotal,
    };
  });

/**
 * A note the school office writes reaches the family as a phone alert and in
 * the child's inbox. Messages are a phone channel: gate scans and bus rides are
 * what email is kept for, so the family's inbox of letters is never buried.
 */
async function pushSchoolNote(memberId: string, message: string): Promise<boolean> {
  try {
    const { data: row } = await supabaseAdmin
      .from("members")
      .select("id, full_name, parent_link_token, org:organizations(name)")
      .eq("id", memberId)
      .maybeSingle();
    if (!row?.parent_link_token) return false;
    const orgName = (row.org as { name: string } | null)?.name ?? "Your school";
    const { data: appRow } = await supabaseAdmin
      .from("parent_pwa_tokens")
      .select("pwa_token")
      .eq("member_id", memberId)
      .maybeSingle();
    // Tapping the alert opens that child's inbox, on the message itself.
    const target = appRow?.pwa_token
      ? `/parent/app/${appRow.pwa_token}?tab=inbox&child=${memberId}`
      : "/parent/app";
    const { sendPushToParent } = await import("./push-notifications.server");
    const sent = await sendPushToParent(row.parent_link_token, {
      title: `${orgName} · via GoGuard`,
      body: message.length > 140 ? `${message.slice(0, 137)}...` : message,
      icon: "/icons/icon-192x192.png",
      badge: "/icons/icon-72x72.png",
      tag: `school-note-${memberId}-${Date.now()}`,
      data: { type: "message", url: target, childName: row.full_name },
    });
    // A family with the app open sees the note at once, inbox and count.
    const { pingFamily } = await import("./realtime.server");
    await pingFamily(memberId);
    return sent > 0;
  } catch {
    return false;
  }
}

/** The office writes back into the parent's child inbox. */
export const replyToFamily = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ memberId: uuid, message: z.string().trim().min(2).max(1000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const orgId = await requireSchoolAdmin(context.userId);
    const { data: member } = await supabaseAdmin
      .from("members")
      .select("id, org_id, branch_id, full_name")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!member || member.org_id !== orgId) throw new Error("That child isn't in your school.");
    const { data: saved, error } = await supabaseAdmin
      .from("transport_notices")
      .insert({
        org_id: orgId,
        branch_id: member.branch_id,
        member_id: member.id,
        kind: SCHOOL_NOTE_KIND,
        message: data.message,
      })
      .select("id")
      .single();
    if (error || !saved) throw new Error("Your reply didn't send. Please try again.");
    const pushed = await pushSchoolNote(member.id, data.message);
    // Marked handled so the school's email sweep never mails a note that is
    // meant to arrive as a phone alert and in the inbox.
    await supabaseAdmin
      .from("transport_notices")
      .update({ emailed_at: new Date().toISOString() })
      .eq("id", saved.id);
    return { sent: true, emailed: false, pushed };
  });

/** One note to one family, or a broadcast to every family on the app. */
export const sendSchoolNotice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        memberIds: z.array(uuid).max(1000).optional(),
        /** Send to every family that has the app, not only the loaded page. */
        all: z.boolean().optional(),
        message: z.string().trim().min(2, "Write a short message").max(1000),
      })
      .refine((value) => value.all || (value.memberIds?.length ?? 0) > 0, {
        message: "Choose at least one family.",
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const orgId = await requireSchoolAdmin(context.userId);
    const wanted = [...new Set(data.memberIds ?? [])];

    const { data: members } = data.all
      ? await supabaseAdmin
          .from("members")
          .select("id, org_id, branch_id, full_name, parent_link_token")
          .eq("org_id", orgId)
          .not("parent_link_token", "is", null)
      : await supabaseAdmin
          .from("members")
          .select("id, org_id, branch_id, full_name, parent_link_token")
          .in("id", wanted)
          .eq("org_id", orgId);
    const found = members ?? [];
    if (!found.length) throw new Error("Those children aren't in your school.");

    // Insert in bounded chunks so a whole-school broadcast stays inside the
    // request-size limit. The notice ids come back for the one emailed_at sweep.
    const savedIds: string[] = [];
    for (let i = 0; i < found.length; i += 500) {
      const chunk = found.slice(i, i + 500);
      const { data: saved, error } = await supabaseAdmin
        .from("transport_notices")
        .insert(
          chunk.map((member) => ({
            org_id: orgId,
            branch_id: member.branch_id,
            member_id: member.id,
            kind: SCHOOL_NOTE_KIND,
            message: data.message,
          })),
        )
        .select("id");
      if (error) throw new Error("That notice didn't send. Please try again.");
      for (const row of saved ?? []) savedIds.push(row.id);
    }

    // One phone alert per family, written by the office, so it never goes
    // unnoticed. The note also sits in the child's inbox. Preferences and
    // devices are read once for the whole broadcast, not once per family.
    let pushed = 0;
    const withApp = found.filter((m) => m.parent_link_token);
    if (withApp.length) {
      const { sendPushToParents } = await import("./push-notifications.server");
      const { data: org } = await supabaseAdmin
        .from("organizations")
        .select("name")
        .eq("id", orgId)
        .maybeSingle();
      const orgName = org?.name ?? "Your school";
      const { data: tokens } = await supabaseAdmin
        .from("parent_pwa_tokens")
        .select("member_id, pwa_token")
        .in(
          "member_id",
          withApp.map((m) => m.id),
        );
      const tokenByMember = new Map<string, string>();
      for (const row of tokens ?? []) {
        if (row.member_id && row.pwa_token) tokenByMember.set(row.member_id, row.pwa_token);
      }
      pushed = await sendPushToParents(
        withApp.map((member) => {
          const token = tokenByMember.get(member.id);
          return {
            parentLinkToken: member.parent_link_token!,
            payload: {
              title: `${orgName} · via GoGuard`,
              body:
                data.message.length > 140
                  ? `${data.message.slice(0, 137)}...`
                  : data.message,
              icon: "/icons/icon-192x192.png",
              badge: "/icons/icon-72x72.png",
              tag: `school-note-${member.id}-${Date.now()}`,
              data: {
                type: "message",
                url: token
                  ? `/parent/app/${token}?tab=inbox&child=${member.id}`
                  : "/parent/app",
                childName: member.full_name,
              },
            },
          };
        }),
      );
    }

    // A family with the app open sees the note at once, inbox and count.
    if (withApp.length) {
      const { pingFamilies } = await import("./realtime.server");
      await pingFamilies(withApp.map((m) => m.id));
    }

    // The office's note is a phone/inbox message, not an email; mark every row
    // handled in one update so the email sweep never mails it as a ride notice.
    if (savedIds.length) {
      await supabaseAdmin
        .from("transport_notices")
        .update({ emailed_at: new Date().toISOString() })
        .in("id", savedIds);
    }
    return { sent: found.length, emailed: false, pushed };
  });

/** Physical card requests from families, newest first, for the school to print. */
export const getPassCardRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const orgId = await requireSchoolAdmin(context.userId);
    const [{ data: org }, { data: rows }] = await Promise.all([
      supabaseAdmin
        .from("organizations")
        .select("name, school_calendar")
        .eq("id", orgId)
        .maybeSingle(),
      supabaseAdmin
        .from("transport_notices")
        .select(
          "id, member_id, guardian_id, message, created_at, member:members(full_name, identifier_code, parent_or_owner_name, branch:branches(name)), guardian:guardians(name, relationship, photo_path)",
        )
        .eq("org_id", orgId)
        .eq("kind", PASS_CARD_KIND)
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    type MemberInfo = {
      full_name: string;
      identifier_code: string | null;
      parent_or_owner_name: string | null;
      branch: { name: string } | null;
    };
    type GuardianInfo = {
      name: string;
      relationship: string;
      photo_path: string | null;
    };
    // One card per guardian: a printed card is history, the newest request for
    // that guardian is what the office still has to hand over.
    const seen = new Set<string>();
    const latest = (rows ?? []).flatMap((row) => {
      const memberId = row.member_id;
      const guardianId = row.guardian_id;
      if (!memberId || !guardianId) return [];
      const key = `${memberId}:${guardianId}`;
      if (seen.has(key)) return [];
      const meta = parsePassCardMessage(row.message);
      if (!meta) return [];
      seen.add(key);
      return [{ row, meta, memberId, guardianId }];
    });

    const photos = await signedUrls(
      latest.map(({ row }) => (row.guardian as GuardianInfo | null)?.photo_path ?? null),
    );

    return {
      orgName: (org as { name: string } | null)?.name ?? null,
      price: cardPriceFromCalendar((org as { school_calendar: unknown } | null)?.school_calendar),
      requests: latest.map(({ row, meta, memberId, guardianId }) => {
        const member = row.member as MemberInfo | null;
        const guardian = row.guardian as GuardianInfo | null;
        return {
          id: row.id,
          memberId,
          guardianId,
          childName: member?.full_name ?? "A child",
          className: member?.identifier_code ?? null,
          branch: member?.branch?.name ?? null,
          guardianName: guardian?.name ?? "A guardian",
          relationship: guardian?.relationship ?? null,
          photoUrl: guardian?.photo_path ? (photos[guardian.photo_path] ?? null) : null,
          price: meta.price,
          status: meta.status,
          requestedAt: meta.requestedAt || row.created_at,
        };
      }),
    };
  });

/** The office has printed and handed over the card. */
export const markPassCardPrinted = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ requestId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const orgId = await requireSchoolAdmin(context.userId);
    const { data: notice } = await supabaseAdmin
      .from("transport_notices")
      .select("id, org_id, message")
      .eq("id", data.requestId)
      .eq("kind", PASS_CARD_KIND)
      .maybeSingle();
    if (!notice || notice.org_id !== orgId) throw new Error("That request isn't from your school.");
    const meta = parsePassCardMessage(notice.message);
    if (!meta) throw new Error("That request can't be read.");
    const next: PassCardMeta = { ...meta, status: "printed" };
    const { error } = await supabaseAdmin
      .from("transport_notices")
      .update({ message: JSON.stringify(next) })
      .eq("id", notice.id);
    if (error) throw new Error("That didn't save. Please try again.");
    return { printed: true };
  });

/** Children whose family marked them absent today, for the bus app. */
export const getBusAbsences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: bus } = await supabaseAdmin
      .from("buses")
      .select("id, org_id")
      .eq("login_user_id", context.userId)
      .eq("login_active", true)
      .limit(1)
      .maybeSingle();
    if (!bus) return { memberIds: [] as string[] };
    const { data: members } = await supabaseAdmin
      .from("members")
      .select("id")
      .eq("bus_id", bus.id);
    const ids = (members ?? []).map((m) => m.id);
    if (!ids.length) return { memberIds: [] };
    const { data: notices } = await supabaseAdmin
      .from("transport_notices")
      .select("member_id")
      .eq("org_id", bus.org_id)
      .eq("kind", ABSENCE_KIND)
      .in("member_id", ids)
      .gte("created_at", lagosTodayStart());
    return { memberIds: [...new Set((notices ?? []).map((n) => n.member_id).filter(Boolean))] as string[] };
  });
