# Approved reliability + depth backlog — execution tracker

Started: 2026-12-26 (Asia/Kolkata)
Repo: `C:\Users\manag\Baanzon Chat\BaanzonChat` (branch `b1`)
Base head: `77a9a1427`
Constraint: **pod/deploy work is held** until explicitly approved. No Runpod changes in this batch.

Status legend: `pending` / `in progress` / `done` / `external` / `held`

## Progress snapshot (2026-12-26 09:00 +08:00)

**Done / delivered in this batch**
- R2-R3, R5-R14 (runbooks, health/metrics/backup/rollback/env/Redis/background/perf docs + audits), R15 (route-mocked authenticated Playwright E2E)
- S3-S10, S13-S14 (approval HMAC tokens + expiry/replay checks, audit PII redaction, prompt-abuse/failure tests, DPDP/GDPR + reliability + compliance docs)
- C1-C4 (code interpreter and MCP runtime wiring, web/file search verification), C6 (memory metadata/relevance/expiry), C7 (task-aware model router helper), C16 (browser readiness audit), C17 (attachFile staging + schedule UX), C18 (audit filters + CSV export), C19 (memory search in `/api/search/all`), C20 (notification digest preview endpoint)
- D6 (group/college plans + referral ledger/routes), D8 (HTML invoice, GSTR CSV, accounting CSV), D9 (udhaar aging/UPI links), D10 (expense accounting export), D11 (copilot opt-in/campaign guards), D12 (translation status audit), D13 (offline CacheStorage/IndexedDB clear), D14 (template update/delete handlers + planner/slash), D16 (trust/citation depth), D18 (India billing compliance doc)
- E1/E6/E7 partial depth (student study plan, research CSV export, founder scheme match scoring/checklist); G3 (H5 plans + referral backend + client UI)
- Q1-Q7 (coverage tests, authenticated E2E, provider contracts, failure injection, load smoke script, release/native/enterprise/QA docs)
- Batch 5: C6/C7/C19/C20 implemented and tested; C5/C8-C15 documented in `docs/batch5-depth-status.md`
- Wave 2 (`91ca15efd`): C13 workflow MCP runtime seam wired + tested; C15 collaboration Redis pub/sub bridge + tests; N1/N5 admin usage rollup endpoint + audit JSON export parity + RBAC route tests; E2/E3/E4 depth (exam timing/revision sets, ATS HTML export + cover letter, medical viva grade breakdown) with tests/docs.
- Wave 3 (`bfdfcdebd`): C5 deterministic proactive brief helper; C20 digest delivery service + email sender wiring + scheduler hook + Settings digest preview UI; C19 memories/files/artifacts search in `/api/search/all` + Command Palette icons/filters; lint fix for Redis bridge spec.

**Pending / next wave**
- C5 proactive assistant, C8 multimodal depth, C9 research depth, C10 Office depth, C11 Data Lab depth, C12 Canvas/Artifacts depth, C13 workflow MCP runtime wiring, C14 agent depth, C15 collaboration multi-replica, C19 files/artifacts search UI, C20 digest delivery/scheduler/UI
- E2-E5/E8 deeper role-pack features beyond the partial additions
- N1-N8 deeper admin/enterprise implementation (audit + docs delivered; no new admin surfaces)
- G1/G2 credit/entitlement enforcement on India business/commerce routes; live UPI verification provider
- D1-D5/D7/D17 live provider credentials; D15 marketplace payments/payouts; D12 native translations/human review
- R4 pod memory fix, R16 CI speed workflow changes, S1 audit debt lockfile upgrades, S2 pentest, S11 real IdP verification, S12 SOC2/ISO certification
- A1-A8 store submissions/signing/physical device QA (readiness docs delivered)
- R1 pod/deploy held per user instruction

## Batch 1 — Reliability, security, compliance foundations (P0)

