# India billing, referrals and compliance notes (Batch 3, 2026-12-26)

Scope: `packages/api/src/india/commerce/payments.ts`,
`packages/api/src/india/business/{billing,handlers,udhaar,expenses,whatsapp}.ts`,
`api/server/routes/india/{commerce,business}.js`. This document records what is
implemented, what is deliberately minimal, and what needs a live provider or a
qualified professional before production use. It is engineering notes, not legal
or tax advice.

## 1. Plans, referrals and rewards (G3 / H5)

### Plans

`listIndiaPaymentPlans()` (`GET /api/india/payments/plans`) now returns:

| Audience  | Plans                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------- |
| `student` | daily, weekly, monthly, micro-credit pack                                                          |
| `family`  | weekly, monthly, micro-credit pack                                                                 |
| `sme`     | weekly, monthly, micro-credit pack                                                                 |
| `group`   | `group-family-annual` (annual, 9000 credits, up to 6 seats), `group-seat-pack` (no expiry)         |
| `college` | `college-cohort-monthly` (monthly, 10000 credits, up to 30 seats), `college-seat-pack` (no expiry) |

Prices and credit counts are static constants in code. There is no seat-level
allocation, proration, renewal, refund or invoice generation for these plans yet;
the payment creates a UPI intent and credits the purchasing account on verify.

### Referrals

Records live in the existing user-scoped India store under kind `india_referral`:

- `role: 'code'` — one record per user, deterministic code `BZ` + 8 uppercase hex
  characters derived from a SHA-256 of the user id (`getOrCreateReferral`).
- `role: 'applied'` — one record per referral code applied by that user:
  `status: 'pending' | 'rewarded'`, `rewardCredits` (currently 50), `paymentId`,
  `appliedAt`, `rewardedAt`.

Functions:

- `getOrCreateReferral({ db, userId, env?, now? })` / `listReferrals(...)` →
  `{ code, shareUrl, rewardCredits, totalRewardCredits, pendingCount, rewardedCount, referrals }`.
  `shareUrl` uses `APP_PUBLIC_URL` (or `PUBLIC_APP_URL`) + `/register?ref=<code>`,
  falling back to the relative path.
- `applyReferralCode({ db, userId, body: { code } })` — validates `BZ[A-Z0-9]{8}`,
  rejects self-referral (400) and duplicate apply (409), creates a `pending` record.
- On the first `verifyIndiaUpiPayment` that moves a payment to `paid`, the earliest
  pending referral is marked `rewarded` and the reward credits are added to the
  applicant's balance (`getIndiaPaymentCredits().balance` and `referralRewards`).

Routes (JWT required via router-level `requireJwtAuth`):

- `GET /api/india/payments/referrals`
- `POST /api/india/payments/referrals/apply` `{ code }`

### Referral reward accounting limits

- The India store is **user-scoped**: a user cannot read or write another user's
  records. `applyReferralCode` therefore validates the code format and records the
  application on the applicant's ledger, but it cannot look up or credit the
  referrer's account. Referrer-side payout needs a service-role/global table or a
  batch job; treat the current reward as an applicant-side promo credit only.
- One code per applicant; no velocity limits, device/fraud checks, expiry,
  reversal on refund, or cap per campaign.
- Accounting treatment of promo credits (deferred revenue/contra-revenue, GST
  liability on free credits) is not modelled; finance/CA should decide before
  these rewards are material.

## 2. GST invoice rules, numbering and state codes (D8 / D18)

### What the code enforces

- GSTIN shape: `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$` (15 chars, state
  code prefix + PAN + entity code + `Z` + checksum character). **The checksum
  digit is not validated** and the state code prefix is not cross-checked against
  the state name.
- Intra-state vs inter-state: `isInterState(sellerState, buyerState)` compares
  normalised state _names_; different names → IGST only, same/unknown → CGST +
  SGST split with the remainder rounded into SGST. Callers may override with
  `interState`. State names must be entered consistently (e.g. "Maharashtra" vs
  "MH" would be treated as inter-state).
