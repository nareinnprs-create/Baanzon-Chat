# Baanzon Chat — Security Hardening Execution Report (S-01..S-31)

- **Report date:** 2026-12-29
- **Repo / branch:** `C:\Users\manag\Baanzon Chat\BaanzonChat` — branch `b1`
- **Commit under report:** `c628d01dd` — `security: close approved S-01..S-31 hardening gaps (code + tests + docs)`
- **Previous baseline:** `6b456d530` — `docs: add final gap execution report [skip ci]`
- **Scope rule:** every code-fixable gap in S-01..S-31 was implemented end-to-end with tests and docs. External / operator-only items (credentials, store accounts, signing keys, legal/pentest, physical devices, Redis/Play/Apple/Expo/Tauri provisioning) are recorded with exact actions and are **not** faked.

## Live deploy / CI status (final)

- **Final CI on `de7d94516`: all 10 workflows SUCCESS** — Validate (static validation + full matrix + coverage gate), Tests (data-provider, data-schemas, packages/api, packages/client, api, config, client), Lint, Static checks, Typecheck, Build, Security, Integration, E2E, Deploy b1 to Runpod.
- **Deploy b1 to Runpod on `de7d94516`: SUCCESS**; pre-flip migration gate passed (after `9c969761c` fixed the billingpayments tokenHash index to `sparse: true`).
- **Live production:** pod `6nnynkgfesvwzs`, active slot `3091` behind gate `:3080`; `/livez` 200, `/readyz` 200 (`server/mongodb/meilisearch/llm ok`, `redis disabled`), security headers present (HSTS, X-Frame-Options SAMEORIGIN, X-Content-Type-Options nosniff, Referrer-Policy no-referrer, COOP/CORP, Permissions-Policy); new routes mounted (`/api/mcp/catalog` 401, `/api/admin/status/sso` 401, `/api/auth/passkeys/status` 200).
- Earlier intermediate failures were fixed forward: gitleaks generic-api-key false positive (`3d5ece09e`), migration index conflict (`9c969761c`), LibrarySchedules mock (`cc187fbf7`), API middleware mocks (`b32a5b76d`), index.spec formatting (`de7d94516`).

## Status legend

| Mark | Meaning |
|---|---|
| `code_done` | Implementation + tests merged in `c628d01dd`; no operator action needed for the code path. |
| `code_done + external` | Code is complete and fail-closed; production activation still needs the named credentials/config/infrastructure. |
| `audit_done + external` | Read-only audit/snapshot complete; remediation requires dependency upgrades/operator validation. |
| `docs_done + external` | Runbook/compliance/readiness documentation complete; execution is external (legal, vendor, accounts, devices). |

---

## Execution matrix

### P0 — exploitable / auth / money / tenant / data-loss class

