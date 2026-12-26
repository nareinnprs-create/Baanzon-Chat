# Wave 6 code limits: workflow durability/approvals, nested handoff, live Redis soak

Updated: 2026-12-27. Scope: code-side C13/C14/C15 follow-ups only; no Runpod/deploy
changes and no commit.

## C13 — Durable workflow control/checkpoints and approval audit

### Durable control state and checkpoints

`packages/api/src/workflows/controllerStore.ts` now keeps a durable
`WorkflowControlRecord` per `(userId, runId)` alongside the TTL liveness key:

- Fields: `state` (`queued | running | paused | awaiting_approval | completed |
  failed | cancelled`), `ownerId`, `requestedAction`, `pendingApproval`, and
  `checkpoint` (`steps`, `variables`, `nextStepId`, `updatedAt`).
- **Redis persistence** (default when Redis clients are supplied): JSON records
  are stored under `<channel>:state:<userId>:<runId>` with `SET` and no TTL.
  Registration keys remain TTL hints only.
- **Injected durable store**: `createWorkflowControllerStore({
  durableStore })` / `createRedisWorkflowControllerStore({ durableStore })`
  accepts a `WorkflowControlDurableStore` (`save` / `get` / optional `delete`),
  so a Mongo-backed adapter can be supplied without changing the store.
- Store surface adds `hasLocal`, `saveState`, `saveCheckpoint`, `getState`, and
  `recover(userId, runId, controller)`.
- **Crash recovery/stop**: when no local controller and no live registration
  exist for a non-terminal durable record, control actions are persisted as
  `requestedAction` and accepted (`true`). `recover()`/`register()` re-attaches
  a controller and applies any recorded action (`cancel`, `pause`, `resume`,
  `approve`, `reject`) before clearing it.
- **Engine wiring** (`api/server/services/Workflows/engine.js`):
  `runs.transition` persists control state/checkpoint; `runs.recordStep` merges
  the step result into the durable checkpoint. Cross-replica `cancel` now also
  settles the run row as `cancelled` and `pause`/`resume` persist the run status
  when the caller is not the owner replica. `recoverDetachedRun` applies a
  durable `cancel`/`pause`/`resume` request to the run row.

Known limits: `approve`/`reject` requested while the owner replica is gone are
persisted durably but `recoverDetachedRun` does not re-launch the engine from
the checkpoint, so an approval decision for a crashed owner still needs the run
to be restarted/recovered from its persisted checkpoint. Redis records have no
retention TTL by design (they outlive the 24h registration key); cleanup is
left to deployment retention.

### Approval audit collection and API

- New data-schemas model `WorkflowApprovalAudit` (collection
  `workflow_approval_audits`, schema/type in
  `packages/data-schemas/src/{schema,types,models}/workflowApproval.ts`) with
  `user`, `runId`, `workflowId`, `stepId`, `decision` (`requested | approved |
  rejected | timed_out`), `reason`, `prompt`, and `at`.
- `recordWorkflowApprovalAudit` / `listWorkflowApprovalAudits` methods added to
  `createWorkflowRunMethods` (`packages/data-schemas/src/methods/workflowRun.ts`).
- `engine.js` `onEvent` records audit rows for `run.approval_requested` and
  `run.approval_resolved` (approved / rejected / timed_out) and mirrors pending
  approval state into the durable control record.
- API: `GET /api/workflows/runs/:runId/approvals` and
  `GET /api/workflows/approvals?runId=...` (`handlers.listRunApprovals`), owner
  scoped via JWT user id.

### Client approval UI

Minimal approval surface in the existing Workflow workspace/route:

- `WorkflowStepType` now includes `approval`; run callbacks/handle add
  `onApprovalRequested`, `onApprovalResolved`, `approve`, and `reject`.
- Reducer state adds `pendingApproval` (`approval_requested` /
  `approval_resolved` actions); `WorkflowRunPanel` renders a pending approval
  section with the prompt and Approve/Reject buttons.
