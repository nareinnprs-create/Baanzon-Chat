# Wave 5 role-pack depth: student, research, founder, marketplace, i18n (E1/E6/E7/D15/D12)

Deterministic depth added without new dependencies, live provider calls, Runpod/deploy changes or commits. Owned files from other agents (`chatFirst`, `commerce.js`, `payments.ts`, admin, memory/notifications/search, deepResearch/office, datalab/canvas/artifacts, workflows/collab/agents, media) were left untouched.

## E1 - Student import + university/scheme presets

- **New module (`packages/api/src/india/student/importPresets.ts`)**:
  - `parseStudentImport({ content, format?, kind? })` accepts CSV or JSON (array, `{ timetable, attendance }`, or `{ entries/rows/data }`), infers format/kind when omitted, normalizes header aliases/day names, sorts timetable by day/time/course and attendance by course code, and returns `{ format, kind, timetable, attendance, skipped, warnings }`.
  - `parseTimetableImport(content, format?)` / `parseAttendanceImport(content, format?)` wrappers return `{ entries, skipped, warnings }`.
  - Validation: timetable rows require day, startTime, endTime, courseCode; attendance rows require courseCode and `0 <= present <= total` with `total > 0`; invalid rows are skipped with row-numbered warnings.
  - University presets (`UNIVERSITY_PRESETS`, `listUniversityPresets`, `getUniversityPreset`): UGC 10-point default, AICTE engineering, Anna University, VTU, JNTU, University of Mumbai. Each preset carries `cgpaScale`, `minAttendancePercent` (75), attendance rule text, grade bands and a verify-with-institution disclaimer.
  - `gradeForPreset(percent, presetId)`, `computePresetCgpa(courses, presetId)` (uses existing `courseCombinedPercent`/normalization, weighted CGPA, backlog count) and `evaluatePresetAttendance(entries, presetId)` (overall/per-course percent, `belowMinimum`, `classesNeededForMin`, `safeToSkip`, `eligible`).
- **Exposure**:
  - `packages/api/src/india/student/index.ts` exports the new functions/types.
  - `api/server/routes/india/student.js` adds `POST /student/import`, `GET /student/presets`, `POST /student/presets/cgpa`, `POST /student/presets/attendance` (JWT-authenticated like the rest of the router).
- **Tests**: `importPresets.spec.ts` (CSV quotes/aliases/sorting/skips, JSON array/mixed, validation errors, presets, CGPA/backlog, attendance math); `api/server/routes/india/student.test.js` route test.

## E6 - Research citation + originality provider adapters

- **New module (`packages/api/src/india/research/adapters.ts`)**:
  - Citation lookup: `createCitationLookupAdapter({ env?, fetchImpl?, timeoutMs? })` with `{ provider, configured, lookup(doi) }`. Opt-in via `RESEARCH_CITATION_PROVIDER=crossref|openalex`; optional `CROSSREF_API_URL`, `OPENALEX_API_URL`, `RESEARCH_CITATION_MAILTO`.
    - Unconfigured -> deterministic `{ status: 'NOT_CONFIGURED', provider: 'none'|requested, doi, reason }` with no network call.
    - Invalid DOI -> `INVALID_DOI` (validates `10.xxxx/...`, strips `doi:` / `https://doi.org/`).
    - Crossref/OpenAlex JSON mapped to `{ doi, title, authors, year, journal, url, provider }`.
    - HTTP/network failures -> `UNAVAILABLE` with deterministic `fallback: { doi, url: https://doi.org/<doi> }` and reason; never throws or fabricates metadata.
  - Originality/plagiarism provider: `createOriginalityProviderAdapter({ env?, fetchImpl?, timeoutMs? })` with `{ provider, configured, check(text) }`. Requires `ORIGINALITY_API_URL` + `ORIGINALITY_API_KEY` (optional `ORIGINALITY_PROVIDER`); otherwise explicit `NOT_CONFIGURED` with disclaimer. Configured calls POST JSON `{ provider, text }` with Bearer key and maps `similarityPercent`/`score`/`reportUrl`/`raw`; HTTP/network failure -> `UNAVAILABLE`.
- **Exposure**:
  - `handlers.ts` deps accept optional `citationAdapter` / `originalityAdapter` (default created from `process.env`); new handlers `lookupCitation` and `checkOriginalityExternal` (returns `{ heuristic, external }`, keeping the existing local heuristic untouched), plus `listBankDprTemplates`, `generateBankDpr`, `exportFinancialModel`.
  - `api/server/routes/india/research.js` adds `POST /research/citations/lookup`, `POST /research/thesis/originality/provider`, `GET /founder/dpr/templates`, `POST /founder/dpr`, `POST /founder/financials/export`.
- **Tests**: `adapters.spec.ts` (NOT_CONFIGURED, invalid DOI, Crossref/OpenAlex mapping, HTTP/network fallbacks, originality NOT_CONFIGURED/OK/UNAVAILABLE); `depthHandlers.spec.ts` (auth/validation/adapters/persistence/export); `research.test.js` route wiring updated.

## E7 - Founder bank-wise DPR templates + financial model export

