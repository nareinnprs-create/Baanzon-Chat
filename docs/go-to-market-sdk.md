# Go-to-market, SDK and marketplace monetization (G4-G6, wave 5)

Status date: 2026-12-26. Scope: code-side artifacts and operator checklists for
G4-G6. No npm publish, live billing provider, marketplace escrow or payout
provider was configured here; those remain external/operator steps.

## 1. Packaging and positioning

Baanzon Chat is an India-first assistant platform with role packs (student,
medical, engineering, research, founder, SME), a Public API (`/api/v1`) and a
zero-dependency JavaScript/TypeScript SDK in `sdk/baanzon-chat`.

| Surface               | Audience                           | Entry point                                                | Monetization                                                                       |
| --------------------- | ---------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Web/PWA app           | Students, families, SMEs, founders | `/`, role workspaces                                       | INR plans via UPI (`india_payment`, `india_credit_grant`)                          |
| Public API            | Developers and product teams       | `/api/v1` (API keys, usage records)                        | Metered `usage_records` + admin rollup (`GET /api/admin/usage`)                    |
| SDK                   | JS/TS integrators                  | `sdk/baanzon-chat` (`BaanzonClient`, webhook verification) | Same Public API key + metering path                                                |
| Templates library     | All roles                          | `/api/india/templates`                                     | Opt-in credit guard `template.apply`                                               |
| Indian app connectors | SMEs and institutions              | `/api/india/india-connectors`                              | Opt-in credit guard `connector.execute`; live execution needs provider credentials |
| Expert marketplace    | Learners and SMEs                  | `/api/india/marketplace/experts`                           | Booking lead + payment/payout ledger (D15 stream)                                  |

### Launch segments (operator-owned GTM)

1. **Campus and exam prep (student/college plans)**: daily/weekly/monthly
   student plans, college cohort and seat packs. Primary channels: college
   partnerships, referral codes (`BZ...`), localized templates.
2. **SME productivity**: GST invoice, udhaar ledger, expense OCR and WhatsApp
   copilot. Primary channels: CA/consultant partners, connector catalogue.
3. **Research and founder tools**: thesis chapters, literature matrix, business
   plan/DPR, scheme matching. Primary channels: incubators and university cells.
4. **Developer API/SDK**: Public API keys, streaming chat, files, batches,
   webhooks. Primary channels: docs, SDK README, sample integrations.

No paid ad spend, CRM, pricing page experiments or partner contracts are in
this repository; those are operator decisions.

## 2. SDK package state (G5)

`sdk/baanzon-chat` is a publishable zero-dependency ESM package with TypeScript
declarations:

- `package.json`: `exports` for `.` and `./package.json`, `types`, `files`,
  `sideEffects: false`, `repository`/`homepage`/`bugs`, `keywords`,
  `publishConfig.access = public`, Node >= 18, MIT license.
- `src/index.js` + `src/index.d.ts`: `BaanzonClient` (models, chat completions
  incl. streaming, files, webhooks, batches, usage), `BaanzonError`,
  `verifyWebhookSignature`, `parseSSEBlocks`, `streamChat`.
- `scripts/pack-check.mjs` (`npm run pack:check`): verifies metadata and that
  every packaged/exported file exists. It does **not** create a tarball or
  publish.
- `test/sdk.test.js`: Node built-in test runner suite (`npm test`).

**Manual publish sequence (external, operator-approved):**

```bash
cd sdk/baanzon-chat
npm test
npm run pack:check
npm pack --dry-run
# only after npm org/token + operator approval:
npm publish --access public
```

External blockers before publishing: npm organisation/scope decision (current
name `baanzon-chat` is unscoped), npm token/2FA ownership, final public docs URL,
and a support/security contact. The package is not published by this repository.

## 3. API monetization and metering (G4)

- Public API requests can write usage records (`usage_records`) through the
  existing API key / usage path; admins read per-tenant rollups from
  `GET /api/admin/usage` (gated by `ACCESS_ADMIN` + `READ_USAGE`) and the
  Enterprise → Usage analytics panel.
- India credit consumption emits `india.<action>` usage records (scope `user`,
  unit `credit`) when enforcement is enabled and the guarded action succeeds:
  `india.invoice.create`, `india.expense.from_bill`, `india.whatsapp.copilot`,
  `india.udhaar.reminder`, `india.connector.execute`, `india.template.apply`,
  `india.marketplace.booking` (route-wired) and the student/research actions
  once their route wiring lands (see `docs/india-billing-compliance.md` §9).
- Plan credits are recorded as `india_credit_grant` rows. Verified UPI plan
  payments create an idempotent `source: 'payment'` grant linked to the payment
  id; operator/plan activations and renewals use `grantIndiaPlanCredits` /
  `renewIndiaPlan` (internal helpers, not a public route).
- Pricing catalogue lives in `INDIA_PAYMENT_PLANS` (`student`, `family`, `sme`,
  `group`, `college`; daily/weekly/monthly/annual/pack). There is no live
  recurring auto-debit; renewals are manual/operator or PSP-webhook work.

## 4. Marketplace monetization (G6)

Current code-side state in `packages/api/src/india/commerce/marketplace.ts` and
the India marketplace routes:

