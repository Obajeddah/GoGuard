# GoGuard production audit — 2026-12-05

Scope: every flow that carries a message or a child between school, parent, bus and
gate — school → parent, parent → school, parent → bus, scanner → school,
scanner → bus, bus → school — plus the database, RLS, cron and delivery plumbing
behind them. Target scale: **1,000 schools / 100,000 pupils**.

Baseline at time of audit: `tsc --noEmit` clean, `vitest run` 275/275, production
build succeeds. The ride-direction work described at the end is committed as
`97615ec`. Nothing below was exercised against a live Supabase/Resend/VAPID
project; findings marked **verify** need staging credentials.

Severity: **P0** = data loss / broken in production / security hole; **P1** =
degrades or duplicates under load, or loses a message on a recoverable failure;
**P2** = scale/operational debt; **P3** = polish.

---

## P0 — fix before any 1,000-school rollout

### P0-1. Nothing in the repo schedules the email crons

- Evidence: `src/routes/api/cron/send-emails.ts`, `src/routes/api/cron/instant-emails.ts`,
  `netlify.toml` (no `[functions."…"] schedule`), `README.md:28`,
  `docs/audit-handover.md:18`.
- Both endpoints require `Authorization: Bearer $LOVABLE_CRON_SECRET`. If no
  external scheduler calls them, queued gate mail, ride mail, admin alerts, trial
  reminders and intelligence retention **never run**. The instant path covers the
  first gate scan only; retries and the outbox depend entirely on cron.
- At 100k pupils a missed schedule is an unbounded backlog, not a delay.
- Fix: add a real schedule (Netlify scheduled functions, Supabase `pg_cron` +
  `pg_net`, or a GitHub Action with the secret), alarm on `pending > threshold`
  and on `last successful run > 2× interval`.

### P0-2. Migration drift breaks siblings and parent RLS on a fresh database

- `drizzle/migrations/0017_parent_pwa_and_instant_emails.sql:4` creates
  `members.parent_link_token` **UNIQUE**, but `registration.functions.ts:228`
  deliberately reuses one token for every child in a family. The repair exists
  only in `supabase/parent-link-and-contacts-fix.sql`, which is **not** in the
  Drizzle chain. A fresh/staging DB fails the second sibling with `23505` and
  rolls the whole registration back.
- `0017:40` and `0018:26,31` build RLS on `primary_email = auth.email()`. Once
  contact encryption is on, `primary_email` is empty and the plaintext column is
  no longer authoritative, so the parent push-subscription policies can deny the
  very parents they are meant to serve. **Verify on staging.**
- Fix: move the unique-drop and the encrypted-contact policy rewrite into a
  numbered migration; add a migration smoke test on an empty database.

### P0-3. Anonymous rate limiting is per-instance and fail-open

- `src/lib/rate-limit.server.ts:16-21` states storage is process memory; limits
  are per warm instance. `checkRequestLimit` returns `ALLOWED` when the IP header
  is missing (`:98-105`) or the store throws (`:107-115`).
- On serverless/multi-instance, a scripted attacker rotates instances and gets
  N× the budget. OTP, registration, pass and bus-token lookups are the exposed
  anonymous surfaces. The 40-then-429 smoke result only proves one instance.
- Fix: shared counter (Postgres table or Upstash/Redis) keyed by IP + route +
  token hash; fail **closed** for write buckets, keep reads fail-open; add a
  per-token OTP attempt counter in the database (currently OTP verification has
  no attempt limit — `parent-pwa.functions.ts:678`).

### P0-4. Bus push functions authorize the org, not the crew

- `bus-notify.functions.ts:56` (`notifyRideEvent`) checks only
  `trip.org_id === mine.org_id`; `:182` (`notifyBusArrival`) checks org and
  `in_transit` but not `is_bus_crew`/`can_operate_trip`; `:442`
  (`notifyTripStart`) checks only `mine.org_id === data.orgId`.
- Any authenticated member of a school (guard, another driver, an admin on a
  different bus) can trigger pushes for any trip/bus in that org. Repeated calls
  re-push because dedupe is only the client-side `tag`; there is no DB-level
  once-per-trip/per-pupil record for trip-start.
- `notifyBusArrival`'s double-tap guard (`:201`) is a read-then-insert race, so
  two crew phones can both pass it.
- Fix: require `is_bus_crew(auth.uid(), trip.bus_id)` (or admin) server-side in
  all three; add a unique `(trip_id, member_id, kind)` row for trip-start and
  arrival, insert with `on conflict do nothing` before sending.

### P0-5. Email delivery is not idempotent under partial failure or parallel cron