| ID | Item | Owner | Status | Evidence / next |
|---|---|---|---|---|
| R1 | Restore production pod/deploy | operator | held | Pod held per user instruction |
| R2 | Uptime monitoring + status page | batch 1 | in progress | scripts/uptime-monitor.sh exists; add runbook/status checklist |
| R3 | Health/readiness hardening | batch 1 | in progress | audit `/livez` + `/readyz` dependency checks |
| R4 | Pod memory fix | operator | external | 1 GB pod; lockfile upgrades blocked; document safe path |
| R5 | Backup + restore drill | batch 1 | in progress | scripts exist; verify/document drill |
| R6 | Deployment rollback | batch 1 | in progress | document slot rollback procedure |
| R7 | Secrets/env validation | batch 1 | in progress | add startup/env validation doc/check |
| R8 | Multi-replica readiness | batch 1 | in progress | audit in-process SSE/scheduler/rate limiter; document Redis path |
| R9 | Observability | batch 1 | in progress | metrics/health exist; document dashboards/alerts |
| R10 | Background job reliability | batch 1 | in progress | audit schedules/notifications/webhooks retries/idempotency |
| R11 | Rate limiting + quotas | batch 1 | in progress | chat-first limiter Redis option or documented single-replica path |
| R12 | Graceful degradation | batch 1 | in progress | verify NOT_CONFIGURED/503 paths |
| R13 | Incident runbooks | batch 1 | in progress | add `docs/reliability-runbook.md` |
| R14 | Performance budgets | batch 1 | in progress | document budgets + audit hot paths |
| R15 | Authenticated E2E lane | batch 4 | in progress | add Playwright route-mocked auth E2E |
| R16 | Faster CI | operator/batch 4 | pending | workflow optimization proposal; avoid destabilizing CI |
| S1 | Audit debt reduction | operator | external | allowlisted high/critical; lockfile path blocked by pod memory |
| S2 | Penetration test | operator | external | requires external/security engagement |
| S3 | Prompt-injection/tool-abuse defense | batch 1 | in progress | add abuse tests/guards where missing |
| S4 | Approval hardening | batch 1 | in progress | HMAC approval tokens + expiry + replay protection |
| S5 | PII redaction coverage | batch 1 | in progress | redact audit previews/logs |
| S6 | Data residency | batch 1 | in progress | document/enforce current residency setting |
| S7 | DPDP / GDPR readiness | batch 1 | in progress | add `docs/compliance-dpdp-gdpr.md` |
| S8 | Connector token security | batch 1 | in progress | audit/document encryption/refresh/revoke |
| S9 | File upload safety | batch 1 | in progress | audit/document magic-byte/size checks |
| S10 | Admin/audit hardening | batch 1 | in progress | audit/document admin audit export |
| S11 | MFA/SSO/SCIM verification | operator | external | needs real IdP tenant |
| S12 | Certification roadmap | operator | external | SOC 2 / ISO gap plan only |
| S13 | Content safety/abuse guardrails | batch 1 | in progress | audit/document moderation/reporting |
| S14 | Dependency/secret hygiene | batch 1 | in progress | audit/document gitleaks/audit gate |

## Batch 2 — Core AI depth

