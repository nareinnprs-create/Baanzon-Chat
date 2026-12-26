# Role-pack depth - wave 3 (E5, E8, D12, D15)

Deterministic depth added across the India student/engineering, role onboarding,
translation bundles and expert marketplace slices. No new dependencies, no
commerce route/payments edits (`api/server/routes/india/commerce.js` and
`payments.ts` untouched), no Runpod/deploy changes.

## E5 - Engineering depth

- **Coding judge (`codingPractice.ts`)**: new `judgeCodingAnswer(input)` and
  `findCodingQuestion(title, track?)`.
  - Resolves expected output from `expectedOutput`/`sampleOutput` or from the
    bank question's `sampleOutput` by title (`questionTitle`/`title`).
  - Compares JSON arrays/objects canonically (key-order independent), numbers
    with relative tolerance (default `1e-6`), SQL case/whitespace/punctuation
    normalized (`SELECT ...;` vs `select ...`), and other text with collapsed
    whitespace.
  - Returns `{ passed, expected, actual, normalizedExpected, normalizedActual,
    reason, question? }`; throws on missing expected/actual or unsupported track.
- **Unit conversion (`engineering.ts`)**: exported `convertUnits(value, fromUnit,
  toUnit)` using the existing unit table/temperature conversion, returning
  `{ value, from, to, dimension, converted, answer }` and throwing on
  non-numeric values, unknown units or dimension mismatches.
- **Lab report templates by branch (`engineering.ts`)**:
  - Each of the 8 existing templates now has a stable `id`, `title` and
    `branches` list; added 2 templates: `concrete-compressive-strength` (Civil)
    and `thevenin-norton` (ECE/EEE/First year).
  - New `engineeringBranchKey(value)` and `listLabReportTemplates(branch?)`
    (returns `{ id, title, aim, branches }[]`, filtered by branch key; `general`
    or unknown branch returns all templates).
  - `generateLabReport` accepts `templateId` (throws `Unknown lab template: ...`
    for bad ids, `auto` keeps pattern matching) and returns `templateId`
    (`generic` when no template matched).
- **Exposure**:
  - Routes in `api/server/routes/india/student.js`: `GET
    /student/engineering/lab-templates`, `POST /student/engineering/convert`,
    `POST /student/engineering/coding-practice/judge`.
  - Chat actions in `engineering_actions`: `coding_judge`, `lab_templates`,
    `convert_units` (plus existing `lab_report` now honors `templateId`).
  - Client `EngineeringWorkspace.tsx`: optional branch + template selector on the
    lab report form, unit-conversion subject option, and a per-problem "Check
    output" form showing Passed/Not yet.
- **Tests**: `student.spec.ts` (JSON/numeric/SQL/text judging, validation,
  conversions, branch templates, explicit template selection);
  `indiaStudent.spec.ts` (`coding_judge`, `convert_units`, `lab_templates`).

## E8 - Role onboarding depth

- **Role home config (`packages/data-provider/src/chatFirst.ts`)**:
  `getChatFirstRoleHome(roleId)` returns the role's title/description keys,
  icon, starter prompts, first 4 `quickToolIds` and `workspacePath`.
- **Onboarding completion persistence (`client/src/components/ChatFirst/state.ts`)**:
  new `roleOnboardingCompletedAtom` (`baanzon.chatFirst.roleOnboardingCompleted`
  storing `{ role, skipped, completedAt }`) and write atom
  `completeRoleOnboardingAtom` which also sets the legacy
  `roleOnboardingDismissedAtom` flag. `RoleOnboarding`, `ToolsHub`, `ChatForm`
  and `useChatFirstSlash` now record completion through the shared write atom.
- **Role-specific empty state (`client/src/components/Chat/Input/ConversationStarters.tsx`)**:
  when a role is active, the starter area shows the role title/description and
  an `Open <role>` link to `workspacePath` above the role starter prompts.
- **Tests**: `packages/data-provider/specs/chatFirst.spec.ts` (home config for
  all 6 roles); `RoleOnboarding.spec.tsx` (completion payload + localStorage
  persistence, skip persistence on remount); `ConversationStarters.spec.tsx`
  (role home header/link, hidden for default).

## D12 - Translation key promotion

- Added `scripts/promote-missing-i18n-keys.mjs` with the 44 audited fallback
  keys (`PROMOTED_KEYS`) and a `--check` mode.
- Promoted the 44 keys to `en` and appended them to all 57 non-English locales
  with English fallback values; also propagated 5 digest keys already in `en`
  (`com_ui_notification_digest_preview*`, `com_ui_notification_digest_due`) and
  10 Data Lab keys added to `en` concurrently, so every locale now has **5,289
  keys** (59 added per non-English locale). Existing translations/order and file
  EOLs were preserved.