- Invoice numbering: `generateInvoiceNumber(docType, existingNumbers, now)` produces
  `INV-YYYYMM-0001` (also `QUO-`, `PO-`) using the **UTC calendar month**, per user,
  per doc type, from the caller's list of existing numbers (last 200 records).
  Manual numbers are accepted and duplicates within those 200 records return 409.
- Rounding: line-level `round2`; CGST/SGST split at line level. No cess, no
  reverse-charge flag, no TDS/TCS, no composition-scheme bill-of-supply, no
  credit/debit notes, no HSN summary or self-invoice.
- Not implemented: e-invoicing (IRP registration, signed JSON, QR), e-way bill,
  GSTR-1 JSON filing format, GSTR-3B, amendment tables, place-of-supply code
  validation. The GSTR CSV is a summary for review by a CA, not a filing upload.

### State codes (reference for future validation)

`01` Jammu & Kashmir, `02` Himachal Pradesh, `03` Punjab, `04` Chandigarh,
`05` Uttarakhand, `06` Haryana, `07` Delhi, `08` Rajasthan, `09` Uttar Pradesh,
`10` Bihar, `11` Sikkim, `12` Arunachal Pradesh, `13` Nagaland, `14` Manipur,
`15` Mizoram, `16` Tripura, `17` Meghalaya, `18` Assam, `19` West Bengal,
`20` Jharkhand, `21` Odisha, `22` Chhattisgarh, `23` Madhya Pradesh, `24` Gujarat,
`25` Daman & Diu, `26` Dadra & Nagar Haveli, `27` Maharashtra, `28` Andhra Pradesh
(old), `29` Karnataka, `30` Goa, `31` Lakshadweep, `32` Kerala, `33` Tamil Nadu,
`34` Puducherry, `35` Andaman & Nicobar Islands, `36` Telangana, `37` Andhra
Pradesh, `38` Ladakh, `96` Foreign Country, `97` Other Territory.

### Exports

- **Print-ready HTML**: `GET /api/india/business/invoices/:id/export?format=html`
  (`exportInvoiceHtml`) returns a self-contained HTML document (inline CSS, no
  external assets) with seller/buyer blocks, GSTINs, line items, CGST/SGST/IGST
  breakup, totals, paid/balance and Indian-format amount in words
  (`amountInWordsInr`, crore/lakh/thousand grouping). All fields are HTML-escaped.
  It is not a GST-portal-signed invoice and carries no digital signature/QR.
- **GSTR summary CSV**: `GET /api/india/business/reports/gst.csv?from=&to=`
  (`exportGstrCsv`) — one row per sales invoice (`quotation`/`po` excluded):
  Invoice Number, Invoice Date, Customer Name, Customer GSTIN, Place of Supply
  (buyer state or seller state), Invoice Type (`B2B` when customer GSTIN is
  present, else `B2C`), Taxable Value, CGST, SGST, IGST, Invoice Total. No B2C
  rate-wise aggregates, HSN summary, or amendment rows.
- **Accounting CSV (Tally-friendly columns)**:
  `GET /api/india/business/reports/accounting.csv?from=&to=`
  (`exportAccountingCsv`) — `Voucher Date, Voucher Type, Voucher Number, Party
Ledger, GSTIN, Taxable Value, CGST, SGST, IGST, GST Amount, Total, Amount Paid,
Balance Due, Payment Mode, Category, Narration`. Invoices become `Sales` rows;
  expenses become `Purchase` rows with taxable = amount − GST and total GST in
  `GST Amount` (CGST/SGST/IGST stay 0 because expense GST split is not captured).
  This is a CSV for import/manual mapping, not a Tally XML purchase voucher; the
  existing single-invoice Tally/Zoho XML export (`format=xml&system=tally|zoho`)
  remains the voucher-level integration.