| ID | Gap | Status | Outcome in `c628d01dd` |
|---|---|---|---|
| S-01 | Missing production secrets/config (approval/state/tenant/Redis/Code API/RAG/browser/UPI/Play/OAuth/SCIM/OCR/messaging/Indian connectors) | `code_done + external` | `CHAT_FIRST_APPROVAL_SECRET` required in production (fail-closed); `CONNECTORS_STATE_SECRET` required in production (OAuth start/callback 503); `WHATSAPP_APP_SECRET` / `TELEGRAM_WEBHOOK_SECRET` fail-closed; `DODO_WEBHOOK_SECRET` missing -> 503; accounting webhook secret fail-closed; operator env list documented (see Blockers). |
| S-02 | Tenant isolation strict mode off + tenant index verification | `code_done + external` | Boot migrations + offline tenant-index migration; deploy pre-flip runs `run-migrations.js --tenant` and `verifyTenantIndexes` exits non-zero on missing `tenantId` index. `TENANT_ISOLATION_STRICT` operator switch documented. |
| S-03 | Redis/shared security state (rate limits/sessions/SSE/leader) | `code_done + external` | Shared Redis/in-memory rate-limit helper (`packages/api/src/utils/rateLimitStore.ts`) with `redis_operations_total` metrics; falls back per-process when Redis is unset. Operator must provision Redis. |
| S-04 | Browser agent runtime/allowlist/Chromium on pod | `code_done + external` | Browser allowlist config and fail-closed gating wired; Chromium runtime + allowlist values remain operator pod config. |
| S-05 | Coding agent sandbox/approval secret/IPv6 rate limiter/in-memory limiter | `code_done` | IPv6-safe rate-limit key derivation; shared limiter seam; `CHAT_FIRST_APPROVAL_SECRET` fail-closed in production (chat-first approval routes). |
| S-06 | Admin MFA coverage exceptions/enrollment/lockout | `code_done` | `requireAdminMfa` (default ON) on `/api/admin/*`, billing admin (`/api/billing/admin/recent-dodo`, `apply-payment`), student billing admin, agents/skills marketplace moderation, feedback admin, India commerce/marketplace admin routes. Login, OAuth callbacks, `/api/admin/verify`, OAuth exchange/refresh stay outside the gate for enrollment. Startup warning when `ADMIN_MFA_REQUIRED=false`. Runbook: `docs/admin-mfa-runbook.md`. |
| S-07 | Upload malware scan wiring + prompt-injection coverage | `code_done + external` | Upload scanner wired into student-ID, speech/STT and avatar upload paths (fail-closed on scan failure); prompt-injection checks extended to connector tool output and DeepResearch page content. OCR credentials remain external (`OCR_API_URL`, `OCR_API_KEY`). |
| S-08 | SSRF DNS-rebinding TOCTOU (webhooks/page reader) | `code_done` | Pinned-DNS `pinnedFetch` (custom Node `lookup` returning the already-validated IP) used by public-API webhook delivery and DeepResearch `pageReader`; redirects re-validated per hop and capped. Docs: `docs/security-residency-ssrf.md`. |
| S-09 | UPI unique reference index/live verify/reconciliation | `code_done + external` | Durable partial unique index `{ kind: 1, 'data.providerTxnId': 1 }` (`kind: 'india_payment'`, string txn id), mirrored in schema + boot migration `010-indiarecords-upi-reference-index`; duplicate-key (11000/11001) mapped to HTTP 409 with payment left pending and no credits; `verifyUpiReferenceIndex()`. Live verification fail-closed until `UPI_VPA`/`UPI_PROVIDER`/`UPI_VERIFY_URL` are set; client UTR never accepted as proof. |
| S-10 | Billing crash-safe reservations + Dodo dedupe + RTDN config | `code_done + external` | `BillingPayment.status` `pending -> processing -> paid` reservation for Play verify and Dodo webhook/admin replay; atomic idempotent pack grant (`play:<externalId>` / `dodo:<externalId>` + `billingGrantKeys: { $ne: key }` guard); subscriptions via idempotent `setSubscription`; durable `BillingWebhookEvent` collection (unique `eventId`, 30-day TTL, migration `012-billingwebhookevents-indexes`) dedupes **all** Dodo event types and Play RTDN `messageId`; refund/dispute clawback claim; Dodo Standard Webhooks signature headers only (legacy fallback removed); Play RTDN constant-time token compare, shared-secret rejected in production. Play RTDN OIDC audience (`PLAY_RTDN_OIDC_AUDIENCE`) and `DODO_WEBHOOK_SECRET` remain external. |
| S-12 | Enterprise IP allowlist scope/cache/lockout + residency gating/EKM | `code_done + external` | IP allowlist applied to public API and agent API-key routes; self-lockout upserts rejected with `409 ip_allowlist_lockout` and audited; 30s per-process policy cache. Residency gating on connector tool execution/sync/chat-first connector tools (`451 residency_unavailable`) and `/api/agents/chat/*` (`modelResidency` middleware, fail-closed). Actual regional deployment/EKM is operator. |
| S-16 | Connector OAuth state/sync durability/queue | `code_done + external` | `CONNECTORS_STATE_SECRET` required in production (non-prod derived fallback only with `JWT_SECRET`/`CREDS_KEY`); durable `ConnectorSyncStore` over `IndiaRecord` (`connector_sync_job` / `connector_sync_log`, 100 jobs / 200 logs per user, 30-day pruning, `deadLettered: true` for DLQ triage) wired in `api/server/routes/connectors.js`. Sync runs inline (no background worker); provider OAuth credentials external. |
| S-17 | Webhook verification/replay residuals | `code_done + external` | WhatsApp `X-Hub-Signature-256` HMAC over raw body (raw body captured in `api/server/index.js` for `/india/messaging/` and `/accounting/webhook`); Telegram `X-Telegram-Bot-Api-Secret-Token` constant-time, fail-closed; inbound `messageId` dedupe prevents duplicate auto-replies; accounting webhook HMAC (`x-baanzon-signature` / `x-accounting-signature`) mounted before JWT auth, 503 unconfigured / 401 bad signature; Dodo/Play covered in S-10. |
| S-19 | RAG/memory vector/token index creation/backfill/reindex | `code_done + external` | `MongoVectorStore.ensureIndexes()` (lazy on search/upsert) creates `rag_chunk_identity` unique, `rag_chunk_collection`, `rag_chunk_tokens`, tenant-scoped `rag_chunk_tenant_tokens` and `rag_chunk_tenant_collection`; writes stamp `tenantId`, reads/deletes/counts tenant-scoped; memory schema adds tenant-scoped recall/backfill and vectorId indexes; existing bounded backfill/reindex routes remain entry points. Atlas `$vectorSearch` index creation is external. |
| S-20 | E-invoice signing/IRN + Tally/Zoho retry/signature | `code_done + external` | `resolveEInvoiceConfig` requires `IRP_ENDPOINT`, `IRP_CLIENT_ID`, `IRP_CLIENT_SECRET` (or `IRP_API_KEY`), `IRP_GSTIN` and an injected `EInvoiceSigner` (HMAC `IRP_SIGNING_KEY` non-prod fallback only); missing config/signer -> 503, signer/IRP failure -> 502, no fabricated IRN; submit route persists IRN/ack/QR. Accounting sync retries transient 5xx with bounded backoff, in-process retry queue + best-effort `india_accounting_sync_dlq` IndiaRecords; inbound accounting webhook HMAC verified. Live IRP/GSP + certified DSC/EVC signer and Tally/Zoho credentials remain external. |
| S-21 | Account/auth gaps: passkeys, login alerts, share list, dev OAuth/request logs, admin SSO, schedule history | `code_done + external` | Passkeys status/routes implemented as **fail-closed 501 seam** (no WebAuthn library installed); login alerts: server preference + new-device email (`loginAlert.hbs`) + UI toggle; shared-link list returns `_id`/public/access fields with manage-access UI; `OAuthClient` hashed-secret create/list/revoke + request-logs endpoint/UI; admin SSO status endpoint/UI (read-only); schedule run history endpoint/UI; i18n parity. Real WebAuthn (`@simplewebauthn/server` + browser), SMTP and full OAuth authorize/token flow remain external. |
| S-27 | MCP OAuth handoff trust/remote allowlist | `code_done + external` | `resolveMcpCatalogTrustPolicy`: **default enforce in production** (explicit opt-out supported); merged config validated (stdio cannot be overridden to remote; https only; no credentials in URL; host allowlist exact or `*.` subdomain); failures `403 MCP_REMOTE_NOT_TRUSTED` with reason; catalog entries carry `trusted`/`trustReason`. OAuth handoff fields (`oauth_url`/`oauthUrl`/`action`/`clientAction`/`serverName`/`toolName`/`url`/`data`) preserved through action wrapper, safety truncation, chat-first normalize; token logs redact secrets. `MCP_CATALOG_ALLOWED_REMOTE_HOSTS` override remains operator. |
| S-29 | Admin MFA enrollment/break-glass operational safety | `code_done + operator` | Enrollment steps, covered routes, `ADMIN_MFA_REQUIRED=false` break-glass procedure and startup warning documented in `docs/admin-mfa-runbook.md`; operator must enroll at least two admins before relying on production. |