| ID | Item | Owner | Status | Evidence / next |
|---|---|---|---|---|
| C1 | Code interpreter live | batch 2 | in progress | wire code execution service; clear NOT_CONFIGURED without config |
| C2 | Web search live | batch 2 | in progress | verify wiring + failure states |
| C3 | File search/RAG live | batch 2 | in progress | verify RAG_API_URL wiring + citations |
| C4 | MCP runtime live | batch 2 | in progress | wire list/run services where runtime available |
| C5 | Proactive assistant | batch 5 | done | deterministic proactive brief wired into `GET /api/india/today` (tasks/notifications/habits/schedules) + Today UI card with links/fallback; tests in `packages/api/src/india/core/{today,handlers}.spec.ts` and `client/src/components/India/__tests__/coreWorkspaces.spec.tsx`; see `docs/batch5-depth-status.md` |
| C6 | Memory depth | batch 5 | pending | next batch |
| C7 | Model routing + evals | batch 5 | pending | next batch |
| C8 | Multimodal depth | batch 5 | pending | next batch |
| C9 | Research depth | batch 5 | done | editable plan/progress/pause-resume/cancel already in client; added `POST /api/deep-research/report/export` (Markdown/JSON, attachment headers), citation validation `validateReportCitations` + `onCitationIssues` hook on build/export, executor citation canonicalization, client Markdown/JSON export buttons; tests in `packages/api/src/deepResearch/{report,handlers}.spec.ts`, `api/server/routes/__tests__/deepResearch.spec.js`, `client/src/components/DeepResearch/{exportDocument,__tests__/ReportView}.spec.tsx`; see `docs/batch5-depth-status.md` |
| C10 | Office depth | batch 5 | done | server print-ready HTML/PDF export (`GET /api/office/documents/:id/export?format=html|pdf`, clear content-type + print instructions), DOCX/PPTX/XLSX import (`POST /api/office/documents/import`, mammoth/xlsx/jszip only), optimistic `baseUpdatedAt` 409 conflict check + client conflict message and import UI; tests in `packages/api/src/office/{html,import,handlers}.spec.ts`, `api/server/routes/__tests__/office.spec.js`, `client/src/components/Office/__tests__/OfficeWorkspace.spec.tsx`; see `docs/batch5-depth-status.md` |
| C11 | Data Lab depth | batch 5 | done | `packages/api/src/datalab/*` handlers/store/python + thin `datalab.js`: dashboard limits (50 views, 5000 rows, 100 cols), share tokens (create/revoke/public read), analysis CSV export, client share link + `?share=` load, 10 MiB file cap; Python bridge wired to Code API when configured with explicit `503 NOT_CONFIGURED` otherwise; tests `packages/api` datalab specs, `api` datalabRatings.spec, client DataLab specs. Gap: Python endpoint has no client UI; live sandbox not exercised. |
| C12 | Canvas/Artifacts depth | batch 5 | done | `packages/api/src/artifacts/handlers.ts` + `api/server/routes/artifacts.js` (`/api/artifacts`): CRUD, append-only versions, restore, compare (canvas block diff / text line diff), export md/json/txt/html; data-provider helpers; `CanvasRoute` loads `?artifactId=` and appends revisions via `CanvasWorkspace.onCreateVersion`; tests `packages/api` artifacts spec, `api` artifacts.spec, client Canvas specs. Gap: backend restore/compare/export not wired to client buttons; no artifact list UI. |
| C13 | Workflow depth | batch 2 | in progress | MCP step wiring / retries audit |
| C14 | Agent depth | batch 5 | pending | next batch |
| C15 | Collaboration depth | batch 5 | pending | next batch |
| C16 | Browser Agent depth | batch 2 | in progress | config/readiness audit + tests |
| C17 | Slash/action depth | batch 2 | in progress | attachFile staging / schedule UX |
| C18 | Audit/activity depth | batch 2 | in progress | filters/export for `/api/chat-first/audit` |
| C19 | Search across workspace | batch 5 | done | `/api/search/all` memories/files/artifacts + dedicated palette Memories/Files/Artifacts tabs with href navigation; bounded regex only (no Meilisearch); tests `packages/api/src/search/handlers.spec.ts`, `client/src/components/CommandPalette/CommandPalette{,.tabs}.spec.tsx`; see `docs/batch5-depth-status.md` |
| C20 | Notifications depth | batch 5 | done | digest preview/delivery: Settings preview + Activity Center digest section, email and web-push senders (explicit `not_configured` when neither configured); tests `packages/api/src/notifications/*.spec.ts`, `api/server/services/Notifications/__tests__/handlers.spec.js`, `client/src/components/Notifications/NotificationsBell.spec.tsx`, `NotificationPreferences.spec.tsx`; see `docs/batch5-depth-status.md` |

## Batch 3 — India, role packs, billing depth

