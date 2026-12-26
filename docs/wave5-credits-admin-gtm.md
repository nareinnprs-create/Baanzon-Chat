# Wave 5 — Credits/entitlements, admin depth and GTM/SDK artifacts

Status date: 2026-12-26. Scope: G1/G2 remaining India credit guard depth, N
admin surfaces, G4-G6 GTM/SDK/payout code-side artifacts. No commit, no deploy,
no Runpod changes, no npm publish.

## 1. G1/G2 — India credits, grants and atomic-enough debits

### Actions and costs

`packages/api/src/india/commerce/credits.ts` now defines default opt-in costs
for:

| Action                   | Default credits | Wiring                                                                                            |
| ------------------------ | --------------- | ------------------------------------------------------------------------------------------------- |
| `invoice.create`         | 5               | existing business handler                                                                         |
| `expense.from_bill`      | 5               | existing business handler (OCR path)                                                              |
| `whatsapp.copilot`       | 2               | existing business handler                                                                         |
| `udhaar.reminder`        | 1               | existing business handler                                                                         |
| `connector.execute`      | 2               | `api/server/routes/india/commerce.js` (`POST /india-connectors/:provider/execute`)                |
| `template.apply`         | 1               | `api/server/routes/india/commerce.js` (`POST /templates/:id/apply`)                               |
| `marketplace.booking`    | 5               | `api/server/routes/india/commerce.js` legacy booking route (`POST /marketplace/experts/:id/book`) |
| `student.exam.generate`  | 3               | defined in guard/costs; route file owned by parallel E-stream, not edited                         |
| `student.exam.attempt`   | 1               | defined in guard/costs; route file owned by parallel E-stream, not edited                         |
| `research.paper.create`  | 2               | defined in guard/costs; route file owned by parallel E-stream, not edited                         |
| `research.business_plan` | 5               | defined in guard/costs; route file owned by parallel E-stream, not edited                         |

Enforcement stays **off by default** (`india.enforcement.enabled` /
`INDIA_ENFORCEMENT_ENABLED`). When off, the new route wrapper is a passthrough
and writes no ledger/usage rows. When on, errors remain
`402 { code: 'insufficient_credits', action, requiredCredits, balance }` and
`403 { code: 'plan_not_eligible', action, plan }`.

### Route helper and wiring

- `createIndiaCreditEnforcement({ db, env, config })` builds `resolvePlan`
  (from `db.getUserById`, cancelled/expired -> `free`) and `recordUsage`
  (from `db.createUsageRecord`, key `india.<action>`, unit `credit`).
- `runIndiaCreditedAction({ db, userId, action, enforcement, metadata, config,
execute })` charges before `execute`, records usage on success, refunds on
  failure and rethrows. `api/server/routes/india/commerce.js` now loads
  `configMiddleware`, passes `req.config?.india` and wraps connector execute,
  template apply and the legacy marketplace booking route. `marketplace.ts`
  and the parallel `api/server/routes/india/marketplace.js` were not touched.
- Student/research route files (`api/server/routes/india/{student,research}.js`)
  and their `packages/api/src/india/{student,research}` modules were left
  untouched because another wave-5 agent owns them; the helper is exported so
  they can be wrapped with one call per action.

### Atomic-enough debits

- `IndiaStore` gained optional `updateIndiaRecordIf(userId, kind, id, expected,
patch)`; implemented in `packages/data-schemas/src/methods/india.ts` as a
  `findOneAndUpdate` with `data.<field>` equality filters (and re-exported via
  `api/models` automatically).
- Guard refunds use compare-and-set `expected { status: 'committed' }`, so a
  debit can be refunded at most once even if two refund paths race. Stores
  without the method keep the old read-then-update fallback.
- `verifyIndiaUpiPayment` uses compare-and-set `pending -> paid`; a concurrent
  duplicate verification returns the already-paid payment without re-running
  referral rewards or grants. Debit still remains optimistic (pre-check,
  insert, re-check, conditional refund), not a Mongo transaction/unique debit
  index; heavy concurrent traffic can false-deny rather than overdraw.

### Plan grants and renewals

- New kind `india_credit_grant` (`packages/api/src/india/commerce/payments.ts`):
  `grantIndiaPlanCredits(...)` grants plan/custom credits idempotently per
  `source + referenceId`; `renewIndiaPlan(...)` resolves a catalogue plan and
  grants its credits with expiry (daily 1d, weekly 7d, monthly 30d, annual
  365d, pack no expiry). Both are internal helpers, **not public routes**,
  because they do not collect payment themselves.
- Verified plan payments create a `source: 'payment'` grant linked to the
  payment id. `computeIndiaCreditBalanceBreakdown` excludes paid payments
  already covered by a payment-linked grant so credits are not double counted;
  legacy paid payments without a grant still count.
- `getIndiaPaymentCredits` now also returns `grants`.

## 2. N — Admin status surface

- New handler `packages/api/src/admin/status.ts`:
  `summarizeAdminConfigStatus` returns a whitelisted, secret-free config
  summary; `createAdminStatusHandlers` returns overall `ok|degraded`, database
  ping result, time/uptime/version/environment and the config summary. Failed
  pings/config reads degrade cleanly (never 500 for a down database).
- New route `api/server/routes/admin/status.js` mounted at `/api/admin/status`
  in `api/server/index.js` + `api/server/routes/index.js`, gated by
  `requireJwtAuth` + `ACCESS_ADMIN` + `READ_CONFIGS`.
