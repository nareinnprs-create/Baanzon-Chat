# DPDP / GDPR readiness — Baanzon Chat

Status date: 2026-12-26.

> **Honest status: NOT CERTIFIED.** Baanzon Chat is not SOC 2 / ISO 27001
> certified, has no appointed Data Protection Officer or grievance officer
> recorded in this repo, and is not registered as a Consent Manager under
> India's Digital Personal Data Protection Act, 2023 (DPDP). This document maps
> what the codebase does today, what operators must do, and the concrete gaps.
> It is an engineering readiness note, not legal advice; have counsel review
> before relying on it for customers.

## 1. Roles and scope

- Deployments are operated by the deployment operator (Opraiz for the
  `baanzonchat.opraiz.com` pod). For customer data, the operator is normally the
  Data Fiduciary / Controller; Baanzon (if licensed/self-hosted) acts as
  Processor on documented instructions. Confirm the contract role per customer.
- Scope: personal data of end users (students, medical/engineering/research
  users, founders, SME owners, business customers) and their end-customers
  (e.g. udhaar/customer names, phone numbers, invoices, WhatsApp recipients).
- Children's data: DPDP requires verifiable parental consent for children under
  18; the product has student/medical users. No age gate or parental-consent
  flow is implemented. **Gap** — do not market to children without adding it.

## 2. Data map (where data lives today)

| Data category             | Examples                                                                                                                                                                      | Storage / location                                            | Notes                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account & auth            | email, name, username, password hash, OAuth ids, role, plan, sessions/refresh tokens                                                                                          | MongoDB (`users`, auth collections) on pod volume             | `.env` holds `JWT_SECRET`/`JWT_REFRESH_SECRET`/`CREDS_KEY`/`CREDS_IV`; auth cache invalidated on user mutations                                       |
| Conversations & messages  | chat prompts, responses, files metadata, shared links                                                                                                                         | MongoDB (`conversations`, `messages`, files collections)      | content filter middleware on write routes; share links have expiry/password options                                                                   |
| Uploads & generated media | uploaded documents/images, generated images/audio                                                                                                                             | active slot `uploads/` on pod NFS volume; backups in R2       | nightly uploads tar to R2, 7-day retention                                                                                                            |
| Memory / personalization  | memories, preferences, custom styles, projects, bookmarks, prompts                                                                                                            | MongoDB per-user records                                      | user-controllable via actions/settings                                                                                                                |
| Chat-first audit          | userId, source, toolId/toolName, ok/code/status, duration, conversationId, role, promptPreview                                                                                | MongoDB `india_records` kind `chat_first_audit_log`           | `promptPreview` is PII-redacted (Aadhaar/PAN/phone/email) and sliced to 300 chars before log/persist; exposed to the user via `/api/chat-first/audit` |
| India workspace records   | Today/habits, study sets, medical cases, papers/thesis, business invoices, udhaar/customers, expenses, billing transactions, templates, experts, connector connection records | MongoDB via `india_records` / domain collections              | includes third-party personal data (customers, recipients) entered by users                                                                           |
| Connector credentials     | provider connection status/metadata in `india_connector_connection`; live provider secrets                                                                                    | provider secrets in pod `.env`; connection records in MongoDB | OAuth refresh/revoke for India connectors not implemented; see S8                                                                                     |
| Billing & payments        | plan, credits, transactions, payment references, billing email                                                                                                                | MongoDB + Dodo Payments (processor)                           | webhook signature verified; replay endpoint for missed payments                                                                                       |
| Operational logs/metrics  | request logs, errors, Prometheus metrics (aggregated counters/histograms)                                                                                                     | pod `logs/`, stdout, external scraper if configured           | avoid logging raw prompts/secrets; audit previews redacted                                                                                            |
| Backups                   | Mongo dump, uploads tar, Meili dump, manual `.env` snapshot                                                                                                                   | Cloudflare R2 `baanzon-backups`, 7 nightly per prefix         | deleted records can persist in backups up to 7 days                                                                                                   |
| Search index              | messages/conversations indexed for search                                                                                                                                     | Meilisearch on pod volume + nightly dump                      | rebuilt/reindexed from Mongo                                                                                                                          |

