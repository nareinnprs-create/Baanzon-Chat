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
| C5 | Proactive assistant | batch 5 | pending | scoped design/implementation next batch |
| C6 | Memory depth | batch 5 | pending | next batch |
| C7 | Model routing + evals | batch 5 | pending | next batch |
| C8 | Multimodal depth | batch 5 | pending | next batch |
| C9 | Research depth | batch 5 | pending | next batch |
| C10 | Office depth | batch 5 | pending | next batch |
| C11 | Data Lab depth | batch 5 | pending | next batch |
| C12 | Canvas/Artifacts depth | batch 5 | pending | next batch |
| C13 | Workflow depth | batch 2 | in progress | MCP step wiring / retries audit |
| C14 | Agent depth | batch 5 | pending | next batch |
| C15 | Collaboration depth | batch 5 | pending | next batch |
| C16 | Browser Agent depth | batch 2 | in progress | config/readiness audit + tests |
| C17 | Slash/action depth | batch 2 | in progress | attachFile staging / schedule UX |
| C18 | Audit/activity depth | batch 2 | in progress | filters/export for `/api/chat-first/audit` |
| C19 | Search across workspace | batch 5 | pending | next batch |
| C20 | Notifications depth | batch 5 | pending | next batch |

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

## Batch 5 — Deeper AI parity work (next wave after batches 1-4)

C5 proactive assistant, C6 memory depth, C7 model routing/evals, C8 multimodal depth,
C9 research depth, C10 Office depth, C11 Data Lab depth, C12 Canvas/Artifacts depth,
C14 agent depth, C15 collaboration depth, C19 global search, C20 notifications depth.