| ID | Item | Owner | Status | Evidence / next |
|---|---|---|---|---|
| D1-D5 | WhatsApp/Telegram/OCR/UPI live | operator | external | requires live provider credentials |
| D6 | INR billing lifecycle | batch 3 | in progress | referral/plan depth + checkout/credits audit |
| D7 | Indian connectors live | operator | external | credentials required |
| D8 | GST billing depth | batch 3 | in progress | print-ready HTML/CSV/GST export + accounting export |
| D9 | Udhaar depth | batch 3 | in progress | aging/reminder/payment link depth |
| D10 | Expense/bill depth | batch 3 | in progress | accounting export/cashflow depth |
| D11 | SME WhatsApp copilot depth | batch 3 | in progress | order status/campaign/opt-in paths |
| D12 | 22-language quality | batch 3/operator | in progress | translation checklist + fallback audit |
| D13 | Offline/low-data depth | batch 3 | in progress | CacheStorage/IndexedDB clear + sync docs |
| D14 | Templates depth | batch 3 | in progress | custom template edit/delete |
| D15 | Expert marketplace depth | batch 3 | in progress | booking/payment status audit |
| D16 | Trust/citation layer depth | batch 3 | in progress | audit + docs |
| D17 | Indian language voice | operator | external | STT/TTS provider credentials |
| D18 | India compliance | batch 3 | in progress | compliance notes + invoice numbering checks |
| E1-E8 | Role pack depth | batch 3 | in progress | focused depth additions + tests |
| G1-G2 | Live checkout + plan enforcement | batch 3 | in progress | adapter audit + enforcement tests |
| G3 | H5 family/group/SME/college plans + referrals | batch 3 | in progress | now approved; implement plans + referral ledger |
| G4-G6 | GTM/API/marketplace monetization | operator/batch 3 | in progress | docs/SDK/marketplace audit |

## Batch 4 — Enterprise, QA, native/client readiness

| ID | Item | Owner | Status | Evidence / next |
|---|---|---|---|---|
| N1-N8 | Enterprise/admin depth | batch 4 | in progress | audit, docs, tests for admin/retention/export |
| Q1 | Coverage back above prior floors | batch 4 | in progress | add branch tests |
| Q2 | Authenticated E2E | batch 4 | in progress | route-mocked auth Playwright spec |
| Q3 | Provider contract tests | batch 4 | in progress | mock/live contract tests |
| Q4 | Load/soak tests | batch 4 | in progress | add scripts/docs |
| Q5 | Failure injection | batch 4 | in progress | add tests/scripts |
| Q6 | Migration safety | batch 4 | in progress | document/test |
| Q7 | Release checklist | batch 4 | in progress | add `docs/release-checklist.md` |
| A1-A8 | Native/store/physical QA | operator | external | requires signing/store/device access; add readiness docs/scripts |

## Batch 6/7 — Remaining depth wave (started 2026-12-26 12:45 +08:00, base head `4930b5369`)

Goal: complete code-side remaining items from the approved backlog. Pod/deploy (R1) remains held; external credentials/certifications/store accounts remain operator actions.

- Batch 6 agents:
  - C5 wire proactive brief into Today/notifications/UI + C20 digest delivery/Activity view + C19 palette tabs/full-text where available.
    - Delivered: C5 proactive brief wired into Today API/UI; C20 Activity Center digest preview + web-push digest sender (explicit `not_configured` when unconfigured); C19 dedicated Memories/Files/Artifacts palette tabs with link navigation (bounded regex search kept; no Meilisearch present).
  - C7 wire task-aware model routing into call sites + routing eval; C8 media understanding depth; C14 agent/subagent/skill depth.
  - C9 research editable plan/progress/export/citation validation + C10 Office depth (PDF/import/export).
    - Delivered: C9 report Markdown/JSON export API + client buttons, citation validation hook/canonicalization (plan editor/progress/pause-resume/cancel verified already present); C10 print-ready HTML/PDF export endpoint, DOCX/PPTX/XLSX import endpoint + client Import UI, `baseUpdatedAt` 409 conflict handling.
  - C11 Data Lab depth + C12 Canvas/Artifacts versioning/restore/compare.
  - E5 engineering depth + E8 role onboarding depth + D12 translation key promotion (English fallback pending human review) + D15 marketplace booking/payment states.
  - N2-N8 enterprise admin surfaces/tests + G1/G2 credit/entitlement enforcement on India routes.