- In-memory executor parks on `approval` steps and resolves via
  `approve()`/`reject()`; `serverExecutor` detects a paused run whose
  `nextStepId` is an `approval` step and posts to
  `POST /api/workflows/runs/:runId/approve` or `/reject` (`{ reason }`).
- Labels added in `labels.ts` with fallbacks (`approvalHeading`,
  `approvalPending`, `approvalApprove`, `approvalReject`).

Known limit: the UI shows approval actions from the run panel only; the editor
now offers an `approval` step type, but there is no dedicated pending-approvals
inbox and the reject button sends no custom reason.

### Tests

- `packages/api/src/workflows/controllerStore.spec.ts` — durable Redis
  state/checkpoint persistence across store instances, crash request recorded
  while owner is gone and applied on `recover()`, injected fake durable store
  save/get/checkpoint/recover, existing multi-replica pub/sub/fail-soft tests.
- `packages/data-schemas/src/methods/workflowRun.spec.ts` — approval audit
  record/list, user scoping, oldest-first ordering, invalid input.
- `api/server/services/Workflows/handlers.spec.js` — approval audit handler
  (params/query, auth, missing runId); existing workflow handler tests.
- `client/src/components/Workflow/__tests__/WorkflowView.spec.tsx` — pending
  approval panel, approve-to-complete, reject-to-fail, injected handle
  approve/reject calls.
- `client/src/components/Workflow/__tests__/serverExecutor.spec.ts` — approval
  step detection and approve/reject endpoint calls.

## C14 — Nested grandchild subagent handoff

- `collectSubagentHandoffTargets` now walks both nested `subagentConfigs` and
  graph-subagent member `agents`, and accepts entries without a `type` (graph
  member `AgentInputs`) by skipping them while still descending.
- `run.ts` builds the shared `handoffTargets` map before subagent configs and
  passes a `registerDiscoveredHandoffTargets` callback through recursive
  `buildSubagentConfigs` / lazy resolver construction. When a lazy child
  resolves its own grandchildren, those descriptors are added to the same Map
  the live hook reads; `from` resolution also falls back to `handoffTargets`
  for nested child agent ids.
- The SDK's child graphs inherit the run's `HookRegistry` and `run_id`, so the
  single run-level `PreToolUse` hook applies to grandchild `subagent` calls; the
  wiring now guarantees their target/source descriptors are present, including
  lazily resolved grandchildren.

Known limit: nested graph members still rely on the SDK propagating the shared
hook registry/run session; no per-child hook registry is attached separately.
The hook still rewrites only the delegated task prompt, not child tool args.

### Tests

- `packages/api/src/agents/subagentHandoff.spec.ts` — grandchild catalog
  (including graph member `agents`) and hook rewrite from child to grandchild;
  lazily discovered target added to the shared map after hook creation.

## C15 — Live Redis soak test

- Added `packages/api/src/collab/redisBridge.live.integration.spec.ts`: runs only
  when `TEST_REDIS_URI` or `REDIS_URI` is set (otherwise `describe.skip`).
  Exercises 3 real ioredis replicas (publisher/subscriber pairs), 60 sequenced
  events round-robin with own-echo suppression, a mid-stream subscriber
  disconnect/reconnect with re-subscribe, duplicate-free delivery assertions,
  and durable replay of missed sequenced events through a hub `loadMissed`
  callback. Fake-bus tests in `redisBridge.spec.ts` remain unchanged.

Known limit: no live Redis server was available in this environment, so the
integration suite compiled and skipped; only the fake-bus suite ran here.

## Verification run

- `packages/data-schemas`: `npm run build` passed; `npx jest
  src/methods/workflowRun.spec.ts --coverage=false --runInBand` — 11 tests passed.
- `packages/api`: `npm run build` passed; focused jest
  (`src/workflows`, `src/agents/subagentHandoff.spec.ts`, `src/collab`,
  `--coverage=false --runInBand`) — 10 passed, 1 skipped (live Redis), 101
  tests passed. `npx tsc --noEmit` reported only pre-existing unrelated errors
  in `files/mediaHandler.spec.ts`, `india/student/importPersistence.ts`, and
  `office/handlers.spec.ts` after fixing the new integration spec import.