- Chat-first `business_actions` keeps `invoice_export` (format passes through, so
  `html` works). The new GST/accounting report CSVs are HTTP routes only; wiring
  new chat actions would require updating the shared action registry.

## 3. Udhaar and expense depth (D9 / D10)

- `POST /business/udhaar/reminders` already builds a UPI intent for the full
  outstanding balance with `buildUpiUri({ vpa: UPI_VPA, payeeName: businessName,
amount: balance, note: 'Udhaar <name>' })` and embeds it in the localised
  reminder text. Without `UPI_VPA` the link uses the deterministic `demo@upi` mock
  VPA (`configured: false, mode: 'mock'`) — never send that as a real collect link.
- `GET /business/udhaar` now attaches the same per-ledger `upi` object for every
  customer with `balance > 0` (no mock/live enforcement difference; check
  `configured` before showing a QR).
- Partial payments: payments are validated against outstanding balance (overpay
  returns 400), applied FIFO across credit lots, and reflected in running balance
  and aging buckets (`0-30`, `31-60`, `61-90`, `90+`). The list response now also
  includes `agingBuckets: [{ bucket, amount, customers }]` alongside the existing
  aggregate `aging` amounts.
- Expense accounting export is the `Purchase` rows of the accounting CSV above.
- Limits: no payment-webhook auto-settlement of udhaar, no reminder send (text is
  returned for the client/WhatsApp integration to send), no interest/late fee, no
  write-off entries.

## 4. SME WhatsApp copilot (D11)

- Intents: `reply`, `product`, `campaign`, `review`, `order_status` (all present
  with deterministic templates in 11 languages: en, hi, hinglish, ta, te, bn, mr,
  gu, kn, ml, pa, or; `resolveBusinessLanguage` falls back to `en` for unknown
  codes and passes regional codes through unchanged to templates and the LLM prompt).
- Campaign opt-in guard: request accepts optional `optedIn: boolean` and
  `campaignId`; every result includes
  `optIn: { required, optedIn, allowed, campaignId }`. For `campaign`, an explicit
  `optedIn: false` short-circuits before LLM/template and returns `text: ''`,
  `safety: { safe: false, flags: ['opt_in_required'], action: 'replaced' }`,
  `optIn.allowed: false`. `optedIn` omitted (null) is currently allowed — callers
  must pass consent from the customer record before sending; this is not enforced
  server-side from a consent store.
- Unsafe-content replacement (`credential_request`, `fraud`, `violence`) is a
  regex heuristic, not a full moderation system.

## 5. UPI reconciliation and live payment verification (G1)

- Config: `UPI_VPA` + `UPI_PROVIDER` → `live`; otherwise `mock` outside production
  and `unconfigured` (503) in production. `UPI_PAYEE_NAME` defaults to
  "Baanzon Chat".
- `createIndiaUpiPayment` generates `tr = BZ<base36 time><8 hex>` and a `upi://pay`
  URI with `pa, pn, am, cu=INR, tr, tn`.
- `verifyIndiaUpiPayment` is idempotent (already-`paid` returns as-is). In `live`
  mode with `UPI_VERIFY_URL` set it POSTs `{ provider, tr, providerTxnId?,
amountInr }` and requires `{ paid: true, providerTxnId? }`. Without
  `UPI_VERIFY_URL`, a caller-supplied `providerTxnId` (6–64 chars) is trusted —
  that is an honour-system fallback and a fraud risk for real money; configure
  `UPI_VERIFY_URL` or a bank/PSP webhook before live launch.
- No inbound PSP webhook route, no signature check on callbacks, no settlement
  file/bank-statement reconciliation, no automatic refund/chargeback handling,
  no per-UTR uniqueness index. Reconciliation today is manual: match `tr` /
  `providerTxnId` in `GET /payments/transactions` against the PSP dashboard.
- Referral reward triggers on the first paid verification; there is no reversal
  path if the payment is later refunded.

## 6. DPDP Act notes

