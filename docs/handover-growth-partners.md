# Growth Partner handover: payout, rewards and tasks

This note continues the four phase build agreed after the verification pass.
Phase 1 is finished and checked. Phases 2, 3 and 4 are now implemented and checked locally; they have not been pushed.

## What the verification found

- Tasks: admin tasks in `/growth/admin/tasks` do reach `/growth/tasks`, because
  `listMyTasks` reads `marketer_id = my profile id OR marketer_id IS NULL`.
  Problems: submission status is stored on the shared task row, so one partner
  submitting a broadcast task changes it for everyone, and reviewing a
  submission never moves the task on.
- School rewards: the admin form never sends `organization_id`, so the partner
  page always shows `-` for the school. Reward money never reaches
  `pending_commission_naira`, so it cannot be withdrawn.
- Request payout: only inserts a `payout_requests` row. No email was sent and
  no Paystack transfer existed anywhere in the codebase. An admin had to press
  Approve, then Mark paid.
- Live data at the time: 2 approved partners, 0 tasks, 0 rewards, 0 payouts,
  0 commission rows.

## Phase 1 (done): alert email on payout request

- `src/lib/partner-support.ts` holds the single support address,
  `goguard00@gmail.com`. `partner-account.functions.ts` now imports it instead
  of keeping its own copy.
- `src/lib/payout-email.ts` builds the alert: partner name, code, email,
  amount, bank, account number, account name, partner note and a link to
  `/growth/admin/payouts`.
- `requestPayout` in `src/lib/marketer.functions.ts` now selects
  `marketer_id` and `email`, and after the row is inserted sends the alert to
  the GoGuard inbox. The send is wrapped: a mail failure is logged and the
  partner still gets their request.
- Important: the email only leaves when `EMAIL_FROM` plus `RESEND_API_KEY` (or
  `EMAIL_API_URL`) are set. `.env` currently has neither, so in development the
  send is skipped.

Checks run: `npx tsc --noEmit` exit 0, `npx vitest run` 258 of 258 passed.

## Phase 2 (next): school rewards read the school and count as commission

1. Add an admin server function, for example `listMarketerSchools`, in
   `marketer.functions.ts`. Admin only, takes `marketerId`, returns
   `organizations` where `referred_by_marketer_id = marketerId`.
2. In `growth.admin.rewards.tsx`, add a required school select loaded from that
   function, and send `organizationId` with `createSchoolSizeReward`. The
   validator already accepts `organizationId`, only the form is missing it.
   Disable the create button when the partner has no school.
3. In `updateSchoolSizeRewardStatus`, act on transitions only:
   - to `approved`: add `reward_amount_naira` to `pending_commission_naira` and
     `total_commission_naira`, and insert a `marketer_commissions` row with
     `commission_type = 'bonus'` (the check constraint allows new, renewal,
     bonus, clawback), `status = 'pending'` and `payment_reference = 'reward:<id>'`
     as the idempotency key.
   - to `paid`: deduct from pending and set the linked ledger row to `paid`.
   - to `cancelled`: reverse the credit and mark the ledger row `clawed_back`.
   Use `Math.max(0, ...)` like `clawbackCommission` does.
4. On the partner rewards page, label the total as reward value and point to
   Wallet and the payout section, since approved rewards now form part of the
   pending balance.

## Phase 3 (after that): approval triggers the Paystack transfer

1. Migration `drizzle/migrations/0028_growth_payout_transfers.sql`, additive
   only, adding to `payout_requests`: `transfer_recipient_code`,
   `transfer_code`, `transfer_reference`, `transfer_status`, `transfer_error`,
   `transfer_attempted_at`, plus an index on `transfer_reference`. Apply it with
   the Supabase Management API (`SUPABASE_ACCESS_TOKEN` is set in the shell).
2. Extend `src/lib/paystack.server.ts` with bank lookup, recipient creation
   (`POST /transferrecipient`), transfer start (`POST /transfer`) and
   `GET /transfer/verify/<reference>`. Resolve the free text bank name from
   Wallet against Paystack's bank list by normalised name, and return a clear
   error naming the expected bank when there is no match.
3. `approvePayout` becomes approve and pay: set `approved`, create or reuse the
   recipient, start a transfer with a stable reference such as
   `po_<payout id>`, store the codes and status, and mark the payout paid only
   when Paystack confirms. On a failed attempt keep the payout `approved`,
   store `transfer_error`, and let the admin retry.
4. Add a retry function that first verifies an existing reference before
   starting a new transfer, and handle `transfer.success` and `transfer.failed`
   in `src/lib/paystack-webhook.ts` and the webhook route so the payout settles
   without a page open.
5. Admin page: rename the action to Approve and pay, show transfer status and
   error per row, and keep Mark paid as the manual fallback.
6. `PAYSTACK_SECRET_KEY` is not set in `.env` here, so the transfer path will
   report that it is not configured until the key is added. Transfers must also
   be enabled on the Paystack account, and the first transfer may need a
   dashboard OTP.

## Phase 4 (last): per partner task status

1. `listMyTasks`: return `my_submission_status`, `my_submission_at` and
   `my_review_notes` from the partner's latest submission for each task.
2. `submitTask`: stop writing the shared `marketer_tasks.status`. Refuse a
   second submission while one is pending, and allow a resubmission after a
   rejection.
3. `reviewSubmission`: for a task assigned to one partner, set it to
   `completed` on approval and back to `open` on rejection, with
   `completed_at`. Leave broadcast tasks alone.
4. `createTask` with no partner: fan out a notification to every approved
   partner, because the `notify_partner` trigger skips a null id.
5. `/growth/tasks`: show the partner's own status chip (open, waiting for
   review, approved, rejected with notes) and hide the submit form when it is
   not their turn.

## Checks before handing back

`npx tsc --noEmit` and `npx vitest run` (currently 258 passing). Re-run both
after each phase. Do not deploy to Netlify and do not push or publish without
explicit approval. No em dashes in partner copy.