### P1 — hardening / operations / release / documentation class

| ID | Gap | Status | Outcome in `c628d01dd` |
|---|---|---|---|
| S-11 | Temporary-chat memory exclusion in main agent injection | `code_done` | Shared `packages/api/src/memory/temporary.ts` helper reads `memory_preferences.excludeTemporaryChats` (default true), detects temporary chats and **fails closed** on missing/throwing preference lookup; wired into main agent memory (`memory.ts`), `AgentClient.useMemory`, responses/openai inline memory context and inline memory tool loader. Temporary chats receive no memory context, cannot call `set_memory`/`delete_memory`, and create no extraction processor. |
| S-13 | Dependency audit/lockfile/4GB npm ci | `audit_done + external` | Read-only `npm audit --omit=dev --json` on Node v24.22.1/npm 11.19.1: **47 prod advisories — 3 critical, 16 high, 17 moderate, 11 low** across 1797 prod deps. Critical: `mongodb`, `mongoose`, `@langchain/langgraph-checkpoint-mongodb`; high: `axios`, `es-toolkit`, `mammoth`, `@librechat/agents`, `cheerio`/`parse5` chain, `jsdom`, `rehype-katex`. Ordered remediation plan in `docs/dependency-audit-2026-12-29.md`; 4 GB `npm ci` not yet measured. |
| S-14 | Backup retention/restore drill/custom image | `docs_done + external` | `docs/dr-runbook.md` documents 7-nightly retention (up to 7-day deletion lag in backups), monthly on-pod and quarterly off-pod restore drills, backup-missing alert (no `backup ok` in 26h), custom image check, R2 encryption/versioning + credential separation, manual `env/env-<UTC>` snapshots. Last recorded drill 2026-11-16 (PASS); next drill operator. |
| S-15 | Legal/compliance/pentest/DPA/DPO | `docs_done + external` | `docs/compliance-dpdp-gdpr.md`: data map, rights/retention, consent, subprocessors, residency, DPDP/GDPR checklists, open items and exact operator/legal action plan (DPO/grievance officer, counsel review, DPAs, ROPA/DPIA, breach procedure, pentest SOW/retest, trust page). No certification/attestation claimed. |
| S-18 | Abuse/rate-limit shared store + marketplace/gallery indexing/limits | `code_done + external` | Shared Redis/in-memory rate-limit helper applied to marketplace, gallery, skills marketplace and artifact routes; marketplace listings/installs/reviews and artifact gallery/user_exports indexes added via boot migrations. Redis provisioning external; without Redis limits are per-process. |
| S-22 | Workflow approval recovery context/scan/timezone/trigger scope | `code_done` | Approval context persisted/recovered; recovery scan bounded; tenant scoping enforced; cron evaluation normalized to UTC; trigger ownership checked; workflow control store + durability specs extended. |
| S-23 | Retention admin meiliDelete/defaults + CloudFront URL expiry | `code_done` | Retention admin exposes `meiliDelete` and extended defaults; CloudFront signed URL expiry hard-clamped to **24h max** (`MAX_CLOUDFRONT_URL_EXPIRY_SECONDS`, config may only request less). |
| S-24 | Native/mobile/desktop/extension signing/updater/CSP/assetlinks/device QA | `code_done + external` | Tauri config fails closed: updater pubkey requires non-placeholder signing key, base64 pubkey check, https/no-credential endpoint, `TAURI_REQUIRE_UPDATER=true` on updater releases; Android `assetlinks.template.json` explicit `REPLACE_WITH_*` placeholders (live route keeps real fingerprints); mobile HTTPS-only WebView (`http://` rejected, `NSAllowsArbitraryLoads: false`, `mixedContentMode="never"`); browser extension CSP `script-src 'self'; object-src 'none'`; desktop CSP keeps `object-src 'none'`/`frame-ancestors 'none'` (`unsafe-inline` residual). Signing certs, store accounts, APNs/FCM/EAS, real Play fingerprint, Tauri keys and device QA remain external. |
| S-25 | Observability/alerting/status/OTel/load soak | `code_done + external` | `/livez`, `/readyz` (Mongo critical; Meili/Redis/LLM gateway optional -> degraded), bearer-auth `/metrics` (fail-closed when `METRICS_SECRET` unset) with Prometheus families; security headers incl. `Permissions-Policy` ahead of routes; Prometheus alert rules + operator checklist in `docs/security-observability.md`. Scraper, alert routing, status page, synthetic alert and load soak remain external. |
| S-26 | Deployment migration runner enforcement / auto-index discipline | `code_done` | `scripts/pod-apply-release.sh` runs staged `node scripts/run-migrations.js --tenant` (600s timeout, `MIGRATION_TIMEOUT_SECONDS`) before slot boot/flip; runs boot migrations, offline tenant-index migration and tenant-index verification; failure aborts deploy keeping active slot. Shell test `scripts/pod-apply-release.migration.test.sh`; docs `docs/deploy-migrations.md`. |
| S-28 | Account export background worker/storage lifecycle | `code_done + external` | Account export queue: Mongo metadata + files written mode `0600` under `USER_EXPORT_DIR`, TTL + sweep, secret stripping, rate limit. `USER_EXPORT_DIR` must be persistent operator storage; no object storage / lazy sweeper yet. |
| S-30 | Marketplace/artifact abuse review/rate limits | `code_done` | Marketplace/gallery/skills moderation and artifact routes get shared rate limits and admin capability + MFA gate; indexes for listings/installs/reviews/gallery; moderation tests extended. |
| S-31 | Public API/SDK security sign-off + docs | `docs_done + external` | `docs/go-to-market-sdk.md` §7 publish security checklist (scoped name, 2FA, granular token, provenance publish from clean tag, content audit, zero-dep audit, placeholder secrets, security contact, post-publish verification, deprecate plan). SDK is **not published**; npm org/token + sign-off remain operator. |