- `email-dispatch.server.ts:86-113` records deliveries only after **all**
  messages in a notice succeed. A partial failure retries the whole notice and
  re-mails recipients who already got it.
- Gate logs (`:196-224`), admin notices (`:270-295`) and bus emergencies
  (`:299-324`) have **no atomic claim**. Only ride notices claim via
  `claimNotice` (`:254`). Two cron workers, or a cron plus the inline sender, can
  pick the same rows and double-send.
- Fix: claim every source row with `update … set emailed_at = now() where id = ?
and emailed_at is null returning id` before sending; record per-recipient
  delivery inside the same transaction/after each send, not after the batch.

---

## P1 — will hurt at scale or lose messages on recoverable failures

### P1-1. Ride notices are marked handled before email eligibility is known

- `bus-email.server.ts:119` claims `emailed_at`, then `:160` returns early when
  `emailAllowed` is false (lapsed plan, missing provider, no address). The
  release path (`:222`) only runs when a send was attempted.
- Consequence: a school that lapses and later pays, or a provider that is
  misconfigured for a day, permanently loses those ride emails. The phone push
  still goes out, but email never retries.
- Fix: claim **after** `emailAllowed`, or release the claim when
  `!emailAllowed`; keep the deliberate "no address on file" case claimed.

### P1-2. Mail adapter has no timeout, retry or batching

- `email.server.ts:50-69`: one `fetch` per recipient (`to: [mail.to]`), no
  `AbortSignal`/timeout, no retry/backoff. A slow provider stalls the whole
  sequential dispatch loop; a hung socket holds a function open.
- At 1,000 schools × several recipients per event this is the throughput ceiling.
- Fix: per-request timeout, bounded retry with jitter, provider batch endpoint
  where available, and a concurrency cap (e.g. 5-10 in flight) instead of pure
  serial sends.

### P1-3. Push fan-out is serial and re-derives VAPID per device

- `push-notifications.server.ts:312-323` awaits `sendWebPush` per subscription;
  `:108-125` re-derives the public key and calls `setVapidDetails` on every send;
  `:323` writes `last_used_at` per device.
- A single dead endpoint (timeout) stalls every later device in the loop. At
  100k pupils × multiple devices, one event can exceed the function budget.
- Fix: build the VAPID context once per process, send with bounded concurrency,
  batch the `last_used_at` update, and treat provider 429/5xx with backoff.

### P1-4. Instant-email queue has no dead-letter or alert

- `instant-email.server.ts:163` stops selecting at `attempts < 3`; `:470-485`
  increments and moves on. A message that fails three times disappears silently.
- Fix: `dead_lettered_at` + admin alert/metric; expose queue depth and oldest
  pending age.

### P1-5. `notifyTripStart` is an N+1 with no cap

- `bus-notify.functions.ts:459-475` loads all pupils for the org, then per pupil
  calls `familyAppUrl` (one query) and `sendPushToParent` (one query + device
  loop). A 300-pupil school means 300+ serial round-trips per ride start, twice a
  day, at every school.
- Fix: join the PWA token in the pupil query, group subscriptions by family, and
  fan out with bounded concurrency; or move to a queue worker.

### P1-6. Stale/absent indexes on the parent hot path

- Index inventory shows **no** index on `members(parent_link_token)`,
  `members(parent_email_hash)`, `gate_logs(member_id)`, `pupil_bus_logs(member_id,
timestamp)` or `transport_notices(member_id)`.
- `familyMemberIds` (`parent-pwa.functions.ts:52,61`) and registration
  (`registration.functions.ts:209-223`) scan `members` by link/hash on every
  parent open. `getParentChildStatus` reads `gate_logs`/`pupil_bus_logs` by
  member; `getFamilyInbox` reads `transport_notices` by org+kind.
- At 100k pupils these become sequential scans inside the busiest endpoint.
- Fix (single migration): `members(org_id, parent_link_token)`,
  `members(org_id, parent_email_hash)`, `gate_logs(member_id, timestamp desc)`,
  `pupil_bus_logs(member_id, timestamp desc)`,
  `pupil_bus_logs(trip_id, status)`,
  `transport_notices(member_id, created_at desc)`.

### P1-7. No retention for location history

- `bus_trip_points` grows one row per ping per bus (roughly every 20 s while a
  ride runs) and has no purge job; only `bus_trip_points_trip_idx`. At 1,000
  schools this is the fastest-growing table and it feeds a 10 s fleet poll.
- Fix: partition or delete points older than N days in the cron; keep an
  aggregated daily trail if history is a product requirement.