## Wave 5 - Complete code-side remaining depth (started 2026-12-26 20:15 +08:00, base head `4587473cf`)

Goal: close section-2 code-side remaining items; hold all section-3 external/operator items (pod/R4/R16/credentials/certs/store/device QA/human review).

**Delivered (head `4c83ded6b`, pending final CI):**
- C6/C19/C20: memory metadata/expiry/recall + client edit/expiring UI; Meili full-text search fallback + file links/FilesRoute; digest Redis lock + localized 18-locale copy + email/push delivery + Activity Center preview.
- C8/C9/C10: media analysis panel wired into file preview/chat images; research server export + citation issue UI; Office atomic conflict check + comments API/UI.
- C11/C12: Data Lab Python panel + shared-view import; Canvas backend restore/compare/export + artifact library/delete + optimistic version lock.
- C13/C14/C15: workflow shared controller store + approval step/API; subagent handoff runtime hook; collab Redis reconnect/soak tests.
- E1/E6/E7: student import/presets, research citation/originality adapters, bank DPR/financial exports; D15 marketplace booking routes/UI/payout ledger; D12 translation workflow script (1616 fallback values pending gateway/human review).
- G1/G2/N/G4-G6: credit guard expanded to connectors/templates/student/research/marketplace legacy + grants/renewal helpers; admin system status panel/route; SDK pack-check/GTM docs.
- i18n parity 58 locales × 5,326 keys; mounts `india/marketplace`; credit guard wired into student exam + research routes.

- C6/C20/C19: Memory panel metadata/expiring-soon + deterministic recall endpoint; digest scheduler cross-replica lock + localized body; Meili/full-text search fallback when enabled + search link fixes.
- C8/C9/C10: media analysis client UI; research server export wiring + citation validation UI; Office atomic conflict check/comments where safe + binary PDF gap documented.
- C11/C12: Data Lab Python client UI + shared snapshot import; Canvas client restore/compare/export via backend + artifact list/delete + revision concurrency lock.
- C13/C14/C15: workflow shared controller store/HITL gate; subagent handoff runtime consumption; collab Redis soak/reconnect test + presence replay.
- E1/E6/E7 + D15: student timetable/attendance import/university presets; research citation DB/plagiarism adapter; founder bank DPR templates/financial export; marketplace booking HTTP/UI + payment status/payout ledger.
- G1/G2 + N + G4-G6: extend opt-in credit guard to remaining India routes + renewal/grants + atomicity; deeper admin surfaces; GTM/SDK/payout code-side docs.

## Wave 6 - Complete code-level limitations (started 2026-12-27 00:05 +08:00, base head `857ae7ed2`)

Goal: close every code-level limitation from the wave-5 report end to end; external/live-provider/human-review items remain held with Section 3.

- Agent A: memory vector provider wiring + metadata clear/create UI; digest DB lock fallback.
- Agent B: workflow durable controller/checkpoints + approval audit collection/UI; nested grandchild subagent handoff; optional live Redis soak test.
- Agent C: Office binary PDF generator + comment edit/delete; media analysis caching/persistence; research strict citation export.
- Agent D: Data Lab live share links; artifact distributed concurrency lock; Canvas local delete backend wiring.
- Agent E: student attendance/timetable persistence; bank DPR DSCR; marketplace manual settlement/payout transitions; atomic credit debit + renewal/dunning/refund reversal.