---

## Detailed implementation notes (from workstream agents)

- **S1 (auth/MFA/SSRF/uploads/enterprise):** `requireAdminMfa` middleware + tests; startup warning when disabled; `CHAT_FIRST_APPROVAL_SECRET` fail-closed; upload scan wired to student-ID, speech/STT and avatar; prompt-injection on connector output + DeepResearch; `pinnedFetch` with validated-IP `lookup`; IP allowlist on public API and agent API-key routes with `409 ip_allowlist_lockout`; residency gating on connectors and `/api/agents/chat/*`. Coordinator wired `requireAdminMfa` into India commerce/marketplace admin routes and skills marketplace moderation and updated tests.
- **S2 (payments/connectors/webhooks):** UPI partial unique index + migration `010` + 409 duplicate-key mapping + `verifyUpiReferenceIndex`; Play/Dodo `pending -> processing -> paid` crash-safe reservations, atomic idempotent pack grant, durable `BillingWebhookEvent` (`012`), all-event Dodo dedupe, clawback claim, Standard Webhooks headers only; Play RTDN `messageId` dedupe + constant-time secret; `CONNECTORS_STATE_SECRET` fail-closed in prod; durable connector sync store over `IndiaRecord` with DLQ flag; WhatsApp HMAC over `req.rawBody`, Telegram secret token, inbound dedupe. Coordinator added rawBody capture in `api/server/index.js` for `/india/messaging/` and `/accounting/webhook`.
- **S3 (memory/RAG/e-invoice):** temp-chat exclusion fail-closed helper wired into all main agent memory paths; RAG tenant indexes + memory tenant indexes + lazy `ensureIndexes`; e-invoice `EInvoiceSigner` seam + fail-closed 503/502 behavior; accounting retry/backoff, in-process queue, DLQ IndiaRecords, HMAC webhook verification. Coordinator fixed circular dependency by moving `EInvoiceSigner` type to `types.ts`.
- **S4 (account/auth):** passkeys fail-closed 501 seam; login alerts server preference + new-device email + UI toggle; share list `_id`/public/access projection + manage access UI; OAuth client hashed secrets + request logs endpoint/UI; admin SSO status endpoint/UI; schedule run history endpoint/UI; i18n parity across locales.
- **S5 (workflows/retention/deploy/export/abuse):** workflow approval context/recovery/tenant/cron UTC/trigger ownership; retention `meiliDelete` + defaults + CloudFront expiry clamp 24h; deploy pre-flip migration gate + shell test; account export background queue (Mongo metadata, `0600` files, TTL/sweep, rate limit, secret stripping); shared Redis/in-memory rate-limit helper on marketplace/gallery; marketplace/gallery/user_exports indexes.
- **S6 (MCP/headers/native/audit/docs):** MCP remote trust policy (coordinator changed default to enforce in production, explicit off supported) + OAuth handoff preserved; `Permissions-Policy` header; Tauri updater fail-closed, assetlinks template, extension CSP, mobile HTTPS-only; observability spec; dependency audit; DR, compliance, SDK, native readiness docs; MCP trust/token review.

