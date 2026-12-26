# Role-pack depth — wave 2

Deterministic depth added to the India student role pack (E2, E3, E4). No new dependencies, no external credentials, no commerce/payments changes.

## E2 — Exam prep: timing config and weak-topic revision sets

- `generateExamSet` now returns `durationMinutes` (exam-specific default per question, overridable via `durationMinutes`, clamped 1–300) and includes the duration in the first instruction.
- `GenerateExamSetInput` accepts `durationMinutes` and `topics`; `topics` narrows the question bank pool to matching topics (falls back to templates when the bank is short).
- New `generateRevisionSet(input)` derives focus topics from `buildExamAnalytics(...).weakTopics` (weak and attempted, lowest accuracy first, max 5) or from explicit `weakTopics` (`string[]` or `{ topic, accuracy? }[]`). Returns a `RevisionExamSet` with `focusTopics` and revision/diagnostic instruction lines. Seed is derived from the focus topics so the same analytics produce the same set.
- Chat action: `student_actions` → `exam_revision` loads saved attempts, rebuilds analytics and saves the generated revision set as an exam set.
- Files: `packages/api/src/india/student/examPrep.ts`, `packages/api/src/india/student/index.ts`, `packages/api/src/chatFirst/actions/indiaStudent.ts`.

## E3 — Placement: ATS-safe HTML resume export and cover letter generator

- New `renderAtsResumeHtml(resume)` renders a single-column, semantic HTML resume (headings, lists, no scripts) with every field HTML-escaped. Output is deterministic and validates the name.
- New `buildCoverLetter(input, { now? })` reuses `buildAtsResume` normalization, requires `name` and `company`, derives `role` from `input.role` or the resume target role, cites top skills/projects/experience, and returns subject, date (`YYYY-MM-DD`), salutation/body/sign-off lines, word count and keyword-based tips.
- Chat actions: `student_actions` → `resume_export` (accepts raw resume fields or an existing `resume` object, returns `format`, `filename`, `html`) and `cover_letter`.
- Action definitions/instructions and `docs/chat-first-all-actions.md` updated for the new actions.
- Files: `packages/api/src/india/student/placement.ts`, `packages/api/src/india/student/index.ts`, `packages/api/src/chatFirst/actions/indiaStudent.ts`, `packages/api/src/chatFirst/actionDefinitions.ts`, `packages/api/src/chatFirst/instructions.ts`.

## E4 — Medical viva: grade breakdown and revision focus

- `gradeMedicalAttempt` now returns:
  - `breakdown`: `strong` (≥50% key points), `partial` (>0% and <50%), `missed` (attempted with 0 matched key points), `unanswered`, `keyPointsMatched`, `keyPointsTotal`, `keyPointCoveragePercent`.
  - `revisionFocus`: up to 8 missing keywords across questions, ordered by frequency then alphabetically.
- Existing score, grade, pass threshold, feedback and per-question fields are unchanged.
- Files: `packages/api/src/india/student/medical.ts`, `packages/api/src/india/student/index.ts`.

## Tests

Focused specs added/updated:

- `packages/api/src/india/student/student.spec.ts` — timing defaults/overrides/clamping, analytics- and explicit-topic revision sets, determinism, diagnostic fallback, HTML export escaping/determinism/validation, cover letter content/determinism/validation, medical full/partial/zero breakdown and revision focus.
- `packages/api/src/chatFirst/actions/indiaStudent.spec.ts` — `exam_revision`, `resume_export` (fields and saved resume), `cover_letter`, validation errors, viva breakdown fields.

Commands run from `packages/api`:

- `npx jest src/india/student/student.spec.ts src/chatFirst/actions/indiaStudent.spec.ts src/chatFirst/actionPlan.spec.ts --coverage=false --runInBand` — 35 passed.
- `npx jest src/chatFirst --coverage=false --runInBand` — 169 passed.
- `npx tsc --noEmit` — no errors in touched files; 3 pre-existing errors remain in `src/admin/usage.ts` / `src/admin/usage.spec.ts` (`UsageRecordSummary` / `SummarizeUsageRecordsOptions` not exported from `@librechat/data-schemas`).
- `npx prettier --write` and `npm run sort-imports -- <touched files>` applied.

## Remaining gaps / limitations

- DOCX/PDF export is not implemented; export is HTML only (no new dependency added). A DOCX writer would need a zip/XML layer or an existing library decision.
- `resume_export` and `cover_letter` return inline results; they are not persisted as India records and the client workspaces (`client/src/components/India/student/*`) have no buttons wired to the new actions yet.
- Revision sets only match exact bank topic names; unmatched weak topics fall back to template questions (flagged in the instructions). Topic aliases/normalization would improve bank hit rate.
- Revision topic selection uses only topics with attempted questions (`total > 0`); unattempted weak topics are ignored by design.
- Medical `revisionFocus` is keyword-frequency based, not concept-level; seeded case question counts were left unchanged so existing viva flows/tests stay stable.
- E5 (coding judge/expected-output checking) and E8 (role onboarding starter/empty-state helper) were not started in this wave.