Sub-users / end-customers: SME features (udhaar customers, invoice customers,
WhatsApp/Telegram recipients) store third-party names, amounts and phone
numbers. The operator/user must have a lawful basis and notice for those
contacts; no separate end-customer consent capture is built.

## 3. User rights (access, correction, export, deletion, retention)

| Right                        | What exists today                                                                                                                                                                                                                                                       | Honest gap / operator action                                                                                                                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access / portability         | Conversation export via chat-first `export_actions` (`markdown`/`json`/`pdf`); per-user chat-first audit via `GET /api/chat-first/audit`; admin audit export CSV/JSON (`/api/admin/enterprise/audit/export.*`, `/api/admin/audit/export.csv`) gated by `read:audit_log` | No self-serve full-account export worker (`user.export` ops action is disabled). Operator must export on request via DB/ops tooling until a worker exists.                                                                                                                 |
| Correction                   | Profile/personalization settings, trust settings, workspace records editable via UI/actions; admin `ops-action user.set_role` etc.                                                                                                                                      | Verify every field is user-editable; support-assisted correction for others.                                                                                                                                                                                               |
| Deletion / erasure           | Public `/data-deletion` page (Play data-safety URL); admin/ops `user.delete` action (destructive: requires `confirm` echo of userId + reason, writes `ops_audit` before mutation)                                                                                       | No verified self-serve in-app "delete my account" flow in this repo; deletion must cascade to conversations, messages, uploads, memories, audit records, search index, and connected provider data. Backups retain deleted data up to 7 days (document in privacy notice). |
| Restrict / object processing | Trust settings (`noTraining`, `piiRedaction`, `dataResidency`, `auditLog`); account suspension (`user.suspend`)                                                                                                                                                         | `noTraining`/`dataResidency` are stored settings/flags; enforcement depends on provider configuration and deployment region.                                                                                                                                               |
| Breach notification          | Incident runbook (`docs/reliability-runbook.md`), uptime alerting, audit logs                                                                                                                                                                                           | No automated breach-notification workflow or 72-hour/DPDP intimation template; operator must run notification per law.                                                                                                                                                     |
| Grievance / contact          | Privacy/terms pages served at `/privacy`, `/terms`, `/data-deletion`                                                                                                                                                                                                    | No grievance officer contact recorded in repo; operator must publish one.                                                                                                                                                                                                  |

Retention controls: enterprise retention policies exist (`conversationDays`,
`uploadDays`, `auditDays`, plus optional `memoryDays`, `artifactDays`,
`workflowDays`, `indiaRecordDays` via `/api/admin/enterprise/retention` and
`getEnterpriseAuditRetention`); defaults depend on config. Purges now run
automatically through a leader-guarded scheduler
(`api/server/services/Retention/scheduler.js`, `RETENTION_SCHEDULER_INTERVAL_MS`
default 6h, `0` disables) and cover conversations/messages, uploads (marks
`expiredAt` for the storage sweep), audit prefix, memories, artifacts, workflow
definitions (cascading triggers/runs), India records and best-effort Meilisearch
cleanup. Backups rotate 7 nightlies. Policies are opt-in per tenant/user: no
global default purge is configured for free-tier accounts until the operator
creates policies and publishes retention periods per data category.

## 4. Consent and notices

- Account creation/login flows exist (`ALLOW_EMAIL_LOGIN`,
  `ALLOW_REGISTRATION`, OAuth); `/privacy` and `/terms` pages are served.
- Connector connections and messaging sends are gated by explicit approval in
  chat-first (`assessActionApproval` + HMAC approval tokens) and by connector
  `connect` actions, but that is an action confirmation, not a privacy consent
  record.
- Missing: a consent ledger (who consented to what, when, version of notice),
  granular opt-in for marketing/WhatsApp campaigns, withdrawal UI, and
  parental consent for minors. **Gap** — add a consent record model + notice
  versioning before claiming DPDP consent compliance.
- WhatsApp/Telegram sends must respect recipient opt-in; tooling does not
  enforce opt-in lists today.