## Verification evidence (local + final CI at `de7d94516`)

| Check | Result |
|---|---|
| `packages/data-schemas` build | PASS |
| `packages/api` build | PASS |
| `tsc --noEmit` — `packages/api` | PASS |
| `tsc --noEmit` — `client` | PASS |
| Targeted tests — S1 | `packages/api` 97; `api` 63 + extras |
| Targeted tests — S2 | `packages/api` 7/85; `api` 4/36 + 2; `data-schemas` 3/18 |
| Targeted tests — S3 | `packages/api` 92 + 180 regression; `api` 8 + 33 memory |
| Targeted tests — S4 | `packages/api` 62; `data-schemas` 102; `api` 118; `client` 27; workspace typechecks/builds pass |
| Targeted tests — S5 | `packages/api` 14/150; `data-schemas` 3/20; `api` 11/89; `data-provider` 13; `scripts/pod-apply-release.migration.test.sh` PASS |
| Targeted tests — S6 | `packages/api` 57; `api` 179; `desktop` 5; `extension` 6; mobile selfcheck + typecheck PASS |
| Coordinator integration | `data-schemas` + `api` builds PASS; `packages/api` + `client` tsc PASS; targeted tests PASS; full static checks + lint PASS in CI |
| Commit footprint | 302 files changed, 13,326 insertions, 899 deletions; 80 spec/test files touched |
| Final CI on `de7d94516` | **All 10 workflows SUCCESS** - Validate, Tests, Lint, Static checks, Typecheck, Build, Security, Integration, E2E, Deploy |
| Live deploy | `Deploy b1 to Runpod` SUCCESS on `de7d94516`; live `/livez` 200, `/readyz` 200, security headers and new routes verified. |