- India records are stored per user (`userId` scoped store); invoice, udhaar,
  customer and expense records contain personal data (name, phone, GSTIN, purchase
  history). There is no field-level encryption or automated retention/erasure job
  in this module; deletion relies on the parent data-deletion path.
- Purpose limitation: customer phone numbers are used for WhatsApp reminder links
  and copilot replies; marketing (`campaign`) requires explicit opt-in as above.
  Consent records themselves are not persisted here.
- Data residency: keep the database/storage region in India if that is the
  product commitment; check the parent deployment docs — this module adds no
  cross-border transfer. LLM/OCR calls send business/customer context to the
  configured provider (`OPRAIZ_BASEURL`, `OCR_API_URL`), so provider DPDP terms
  and PII redaction (`redactPii` on document OCR) must be reviewed before use.
- Breach notification, consent-manager integration, data-principal access/export
  endpoints and grievance officer contact are outside this module and remain
  external/compliance-owner items.

## 7. Live provider credentials needed (external)

| Area           | Env / credential                                              | Needed for                                        |
| -------------- | ------------------------------------------------------------- | ------------------------------------------------- |
| UPI            | `UPI_VPA`, `UPI_PROVIDER`, `UPI_PAYEE_NAME`, `UPI_VERIFY_URL` | live collect + server-side verification           |
| PSP connectors | Razorpay / PhonePe / Paytm merchant keys via connector flow   | payment links, settlement (see connectors module) |
| LLM            | `OPRAIZ_BASEURL`, `OPRAIZ_API_KEY`, `BUSINESS_MODEL`          | copilot LLM replies (template fallback otherwise) |
| OCR            | `OCR_API_URL`, `OCR_API_KEY`                                  | bill photo OCR (text paste works without it)      |
| Public URL     | `APP_PUBLIC_URL` or `PUBLIC_APP_URL`                          | absolute referral share links                     |
| Messaging      | WhatsApp Cloud API / Telegram bot tokens                      | actual sending of reminders/replies (external)    |
| GST/e-invoice  | GSTN / IRP / GSP credentials                                  | e-invoicing, GSTR filing (not implemented)        |
| Accounting     | Tally / Zoho Books API credentials                            | live ledger sync (XML/CSV export works offline)   |

## 8. Expert marketplace audit (D15)

- Experts are static seed data (`INDIA_EXPERTS`, 8 profiles) with prices in INR.
  Ratings are persisted per user under `india_expert_rating` (one per user per
  expert, upsert); seeded reviews are not marked as verified by a real booking
  beyond a static flag.
- Booking (`bookIndiaExpert`, `POST /marketplace/experts/:id/book`) requires
  `topic` and optional `slot`, snapshots `priceInr` and creates an
  `india_expert_booking` record with `status: 'requested'`. There is **no**
  payment collection, escrow, payout, invoice, cancellation/refund, slot
  availability check, expert accept/decline transition, booking list endpoint or
  status update endpoint. Monetization is therefore not live: bookings are leads
  only, and the platform earns nothing from them today.
- Recommended next slice: booking status machine (`requested → accepted →
completed/cancelled`), list/my-bookings, expert payout ledger, and a paid
  booking flow that reuses the UPI create/verify pair or PSP connector.

## 9. G1 / G2 credit and entitlement enforcement

- Auth: every India commerce and business route is behind `requireJwtAuth` and
  handlers resolve the user id from the JWT; business handlers re-check auth
  (401 when missing). Store access is user-scoped.
- Payments: plan/amount validation (1–500000 INR, max 2 decimals), plan lookup
  404, production-unconfigured 503, mock mode outside production, live
  verification requires provider confirmation or a validated reference as noted
  in §5.