- `docs/translation-status.md` updated: keys present everywhere, but non-English
  values are English fallbacks and human/LLM translation review is pending.
- Verified with `node scripts/promote-missing-i18n-keys.mjs --check` (58 locales
  x 5,289 keys, 44 promoted keys present, all referenced ChatFirst/Offline keys
  in `en`).

## D15 - Marketplace depth

- **Marketplace module (`packages/api/src/india/commerce/marketplace.ts`)**:
  - New booking fields: `paymentStatus` (`unpaid`/`pending`/`paid`/`refunded`,
    default `unpaid`), `leadStatus` (`new`/`contacted`/`converted`/`lost`,
    default `new`), optional `notes`, `updatedAt`, `completedAt`, `cancelledAt`,
    `cancelReason`.
  - `INDIA_EXPERT_BOOKING_TRANSITIONS` + `canTransitionExpertBooking(from,to)`
    (`requested -> confirmed|cancelled`, `confirmed -> completed|cancelled`,
    terminal `completed`/`cancelled`; same-status is idempotent) and parsers
    `parseIndiaExpertBookingStatus`, `parseIndiaExpertPaymentStatus`,
    `parseIndiaExpertLeadStatus`.
  - `bookIndiaExpert` now stores notes and defaults; new
    `listIndiaExpertBookings({ expertId?, status? })`,
    `updateIndiaExpertBookingStatus({ bookingId, status?, paymentStatus?,
    leadStatus? })` (409 on invalid transition, 400 when no field provided),
    `rescheduleIndiaExpertBooking({ bookingId, slot })` (requested/confirmed
    only, 409 otherwise), `cancelIndiaExpertBooking({ bookingId, reason?,
    paymentStatus? })` (idempotent for already cancelled, 409 for completed).
  - Legacy booking records hydrate defaults for missing payment/lead fields.
- **Chat actions (`indiaCore.ts` `experts_actions`)**: added `bookings`
  (`booking_list` alias), `booking_status`, `booking_reschedule`,
  `booking_cancel`; updated action definitions, instructions and
  `docs/chat-first-all-actions.md`.
- **Tests**: `marketplace.spec.ts` (defaults/notes validation, transition
  matrix, payment/lead status updates, 409/400/404 paths, list/reschedule/cancel,
  legacy record hydration); `indiaCore.spec.ts` (book -> bookings ->
  confirmed -> reschedule -> completed -> invalid cancel, second booking cancel
  and filtered list).

## Commands run

- `packages/api`: `npx jest src/india/student/student.spec.ts
  src/chatFirst/actions/indiaStudent.spec.ts src/india/commerce/marketplace.spec.ts
  src/chatFirst/actions/indiaCore.spec.ts
  src/chatFirst/actions/actionsCoverage.spec.ts --coverage=false --runInBand`
  -> 5 suites, 71 tests passed.
- `packages/data-provider`: `npx jest specs/chatFirst.spec.ts --coverage=false
  --runInBand` -> 11 tests passed.
- `node scripts/promote-missing-i18n-keys.mjs --check` -> passed.
- Prettier + `node scripts/sort-imports.mts <touched files>` applied.

## Honest gaps / limitations

- `packages/api` and `packages/data-provider` dist bundles were not rebuilt, so
  the new exports (`judgeCodingAnswer`, `convertUnits`, `listLabReportTemplates`,
  `bookIndiaExpert` lifecycle functions, `getChatFirstRoleHome`) require the
  normal workspace build before the API server route or any client import of
  the new data-provider helper uses them. The client role home header derives
  from the already-built preset fields, so it does not depend on the new
  data-provider export.
- Expert booking lifecycle is exposed via chat actions/module only: HTTP routes
  and client UI for listing/rescheduling/cancelling bookings were not added
  because `api/server/routes/india/commerce.js` and `payments.ts` are owned by
  another agent. `ExpertsWorkspace.tsx` still only books and rates.
- Non-English locale values for the 49 promoted keys are English fallback text,
  not reviewed translations; run `scripts/i18n-fill.mjs` (or human review) next.
- Coding judge only covers questions with a `sampleOutput` or explicit
  `expectedOutput`; SQL bank questions without sample rows need `expectedOutput`
  passed explicitly. Judge compares output text, not code execution.
- Lab report templates are branch-tagged catalog entries + explicit selection;
  unknown experiments still fall back to the generic lab template rather than
  auto-picking a branch template.
- Client Jest verification was affected by concurrent workspace activity in this
  environment; results are recorded separately in the handoff report.