- Experts are static seed profiles with INR prices; ratings are user-scoped.
- Bookings snapshot `priceInr`, start as `requested` with `paymentStatus:
'unpaid'` and `leadStatus: 'new'`; booking lifecycle transitions and
  cancellation/reschedule are implemented in the marketplace module.
- The legacy booking route in `api/server/routes/india/commerce.js` is wrapped
  by the opt-in credit guard (`marketplace.booking`, 5 credits by default) when
  enforcement is enabled; with enforcement off behaviour is unchanged.
- Booking status/payment-status/lead-status HTTP endpoints and the marketplace
  payout ledger are owned by the parallel D15 stream (new marketplace route
  file); this wave deliberately does not edit `marketplace.ts` or that route.
- Payout ledger design to keep consistent: record expert payable entries with
  `{ bookingId, expertId, amountInr, platformFeeInr, status:
'pending'|'approved'|'paid'|'reversed', referenceId, createdAt, paidAt }`,
  expose user-scoped booking status endpoints and operator-only payout status
  updates, and never mark `paid` without a PSP/bank reference. GST/TDS
  treatment of expert payouts needs a CA/legal decision (external).

**Honest gap:** there is no live escrow, PSP split payout, invoice for expert
services or automated refund/chargeback flow. Marketplace revenue is not
collected automatically today.

## 5. Funnel instrumentation

- `GET /api/admin/usage` groups metered keys (including `india.*`) by key,
  scope and unit; Enterprise → Usage analytics filters by date, key and scope.
- Enterprise → System status (`GET /api/admin/status`, `ACCESS_ADMIN` +
  `READ_CONFIGS`) shows secret-free configuration readiness (UPI configured,
  India enforcement enabled, SCIM/retention/Langfuse/Meilisearch configured) so
  GTM demos do not promise features that are off in that deployment.
- Referral summary (`GET /api/india/payments/referrals`) exposes pending vs
  rewarded counts; referral rewards currently credit only the applicant ledger.

## 6. External / operator checklist

| Item                                                      | Owner                  | State                          |
| --------------------------------------------------------- | ---------------------- | ------------------------------ |
| npm scope/token + `npm publish` for SDK                   | operator               | external (not published)       |
| Live UPI / PSP credentials + verify webhook               | operator               | external                       |
| WhatsApp / Telegram / OCR / LLM credentials               | operator               | external                       |
| Marketplace payout provider and CA advice on fees/TDS/GST | operator/legal         | external                       |
| Pricing page, support contact, public docs URL            | operator               | external                       |
| Recurring plan auto-renewal / dunning                     | engineering + operator | gap (manual renew helper only) |

## 7. S-31 SDK publish security checklist (operator, before `npm publish`)

The package is **not published** by this repo. Before any publish:

1. **Name/scope and ownership:** decide scoped name (e.g.
   `@baanzon/chat` or `@opraiz/baanzon-chat`) so an unscoped `baanzon-chat`
   cannot be typosquatted/owned by someone else; create the npm org with
   owner + maintainer accounts; enable 2FA (required for publish) on every
   maintainer; use a granular publish token scoped to the package only and
   store it in the operator secret store/CI secret, never in `.env` or shell
   history.
2. **Provenance / publish path:** publish from a clean checkout of the
   released tag in CI with `npm publish --provenance --access public` (public
   GitHub repo + npm provenance) or from an isolated machine; never publish
   from a dirty working tree. Verify `git status --short` is empty and the tag
   commit matches the reviewed head.
3. **Content audit:** run `npm test`, `npm run pack:check`, `npm pack --dry-run`
   in `sdk/baanzon-chat`; inspect the file list - only `package.json`, `src/`,
   `README.md`, `LICENSE` and declared files; no `.env`, test fixtures with
   tokens, source maps or internal URLs. `files` in `package.json` must stay an
   explicit allowlist.
4. **Dependency hygiene:** the SDK is zero-dependency; keep it that way unless
   reviewed. `npm audit --omit=dev --json` in the SDK must report 0
   high/critical; do not bundle server code or keys.
5. **Secrets / examples:** confirm examples use placeholders (`bz_live_...`,
   `https://baanzonchat.opraiz.com`), no real API keys, webhook secrets, JWT or
   internal hostnames. Grep the packed tarball for `secret`, `token`,
   `password`, `BEGIN PRIVATE KEY`.
6. **Security contact / disclosure:** publish `security@…` (or
   `SECURITY.md`) in repo and package README; state supported versions and
   response target; enable npm/GitHub private vulnerability reporting.
7. **License and docs:** MIT `LICENSE` present; README documents API base URL,
   key handling (server-side only, never embed in browser code), webhook
   signature verification (`verifyWebhookSignature`, constant-time, reject
   stale timestamps), retry/rate-limit behavior and error shapes.
8. **Post-publish verification:** on a clean machine `npm view <pkg> dist.tarball`,
   install the exact version, run the README quickstart with a test key, verify
   `npm audit signatures`/provenance attestation, and record the version +
   tarball SHA-512 in the release log.
9. **Unpublish/deprecate plan:** never unpublish a version consumers may use;
   ship a patch and `npm deprecate` the bad version; rotate any leaked key
   immediately and revoke the publish token.

Operator/security sign-off (name, date, version, tarball hash) is required in
the release record before the first public publish; no automated publish
workflow exists in this repo.