- `api`: `npx jest server/services/Workflows
  server/routes/__tests__/collab.redis.spec.js --coverage=false --runInBand
  --no-cache` — 4 suites, 16 tests passed.
- `client`: focused jest for `WorkflowView.spec.tsx` and
  `serverExecutor.spec.ts` (`--coverage=false --runInBand`) — 2 suites, 20 tests
  passed. `npx tsc --noEmit` passed after adding the approval step option/icon
  to `WorkflowEditor.tsx` (that additive editor change was not re-run through
  the slow client jest suite).
- Formatting: prettier + `node scripts/sort-imports.mts` on touched files.

## Honest gaps

- Live Redis soak was not executed (no `REDIS_URI`/`TEST_REDIS_URI` in this
  environment); it is opt-in and skipped by default.
- Approval audit lives in Mongo, but durable control records/checkpoints use
  Redis keys or an injected store; no Mongo adapter for
  `WorkflowControlDurableStore` was added.
- Approve/reject recovery for a crashed owner still requires restarting the
  run from its persisted checkpoint; only cancel/pause/resume are applied
  directly to the run row by `recoverDetachedRun`.
- Client approval UI is panel-only and does not include a reject reason input
  or pending-approvals inbox; the editor exposes the approval step type.
- Data-schemas and packages/api `dist` outputs were rebuilt locally so `api`
  and CJS consumers see the new methods/controller store; no commit was made.

---

# Wave 6 code limits: E1, E7, D15, G1/G2 (Agent E)

Status date: 2026-12-27. Scope: student import persistence, bank DPR DSCR/repayment,
marketplace manual settlement/payout transitions, atomic credit debits and credit
lifecycle helpers/endpoints. No commit, no deploy, no Runpod changes, no live provider
credentials. Files owned by other agents (memory/notifications/search, workflows/collab/
agents, office/deepResearch/files/media, datalab/canvas/artifacts, admin) were not touched.

## E1 - Student timetable/attendance import persistence

- **New module `packages/api/src/india/student/importPersistence.ts`**:
  - `persistStudentImport({ db, userId, parsed, now? })` writes:
    - each parsed timetable row as an `india_timetable` IndiaRecord (`id`, `importId`, `importedAt` + entry fields),
    - each parsed attendance row as an `india_attendance` IndiaRecord,
    - one `india_student_import` history row with format/kind/counts/skipped/warnings, `matchedCourseIds`, `updatedCourseIds`, `unmatchedAttendance` and timestamp.
  - Matching semester courses (`india_course`) by normalized code or name (case-insensitive, trimmed): attendance rows update `attendancePresent`/`attendanceTotal` through `normalizeSemesterCourse`, returning `updatedCourses` with computed `attendancePercent`; unmatched attendance codes are reported.
  - `listStudentTimetable({ db, userId })` and `listStudentImportHistory({ db, userId })` read persisted rows.
  - Exported from `packages/api/src/india/student/index.ts`.
- **Routes `api/server/routes/india/student.js`**:
  - `POST /student/import` now parses, persists and returns the persisted result (`importId`, `historyId`, entries with ids, `updatedCourses`, `matchedCourseIds`, `unmatchedAttendance`) while keeping the existing `format/kind/timetable/attendance/skipped/warnings` fields.
  - `GET /student/timetable` -> `{ entries }`.
  - `GET /student/import/history` -> `{ history }`.
- **Tests**: `packages/api/src/india/student/importPersistence.spec.ts` (persist rows/history, code+name matching updates, unmatched rows, validation); `api/server/routes/india/student.test.js` (import updates course attendance, summary reflects it, timetable/history GET routes).
- **Honest gaps**: one IndiaRecord per imported row (no bulk batch document); re-importing appends new rows and overwrites course attendance with the latest matching attendance row (no replace/rollback semantics); no `GET /student/attendance` endpoint; CSV parser still single-line quoted fields only; course listing cap 200.

## E7 - Bank DPR DSCR, interest/repayment estimate and financial export

