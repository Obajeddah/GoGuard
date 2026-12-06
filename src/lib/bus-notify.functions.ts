import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Bus events told to the school and to parents the moment they happen.
 *
 * The bus device writes its logs straight to the database so a weak signal
 * never loses a boarding. This module is the step that follows a successful
 * write: it records a transport notice (which is what the school's activity
 * feed shows) and sends the parent / school emails immediately, instead of
 * waiting for a scheduled job that may not be running.
 */

type Admin = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

async function callerOrg(sb: Admin, userId: string) {
  const { data } = await sb
    .from("profiles")
    .select("org_id, branch_id")
    .eq("id", userId)
    .maybeSingle();
  return data;
}

/**
 * A bus event may only be raised by the crew assigned to that bus, or by an
 * admin. Being in the same school is not enough: a guard or another driver
 * must not be able to push a message to a bus they do not run.
 */
async function isCrewOrAdmin(sb: Admin, userId: string, busId: string): Promise<boolean> {
  const [{ data: crew }, { data: admin }] = await Promise.all([
    sb
      .from("bus_crew")
      .select("id")
      .eq("bus_id", busId)
      .or(`driver_profile_id.eq.${userId},attendant_profile_id.eq.${userId}`)
      .maybeSingle(),
    sb.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
  ]);
  return !!crew || !!admin;
}

const timeText = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

/* -------------------------------------------------------------------------- */
/* Boarded / dropped off                                                      */
/* -------------------------------------------------------------------------- */

export const notifyRideEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        tripId: z.string().uuid(),
        memberId: z.string().uuid(),
        status: z.enum(["boarded", "dropped_off"]),
        guardianId: z.string().uuid().nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const mine = await callerOrg(supabaseAdmin, context.userId);
    if (!mine) return { sent: 0 };

    const { data: trip } = await supabaseAdmin
      .from("bus_trips")
      .select("id, org_id, bus_id, direction, started_at")
      .eq("id", data.tripId)
      .maybeSingle();
    if (!trip || trip.org_id !== mine.org_id) return { sent: 0 };
    if (!(await isCrewOrAdmin(supabaseAdmin, context.userId, trip.bus_id))) return { sent: 0 };

    const [{ data: bus }, { data: member }, { data: org }] = await Promise.all([
      supabaseAdmin
        .from("buses")
        .select("bus_number, plate_number, driver_name, driver_phone")
        .eq("id", trip.bus_id)
        .maybeSingle(),
      supabaseAdmin
        .from("members")
        .select(
          "id, full_name, identifier_code, primary_email, primary_email_enc, parent_or_owner_name, bus_track_token, parent_link_token, bus_id",
        )
        .eq("id", data.memberId)
        .maybeSingle(),
      supabaseAdmin
        .from("organizations")
        .select(
          "id, name, admin_email, emergency_phone, emergency_phone_enc, plan, trial_ends_at, paid_until",
        )
        .eq("id", trip.org_id)
        .maybeSingle(),
    ]);
    const { decryptOrgRow } = await import("@/lib/contact-crypto.server");
    const orgDecrypted = org ? decryptOrgRow(org) : null;
    if (!member || !orgDecrypted || member.bus_id !== trip.bus_id) return { sent: 0 };

    const kind = data.status === "boarded" ? "pupil_boarded" : "pupil_dropped_off";
    const { data: existing } = await supabaseAdmin
      .from("transport_notices")
      .select("id")
      .eq("trip_id", trip.id)
      .eq("member_id", member.id)
      .eq("kind", kind)
      .limit(1)
      .maybeSingle();

    const boarded = data.status === "boarded";
    const toSchool = trip.direction !== "to_home";
    const child = `${member.full_name}${member.identifier_code ? ` (${member.identifier_code})` : ""}`;
    const busLabel = bus?.bus_number ? `Bus ${bus.bus_number}` : "the bus";
    // Plain, warm sentences: this same line is the email a parent reads, so it
    // should sound like the school office talking, not like a log entry.
    const message = boarded
      ? toSchool
        ? `${child} is on ${busLabel} and on the way to school.`
        : `${child} is on ${busLabel} and heading home.`
      : toSchool
        ? `${child} arrived at school on ${busLabel}.`
        : `${child} has been dropped off home from ${busLabel}.`;

    // The notice is both what the school feed shows and the retry queue. If one
    // already exists but was never emailed (mail hiccup, signal lost mid-send),
    // keep it and try the send again instead of skipping it forever.
    let noticeId = existing?.id ?? null;
    if (!noticeId) {
      const { data: created, error } = await supabaseAdmin
        .from("transport_notices")
        .insert({
          org_id: trip.org_id,
          branch_id: mine.branch_id,
          bus_id: trip.bus_id,
          trip_id: trip.id,
          member_id: member.id,
          guardian_id: data.guardianId ?? null,
          kind,
          message,
        })
        .select("id")
        .single();
      if (error || !created) {
        // Two crew phones can pass the check above together. The unique index
        // on (trip_id, member_id, kind) lets one win; the loser reuses it.
        if (error?.code === "23505") {
          const { data: raced } = await supabaseAdmin
            .from("transport_notices")
            .select("id, emailed_at")
            .eq("trip_id", trip.id)
            .eq("member_id", member.id)
            .eq("kind", kind)
            .maybeSingle();
          if (raced?.emailed_at) return { sent: 0, already: true };
          if (raced) noticeId = raced.id;
        }
        if (!noticeId) {
          console.error("[bus] could not record ride notice", error);
          return { sent: 0 };
        }
      } else {
        noticeId = created.id;
      }
    } else {
      const { data: sentAlready } = await supabaseAdmin
        .from("transport_notices")
        .select("emailed_at")
        .eq("id", noticeId)
        .maybeSingle();
      if (sentAlready?.emailed_at) return { sent: 0, already: true };
    }

    const { deliverRideNotice } = await import("./bus-email.server");
    const sent = await deliverRideNotice({
      id: noticeId,
      org_id: trip.org_id,
      member_id: member.id,
      guardian_id: data.guardianId ?? null,
      kind,
      message,
    });
    return { sent, message };
  });