## 5. Subprocessors / third parties

Actual list depends on enabled env keys; verify before publishing. Current
code references:

| Subprocessor                                                                    | Purpose                                                         | When active                                                   | Region / notes                                                                             |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Runpod                                                                          | Pod hosting (compute + NFS volume)                              | Always for hosted pod                                         | Verify pod region; `docs/dr-runbook.md` pod `squrllcijupg4p`                               |
| Cloudflare                                                                      | Fronting/CDN, R2 backups, Workers AI / AI gateway if configured | Always (fronting); R2 when `CF_TOKEN` set; AI when configured | Check Cloudflare account/data-processing terms; R2 bucket `baanzon-backups`                |
| MongoDB (self-hosted on pod)                                                    | Primary database                                                | Always                                                        | Not a third party if self-hosted; operator is responsible                                  |
| Meilisearch (self-hosted on pod)                                                | Search index                                                    | When `MEILI_HOST` configured                                  | Self-hosted on pod                                                                         |
| Dodo Payments                                                                   | Payments/subscriptions                                          | When `DODO_API_KEY`/`DODO_WEBHOOK_SECRET` set                 | Webhook verified; payment data also at Dodo                                                |
| Opraiz gateway                                                                  | OpenAI-compatible LLM gateway                                   | When `OPRAIZ_BASEURL` + `OPRAIZ_API_KEY` set                  | Prompts sent to model providers via gateway; check provider retention/no-training settings |
| ZeptoMail (Zoho)                                                                | Transactional/alert email                                       | When `ZEPTOMAIL_API_KEY` or `EMAIL_PASSWORD` set              | Uptime alerts + app email                                                                  |
| Razorpay / PhonePe / Paytm                                                      | India payment connectors                                        | When respective env keys set                                  | Optional connectors; mock/unconfigured otherwise                                           |
| DigiLocker / ABC / NPTEL / SWAYAM / Zoho Books / Tally / Shiprocket / Delhivery | India connectors                                                | When respective env keys set                                  | Optional; include Aadhaar/DigiLocker consent implications                                  |
| WhatsApp Business (Meta) / Telegram                                             | Messaging channels                                              | When tokens set                                               | Optional; recipient opt-in required                                                        |
| Google Drive/Gmail/Calendar, Slack, Notion, GitHub, Dropbox, Linear             | Workspace connectors                                            | When configured                                               | Tool allowlist in `CONNECTOR_TOOL_NAMES`; read/write actions approval-gated                |

No subprocessor DPAs are stored in this repo; operator must execute DPAs and
publish the subprocessor list in the privacy notice.

## 6. Data residency (S6)

- Trust settings support `dataResidency: 'IN' | 'GLOBAL'`, default `'IN'`
  (`packages/api/src/india/core/trust.ts`), editable via `trust_actions`.
- **Honest limit:** this is a stored user/tenant preference flag only. It does
  not currently pin storage or inference to India. Physical residency depends on
  the Runpod pod region, Cloudflare/R2 location, and each configured LLM /
  connector provider. To claim India-only residency, the operator must deploy
  the pod/storage in India and contractually restrict subprocessors to India,
  then enforce/verify routing in code. Do not market "data stays in India" until
  that is true.

## 7. DPDP / GDPR checklist

### DPDP Act 2023 (India)