- New client panel `client/src/components/Enterprise/SystemStatusPanel.tsx`
  wired as Enterprise → **System status** tab (`EnterpriseManagement`, `store`,
  `index`, `i18n.json`, data-provider `useAdminStatusQuery`), with refresh,
  loading, error and empty states. Existing admin users lookup, audit filters
  and usage filters remain unchanged.
- `docs/enterprise-readiness.md` updated with the new surface and wave-5
  verification notes.

## 3. G4-G6 — GTM, SDK and marketplace monetization artifacts

- `docs/go-to-market-sdk.md`: positioning/segments, Public API + `india.*`
  metering, SDK package state, manual publish checklist, marketplace
  monetization/payout ledger design, external/operator blockers.
- `sdk/baanzon-chat/package.json`: publishable metadata (`exports` incl.
  `./package.json`, `files`, `sideEffects`, `keywords`, `repository`,
  `homepage`, `bugs`, `publishConfig.access=public`, `pack:check` script).
  No npm publish was run.
- `sdk/baanzon-chat/scripts/pack-check.mjs`: safe pre-pack check (validates
  metadata/exported files; creates nothing). `sdk/baanzon-chat/README.md`
  documents the manual pack/publish sequence and points to the GTM doc.
- Marketplace payout/status endpoints and `marketplace.ts` belong to the
  parallel D15 stream; this wave only documents the payout ledger contract and
  guards the legacy booking route, avoiding a conflicting duplicate
  implementation. `docs/india-billing-compliance.md` §9/§10 updated for the
  expanded guard, grants, atomicity and honest gaps.

## 4. Files changed (this wave, this agent)

Code/tests:

- `packages/api/src/india/commerce/{credits.ts,credits.spec.ts,errors.ts,payments.ts}`
- `packages/api/src/admin/{index.ts,status.ts,status.spec.ts}`
- `packages/data-schemas/src/methods/india.ts`
- `api/server/routes/india/{commerce.js,commerce.test.js}`
- `api/server/routes/admin/{status.js,status.test.js}`
- `api/server/routes/index.js`, `api/server/index.js` (admin status mount only)
- `client/src/data-provider/Enterprise.ts`
- `client/src/components/Enterprise/{SystemStatusPanel.tsx,EnterpriseManagement.tsx,store.ts,index.ts,i18n.json,__tests__/EnterprisePanels.spec.tsx}`
- `sdk/baanzon-chat/{package.json,README.md,scripts/pack-check.mjs}`

Docs:

- `docs/go-to-market-sdk.md` (new)
- `docs/wave5-credits-admin-gtm.md` (this file, new)
- `docs/india-billing-compliance.md`
- `docs/enterprise-readiness.md`

## 5. Verification

- `packages/api`: `npx jest src/india/commerce/credits.spec.ts src/india/commerce/payments.spec.ts src/india/business/business.spec.ts src/admin/status.spec.ts --runInBand --coverage=false` — 4 suites, 69 tests passed.
- `api`: `npx jest server/routes/admin/status.test.js server/routes/admin/usage.test.js server/routes/admin/audit.test.js server/routes/india/commerce.test.js --runInBand --coverage=false --no-cache` — 4 suites, 24 tests passed (run after `packages/api` build, since the route tests resolve `@librechat/api`).
- `client`: `npx jest src/components/Enterprise/__tests__/EnterprisePanels.spec.tsx --runInBand --coverage=false` — 1 suite, 15 tests passed.
- `sdk/baanzon-chat`: `npm test` — 5 tests passed; `npm run pack:check` passed (no tarball/publish).
- `packages/api`: `npm run build` passed (86s) so route tests could resolve the new exports.
- `packages/api` `npx tsc --noEmit -p packages/api/tsconfig.json`: no diagnostics in files changed here; workspace run reports pre-existing errors in other agents' files (`agents/run.ts`, `agents/subagentHandoff.spec.ts`, `india/research/*.spec.ts`, `india/student/importPresets.ts`, `office/handlers.spec.ts`).
- `client` `npx tsc --noEmit -p client/tsconfig.json`: only pre-existing/other-agent error in `client/src/components/Chat/Messages/Content/Parts/Attachment.tsx` (`file_id` on `TAttachment`); no diagnostics in files changed here.
- `packages/data-schemas/src/methods/india.ts` has no dedicated Mongo spec run here; compare-and-set path is covered by the in-memory store in `credits.spec.ts`, and the implementation mirrors `updateIndiaRecord` with equality filters.
- Prettier and `scripts/sort-imports.mts` run on touched source files.

## 6. Honest gaps

- Student exam generate/attempt and research paper/business-plan routes are not
  gated yet because their route/module files are owned by the parallel E-stream
  in this wave; actions/costs/helper are ready.
- Marketplace status/payment/payout HTTP routes from the parallel D15 stream are
  not gated by this wave; no live escrow/PSP payout/refund flow exists.
- Debit remains optimistic (not transactional/unique-indexed); very heavy
  concurrent paid usage can false-deny and 200-row listing caps can undercount
  large ledgers.
- Renewals are internal helpers only; no recurring auto-debit, dunning or
  automatic refund reversal for referral rewards.
- SDK is not published to npm; npm scope/token, support contact and public docs
  URL are operator/external steps. Live UPI/PSP, messaging/OCR/LLM credentials
  and CA/legal payout-tax advice remain external.