/* -------------------------------------------------------------------------- */
/* "The bus is here" — the attendant's tap at a child's stop                  */
/* -------------------------------------------------------------------------- */

/** One tap is enough: a second tap from the same bus is ignored this long. */
export const ARRIVAL_REPEAT_MS = 2 * 60_000;

/**
 * The attendant taps "Bus is here" beside a waiting child when the bus is at
 * that child's house. It is not a boarding and it does not change the pupil's
 * place on the ride: it only tells that one family to come to the door.
 */
export const notifyBusArrival = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        tripId: z.string().uuid(),
        memberId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const mine = await callerOrg(supabaseAdmin, context.userId);
    if (!mine) return { sent: 0, reason: "not_found" as const };

    const { data: trip } = await supabaseAdmin
      .from("bus_trips")
      .select("id, org_id, bus_id, direction, status")
      .eq("id", data.tripId)
      .maybeSingle();
    if (!trip || trip.org_id !== mine.org_id || trip.status !== "in_transit")
      return { sent: 0, reason: "no_ride" as const };
    if (!(await isCrewOrAdmin(supabaseAdmin, context.userId, trip.bus_id)))
      return { sent: 0, reason: "not_found" as const };

    const [{ data: bus }, { data: member }] = await Promise.all([
      supabaseAdmin.from("buses").select("bus_number").eq("id", trip.bus_id).maybeSingle(),
      supabaseAdmin
        .from("members")
        .select("id, org_id, full_name, bus_id, parent_link_token")
        .eq("id", data.memberId)
        .maybeSingle(),
    ]);
    // Only a child on this ride's bus can be announced from this ride.
    if (!member || member.org_id !== trip.org_id || member.bus_id !== trip.bus_id)
      return { sent: 0, reason: "not_found" as const };

    // A double tap (or two crew phones) must not buzz the family twice.
    const since = new Date(Date.now() - ARRIVAL_REPEAT_MS).toISOString();
    const { data: recent } = await supabaseAdmin
      .from("transport_notices")
      .select("id")
      .eq("trip_id", trip.id)
      .eq("member_id", member.id)
      .eq("kind", "bus_arriving")
      .gte("created_at", since)
      .limit(1)
      .maybeSingle();
    if (recent) return { sent: 0, reason: "recent" as const };

    const short = member.full_name.split(" ")[0] || member.full_name;
    const busLabel = bus?.bus_number ? `Bus ${bus.bus_number}` : "the bus";
    const message =
      trip.direction === "to_home"
        ? `The bus is here with ${short}. Please come to the door to collect them from ${busLabel}.`
        : `The bus is here for ${short}. Please send them out, ${busLabel} is waiting.`;

    const { data: notice, error } = await supabaseAdmin
      .from("transport_notices")
      .insert({
        org_id: trip.org_id,
        branch_id: mine.branch_id,
        bus_id: trip.bus_id,
        trip_id: trip.id,
        member_id: member.id,
        guardian_id: null,
        kind: "bus_arriving",
        message,
      })
      .select("id")
      .single();
    if (error || !notice) {
      // The unique index makes a second tap from another phone lose cleanly.
      if (error?.code === "23505") return { sent: 0, reason: "recent" as const };
      console.error("[bus] could not record arrival notice", error);
      return { sent: 0, reason: "error" as const };
    }

    const { deliverArrivalNotice } = await import("./bus-email.server");
    const sent = await deliverArrivalNotice({
      id: notice.id,
      org_id: trip.org_id,
      member_id: member.id,
      message,
    });
    if (sent > 0) return { sent, reason: "sent" as const, message };

    // A family can switch these heads-ups off on their own, separately from
    // boarding and drop-off alerts. Say so, so the crew does not keep tapping.
    if (member.parent_link_token) {
      const [{ parentAlertPrefs }, { alertAllowed }] = await Promise.all([
        import("./push-notifications.server"),
        import("./alert-prefs"),
      ]);
      const prefs = await parentAlertPrefs(member.parent_link_token);
      if (!alertAllowed(prefs, "bus_approaching"))
        return { sent: 0, reason: "muted" as const, message };
    }
    return { sent: 0, reason: "unreachable" as const, message };
  });