- **`packages/api/src/india/research/founderDpr.ts`**:
  - New `estimateBankDprLoan({ financials, loanAmountInr?, interestRatePct?|annualInterestRatePct?, tenureMonths?, moratoriumMonths? })`:
    - defaults: loan amount = funding ask, 11.5% p.a. reducing balance, 60-month tenure, 6-month interest-only moratorium (principal deferred; EMIs over remaining months), all recorded in `assumptions`.
    - monthly amortization produces year-wise opening balance, principal, interest, debt service, closing balance, EBITDA, DSCR and `dscrComfortable` (>= 1.5x); plus monthly EMI, moratorium monthly interest, total interest/repayment, average/minimum DSCR and year.
  - `generateBankDpr` now returns `loanEstimate` and expanded `financialSummary` (`loanAmountInr`, `annualInterestRatePct`, `tenureMonths`, `moratoriumMonths`, `monthlyEmiInr`, `year1DebtServiceInr`, `year1Dscr`, `averageDscr`, `minimumDscr`, `totalInterestInr`, computed `dscrNote`). New `dscr_statement` section added to every bank template with bank-specific guidance; `loan_requirement_repayment` and `financial_projections` include the estimated repayment/DSCR table.
  - Financial model export: CSV columns extended with `principal_inr,interest_inr,debt_service_inr,dscr`; JSON export includes `loanEstimate`; `exportFinancialModel({ financials, loan?, loanEstimate?, format? })` and `exportFinancialModelFromInput(input)` accept loan term overrides. `POST /founder/financials/export` forwards loan fields from the request body.
- **Tests**: `packages/api/src/india/research/founderDpr.spec.ts` (bank sections/DSCR output, zero-interest/zero-loan/moratorium math, CSV/JSON export columns and loan overrides); `depthHandlers.spec.ts` existing export handler test still passes.
- **Honest gaps**: deterministic planning estimate only, not a lender CMA/EMI sanction schedule; ignores taxes, depreciation, working capital interest, GST and subsidy; DSCR can be negative when projected EBITDA is negative (shown honestly, not clamped); no Excel/CMA export format; generated DPR persistence unchanged (`india_bank_dpr`).

## D15 - Marketplace manual settlement and payout transitions

- **`packages/api/src/india/commerce/marketplace.ts`**:
  - Payout statuses extended: `not_configured`, `pending`, `approved`, `paid`, `failed`, `cancelled`; `INDIA_EXPERT_PAYOUT_TRANSITIONS` / `canTransitionExpertPayout` enforce `pending -> approved -> paid|failed` (plus `failed -> pending` retry, pending/not_configured cancellation); same-status updates are idempotent.
  - `settleIndiaExpertBookingPayment({ db, userId, bookingId, body: { paymentRef?, note? }, now? })`: user-scoped ownership via booking lookup; rejects cancelled/refunded bookings; marks `paymentStatus: 'paid'`, `paymentProvider: 'manual'`, `paymentRef`, `paidAt`, moves payout to `pending`; conditional update (`updateIndiaRecordIf`) when the record has `paymentStatus`; idempotent for already-paid bookings (conflicting `paymentRef` returns 409); writes `india_marketplace_audit` record and best-effort usage record (`createUsageRecord` when present).
  - `updateIndiaExpertPayoutStatus({ db, userId, bookingId, body: { payoutStatus, payoutRef?, note? }, now? })`: requires paid booking, validates transitions, requires `payoutRef` to mark paid, sets `payoutApprovedAt`/`payoutPaidAt`/`payoutFailedAt`/`payoutFailureReason`/`payoutRef`, conditional update, idempotent repeats, audit + best-effort usage record.
  - Payout ledger entries expose approved/failed timestamps/reasons; summary adds `approvedCount/approvedInr/failedCount/failedInr` alongside existing counts.
- **Routes `api/server/routes/india/marketplace.js`**:
  - `POST /marketplace/bookings/:id/settle` -> manual mark-paid.
  - `PATCH /marketplace/bookings/:id/payout/status` -> payout transition.