- **Opt-in guard** (`packages/api/src/india/commerce/credits.ts`):
  `createIndiaCreditGuard` is wired into the SME business handlers for four
  metered actions, and route-wired in `api/server/routes/india/commerce.js` via
  `runIndiaCreditedAction` for three more:
  | Action | Default cost | Route |
  |---|---|---|
  | `invoice.create` | 5 credits | `POST /api/india/invoices` |
  | `expense.from_bill` | 5 credits | `POST /api/india/expenses/from-bill` when OCR runs |
  | `whatsapp.copilot` | 2 credits | `POST /api/india/whatsapp-copilot` |
  | `udhaar.reminder` | 1 credit | `POST /api/india/udhaar/reminders` |
  | `connector.execute` | 2 credits | `POST /api/india/india-connectors/:provider/execute` |
  | `template.apply` | 1 credit | `POST /api/india/templates/:id/apply` |
  | `marketplace.booking` | 5 credits | `POST /api/india/marketplace/experts/:id/book` (legacy route in `commerce.js`) |
  | `student.exam.generate` | 3 credits | cost/action defined; route file owned by parallel E-stream, not wired here |
  | `student.exam.attempt` | 1 credit | cost/action defined; route file owned by parallel E-stream, not wired here |
  | `research.paper.create` | 2 credits | cost/action defined; route file owned by parallel E-stream, not wired here |
  | `research.business_plan` | 5 credits | cost/action defined; route file owned by parallel E-stream, not wired here |

  Reads, exports, customers, udhaar entries, manual expenses, payment
  create/verify, credits/referrals, template/connector/marketplace list/get
  routes and the new marketplace status/payout routes are not charged. In
  particular, UPI create/verify and credit/referral reads are funding/read paths
  and must stay callable without credits.

- **Route helper**: `runIndiaCreditedAction({ db, userId, action, enforcement,
metadata, config, execute })` charges before `execute`, emits usage after
  success, refunds on failure, and is a passthrough when enforcement is
  disabled. `createIndiaCreditEnforcement({ db, env, config })` builds
  `resolvePlan` (from `db.getUserById`) and `recordUsage` (from
  `db.createUsageRecord`) hooks so a thin route can wire the guard in one call.
  The commerce router loads `req.config` via `configMiddleware`; env is the
  fallback.
- **Enablement**: off by default; when disabled no ledger or usage records are
  written and responses are unchanged.
  - Env: `INDIA_ENFORCEMENT_ENABLED=true` (also accepts `1/yes/on`).
  - Config (`baanzon.yaml` / request config): `india.enforcement.enabled`,
    optional `india.enforcement.costs` per-action overrides and
    `india.enforcement.allowedPlans` (lowercase plan tiers; env
    `INDIA_ENFORCEMENT_ALLOWED_PLANS=pro,enterprise` overrides).
  - The business and commerce routers load request config via
    `configMiddleware` and pass `req.config.india` per request; env is the
    fallback.
- **Checks and error codes**:
  - `403 { code: 'plan_not_eligible', action, plan }` when `allowedPlans` is
    configured and the caller's resolved plan (`subscriptionTier`; cancelled or
    expired subscriptions resolve to `free`) is not listed.
  - `402 { code: 'insufficient_credits', action, requiredCredits, balance }`
    when the ledger balance is below the action cost.
- **Ledger and atomicity**: deductions are records under kind
  `india_credit_usage` (`action`, `credits`, `status: committed|refunded`,
  `referenceId`, `metadata`, `createdAt`, `refundedAt`, `refundReason`).
  `getIndiaPaymentCredits` returns net `balance`, `usedCredits`, `usage`,
  `credits`, `referralRewards` and `grants`.
  - `IndiaStore.updateIndiaRecordIf(userId, kind, id, expected, patch)` is an
    optional compare-and-set method implemented in `packages/data-schemas`
    (`findOneAndUpdate` with `data.<field>` equality filters). The guard uses it
    for refunds (`expected { status: 'committed' }`), so a charge can be
    refunded at most once even under concurrent refund calls; stores without
    the method fall back to the previous read-then-update path.
  - The guard still pre-checks the balance, inserts the debit, re-checks the
    balance and conditionally refunds/throws 402 if a concurrent debit
    overdraws it. This remains atomic-enough, not a Mongo transaction or
    unique-index reservation: concurrent requests can false-deny rather than
    overdraw, and the store caps listings at 200 records.