| Requirement                                                        | Status  | Evidence / action                                                                                                                                                                                                                            |
| ------------------------------------------------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notice to Data Principal (purpose, rights, grievance)              | Partial | `/privacy`, `/terms` exist; add purpose-by-feature, retention, subprocessor list, grievance officer, consent withdrawal                                                                                                                      |
| Consent / legitimate use                                           | Partial | Account terms acceptance at signup; no consent ledger; add consent capture + versioning; parental consent for minors missing                                                                                                                 |
| Data Principal rights (access, correction, erasure, grievance)     | Partial | Export/delete via ops actions + public deletion page; no self-serve full export/delete UI; publish SLA and grievance channel                                                                                                                 |
| Data Fiduciary obligations (accuracy, security safeguards)         | Partial | Approval tokens, audit redaction, rate limits, auth, content filter, gitleaks/audit gate; no certified ISMS/pen test (S2 external)                                                                                                           |
| Breach intimation                                                  | Gap     | Runbook exists; add notification template/owner and log of breach decisions                                                                                                                                                                  |
| Consent Manager / registration (if applicable)                     | Gap     | Not registered                                                                                                                                                                                                                               |
| Cross-border transfer restrictions                                 | Gap     | Not enforced; see residency flag limit                                                                                                                                                                                                       |
| Retention / erasure                                                | Partial | Enterprise retention policies + automatic leader-guarded purge scheduler (conversations/uploads/audit/memories/artifacts/workflows/India records/Meili best-effort) + 7-day backup rotation; define default policies and document backup lag |
| Children's data                                                    | Gap     | No age gate/parental consent; restrict marketing to minors                                                                                                                                                                                   |
| Significant Data Fiduciary obligations (DPIA, audit, DPO in India) | Gap     | Not assessed; do DPIA if designated                                                                                                                                                                                                          |

### GDPR (EU/UK users, if served)

| Requirement                                                                               | Status  | Evidence / action                                                                                                                                 |
| ----------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lawful basis & transparency                                                               | Partial | Privacy/terms pages; add purposes, legal bases, retention, subprocessors                                                                          |
| Data subject rights (access, rectification, erasure, portability, objection, restriction) | Partial | Export/delete via ops + admin tooling; no self-serve workflow; `noTraining`/settings flags                                                        |
| Consent & withdrawal                                                                      | Gap     | No consent ledger/withdrawal UI; marketing opt-in not modeled                                                                                     |
| Records of processing (ROPA)                                                              | Partial | This data map is a starting point; operator must maintain signed ROPA                                                                             |
| DPIA for high-risk processing                                                             | Gap     | Not documented; AI/medical/student data may require DPIA                                                                                          |
| Processor agreements (Art. 28)                                                            | Gap     | DPAs with subprocessors not stored here; execute before processing EU data                                                                        |
| Security of processing (Art. 32)                                                          | Partial | Encryption keys in env, access controls, audit logs, backups; no encryption-at-rest verification for pod volume/R2, no pen test yet (S2 external) |
| Breach notification (72h)                                                                 | Gap     | Runbook + alerting exist; add notification procedure/owner                                                                                        |
| International transfers (SCCs/adequacy)                                                   | Gap     | Not documented; confirm hosting/provider regions                                                                                                  |
| DPO / EU representative                                                                   | Gap     | Not appointed in repo                                                                                                                             |
| Automated decision-making (Art. 22)                                                       | Partial | AI outputs are assistive; approval gates for payments/sends/destructive actions; document human review                                            |

## 8. Operational security controls mapped to this repo

- **Chat-first approvals**: HMAC token (`CHAT_FIRST_APPROVAL_SECRET`, fallback
  derived from `JWT_SECRET`/`CREDENTIALS_KEY`/process-local random), 5-minute
  expiry, bound to userId + toolId + toolName + canonical input hash; invalid/
  expired attempts audited. Stateless (not single-use).
- **PII redaction**: `recordChatFirstAudit` redacts Aadhaar, PAN, Indian mobile
  numbers and emails before logging/persisting; `redactPII` in
  `packages/api/src/india/core/trust.ts`.
- **Tool abuse limits**: allowlisted tools, risky action names approval-gated,
  output cap 100k chars, prompt cap 50k chars, per-user rate limit 30/min
  (in-memory, single replica — see runbook §6).
- **Content safety**: content filter on messages/conversations/prompts, image
  prompt moderation, user content reports + admin moderation, feedback
  moderation. No comprehensive ML moderation of all outputs.
- **Uploads**: size limits per route, magic-byte/trailer checks on agent image
  writes and document parsing; not uniformly enforced on every upload route.
- **Secrets/deps**: gitleaks + `audit-ci --high` in CI; allowlist reviewed;
  `.env` mode 600 on pod; backups contain env snapshots in R2 (protect bucket
  credentials).