- **New module (`packages/api/src/india/research/founderDpr.ts`)**:
  - `BANK_DPR_TEMPLATES`, `listBankDprTemplates()`, `getBankDprTemplate(idOrBank)` with six bank templates: SBI, PNB, Bank of Baroda, Canara Bank, Union Bank of India, HDFC Bank. Each has bank-specific focus/section guidance (10 sections), document checklist and notes, and a verify-with-lender disclaimer.
  - `generateBankDpr({ bank? | templateId?, ...BusinessPlanInput })` wraps existing `generateBusinessPlan` + `computeFinancials`, returns `{ templateId, bank, templateTitle, title, currency, sections[{id,title,guidance,content}], checklist, notes, financialSummary{year1RevenueInr, fundingAskInr, breakEvenUnitsPerMonth, dscrNote}, businessPlan, disclaimer }`. Missing idea returns 400 in handler; generated DPRs are best-effort persisted as `india_bank_dpr`.
  - Financial export: `financialModelToCsv`, `financialModelToJson`, `exportFinancialModel({ financials, format? })` and `exportFinancialModelFromInput(input)` -> `{ format: 'csv'|'json', content, rowCount }`; CSV columns `year,units,revenue_inr,variable_costs_inr,gross_profit_inr,marketing_inr,fixed_costs_inr,ebitda_inr,margin_pct`; invalid format/financials throw.
- **Tests**: `founderDpr.spec.ts` (template resolution/aliases, generated sections/checklist/summary, no-financials path, CSV columns/rows, JSON export, validation).

## D15 - Marketplace booking HTTP routes, client bookings UI, payment/payout ledger

- **New route file (`api/server/routes/india/marketplace.js`)** — not mounted in `api/server/routes/index.js` here; parent should mount it:
  - JWT auth + user-scoping (`req.user._id` or `req.user.id`, 401 if missing); `CommerceError`-style status/details mapping.
  - `GET /marketplace/bookings?expertId=&status=` -> `listIndiaExpertBookings`
  - `PATCH /marketplace/bookings/:id/status` -> `updateIndiaExpertBookingStatus`
  - `POST /marketplace/bookings/:id/reschedule` -> `rescheduleIndiaExpertBooking`
  - `POST /marketplace/bookings/:id/cancel` -> `cancelIndiaExpertBooking`
  - `POST /marketplace/bookings/:id/payment` -> `initiateIndiaExpertPayment`
  - `POST /marketplace/bookings/:id/payout` -> `requestIndiaExpertPayout`
  - `GET /marketplace/payouts` -> `getIndiaExpertPayoutLedger`
- **Marketplace module (`packages/api/src/india/commerce/marketplace.ts`)**:
  - New `INDIA_EXPERT_PAYOUT_STATUSES` (`not_configured`/`pending`/`paid`/`cancelled`), `parseIndiaExpertPayoutStatus`, `INDIA_EXPERT_PLATFORM_FEE_PCT = 15`.
  - Booking fields added with legacy hydration defaults: `paymentProvider` (`not_configured`), `paymentRef?`, `paidAt?`, `platformFeePct`, `platformFeeInr`, `payoutAmountInr`, `payoutStatus`, `payoutRequestedAt?`, `payoutPaidAt?`, `payoutRef?`.
  - Payment status changes move payout: `paid` -> `pending` (+ `paidAt`), `refunded` -> `cancelled` (unless payout already paid), `unpaid`/`pending` -> `not_configured` if it was pending.
  - `initiateIndiaExpertPayment` marks booking payment `pending` and returns explicit `{ status: 'not_configured', provider: 'not_configured', configured: false, paymentStatus: 'pending', ... }`; 409 for completed/cancelled/already-paid.
  - `getIndiaExpertPayoutLedger` derives entries from bookings with non-`not_configured` payout status or paid payment status, with summary `{ pendingCount/Inr, paidCount/Inr, cancelledCount, notConfiguredCount, totalGrossInr }` and `provider: 'not_configured', configured: false`.
  - `requestIndiaExpertPayout` records `payoutStatus: 'pending'` + `payoutRequestedAt` for paid bookings and returns explicit `not_configured` provider status (no live payout call); 409 for unpaid/cancelled payout.
- **Client**:
  - `shared/types.ts`: `ExpertBooking`; `shared/api.ts`: `getBookings`, `updateBookingStatus`, `rescheduleBooking`, `cancelBooking`, `initiateBookingPayment`, `requestBookingPayout`, `getPayoutLedger`.
  - `ExpertsWorkspace.tsx`: new "My bookings" section listing user bookings with status/payment badges, slot, confirm/complete, reschedule (per-booking slot input), start payment, cancel actions, error/result display, and query invalidation after book/action mutations.
- **Tests**: `marketplace.spec.ts` (booking payment/payout defaults, fee split, parser, initiate payment guard rails, payout transitions/ledger, payout request errors); `api/server/routes/india/marketplace.test.js` (all routes, ObjectId users, error mapping, 401); `commerceWorkspaces.spec.tsx` (bookings list/confirm/reschedule/payment/cancel/complete).