- **Plan grants / renewals** (`packages/api/src/india/commerce/payments.ts`):
  - `india_credit_grant` records hold `{ planId, planName, credits, amountInr,
source: 'payment'|'plan'|'renewal'|'manual', status: 'granted'|'revoked',
referenceId, expiresAt, metadata, createdAt, revokedAt }`.
  - `grantIndiaPlanCredits(...)` grants plan or custom credits; when
    `referenceId` is supplied it is idempotent per `source + referenceId`.
    `renewIndiaPlan(...)` resolves a catalogue plan and grants its credits with
    expiry `daily=1d`, `weekly=7d`, `monthly=30d`, `annual=365d`, `pack=none`.
    Both are internal helpers (not a public route) because they do not collect
    payment themselves.
  - `verifyIndiaUpiPayment` now transitions `pending -> paid` with the
    conditional update when available (a concurrent duplicate verify returns
    the paid payment without re-rewarding), and for plan payments creates an
    idempotent `source: 'payment'` grant linked to the payment id.
    `computeIndiaCreditBalanceBreakdown` excludes paid payments already covered
    by a payment-linked grant, so the payment is not double counted; legacy
    paid payments without a grant still count.
- **Audit/usage**: every committed charge leaves an `india_credit_usage` audit
  record. On success the route emits a platform `UsageRecord` with key
  `india.<action>` (scope `user`, unit `credit`) through `db.createUsageRecord`,
  so the admin usage rollup (`GET /api/admin/usage`, `key=india.*`) includes
  India consumption. Failed actions refund the ledger debit and do not emit a
  usage record.
- **Tests**: `packages/api/src/india/commerce/credits.spec.ts` covers disabled
  passthrough, 402/403 codes, deduction/balance, conditional refund, route
  helper success/refund, plan grant idempotency, renewal expiry and verified
  payment grant; `api/server/routes/india/commerce.test.js` covers guarded route
  wiring and 402/403 mapping; existing payments/business specs remain green.
- **Honest gaps**: no Mongo transaction or unique debit reservation index; the
  four student/research actions are defined with default costs and the route
  helper is exported, but `api/server/routes/india/student.js` and
  `research.js` (and their `packages/api/src/india/{student,research}` modules)
  are owned by the parallel E-stream in this wave and were not edited, so those
  routes are **not gated yet**; marketplace status/payout routes from the D15
  stream are not gated; no automatic recurring renewal or dunning (renewal is
  an internal helper); `allowedPlans` plan resolution reads the user document
  per charged request.

## 10. Honest limits summary

- Static plan catalogue; verified payments and internal renewal helper grant
  credits, but there is no recurring auto-debit, dunning or automatic refund.
- Referral rewards credit only the applicant's ledger; referrer payout and
  accounting treatment are manual.
- GST outputs are review summaries/printable invoices, not statutory filings;
  GSTIN checksum and state-code validation are not enforced.
- Live UPI verification without `UPI_VERIFY_URL` trusts a client reference; no
  webhook/reconciliation automation.
- No server-side consent store for campaign opt-in; callers pass `optedIn`.
- Credit enforcement is opt-in; business actions plus connectors execute,
  template apply and the legacy marketplace booking route are gated. Student
  exam generate/attempt and research paper/business-plan routes are defined in
  the guard but not wired because those route files are owned by another agent
  in this wave; the ledger is compare-and-set for refunds but not transactional
  under concurrent debits.
- No live marketplace payment/escrow/payout flow (booking lifecycle and payout
  ledger belong to the parallel D15 stream; see `docs/go-to-market-sdk.md`).