- **Client**:
  - `shared/api.ts`: `settleBookingPayment`, `updateBookingPayoutStatus`.
  - `ExpertsWorkspace.tsx`: "Mark paid (manual)" action, payout status badge, "Approve payout", "Payout reference" input + "Mark payout paid", "Mark payout failed".
- **Tests**: `packages/api/src/india/commerce/marketplace.spec.ts` (manual settlement idempotency/conflicts/ownership/audit+usage; payout transition guards, approve/paid/failed/retry, ledger summary); route wiring in `api/server/routes/india/marketplace.test.js`; client coverage in `commerceWorkspaces.spec.tsx`.
- **Honest gaps**: no live payment/payout PSP; "operator" endpoints are still user-scoped with the user's JWT (no admin/operator role gate in this router - add RBAC before exposing to staff); no marketplace booking refund route beyond existing status/cancel updates; failed payout retry exists in API (`failed -> pending`) but the client only offers approve/paid/failed buttons; audit records are best-effort writes (settlement state is not rolled back if audit write fails); no payout tax/TDS handling.

## G1/G2 - Atomic credit debits and credit lifecycle

- **Atomic debit (`packages/api/src/india/commerce/credits.ts`)**:
  - New `india_credit_balance` per-user balance record (`INDIA_CREDIT_BALANCE_KIND`). Before each debit the guard reconciles the record to the derived ledger balance (`computeIndiaCreditBalance`) with compare-and-set (`updateIndiaRecordIf`), checks available credits, creates the usage row, then debits with a CAS loop (`balance: current -> current - credits`). If the CAS fails because funds were consumed, the usage row is conditionally refunded (`committed -> refunded`) and 402 `insufficient_credits` is returned. This prevents concurrent overdraw with stores supporting `updateIndiaRecordIf`; stores without it keep the previous optimistic path.
  - Duplicate first-charge initialization collapses onto the oldest balance record (no unique index on IndiaRecord).
- **Lifecycle (`packages/api/src/india/commerce/lifecycle.ts`)**:
  - Recurring plan subscriptions stored as `india_credit_subscription`: `enrollIndiaPlanSubscription` (rejects no-expiry packs, dedupes same plan, 409 on a different active plan), `listIndiaPlanSubscriptions`, `cancelIndiaPlanSubscription` (idempotent, ownership-checked).
  - `runIndiaPlanRenewals({ db, userId, now?, maxAttempts?, renew? })`: processes due `active`/`dunning` subscriptions, grants renewal credits idempotently per subscription+cycle via `renewIndiaPlan` (or injected `renew` hook), advances `nextRenewalAt`/`renewalCount`; failures increment `dunningAttempts`, set `status: 'dunning'` with retry `nextRenewalAt` +24h, and `status: 'suspended'` at `maxAttempts` (default 3); recovery resets attempts. Designed to be invoked per user by an existing scheduler; no external payment provider is called.
  - `reverseIndiaCreditGrant({ db, userId, grantId, reason?, now? })`: conditionally revokes a granted credit (`status: 'revoked'`, `revokedAt`, `revokedReason`), idempotent, ownership-checked.
  - `reverseIndiaPaymentCredits({ db, userId, paymentId, reason?, now? })`: conditionally marks a paid payment `refunded`, revokes payment-linked grants, reverses rewarded referrals tied to that payment (`status: 'reversed'`, `reversedAt`, `reversalReason`); idempotent repeat calls also reconcile any remaining grant/referral reversals; rejects pending payments with 409.
- **Routes `api/server/routes/india/commerce.js`**:
  - `GET /payments/subscriptions`, `POST /payments/subscriptions`, `POST /payments/subscriptions/:id/cancel`, `POST /payments/renewals/run`, `POST /payments/refunds`, `POST /payments/grants/:id/reverse`.