## D12 - Deterministic translation workflow for promoted fallback keys

- **New script (`scripts/translate-promoted-keys.mjs`)**:
  - Exported pure helpers: `loadPromotedKeys`, `isFallbackValue`, `selectFallbackKeys`, `buildWorkPlan`, `placeholdersOf`, `validateTranslation`, `buildTranslationPrompt`, `parseTranslationResponse`, `translateBatch`, `runTranslation`, `applyTranslations`.
  - Default key list: `scripts/i18n-promoted-keys.json` (1,503 promoted keys, sorted); `--keys` overrides. Fallback keys are those missing/empty/equal to the English value in a locale bundle.
  - `plan [--json]` / `--check`: offline deterministic counts and parity check (fails if any key is missing from `en`).
  - `translate --out <file> [--locales de,fr] [--model ...] [--apply]`: requires `OPRAIZ_BASEURL` + `OPRAIZ_API_KEY` (fails fast with `NOT_CONFIGURED` otherwise), calls `${OPRAIZ_BASEURL}/chat/completions` with `temperature: 0`, sorted keys, JSON-only prompt, validates every key/placeholder, resumes from existing `--out`, and writes deterministic JSON. No live gateway call was made.
  - `apply --fill <file> [--locales ...] [--dry-run]`: merges translations into locale bundles preserving key order/EOL; only replaces missing/empty/English-fallback values with valid placeholder parity, never overwrites existing translated values or modifies `en`.
  - Existing `scripts/i18n-fill.mjs` and `scripts/promote-missing-i18n-keys.mjs` fallback behavior remain unchanged.
- **Tests**: `scripts/translate-promoted-keys.test.mjs` (deterministic plan/prompt, placeholder validation, fake-gateway request body/temperature 0, resumable run + safe apply, dry-run/missing locale handling, CLI plan/check/translate NOT_CONFIGURED).
- **Docs**: added workflow section to `docs/translation-status.md`.

## Commands run

- `packages/api`: `npx jest src/india/student/importPresets.spec.ts src/india/student/student.spec.ts src/india/research/adapters.spec.ts src/india/research/founderDpr.spec.ts src/india/research/depthHandlers.spec.ts src/india/research/handlers.spec.ts src/india/commerce/marketplace.spec.ts --coverage=false --runInBand` -> 7 suites, 60 tests passed.
- `api`: `npx jest server/routes/india/marketplace.test.js server/routes/india/research.test.js server/routes/india/student.test.js server/routes/india/commerce.test.js --coverage=false --runInBand` -> 4 suites, 23 tests passed.
- `client`: `npx jest src/components/India/__tests__/commerceWorkspaces.spec.tsx --coverage=false --runInBand` -> 1 suite, 5 tests passed.
- `node --test scripts/translate-promoted-keys.test.mjs` -> 6 tests passed.
- `node scripts/translate-promoted-keys.mjs --check` -> passed: 1,503 keys in `en`, 57 locales, 1,616 fallback values pending translation (offline, no network).
- `node scripts/promote-missing-i18n-keys.mjs --check` -> passed (58 locales x 5,323 keys).
- Prettier + `node scripts/sort-imports.mts <touched files>` applied.

## Honest gaps / limitations

- `api/server/routes/india/marketplace.js` is created but not mounted; the parent session must mount it (e.g. alongside the commerce router) before the client bookings UI can reach it in production. Client tests mock `indiaApi`.
- `packages/api/dist` was not rebuilt. The API server route files import new functions from `@librechat/api` (dist bundle); a normal workspace build is required before runtime use outside jest mocks. The api route tests for student/research use source mocks; marketplace route test mocks the module.
- No live payment or payout provider is integrated by design: payment initiation always returns `status: 'not_configured'` with booking `paymentStatus: 'pending'`; payout requests return `not_configured` and leave `payoutStatus: 'pending'`. There is no settlement/reconciliation or manual "mark paid" endpoint.
- Citation lookup requires opt-in env config and was tested with injected fetch mocks only, not live Crossref/OpenAlex. No caching/rate-limit/retry layer.
- Originality provider adapter is a generic HTTP contract (`{ text }` -> `{ similarityPercent?, score?, reportUrl? }`); vendor-specific payload formats (Turnitin/Urkund etc.) are not implemented. Human review remains required.
- Bank DPR templates are deterministic planning templates with bank-specific guidance/checklists, not official bank formats; DSCR is explicitly not estimated (requires lender EMI schedule/CMA format). Generated DPRs are persisted as `india_bank_dpr` records.
- University presets use commonly published grade bands/75% attendance rules and include a verify-with-institution disclaimer; they are not a substitute for current ordinances.
- Timetable/attendance CSV parser does not support quoted fields spanning multiple lines (single-line quoted commas/escaped quotes are supported). Attendance import does not write into semester course records automatically.
- Translation script was not run live against the gateway. Non-English locale values for promoted keys remain English fallbacks until the parent runs `translate` with `OPRAIZ_BASEURL`/`OPRAIZ_API_KEY` and then `apply`; machine translations still require external human review.
- No `packages/api` build/typecheck or full repo suite was run; only focused tests listed above.