## External / operator blockers (exact actions)

### Secrets and configuration

| Item | Exact action |
|---|---|
| `CHAT_FIRST_APPROVAL_SECRET` | **Required in production** (approval routes fail closed without it). Generate a long random value and set it in the active slot `.env` (mode 600). |
| `CONNECTORS_STATE_SECRET` | Required in production for connector OAuth state; missing -> 503 on start/callback. Set in `.env`. |
| `WHATSAPP_APP_SECRET` | Meta app secret; required in production for `X-Hub-Signature-256` HMAC. Set in `.env`. |
| `TELEGRAM_WEBHOOK_SECRET` | Set secret token in BotFather webhook config and matching `.env`; missing -> fail closed. |
| `ACCOUNTING_WEBHOOK_SECRET` | Shared HMAC secret for inbound accounting webhook; unconfigured -> 503. |
| `IRP_ENDPOINT`, `IRP_CLIENT_ID`, `IRP_CLIENT_SECRET` (or `IRP_API_KEY`), `IRP_GSTIN` | Live IRP/GSP credentials. Production must inject a certified DSC/EVC signer via `createEInvoiceAdapter({ signer })`; `IRP_SIGNING_KEY` HMAC fallback is non-production only. |
| UPI: `UPI_VPA`, `UPI_PROVIDER`, `UPI_VERIFY_URL` | Provision live UPI merchant keys + PSP verification endpoint; run PSP settlement reconciliation per operator runbook. |
| Play RTDN: `PLAY_RTDN_OIDC_AUDIENCE` (optional `PLAY_RTDN_SERVICE_ACCOUNT_EMAIL`) | Create Google Play service account + Pub/Sub push subscription with OIDC audience; shared-secret path is rejected in production. |
| `DODO_WEBHOOK_SECRET` | Copy from Dodo dashboard (Standard Webhooks); missing -> 503. Run Dodo payment/refund reconciliation. |
| OCR: `OCR_API_URL`, `OCR_API_KEY` | Provision OCR provider credentials (outbound call only, no inbound webhook route). |
| OAuth / SCIM / SAML / OpenID provider config | Set client IDs/secrets/issuer/SCIM token in `.env` for enabled identity providers. |
| Redis | Provision Redis and set connection env so shared rate limits/sessions/SSE/leader state are cross-replica; otherwise per-process fallback applies. |
| `TENANT_ISOLATION_STRICT` | Enable after migrations/tenant backfill verified; keep `MONGO_AUTO_INDEX=false` and rely on deploy migration gate. |
| Code API / RAG / browser allowlists | Set Code API base/key, RAG provider config and browser allowlist; install Chromium runtime on the pod. |
| `MCP_CATALOG_REMOTE_TRUST_POLICY` | Defaults to **enforce in production**; set `off` only if intentionally preserving legacy installs. Extend `MCP_CATALOG_ALLOWED_REMOTE_HOSTS` only for reviewed hosts (empty string denies all remote installs). |
| SMTP (login alerts) | Configure SMTP/ZeptoMail credentials so new-device login alert emails deliver. |
| `USER_EXPORT_DIR` | Point to persistent storage on the pod; ensure disk quota/monitoring for export files (TTL sweep enabled). |
| `METRICS_SECRET` | Set long random value; confirm no startup warning; keep only in scraper secret store. |
| `ADMIN_MFA_REQUIRED` | Keep `true`/unset in production; enroll at least two admins in TOTP first; use `false` only temporarily for break-glass per `docs/admin-mfa-runbook.md`. |
| `BAANZON_CSP_REPORT_ONLY=false` | Optional: enforce nonce CSP after verifying SPA reports. |

### Dependencies and build

- Run `npm audit fix --omit=dev` on a branch for `axios`, `es-toolkit`, `mammoth`, validate, and commit lockfile.
- Major upgrades (separate PRs): `mongoose@9.13.x` + `mongodb@8.x`, `@langchain/langgraph-checkpoint-mongodb@2.0.0`, `@librechat/agents@4.2.45`, `jsdom@31.3.0`, `rehype-katex@1.2.0`; re-audit to zero high/critical or document accepted residual with owner/expiry/control.
- Measure 4 GB `npm ci` in a memory-capped container (`docker run --rm -m 4g ... npm ci`), record peak RSS/time; do not claim 4 GB suffices until measured.