- **Audit/admin**: ops actions require header key + actor + reason/confirm +
  idempotency + pre-write audit; admin audit export gated by `read:audit_log`.

## 9. Open items before any compliance claim

1. Appoint DPO/grievance officer and publish contact + privacy notice with
   purposes, retention, subprocessors and rights process.
2. Implement self-serve account export and deletion (cascade + search index +
   backup lag notice), plus consent ledger/withdrawal and age gate.
3. Enforce or stop claiming data residency (`IN` flag is not physical routing).
4. Execute DPAs with subprocessors and document ROPA/DPIA.
5. Encrypt/verify backups at rest, separate backup credentials from pod `.env`,
   automate restore drills and alerts.
6. Complete external penetration test (S2) and remediate; track SOC 2/ISO
   roadmap separately (S12 external).
7. Add connector OAuth token encryption-at-rest, refresh and revoke flows (S8),
   and uniform upload magic-byte validation (S9).

## 10. S-15 operator / legal action plan (external, no certifications claimed)

Nothing in this section is completed by code; no SOC 2, ISO 27001, DPDP
registration, DPO appointment, DPA or penetration test exists today. Exact
actions for the operator:

| Item                                | Owner                      | Exact action                                                                                                                                                                                                                                                                                                                                                         | Evidence to file                                                                                                                                            |
| ----------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DPO / grievance officer             | Operator / legal           | Appoint a named Data Protection Officer and grievance officer (India DPDP + GDPR Art. 27 representative if EU users); publish name, email and postal address in `/privacy` and `/terms` (update `api/server/privacy.html`, `terms.html` via release).                                                                                                                | Appointment letter, published URL + screenshot, response SLA (e.g. 30 days).                                                                                |
| Legal review of notices             | External counsel           | Have counsel review `/privacy`, `/terms`, `/data-deletion` for purposes, lawful basis, retention (including 7-day backup lag), subprocessor list, children's data (no age gate -> do not market to under-18s), grievance and withdrawal process.                                                                                                                     | Counsel sign-off memo dated/versioned; notice version stored in repo.                                                                                       |
| DPAs with subprocessors             | Operator / legal           | Execute Data Processing Agreements with Runpod, Cloudflare (R2/fronting/AI), Dodo Payments, Opraiz gateway/model providers, ZeptoMail, and any enabled connector provider. Record role (controller/processor), regions and security terms.                                                                                                                           | Signed DPA PDFs in operator contract store; subprocessor table in privacy notice matches §5.                                                                |
| ROPA / DPIA                         | Operator / legal           | Maintain Records of Processing Activities from §2 data map; run a DPIA for AI/medical/student/high-risk processing; document mitigations.                                                                                                                                                                                                                            | Dated ROPA + DPIA documents; review annually or on new subprocessor.                                                                                        |
| Breach notification procedure       | Operator                   | Name incident commander + legal contact; template notifications for DPDP Data Protection Board/Data Principals and GDPR supervisory authority (72h) / data subjects; log every decision.                                                                                                                                                                             | Template + tabletop exercise record (date, participants, gaps).                                                                                             |
| Penetration test                    | Operator / external vendor | Scope: `https://baanzonchat.opraiz.com` web app/API, auth/MFA/passkeys, tenant isolation, MCP OAuth/trust, uploads, billing webhooks, public API keys, admin ops endpoints. Rules of engagement: staging or production with rate-limit heads-up, no destructive data, test accounts + API key provided, emergency contact. Require retest of high/critical findings. | Signed SOW/NDA, final report with CVSS + PoC, remediation tickets, retest letter. Do not publish "pentested" until report is received and highs remediated. |
| Security questionnaire / trust page | Operator                   | Answer from this repo's verified state only; list unresolved gaps (no certification, no DPO until appointed, no pentest until report).                                                                                                                                                                                                                               | Dated answers mapped to evidence.                                                                                                                           |

External blockers to keep visible: legal counsel, DPO appointment, subprocessor
DPAs, penetration-test vendor, and any certification body. Code-side
preparation for the pentest is tracked in S-01..S-31; no fake attestations.