- **Tests**: `packages/api/src/india/commerce/lifecycle.spec.ts` (concurrent debit overdraw prevention + reconciliation, subscription enroll/cancel, renewal success/idempotency/cycle advance, dunning/suspension/recovery, payment refund reversal with grants+referrals, grant reversal); `credits.spec.ts` updated conditional-refund assertion; route wiring in `api/server/routes/india/commerce.test.js`.
- **Honest gaps**: atomic debit relies on a read-then-create balance record (no Mongo transaction/unique index); stores without `updateIndiaRecordIf` still use the optimistic fallback; derived balance/list caps remain 200 rows per kind; the balance record can lag derived balance between debits (reconciled on next debit) and is not used by balance-reporting functions; renewal scheduler wiring is a per-user helper/endpoint only (no global user scan method added to data-schemas); renewals do not collect money (no PSP), dunning uses a fixed 24h retry interval and does not send notifications; refund reversal is full-payment only (no partial refunds) and can leave a negative derived balance if credits were already spent (no debt/clawback handling); lifecycle endpoints are user-scoped (operator/admin RBAC to be added before staff use).

## Files changed (this agent)

- `packages/api/src/india/student/importPersistence.ts` (new), `importPersistence.spec.ts` (new), `index.ts`
- `packages/api/src/india/research/founderDpr.ts`, `founderDpr.spec.ts`, `handlers.ts`
- `packages/api/src/india/commerce/credits.ts`, `credits.spec.ts`, `marketplace.ts`, `marketplace.spec.ts`, `payments.ts`, `lifecycle.ts` (new), `lifecycle.spec.ts` (new), `index.ts`
- `api/server/routes/india/student.js`, `student.test.js`, `marketplace.js`, `marketplace.test.js`, `commerce.js`, `commerce.test.js`
- `client/src/components/India/shared/api.ts`, `client/src/components/India/commerce/ExpertsWorkspace.tsx`, `client/src/components/India/__tests__/commerceWorkspaces.spec.tsx`
- `docs/wave6-code-limits.md` (appended this section; workflow/Redis section above preserved)

## Verification

- `packages/api`: `npx jest src/india/student src/india/research src/india/commerce src/india/business --runInBand --coverage=false` -> 17 suites, 177 tests passed before the final marketplace spec additions; `marketplace.spec.ts` re-run after adding manual settlement/payout tests -> 1 suite, 13 tests passed; `importPersistence.spec.ts` -> 1 suite, 2 tests passed.
- `api`: `npx jest server/routes/india/student.test.js server/routes/india/marketplace.test.js server/routes/india/commerce.test.js server/routes/india/research.test.js --runInBand --coverage=false` -> 4 suites, 26 tests passed (after rebuilding `packages/api` dist because route tests resolve `@librechat/api`; `packages/data-schemas` was also built because its dist was absent in this workspace).
- `client`: `npx jest src/components/India/__tests__/commerceWorkspaces.spec.tsx --runInBand --coverage=false` -> 1 suite, 5 tests passed.
- Prettier + `node scripts/sort-imports.mts` applied to touched source files.
- `packages/api` `npm run build` passed (~262s) and `packages/data-schemas` `npm run build` passed (~19s); no full repo suite or client production build was run.
- Typecheck: full `packages/api` `tsc --noEmit` reported only pre-existing/other-agent errors after fixing the `importPersistence.ts` cast errors; a standalone strict check of the changed source files (`importPersistence.ts`, `credits.ts`, `marketplace.ts`, `lifecycle.ts`, `payments.ts`, `founderDpr.ts`) passed with no diagnostics. Spec standalone check showed only `~/...` alias resolution errors.

## Honest gaps / notes

- No commit was created (per instructions); branch remains `b1` on top of `857ae7ed2` plus these uncommitted changes.
- `docs/approval-batch-2026-12-26.md` was already modified by another agent and was left untouched.
- All external/live-provider items remain external: live UPI/PSP/marketplace payouts, messaging/OCR/LLM credentials, CA/legal/tax review, human translation review, pod/deploy.
- `packages/api` dist was rebuilt so API route tests could resolve the new `@librechat/api` exports; if another workspace cleans/rebuilds concurrently, rerun `npm run build` in `packages/api` before running `api` route tests.