### Native / mobile / desktop / extension

- Generate Android vc7 AAB upload, replace both `REPLACE_WITH_*` placeholders in `android-twa/assetlinks.template.json` from Play Console App integrity, verify served `/.well-known/assetlinks.json`.
- Provision Apple/Google store accounts, signing certificates, APNs/FCM credentials, `expo-notifications` native sender, EAS build; re-run `expo prebuild` and test on physical devices.
- Generate Tauri signing keys + `TAURI_UPDATER_PUBKEY`, host update manifest on HTTPS; build/sign desktop releases; remove desktop CSP `'unsafe-inline'` only after testing against server nonce CSP.
- Create Chrome Web Store / Edge Add-ons listing, review extension CSP and publish; store review accounts/QA.

### Legal / compliance / security validation

- Appoint DPO/grievance officer; publish contact in privacy/terms; counsel review of privacy/terms/data-deletion; execute DPAs with Runpod, Cloudflare, Dodo, Opraiz/model providers, ZeptoMail and enabled connectors; maintain ROPA + DPIA; breach notification tabletop.
- Engage external penetration-test vendor (scope in `docs/compliance-dpdp-gdpr.md` §10), remediate highs, obtain retest letter. Do not claim "pentested".
- SOC 2 / ISO 27001 roadmap is external; no certification exists.

### Other operator actions

- **npm publish** of `sdk/baanzon-chat`: follow `docs/go-to-market-sdk.md` §7 (scoped name, npm org + 2FA, granular token, provenance publish from clean tag, content/secret audit, security contact, post-publish verification). Package is not published.
- **Restore drill:** run `bash scripts/dr-drill-mongo.sh` (monthly on pod) and quarterly off-pod R2 restore; record date/initials; enable R2 encryption/versioning and separate backup credentials; push `env/env-<UTC>` snapshots on secret changes.
- **External alerts/status:** configure scraper for `/livez`, `/readyz`, bearer `/metrics`; load Prometheus alert rules from `docs/security-observability.md`; route page/ticket; publish external status page; run one synthetic alert; alert on missing `backup ok` in 26h and `/readyz` non-200 for 2m; load soak test.
- **Atlas `$vectorSearch` index** creation/tuning in Atlas UI/API; run boot migrations / `ensureIndexes` on existing data and backfill RAG tenant tags.
- **Play/Dodo/UPI reconciliation** operator runbooks and periodic settlement checks.
- **Verify deploy:** confirm pre-flip migration gate succeeded in the `Deploy b1 to Runpod` run, `/readyz` 200, and `node scripts/run-migrations.js --verify` on pod.

## Residual risks (honest limits)

1. **Passkeys:** routes exist but return 501 — real WebAuthn requires adding `@simplewebauthn/server` and browser package.
2. **Login alerts:** OpenID token-reuse branch is not hooked; only new-device/password-style login alerts are wired.
3. **OAuth apps:** `OAuthClient` hashed-secret create/list/revoke + request logs exist, but full authorize/token flow is not built.
4. **Admin SSO:** status endpoint/UI is read-only; actual SSO login flow depends on external IdP config.
5. **Schedule run history:** capped at 50 rows / 90-day TTL.
6. **Accounting retry/DLQ:** in-process retry queue plus best-effort `india_accounting_sync_dlq` IndiaRecords; no durable multi-replica worker; inbound Tally/Zoho webhook verifies and acknowledges without provider-specific ledger mutations.
7. **Account export:** local disk (`USER_EXPORT_DIR`), not object storage; sweeper runs opportunistically, not lazily/background-daemon.
8. **RAG legacy rows:** rows written before tenant tagging have no `tenantId`; readable only via globally unique, tenant-checked `collectionId` until reindexed.
9. **Atlas `$vectorSearch`:** index creation/optimization remains external.
10. **Model residency:** middleware covers `/api/agents/chat/*` only; background jobs or future direct gateway call sites are not individually gated. Actual regional deployment/EKM is operator.
11. **IP allowlist:** admin login and OAuth callbacks are outside the allowlist gate; policy cache is 30s per process (multi-replica converges on TTL).
12. **MCP:** trust policy covers built-in catalog installs; direct user-created DB MCP server routes rely on existing registry domain/address allowlist and SSRF controls.
13. **Tauri CSP:** `script-src` still includes `'unsafe-inline'` for the remote SPA shell.
14. **WhatsApp rawBody:** captured in `api/server/index.js` only for `/india/messaging/` and `/accounting/webhook`; other future webhook routes must add themselves to that verify hook.
15. **Connector sync:** runs inline on request with durable history/DLQ records; no background worker/queue.
16. **Redis fallback:** when Redis is unset/unavailable, rate-limit/security state is per-process (weaker across replicas).
17. **CloudFront signed URLs:** still expire by design (clamped to max 24h; config can only shorten).
18. **Dependency advisories:** 47 prod advisories (3 critical/16 high) remain open in `package-lock.json`; remediation plan documented but not yet executed.