/* -------------------------------------------------------------------------- */
/* Driver emergency and tamper alerts                                         */
/* -------------------------------------------------------------------------- */

export const alertFleet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        busId: z.string().uuid(),
        tripId: z.string().uuid().nullable().optional(),
        kind: z.enum(["driver_emergency", "driver_logout", "driver_tamper"]),
        lat: z.number().nullable().optional(),
        lng: z.number().nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const mine = await callerOrg(supabaseAdmin, context.userId);
    if (!mine) return { alerted: false };

    const [{ data: bus }, { data: org }] = await Promise.all([
      supabaseAdmin
        .from("buses")
        .select(
          "id, org_id, branch_id, bus_number, plate_number, route_axis, driver_name, driver_phone",
        )
        .eq("id", data.busId)
        .maybeSingle(),
      supabaseAdmin
        .from("organizations")
        .select(
          "id, name, admin_email, emergency_phone, emergency_phone_enc, plan, trial_ends_at, paid_until",
        )
        .eq("id", mine.org_id)
        .maybeSingle(),
    ]);
    const { decryptOrgRow } = await import("@/lib/contact-crypto.server");
    const orgDecrypted = org ? decryptOrgRow(org) : null;
    if (!bus || !orgDecrypted || bus.org_id !== orgDecrypted.id) return { alerted: false };
    if (!(await isCrewOrAdmin(supabaseAdmin, context.userId, bus.id))) return { alerted: false };

    const at = timeText(new Date().toISOString());
    const where =
      data.lat != null && data.lng != null
        ? ` Last location: https://maps.google.com/?q=${data.lat},${data.lng}`
        : "";
    const driver = bus.driver_name || "The driver";
    const message =
      data.kind === "driver_emergency"
        ? `DRIVER EMERGENCY on Bus ${bus.bus_number} at ${at}. ${driver} pressed the emergency button.${where}`
        : data.kind === "driver_tamper"
          ? `DRIVER TAMPER on Bus ${bus.bus_number} at ${at}. The bus device reported a problem with the ride.${where}`
          : `BUS DEVICE OFFLINE: the Bus ${bus.bus_number} login signed out at ${at}${data.tripId ? " during a ride" : ""}.${where}`;

    const { data: notice, error } = await supabaseAdmin
      .from("transport_notices")
      .insert({
        org_id: orgDecrypted.id,
        branch_id: bus.branch_id,
        bus_id: bus.id,
        trip_id: data.tripId ?? null,
        member_id: null,
        guardian_id: null,
        kind: data.kind,
        message,
      })
      .select("id")
      .single();
    if (error || !notice) console.error("[bus] could not record fleet alert", error);

    if (!notice) return { alerted: false };
    const { deliverFleetNotice } = await import("./fleet-alert.server");
    const result = await deliverFleetNotice({
      id: notice.id,
      org_id: orgDecrypted.id,
      bus_id: bus.id,
      kind: data.kind,
      message,
    });
    return { alerted: result.emailed || result.whatsapped, ...result, message };
  });