**Wave 6 delivered (code head `55554b687`):**
- Memory: env-configured embedding rerank recall + metadata clear/create dialog; digest DB lock fallback.
- Workflow/agents: durable controller/checkpoint store, Mongo workflow approval audit + approval API/UI, nested grandchild handoff hook, optional live Redis soak spec.
- Office/Research/Media: dependency-free binary PDF export, comment edit/delete, media analysis cache/force refresh, strict citation export 422.
- Data Lab/Canvas: live share links, distributed artifact version CAS + unique version index, Canvas remote delete wiring.
- India: attendance/timetable persistence, bank DPR DSCR/repayment schedule, marketplace manual settlement/payout transitions, atomic credit balance debit + renewal/dunning/refund reversal lifecycle.
- i18n parity 58 locales × 5,330 keys; typechecks/builds/lint clean; full CI pending final Validate on `55554b687`.

## Batch 5 - Deeper AI parity work (next wave after batches 1-4)

C5 proactive assistant, C6 memory depth, C7 model routing/evals, C8 multimodal depth,
C9 research depth, C10 Office depth, C11 Data Lab depth, C12 Canvas/Artifacts depth,
C14 agent depth, C15 collaboration depth, C19 global search, C20 notifications depth.

## Runpod 4 GB cutover delivered (2026-12-27)

- New Secure CPU pod `6nnynkgfesvwzs` (2 vCPU / 4 GB, `US-CA-2`, `$0.06/hr`) created with existing 40 GB volume `ku7eqt28jz` restored.
- Code commits `5028e6d04`, `38eec7f60`, `dec5d62c1` pushed to `b1`; final deploy run `52046256732` success (6m19s), active release SHA `4aaedf4551350dc19f4770ca1e8600ef44d882eddcad241ea6bec2586ad8a3fb`, active slot `baanzon-api-next :3091`, gate `:3080`, previous slot stopped on disk for rollback.
- Fixed SSH deploy key (new unencrypted `baanzon-deploy-2026` in pod env + Runpod account keys + GitHub secrets), Meili 1.15.2 glibc/memory (`--max-indexing-memory 512MiB --max-indexing-threads 1`), retired free model `llama-3.2-3b-instruct` -> `gpt-oss-20b`, SearXNG/voice Python 3.12, persistent restart bootstrap `/workspace/bootstrap.sh`.
- Live: `/livez` 200, `/readyz` 200, `/` 200, `/login` 200; Meili 128 convos / 434 messages; voice health ok (`kokoro`, `mms`); Mongo backup `librechat-pre-cut-20261227T021232Z.archive.gz`; container restart recovery verified.
- Details and residual limits: `docs/runpod-cutover-2026-12-27.md`.

## Approved UI fixes delivered (2026-12-27)

- All approved UI-01..UI-17 completed with 5 parallel agents + coordinator integration; final code head `b4492c0ea` (on top of `7843d0b9a`).
- Onboarding modal portaled to body with full viewport backdrop, scroll body, sticky footer and 16-language picker; compact mobile landing scroll/starters; bottom-nav Activity slot (no overlap); exact 57px+safe-area reservation; landscape mobile shell; touch hints hidden; 44px targets; Library/Tools wrapping; mobile marketing menu; India default register; lucky banner wrap; light/dark PWA/TWA palette; `/c/new` launch URL; viewport-fit; window-controls-overlay removed.
- Android signed AAB (2,307,315 B) and APK (1,990,704 B) rebuilt and copied to root/release artifacts (`versionCode 7` unchanged; Play upload still manual).
- Verification: local + live Playwright verifier 12/12 groups; Playwright E2E 50 passed / 6 skipped; targeted Jest 15 suites/113 tests + 3 suites/20 tests; client tsc and ESLint clean; final deploy run `52090811548` success (6m51s), active release SHA `6217a3b145613ce96ff376f660474212751ed1b8361f00dee794c6d564c97990`.
- Full report: `docs/ui-fix-2026-12-27.md`; tracker: `UI-APPROVAL-TRACKER-2026-12-27.md`.