## Operator next-steps checklist

- [x] Watch the 10 CI workflows on `de7d94516` to completion — all SUCCESS (Validate, Tests, Lint, Static checks, Typecheck, Build, Security, Integration, E2E, Deploy).
- [x] Confirm `Deploy b1 to Runpod` pre-flip migration gate passed and `/readyz` is 200 on active slot 3091; previous slot retained for rollback.
- [ ] Set required production secrets: `CHAT_FIRST_APPROVAL_SECRET`, `CONNECTORS_STATE_SECRET`, `WHATSAPP_APP_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `ACCOUNTING_WEBHOOK_SECRET`, `DODO_WEBHOOK_SECRET`, `METRICS_SECRET`.
- [ ] Enroll at least two admin accounts in TOTP and verify `403 mfa_required` for non-enrolled admin sessions; keep `ADMIN_MFA_REQUIRED` enabled.
- [ ] Configure SMTP/ZeptoMail for login alert emails and test a new-device alert; verify UI preference toggle.
- [ ] Provision Redis and confirm shared rate-limit/session/SSE/leader state works across replicas; check `redis_operations_total{status="error"}`.
- [ ] Set UPI (`UPI_VPA`, `UPI_PROVIDER`, `UPI_VERIFY_URL`), Play RTDN service account + OIDC audience, OCR keys, IRP credentials + certified DSC/EVC signer, Tally/Zoho credentials.
- [ ] Set OAuth/SCIM/SAML/OpenID provider configs; enable `TENANT_ISOLATION_STRICT` only after migration/index verification passes.
- [ ] Configure Code API, RAG provider and browser allowlist; install Chromium on the pod; verify `/api/agents/chat/*` residency fail-closed with a test policy.
- [ ] Decide `MCP_CATALOG_REMOTE_TRUST_POLICY` (leave production default `enforce`) and set `MCP_CATALOG_ALLOWED_REMOTE_HOSTS` only for reviewed hosts.
- [ ] Point `USER_EXPORT_DIR` at persistent storage and verify an export file is mode `0600`, expires via TTL, and strips secrets.
- [ ] Run dependency remediation: patch-level `npm audit fix --omit=dev`, then major upgrades (mongoose/mongodb, LangGraph checkpoint, agents/jsdom/rehype-katex); re-audit to zero high/critical or document accepted residual.
- [ ] Measure 4 GB `npm ci` in a capped container and record evidence.
- [ ] Run monthly `scripts/dr-drill-mongo.sh` and schedule quarterly off-pod R2 restore; enable R2 encryption/versioning and separate backup credentials; refresh `env/env-<UTC>`.
- [ ] Configure external scraper + Prometheus alert rules + status page; run one synthetic alert and a load soak.
- [ ] Native: replace assetlinks placeholders from Play Console, provision signing certs/APNs/FCM/EAS/Tauri keys, build and test on physical devices, publish extension.
- [ ] Legal: appoint DPO, counsel review notices, execute DPAs, ROPA/DPIA, breach tabletop; engage pentest vendor and remediate.
- [ ] SDK: complete npm scope/2FA/token, run publish checklist, publish with provenance after operator sign-off.
- [ ] Create Atlas `$vectorSearch` index, run tenant reindex/backfill, and verify `node scripts/run-migrations.js --verify` on the pod.
- [ ] Update this report's CI/deploy status lines with the final workflow results and live verification evidence.

---

*Generated/updated 2026-12-29 from `SECURITY-GAPS-EXECUTION-TRACKER-2026-12-29.md`, final HEAD `de7d94516`, and `docs/*` runbooks. All code-fixable items complete; external/operator actions remain as listed.*
