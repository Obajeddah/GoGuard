# GoGuard Audit & Handover Note

Date: 2026-12-05. Scope: school admin, gate scanner, bus app, parent app, connectivity (polling, realtime, notifications, email, mappings), PWA install identity. Typecheck (`tsc --noEmit`) and the full suite (`vitest run`, 258/258) pass on the current tree; nothing below was exercised in a browser or on a device.

## What is verified

- `npx tsc --noEmit` exits 0; `npx vitest run` 258/258.
- PWA manifest switching in `src/routes/__root.tsx`: parent/bus/guard each get their own manifest and `application-name`/`apple-mobile-web-app-title`.
- Realtime broadcast channel (`src/lib/realtime.server.ts` + `src/hooks/use-parent-live.ts`) with 60s parent poll as fallback.
- Email dispatch via two cron endpoints (`/api/cron/send-emails`, `/api/cron/instant-emails`).
- Growth partner phases 1-4 plus bank verification committed and pushed (`51f7b69`).

## Broken / inconsistent

1. **Duplicate scanner routes.** `/scanner` (`src/routes/_authenticated/scanner.tsx`, 24 lines, no service worker, no install guide) and `/gate-scanner` (`src/routes/_authenticated/gate-scanner.tsx`) both render `GateScanner`. Navigation (`app-shell.tsx`), access control (`src/lib/access.ts`), and the intelligence knowledge base all route to `/scanner`, but only `/gate-scanner` registers `/guard-sw.js` and gets `/guard-manifest.json` (the `__root.tsx` `phoneApp` check only matches `/_authenticated/gate-scanner`). Result: installing from the nav path yields the full GoGuard app, not "GoGuard Guard", and no offline cache. Fix: consolidate on one route (prefer `/gate-scanner`) and update nav/access/knowledge, or make `/scanner` register the guard SW and select the guard manifest.
2. **Service-worker cache clobbering.** Each SW's `activate` deletes every cache whose name is not its own (`goguard-bus-v1`, etc.). With bus/guard/parent SWs on one origin, installing or updating one wipes the others' offline caches. Fix: scope cleanup to the app's own cache-name prefix.
3. **Parent realtime is best-effort.** If the Supabase broadcast REST call fails, the parent app waits up to 60s (`use-parent-hub.ts` `refetchInterval: 60_000`) before refreshing. Acceptable, but the broadcast REST endpoint depends on `SUPABASE_SERVICE_ROLE_KEY` being present server-side; if it is missing, realtime silently no-ops.
4. **Email delivery is cron-driven, not automatic.** Both `/api/cron/send-emails` and `/api/cron/instant-emails` must be scheduled externally with `Authorization: Bearer $LOVABLE_CRON_SECRET`. If they are not scheduled, no email leaves the system. `RESEND_API_KEY`/`EMAIL_FROM` (or `EMAIL_API_URL`) must be set.
5. **Partner notifications SQL is new and unapplied.** `supabase/partner-notifications.sql` was just added; it must be applied to the database for partner dashboard/notifications to stay in step. It is not part of `drizzle/migrations/`.
6. **Admin family inbox state is client-only.** Read/unread/archive live in `localStorage` (`goguard_admin_family_inbox_*`), so they do not sync across browsers/admins. This matches the parent app pattern but is a known limitation.
7. **Em dashes remain outside partner copy.** The cleanup touched partner/auth/growth files only; `bus-email.server.ts`, `finance.functions.ts`, `fleet.tsx`, `admin.payouts.tsx`, `admin.tsx`, etc. still contain em dashes. Fine if the rule is partner copy only; otherwise a global pass is needed.
8. **Growth partner phases 2-4 are untestable locally.** `PAYSTACK_SECRET_KEY` and `RESEND_API_KEY` are unset, so transfers and payout emails cannot be exercised.
9. **No PWA/SW/manifest tests.** The suite is unit-level; install identity and offline behaviour are unverified.
10. **Scanner UX inconsistency.** `/scanner` has no `InstallGuide` and no SW; `/gate-scanner` has both. Users landing on `/scanner` get a weaker experience.

## What is left / not done right

- Apply `supabase/partner-notifications.sql` to the database.
- Set `RESEND_API_KEY`, `EMAIL_FROM`, `PAYSTACK_SECRET_KEY` and schedule both cron endpoints.
- Consolidate the two scanner routes and fix nav/access/knowledge references.
- Scope SW cache cleanup to each app's own prefix.
- Visual/device QA of PWA install identity (bus vs guard vs parent) - not performed.
- RLS/branch-isolation audit across schools and branches - not performed.
- Clean-install rehearsal on an empty staging database - not performed.
- Multi-child family and guardian-invite mapping audit - not performed.

## Recommended next steps (ordered)

1. Consolidate `/scanner` -> `/gate-scanner` (update `app-shell.tsx`, `access.ts`, `intelligence/knowledge.ts`) and verify guard manifest/SW on the single route.
2. Make each SW delete only caches matching its own name prefix.
3. Apply `partner-notifications.sql` to staging, then production.
4. Set secrets (`RESEND_API_KEY`, `EMAIL_FROM`, `PAYSTACK_SECRET_KEY`) and schedule both cron endpoints.
5. Trigger a payout request and confirm the alert reaches `goguard00@gmail.com`.
6. Fund a Paystack test transfer and verify `transfer.success`/`transfer.failed` webhook handling and retry.
7. Device QA: install each PWA from its own page and confirm name/icon/start URL and offline open.
8. Run an RLS audit for school/branch data isolation before any multi-tenant rollout.