/* -------------------------------------------------------------------------- */
/* A bus that has gone quiet                                                  */
/* -------------------------------------------------------------------------- */

/** A ride with no position for this long is treated as a problem. */
const OFFLINE_AFTER_MIN = 10;

/**
 * Watches every ride in progress for this school. A bus that stops reporting
 * its position, or a ride whose device was switched off, is an alert for the
 * office. One alert per ride, never a stream of them.
 */
export const checkBusHealth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: unknown) =>
      z
        .object({})
        .optional()
        .parse(input ?? {}) ?? {},
  )
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const mine = await callerOrg(supabaseAdmin, context.userId);
    if (!mine) return { alerted: 0 };
    const { data: admin } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin")
      .maybeSingle();
    if (!admin) return { alerted: 0 };

    const { data: trips } = await supabaseAdmin
      .from("bus_trips")
      .select("id, bus_id, started_at, last_ping_at, buses(bus_number, driver_name, login_active)")
      .eq("org_id", mine.org_id)
      .eq("status", "in_transit")
      .limit(50);
    if (!trips?.length) return { alerted: 0 };

    const now = Date.now();
    const { deliverFleetNotice } = await import("./fleet-alert.server");
    let alerted = 0;

    for (const trip of trips) {
      const bus = trip.buses as {
        bus_number: string;
        driver_name: string | null;
        login_active: boolean;
      } | null;
      const started = trip.started_at ? new Date(trip.started_at).getTime() : now;
      const last = trip.last_ping_at ? new Date(trip.last_ping_at).getTime() : started;
      const silentMin = Math.floor((now - last) / 60_000);
      if (silentMin < OFFLINE_AFTER_MIN) continue;

      const { data: existing } = await supabaseAdmin
        .from("transport_notices")
        .select("id")
        .eq("trip_id", trip.id)
        .eq("kind", "driver_offline")
        .limit(1)
        .maybeSingle();
      if (existing) continue;

      const message =
        bus?.login_active === false
          ? `BUS TAMPER: the Bus ${bus?.bus_number ?? ""} login was switched off during a ride at ${timeText(new Date().toISOString())}.`
          : `BUS OFFLINE: Bus ${bus?.bus_number ?? ""} has not reported its position for ${silentMin} minutes during a ride.`;

      const { data: notice } = await supabaseAdmin
        .from("transport_notices")
        .insert({
          org_id: mine.org_id,
          branch_id: mine.branch_id,
          bus_id: trip.bus_id,
          trip_id: trip.id,
          member_id: null,
          kind: "driver_offline",
          message,
        })
        .select("id")
        .single();
      if (!notice) continue;

      await deliverFleetNotice({
        id: notice.id,
        org_id: mine.org_id,
        bus_id: trip.bus_id,
        kind: "driver_offline",
        message,
      });
      alerted++;
    }
    return { alerted };
  });