- No UI added in this batch for referrals/new plans (client API layer lives in
  `client/src/components/India/shared/api.ts`, outside this batch's edit scope);
  the existing `/payments` page will show the new plans automatically because it
  renders `GET /payments/plans`, but referral code/apply controls are backend-only
  until the client API wrapper is extended.

## 11. Wave 2 gap closure (2026-12-28)

- **GST statutory**: GSTIN validation now checks the state/UT code prefix and the
  mod-36 checksum; state abbreviations (`MH`, `KA`, …) resolve for inter-state
  detection. Invoice numbering and default invoice dates use the IST calendar
  month (`INV-YYYYMM-NNNN`, `CN-`, `DN-`). Credit/debit notes require
  `originalInvoiceNumber`. Added `buildHsnSummary`, `buildB2cRateSummary`,
  `buildGstr1Json`, `buildGstr3bSummary`, `buildEInvoiceExport` (IRP v1.1 payload +
  unsigned QR data; IRN submission is not performed) and routes
  `GET /business/reports/gstr1.json`, `GET /business/reports/gstr3b.json`,
  `GET /business/invoices/:id/export?format=einvoice`. Expenses capture
  `cgst`/`sgst`/`igst`/`gstRate` (auto-split when omitted) and the accounting CSV
  uses the split.
- **Credit enforcement**: new actions/costs cover `document.ocr`,
  `messaging.send`, `trust.citations.verify`, `language.transform`,
  medical/engineering/placement/coding student routes, thesis originality/format,
  DPR generation and citation lookup; chat-first `research_actions`/`founder_actions`
  paper and business-plan actions run through `runIndiaCreditedAction` and
  business handlers receive the enforcement hooks. Still opt-in via
  `INDIA_ENFORCEMENT_ENABLED` / `india.enforcement`.
- **Referrals**: config via `REFERRAL_REWARD_CREDITS`,
  `REFERRAL_REFERRER_REWARD_CREDITS`, `REFERRAL_EXPIRY_DAYS`,
  `REFERRAL_MAX_PER_DAY`, `REFERRAL_CAMPAIGN_CAP`. Referrer-side reward records
  (`role: 'referrer'`) are credited when the referee's first payment verifies;
  refunds reverse both applicant and referrer records via the global lookup.
  Unknown codes (when global lookup exists), velocity limits, expiry and campaign
  caps are enforced.
- **Marketplace**: env-configured provider (`MARKETPLACE_PAYMENT_PROVIDER` default
  `manual`; `razorpay|phonepe|paytm` require `MARKETPLACE_PSP_KEY` +
  `MARKETPLACE_PSP_CHECKOUT_URL`, else 503), configurable fee/TDS/GST-on-fee
  (`MARKETPLACE_PLATFORM_FEE_PCT`, `MARKETPLACE_TDS_PCT`,
  `MARKETPLACE_GST_ON_FEE_PCT`), escrow release flag
  (`MARKETPLACE_ESCROW_ENABLED`), `POST /marketplace/bookings/:id/refund`,
  invoice number/fields and TDS/GST split in the payout ledger, audit rollback
  when the audit record cannot be written, and a failed→pending payout retry
  button in the Experts workspace.
- **Plans**: seat allocation (`GET/POST /payments/subscriptions/seats`,
  `POST .../seats/:id/release`), pure proration
  (`POST /payments/subscriptions/proration`), and plan-level GST-inclusive
  invoices on verified payments and renewals (`GET/POST
  /payments/subscriptions/invoices`, `BZP-YYYYMM-NNNN`).
- **OCR / consent / accounting sync**: production OCR fails closed (503) when
  `OCR_API_URL` is unset; campaign consent is stored under `india_consent`
  (`GET/POST /business/consents`) and omitted `optedIn` is denied in production
  or when `WHATSAPP_CONSENT_REQUIRED=true`; chat `business_actions` adds
  `gst_report`, `accounting_report` and `invoice_sync_accounting`; Tally/Zoho
  sync is env-gated and fails closed (503) when unconfigured.
- Env examples for all of the above live in `.env.example`; `india.enforcement`
  example lives in `baanzon.example.yaml`.