### P1-8. Push category filter silently fails open

- `parent_alert_prefs` defaults every category on, and `sendPushToParent` falls
  back to "all on" when the table/row is missing. That is the right default, but
  it means a failed prefs read cannot be distinguished from "parent wants
  everything" — and there is no per-family rate limit on pushes.
- Fix: log/metric the fallback; cap pushes per family per hour; make the
  `ride_updates`/`bus_approaching` split explicit in every sender (trip-start now
  uses `ride_updates`, arrival uses `bus_approaching` — confirm both).

---

## P2 — operational / correctness debt

1. **Two scanner routes.** `/scanner` and `/gate-scanner` both render
   `GateScanner`, but only `/gate-scanner` registers `/guard-sw.js` and the guard
   manifest (`__root.tsx` `phoneApp` check). Nav/access point at `/scanner`, so
   the normal path installs the wrong app and has no offline cache.
   (`docs/audit-handover.md:15,24`)
2. **Service-worker cache clobbering.** Each SW's `activate` deletes every cache
   not named its own, so installing bus/guard/parent wipes the others' offline
   caches. Scope cleanup to the app's own prefix. (`audit-handover.md:16`)
3. **Admin family-inbox state is client-only** (`localStorage`), so read/unread
   and archive do not sync across admins or devices. (`audit-handover.md:20`)
4. **`transport_notices` is overloaded** as the bus email outbox, the parent
   inbox, device registry, pass-card store, absence log and school notes. Kinds
   are string prefixes with no constraint; one bad writer can confuse every
   reader. Consider a typed `family_events` table or a `kind` enum + check.
5. **`select("*")` on hot/tenant rows** (`parent-pwa.functions.ts:737`,
   `pickup-watch.server.ts:37`, several finance/marketer paths) pulls encrypted
   and unused columns; replace with explicit column lists.
6. **`getFamilyInbox` loads up to 1,000 families** (`parent-app.functions.ts`)
   and four 30-50 row queries on every open; add pagination/search and an index
   on `(org_id, kind, created_at desc)`.
7. **`sendSchoolNotice` loops pushes serially** and writes `emailed_at` per row
   (`parent-app.functions.ts:1592-1599`); same N+1 shape as trip-start.
8. **`sendSchoolMessage` sets `emailed_at` immediately** (`:728`), so a parent
   message is never emailed to the office — it only appears in the admin inbox.
   Confirm that is intended; if the office expects mail, this silently drops it.
9. **Preview/`/pass/<hash>` returns 500 locally** without backend keys (rate
   limiting still applies). Not a production bug, but it hides UI regressions
   from local QA.
10. **No staging rehearsal on an empty database.** RLS, triggers and the
    migration chain are only proven against an already-patched database.

---

## P3 — polish / wording

- The requested copy was "Bus is Approching" and "Morning Pickup has started
  Onboarding". Production copy is now "Bus is approaching for {child}." and
  "Morning pickup has started. Pupils are boarding now." / "Afternoon drop off
  has started. Pupils are being dropped off now." — correct spelling and
  direction-aware. Call this out to the client so the change is expected.
- Em dashes remain outside partner copy (`bus-email.server.ts`,
  `finance.functions.ts`, `fleet.tsx`, admin pages). Global pass if the rule is
  house-wide.
- `docs/audit-handover.md` and this file should be reconciled into one living
  runbook.

---

## Flow-by-flow result

| Flow                                | Status          | Main risk                                                         |
| ----------------------------------- | --------------- | ----------------------------------------------------------------- |
| School → parent (notices, replies)  | Works           | serial push loop, client-only read state, no email by design      |
| Parent → school (messages, absence) | Works           | parent message never emails office; no inbox pagination           |
| Parent → bus (tracking, arrival)    | Works           | arrival dedupe race; tracking token is the only credential        |
| Scanner → school (gate logs)        | Works           | no atomic claim → duplicate gate mail under parallel cron         |
| Scanner → bus (boarding/drop-off)   | Works           | log insert + notice trigger fine; notice email subject to P1-1    |
| Bus → school (fleet, emergencies)   | Works           | 10 s poll + no point retention; emergency mail no claim           |
| Ride start/end notices              | Fixed this pass | per-direction wording/progress; still no crew authz/dedupe (P0-4) |
| Parent OTP / PWA                    | Works           | no DB attempt cap; per-instance rate limit (P0-3)                 |
| Email outbox / retries              | At risk         | cron unscheduled (P0-1); partial-failure duplicates (P0-5)        |
| Push delivery                       | At risk         | serial fan-out + VAPID per send (P1-3); end-to-end unverified     |