/* -------------------------------------------------------------------------- */
/* Trip start warm-up for bus parents (morning pickup only)                    */
/* -------------------------------------------------------------------------- */

export const notifyTripStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        tripId: z.string().uuid(),
        busId: z.string().uuid(),
        orgId: z.string().uuid(),
        direction: z.enum(["to_school", "to_home"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const mine = await callerOrg(supabaseAdmin, context.userId);
    if (!mine || mine.org_id !== data.orgId) return { sent: 0 };

    const { data: trip } = await supabaseAdmin
      .from("bus_trips")
      .select("id, bus_id, org_id")
      .eq("id", data.tripId)
      .maybeSingle();
    if (!trip || trip.org_id !== data.orgId || trip.bus_id !== data.busId) return { sent: 0 };
    if (!(await isCrewOrAdmin(supabaseAdmin, context.userId, trip.bus_id))) return { sent: 0 };

    // The start-of-ride notice follows the ride's own task: the morning ride
    // tells parents boarding has begun, the afternoon ride tells them drop-off
    // has begun. The wording is chosen per direction, never shared.
    const event = data.direction === "to_school" ? "bus_coming" : "bus_dropoff";

    // Claim the ride before any push leaves, so a retry or a second crew phone
    // cannot buzz every family twice.
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from("bus_trip_announcements")
      .insert({ trip_id: data.tripId, kind: event })
      .select("trip_id")
      .maybeSingle();
    if (claimError?.code === "23505" || !claimed) return { sent: 0, already: true };

    const { data: org } = await supabaseAdmin
      .from("organizations")
      .select("id, name")
      .eq("id", data.orgId)
      .maybeSingle();

    const { data: pupils } = await supabaseAdmin
      .from("members")
      .select("id, full_name, parent_link_token")
      .eq("bus_id", data.busId)
      .eq("org_id", data.orgId);

    // One query for every app link instead of one per pupil.
    const tokenByMember = new Map<string, string>();
    const ids = (pupils ?? []).map((p) => p.id);
    if (ids.length) {
      const { data: tokens } = await supabaseAdmin
        .from("parent_pwa_tokens")
        .select("member_id, pwa_token")
        .in("member_id", ids);
      for (const row of tokens ?? []) {
        if (row.member_id && row.pwa_token) tokenByMember.set(row.member_id, row.pwa_token);
      }
    }

    const { sendPushToParents, eventPush } = await import("./push-notifications.server");
    // One preferences read and one device read for the whole bus, then a small
    // number of sends in flight. A single slow phone no longer delays the rest.
    const targets = (pupils ?? [])
      .filter((p) => p.parent_link_token)
      .map((p) => {
        const token = tokenByMember.get(p.id);
        const url = token ? `/parent/app/${token}` : "/parent/app";
        return {
          parentLinkToken: p.parent_link_token!,
          category: "ride_updates" as const,
          payload: {
            ...eventPush(org?.name, p.full_name, event),
            icon: "/icons/icon-192x192.png",
            tag: `trip-start-${data.tripId}-${p.id}`,
            data: { type: event, url },
          },
        };
      });
    const sent = await sendPushToParents(targets);
    return { sent };
  });
