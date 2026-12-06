// Server-only: tell a family's open app that something just happened.
//
// Postgres change feeds are filtered by row-level security, and a parent app
// signs in with the public key, so those events never reached the phone. A
// broadcast is sent by the server instead, over the one channel named after
// that family's private link, so it arrives in milliseconds and cannot be seen
// by another family.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { mapWithConcurrency } from "./concurrency";

/** The channel a family's app listens on. The token is the secret. */
export const familyTopic = (pwaToken: string) => `parent-family-${pwaToken}`;

/** What the app listens for. One event name keeps the client side simple. */
export const FAMILY_EVENT = "family-changed";

async function broadcast(topic: string): Promise<void> {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) return;
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        messages: [{ topic, event: FAMILY_EVENT, payload: { at: Date.now() } }],
      }),
    });
    if (!response.ok) {
      console.warn(`[realtime] broadcast rejected (${response.status})`);
    }
  } catch (error) {
    // A missed nudge is not a missed notification: the app still polls, and the
    // push and email have already gone out.
    console.warn("[realtime] broadcast failed", error);
  }
}

/**
 * Where a notification for this child should open: their own app link, with the
 * tab (and child) that shows what just happened.
 */
export async function familyAppUrl(
  memberId: string | null | undefined,
  query = "",
): Promise<string> {
  if (!memberId) return `/parent/app${query}`;
  const { data } = await supabaseAdmin
    .from("parent_pwa_tokens")
    .select("pwa_token")
    .eq("member_id", memberId)
    .maybeSingle();
  return data?.pwa_token ? `/parent/app/${data.pwa_token}${query}` : `/parent/app${query}`;
}

/**
 * Nudges every phone that has this family's app open: the parent's own phone
 * and the guardian's phone that joined with the invite link are one family, so
 * what one of them does (marking a child absent, say) must show on the other
 * within a second instead of waiting for its next poll.
 */
export async function pingFamily(memberId: string | null | undefined): Promise<void> {
  if (!memberId) return;
  const { data: anchor } = await supabaseAdmin
    .from("members")
    .select("parent_link_token, parent_email_hash")
    .eq("id", memberId)
    .maybeSingle();

  // Every child on the same link is the same family, and a sibling may be the
  // one the phone signed in through.
  const ids = new Set<string>([memberId]);
  if (anchor?.parent_link_token) {
    const { data } = await supabaseAdmin
      .from("members")
      .select("id")
      .eq("parent_link_token", anchor.parent_link_token);
    for (const row of data ?? []) ids.add(row.id);
  }
  if (anchor?.parent_email_hash) {
    const { data } = await supabaseAdmin
      .from("members")
      .select("id")
      .eq("parent_email_hash", anchor.parent_email_hash);
    for (const row of data ?? []) ids.add(row.id);
  }

  const { data: tokens } = await supabaseAdmin
    .from("parent_pwa_tokens")
    .select("pwa_token")
    .in("member_id", [...ids]);

  const topics = new Set<string>();
  for (const row of tokens ?? []) if (row.pwa_token) topics.add(familyTopic(row.pwa_token));
  await Promise.all([...topics].map((topic) => broadcast(topic)));
}

/**
 * The same nudge for many children at once. A whole-school note used to call
 * `pingFamily` per pupil, which meant two extra queries and one broadcast per
 * family. This resolves every sibling link and token in a handful of queries,
 * then broadcasts with a small number of requests in flight.
 */
export async function pingFamilies(memberIds: readonly string[]): Promise<void> {
  const seeds = [...new Set(memberIds.filter(Boolean))];
  if (!seeds.length) return;

  const { data: anchors } = await supabaseAdmin
    .from("members")
    .select("parent_link_token, parent_email_hash")
    .in("id", seeds);

  const links = new Set<string>();
  const hashes = new Set<string>();
  for (const row of anchors ?? []) {
    if (row.parent_link_token) links.add(row.parent_link_token);
    if (row.parent_email_hash) hashes.add(row.parent_email_hash);
  }

  const ids = new Set<string>(seeds);
  const linkList = [...links];
  for (let i = 0; i < linkList.length; i += 500) {
    const { data } = await supabaseAdmin
      .from("members")
      .select("id")
      .in("parent_link_token", linkList.slice(i, i + 500));
    for (const row of data ?? []) ids.add(row.id);
  }
  const hashList = [...hashes];
  for (let i = 0; i < hashList.length; i += 500) {
    const { data } = await supabaseAdmin
      .from("members")
      .select("id")
      .in("parent_email_hash", hashList.slice(i, i + 500));
    for (const row of data ?? []) ids.add(row.id);
  }

  const topics = new Set<string>();
  const allIds = [...ids];
  for (let i = 0; i < allIds.length; i += 500) {
    const { data: tokens } = await supabaseAdmin
      .from("parent_pwa_tokens")
      .select("pwa_token")
      .in("member_id", allIds.slice(i, i + 500));
    for (const row of tokens ?? []) if (row.pwa_token) topics.add(familyTopic(row.pwa_token));
  }

  await mapWithConcurrency([...topics], 10, (topic) => broadcast(topic));
}

/** Nudges an app when the caller already holds its token. */
export async function pingToken(pwaToken: string | null | undefined): Promise<void> {
  if (!pwaToken) return;
  await broadcast(familyTopic(pwaToken));
}