---

## Prioritized upgrade plan

**Before 1,000 schools**

1. Schedule both cron endpoints and alarm on backlog/staleness (P0-1).
2. One migration: drop the `parent_link_token` unique, rewrite encrypted-contact
   RLS, add the six parent-path indexes (P0-2, P1-6).
3. Shared rate limiter + OTP attempt counter, fail closed on writes (P0-3).
4. Crew authorization + DB-level dedupe on all bus push functions (P0-4).
5. Atomic claim on gate/admin/emergency sends; per-recipient delivery records
   (P0-5).
6. Release ride-notice claim when email is not currently allowed (P1-1).

**Then** 7. Timeout/retry/bounded concurrency in the mail adapter (P1-2). 8. VAPID context once per process; concurrent push fan-out; batch
`last_used_at` (P1-3). 9. Dead-letter + metrics for the instant queue (P1-4). 10. Join-based trip-start fan-out; paginate the family inbox (P1-5, P2-6). 11. Location-point retention job (P1-7). 12. Consolidate scanner routes and scope SW cache cleanup (P2-1, P2-2).

**Verification gate**

- Empty-database migration + RLS test.
- Staging end-to-end: gate scan, ride start (both directions), boarding,
  drop-off, arrival tap, school note, parent message, emergency — confirm one
  email and one push per event, with a simulated provider failure and retry.
- Load test the parent status endpoint and trip-start fan-out at 300 pupils.

---

## Phase 1 fixes applied (after the audit)

Code is in this branch; the two migrations still have to be applied to the
production database.

| Audit item                | Fix                                                                                                                                                                                           |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0-1 cron unscheduled     | `0031_schedule_email_crons.sql`: `pg_cron` + `pg_net` call both endpoints every 5 minutes; `email_cron_health` view and `pending` counts in the `/api/cron/send-emails` response.             |
| P0-2 migration drift      | `0030`: drops the `UNIQUE (parent_link_token)` constraint; removes client policies on `parent_pwa_tokens`/`push_subscriptions` (all access is service-role already).                          |
| P0-3 per-instance limiter | Shared `rate_limits` table + `consume_rate_limit()`; `rate-limit.server.ts` calls it asynchronously with the local limiter as fallback. Read budget raised to 600/min to survive carrier NAT. |
| P0-3 OTP guessing         | `otp_attempts` + `otp_locked_until` columns, 5 attempts then a 15-minute lock; `src/lib/otp.ts` + tests.                                                                                      |
| P0-4 bus authz            | `isCrewOrAdmin()` checked in `notifyRideEvent`, `notifyBusArrival`, `notifyTripStart`, `alertFleet`; `checkBusHealth` is admin-only.                                                          |
| P0-4 duplicate pushes     | `bus_trip_announcements` claim for trip start; unique `transport_notices(trip_id, member_id, kind)` for arrival/boarding/drop-off, with `23505` handling.                                     |
| P0-5 duplicate email      | Atomic `emailed_at` claim on gate logs, admin notices and emergencies; per-recipient delivery recorded immediately; instant queue rows leased with `claimed_at`.                              |
| P1-1 lost ride email      | A lapsed plan now returns before the claim, so a recent notice is not marked handled forever.                                                                                                 |

### Apply order

1. Enable `pg_cron` and `pg_net` in Supabase → Database → Extensions.
2. Run `drizzle/migrations/0030_scale_hardening.sql`.
3. Run `drizzle/migrations/0031_schedule_email_crons.sql`.
4. Set the two values (Vault recommended, SQL at the top of 0031):
   `goguard_site_url` = production URL, `goguard_cron_secret` = the same
   `LOVABLE_CRON_SECRET` the app uses.
5. Run `drizzle/migrations/0032_phase2_hardening.sql` (queue dead letters,
   location retention, extended health view).
6. Run `drizzle/migrations/0033_notice_queue_starvation.sql` (only deliverable
   notice kinds are counted/swept, with a partial pending index).
7. Confirm `select * from public.email_cron_health;` shows recent
   `last_dispatch_at` / `last_instant_at`, no unexpected dead letters, and a
   sensible `oldest_pending_at` after five minutes.
8. Deploy the app after setting `LOVABLE_CRON_SECRET` in the host environment.
   The secret must match the Supabase Vault value `goguard_cron_secret`; without
   a redeploy the cron endpoints return `500 Server configuration error` even
   though the schedule is running.
9. When building locally to save build minutes, export the production `VITE_*`
   variables first. `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
   `VITE_TURNSTILE_SITE_KEY` and `VITE_VAPID_PUBLIC_KEY` are baked into the
   client bundle at build time, so `netlify deploy --no-build` cannot add them
   later. Server-only values (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, etc.)
   are read at runtime and do not need a rebuild when they change.
   `netlify env:list` masks secret values; `netlify env:get VITE_...` returns
   the real value for a non-secret variable.

### Verified in production (2026-12-06)

- `POST /api/cron/send-emails` and `POST /api/cron/instant-emails` return `200`
  when called manually and from the scheduled `pg_cron` tick.
- The same endpoints return `401` with no token or a wrong token.
- `cron_runs` and `net._http_response` show a `200` for both endpoints on each
  five-minute tick.
- `/pricing` renders “Book a demo” in the public header and “Pay for …” in the
  calculator; neither the header nor a signed-out payment tap navigates to auth.
- Stale queue rows from Nov 27 – Dec 3 (50 instant-queue rows, 4 deliverable
  notices, 2 emergency alerts, 21 inbox-only school notes) were marked handled
  before the first successful tick, so no days-old alert was mailed.

The instant-email route used to call a TanStack server function from a plain
request handler, which failed in production with `Server function info not
found`; the drain now lives in a plain `processInstantEmailQueueNow()` that the
server function and the route both call.

## Phase 2 fixes applied (P1 + operational debt)

| Audit item                 | Fix                                                                                                                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1-2 mail timeout/retry    | `email.server.ts` adds a 12 s per-attempt timeout, three attempts with jittered backoff, `Retry-After` support and no retry on a bad address.                                                                          |
| P1-2 bounded concurrency   | `concurrency.ts` runs recipients in small worker pools (mail 3, push 5) instead of one serial send per family.                                                                                                         |
| P1-3 VAPID per device      | VAPID details are built once per process (`vapidContext`) instead of re-deriving the key and rewriting `web-push` state for every phone.                                                                               |
| P1-3 serial push fan-out   | `sendPushToParent` sends a parent's devices concurrently and writes `last_used_at` / dead endpoints in one batch update.                                                                                              |
| P1-4 silent queue loss     | `instant_email_queue.dead_lettered_at` + `0032` index; failed rows are dead-lettered after three attempts and counted in `email_cron_health`.                                                                          |
| P1-5 trip-start N+1        | `sendPushToParents` reads preferences and devices for the whole bus in one query each, then fans out with bounded concurrency; `notifyTripStart` uses it.                                                              |
| P1-7 location growth       | `0032` adds `bus_trip_points(recorded_at)` and `prune_bus_trip_points(14 days)`, scheduled daily through `pg_cron` (no-op if the extension is absent).                                                                |
| P1-8 prefs fail-open       | Preference read failures are logged in both the single and batch senders while keeping the documented all-on default.                                                                                                 |
| P2-1 two scanner routes    | `/scanner` and `/gate-scanner` now render the same `GuardApp`, so saving from either installs the guard manifest and offline worker.                                                                                   |
| P2-2 cache clobbering      | Each service worker only deletes its own `goguard-{parent,bus,guard}-*` caches; the shared badge cache is preserved.                                                                                                   |
| P2-6 inbox scale           | `getFamilyInbox` pages the family picker (100 at a time, max 500) with a server-side name/class search; the composer's "all parents" broadcast is resolved server-side so it reaches families beyond the loaded page. |
| P2-7 serial school notices | `sendSchoolNotice` inserts in 500-row chunks, reads devices/preferences once, pushes with bounded concurrency, and marks every row handled in one update.                                                              |
| Outbox starvation          | `0033` filters the email sweep to deliverable notice kinds and adds `transport_notices_pending_idx`, so old inbox-only rows cannot fill every batch and hide ride/office notices behind them.                         |

Verification: `bun run typecheck` clean, `bun x vitest run` 286/286, `bun run build` green.

## Fixed in the previous pass (`97615ec`)

- `tripProgress(states, direction)` counts **picked up** pupils on the morning
  ride (`onboard + dropped`) and **dropped off** pupils on the afternoon ride,
  so the line follows the ride's own task.
- Driver console and fleet live view pass the trip direction.
- `notifyTripStart` sends for both directions with distinct events:
  `bus_coming` ("Morning pickup has started…") and `bus_dropoff` ("Afternoon
  drop off has started…"), and links through `familyAppUrl(memberId)` instead of
  the broken `/parent/app/`.
- The push payload `data.type` now matches the event (it had stayed
  `bus_coming` for the afternoon).
- Tests: `src/test/bus.test.ts` covers pickup progress; full suite 275/275,
  typecheck clean, build green.
