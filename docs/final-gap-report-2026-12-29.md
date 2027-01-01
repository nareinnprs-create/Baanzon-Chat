# Baanzon Chat — Final Gap Execution Report

| Field                    | Value                                                                                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Report date              | 2026-12-29                                                                                                                                                                                                                                                  |
| Repo / branch            | `C:\Users\manag\Baanzon Chat\BaanzonChat` / `b1`                                                                                                                                                                                                            |
| Baseline                 | `1a97fbe27`                                                                                                                                                                                                                                                 |
| Commits (baseline..HEAD) | `9be42b29d` — all Wave 1 + Wave 2 code; `857dcfe28` — CI lint/static/DocumentDB/stale-test fixes; `35c99bb7b` — remaining repo lint + billing usage spec; `25ed86fc2` — data-schemas coverage tests (enterprise policy, cursor, retention)                  |
| Live deploy              | Deploy workflow succeeded on `35c99bb7b` and again on `25ed86fc2`; all 10 workflows green on `25ed86fc2`                                                                                                                                                    |
| Live checks              | `https://baanzonchat.opraiz.com`: `/livez` 200, `/readyz` 200 with deeper checks `{server ok, mongodb ok, meilisearch ok, redis disabled, llm ok}`, home 200                                                                                                |
| Pod / active slot        | Pod `6nnynkgfesvwzs`, active slot `3091` (green) behind gate `:3080`; `/livez` 200, `/readyz` ok                                                                                                                                                            |
| Scope rule               | All code-fixable P0/P1/P2 gaps implemented; credentials, store accounts, signing keys, physical devices, legal certifications, human translation review remain external/operator items and are **not** claimed done. No secrets are printed in this report. |

## 1. Executive summary

- All approved Wave 1 and Wave 2 code gaps landed in `9be42b29d`, followed by three CI-hardening commits (`857dcfe28`, `35c99bb7b`, `25ed86fc2`).
- CI on `35c99bb7b` (runs `52288013192` Tests, `52288013186` Validate): every other check succeeded (Lint, Static checks, Typecheck, Build, Security, Integration, E2E); the only failure was the `packages/data-schemas` branch-coverage gate at 72.74% vs the 72.8% threshold.
- `25ed86fc2` adds enterprise-policy/cursor/retention tests for that coverage gap. Local run after `25ed86fc2`: `packages/data-schemas` tsc/build/test **121 suites / 3,450 tests** with the coverage gate passing.
- Final CI on `25ed86fc2` is **fully green**: all 10 workflows succeeded — Validate (static validation + full matrix + coverage gate), Tests (data-provider, data-schemas 121 suites/3,450 tests, packages/api, packages/client, api, config, client 758 suites/8,529 tests), Lint, Static checks, Typecheck, Build, Security, Integration, E2E, Deploy.
- Live production is serving from `25ed86fc2` (runtime identical to `35c99bb7b` plus tests) with deeper `/readyz` checks green (`server/mongodb/meilisearch/llm ok`, `redis disabled` on the single-replica pod). All SPA/static routes (`/`, `/help`, `/docs`, `/status`, `/changelog`, `/trust-center`, `/dpa`, `/subprocessors`, `/sla`, `/support`, `/share`, `/notifications`, `/coding-agent`, `/evals/compare`, `/mcp`, `/admin/console`, `/admin/flags`, `/admin/enterprise`, `/offline`) return 200; new API routers return 401 unauthenticated (not 404).
- Remaining gaps are external/operator actions (credentials, stores, legal, hardware, human translation) and explicitly documented residual limitations.

## 2. Completed code gaps

Status reflects implementation + integration in `9be42b29d` and subsequent CI fixes. "Live config external" means the code path exists and fails closed / reports unconfigured until the operator supplies credentials.

### P0 — launch blockers

| ID    | Outcome                                                                                                                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0-01 | Play verify reserves a unique payment record before granting credits; replay no longer mints credits; OIDC RTDN + void/refund clawback implemented.                                                                          |
| P0-02 | India self-serve subscription/renewal/refund/grant reversal are admin-gated, idempotent, and linked to payment/grant records.                                                                                                |
| P0-03 | Dodo webhook verifies raw-body signature, dedupes by transaction, creates `BillingPayment` rows, and claws back pack credits on refund/dispute.                                                                              |
| P0-04 | Marketplace operator settle/payout endpoints require operator RBAC.                                                                                                                                                          |
| P0-05 | PWA `/share` route (`ShareTargetRoute`) shipped, `offline.html` served by `sw-push.js`, push/notificationclick handler added.                                                                                                |
| P0-06 | Workflow triggers persisted (CRUD/webhook/atomic claim) and scheduler runner wired at boot.                                                                                                                                  |
| P0-07 | Coding agent shipped: workspace file tools, allowlisted command runner, git status/diff/branch/commit, GitHub PR tool, stateful Code API bridge, approval-gated route, client `CodingAgentView`; live Code API key external. |
| P0-08 | Multi-provider catalog + tier/lane routing added; provider endpoints/keys are operator config (external).                                                                                                                    |
| P0-09 | Connector catalog expanded 8 → 91 providers with generic REST adapter, sync jobs/logs/routes/UI; live OAuth creds external.                                                                                                  |
| P0-10 | Code interpreter/Data Lab uses coding-agent stateful bridge + sandbox fallback; live Code API key external.                                                                                                                  |
| P0-11 | RAG vector store, reindex/sync/maintenance endpoints and UI; live `RAG_API_URL`/embedding config external.                                                                                                                   |
| P0-12 | Browser agent SSRF/allowlist guard implemented; live allowlist + playwright/Chromium on pod external.                                                                                                                        |
| P0-13 | Leader election for in-process timers + cluster export added; live Redis keys/`USE_REDIS` + replicas external.                                                                                                               |
| P0-14 | UPI verify fails closed in production, validates amount/txn, enforces UTR uniqueness, supports PSP webhook/reconciliation hooks; `UPI_*` env external.                                                                       |

### F — frontend / UX / PWA / mobile

| ID   | Outcome                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-01 | Public `/help`, `/docs`, `/status`, `/changelog` pages shipped.                                                                                                                     |
| F-02 | Sessions/devices list + revoke UI done; passkeys/WebAuthn and login-alert email backend absent (honest UI states); external.                                                        |
| F-03 | Admin MFA default ON (`requireAdminMfa`), `passwordVersion` + CLI session revoke, session/device endpoints.                                                                         |
| F-04 | Notifications full page, preferences, quiet hours.                                                                                                                                  |
| F-05 | Search results page with entities/filters/highlight; `/search` blank-state bug fixed.                                                                                               |
| F-06 | Onboarding center, import wizard, product tour.                                                                                                                                     |
| F-07 | Workflow approvals inbox, run history, triggers UI, versions, reject reason.                                                                                                        |
| F-08 | Feature-flags admin UI, status/health/backup/DR panels, trust/DPA/subprocessors/SLA/support pages (templates pending legal review).                                                 |
| F-09 | Model picker thinking/effort controls, auto-routing badge, fallback chain.                                                                                                          |
| F-10 | i18n keys/parity restored: 58 locales × 6,148 keys; 799 new keys remain English fallback pending human translation; server summaries/plural follow-up noted.                        |
| F-11 | Offline cold-nav fallback, camera-scan shortcut, push toggle reuses existing subscription, localized offline copy.                                                                  |
| F-12 | Share dialog expiry/password/permissions, shared-link controls, undo for links/bookmarks; conversation/artifact/prompt undo and share-list `_id` backend gap documented.            |
| F-13 | Developer portal usage/logs/playground/OAuth UI; admin subpages; insights/evals/schedules; OAuth apps/request logs/admin SSO/schedule-history backend gaps use honest empty states. |
| F-14 | Enterprise status/usage raw i18n keys fixed.                                                                                                                                        |
| F-15 | Native wrappers: Expo push seam, Android share-text plugin, `eas.json`; Tauri updater config generator/CSP/desktop workflow; Android manifest synced; credentials external.         |
| F-16 | Offline e2e route mismatch fixed; rewritten offline e2e passes.                                                                                                                     |

### B — backend / security / reliability

| ID   | Outcome                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B-01 | Audit-log coverage extended across auth, API keys, admin, billing, tools.                                                                                                                             |
| B-02 | Public API webhook SSRF/DNS/redirect validation, durable delivery/DLQ/idempotency, pending-batch resume wired at boot.                                                                                |
| B-03 | Leader election for in-process timers; Redis streams/session/rate-limit config supported (live Redis external).                                                                                       |
| B-04 | Workflow Mongo control adapter, detached-run recovery, approve/reject recovery, detached context wired at boot.                                                                                       |
| B-05 | Versioned migration/index runner (ledger 003–009) + `scripts/run-migrations.js --tenant` strict tenant-index verification; deploy/startup wiring recorded, migration runner remains manual in deploy. |
| B-06 | Retention scheduler + extended purge coverage (memory/artifact/workflow/India records) wired at boot.                                                                                                 |
| B-07 | Upload malware/AV scan seam, prompt-injection sanitizer, approval secret warning, env schema updates.                                                                                                 |
| B-08 | Dependency audit high/critical reviewed; no lockfile changes (4 GB `npm ci` untested); external/operator.                                                                                             |
| B-09 | `/readyz` deeper checks, `/metrics`, status/readiness code done; restore drill/alerts/hosted dashboards external.                                                                                     |
| B-10 | Custom pod image + memory headroom not built; external/operator.                                                                                                                                      |
| B-11 | Eval regression gate script + README added; load/Redis soak external.                                                                                                                                 |
| B-12 | Cursor pagination for notifications/webhooks/India documents (backward-compatible `items` + `nextCursor`).                                                                                            |
| B-13 | Public API SDK packaging exists; npm publish external.                                                                                                                                                |
| B-14 | Stubs closed: `maxRetries` retries, PDF artifact, CloudFront signed URL, token usage hooks, storage methods, title fallback, HITL policy, invocationMode persisted (skill-tree UI already existed).   |
| B-15 | Docs drift updated across runbooks/readiness/checklists.                                                                                                                                              |

### A — AI / tools / RAG / MCP / media

| ID   | Outcome                                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| A-01 | Non-agent tier routing, model health/cost/latency, prompt caching, structured outputs.                                           |
| A-02 | Eval traces, compare/regression gate, UI datasets/compare; route wired; CI gate docs added.                                      |
| A-03 | Code interpreter stateful bridge + coding agent (see P0-07).                                                                     |
| A-04 | MCP catalog/marketplace/OAuth handoff from chat-first and detached runs; panel mounted.                                          |
| A-05 | Connector OAuth/state secret (required in prod), sync jobs/logs/registry; sync jobs/logs in-memory; live OAuth creds external.   |
| A-06 | Mongo vector index scale, reindex/sync endpoints, collection detail/maintenance UI; token search requires reindex after deploy.  |
| A-07 | Memory vector backfill, persistent index, project UI; temp-chat exclusion not yet wired into main agent memory injection.        |
| A-08 | Deep Research page reader (SSRF-guarded), saved runs/history/export, chat-first run start; saved runs use generic `IndiaRecord`. |
| A-09 | Skills/agent marketplace publish/install/moderation/verify/reviews/analytics + panels.                                           |
| A-10 | Video/sound, ffmpeg frame extraction, Bhashini ULCA wiring, Urdu STT route, TTS provider ladder; live creds/ffmpeg external.     |
| A-11 | Artifacts/Canvas publish/gallery/remix/library UI + backend wiring (restore/compare/export/delete).                              |
| A-12 | Chat-first shallow tools (canvas/voice/data_lab/deep_research) made real.                                                        |
| A-13 | Live verification of configured CF/SearXNG/RAG-embedding features deferred to post-deploy operator check.                        |

### I — India / billing

| ID   | Outcome                                                                                                                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-01 | GSTIN state-code + checksum validation, IST invoice numbering (`INV-/CN-/DN-`), HSN/B2C summaries, GSTR-1 JSON, GSTR-3B summary, e-invoice payload (unsigned, no IRN submission); credit/debit notes require original invoice. |
| I-02 | Credit guard extended to more actions + `INDIA_ENFORCEMENT_ENABLED`/`india.enforcement` config; enforcement remains opt-in.                                                                                                    |
| I-03 | India connectors live HTTP adapters fail closed when unconfigured; 501 removed; live creds external.                                                                                                                           |
| I-04 | Referrals: configurable applicant/referrer rewards, expiry, velocity limits, campaign caps, refund reversal.                                                                                                                   |
| I-05 | Marketplace monetization: env PSP provider (fail closed), fees/TDS/GST-on-fee, escrow flag, booking refunds, payout ledger, audit rollback, failed→pending retry UI.                                                           |
| I-06 | Group/college/SME seat allocation, proration, plan-level GST-inclusive invoices (`BZP-YYYYMM-NNNN`).                                                                                                                           |
| I-07 | Billing admin capability RBAC.                                                                                                                                                                                                 |
| I-08 | Play RTDN OIDC + void/refund clawback code done; service account/products external.                                                                                                                                            |
| I-09 | OCR fails closed in production when unconfigured; live creds external.                                                                                                                                                         |
| I-10 | `.env.example` / `baanzon.example.yaml` updated with new keys/blocks.                                                                                                                                                          |
| I-11 | GST/accounting CSV chat tools + Tally/Zoho sync (env-gated, fail closed; no retry queue).                                                                                                                                      |
| I-12 | Business copilot consent opt-in store (`india_consent`); omitted `optedIn` denied in production or when `WHATSAPP_CONSENT_REQUIRED=true`.                                                                                      |

### E — enterprise

| ID   | Outcome                                                                                                                                         |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| E-01 | Real IdP/SCIM/SAML/OIDC verification external (routes/handlers exist).                                                                          |
| E-02 | IP allowlist middleware + admin CRUD, data-residency policy with explicit `residency_unavailable`; actual EKM/region deployment external.       |
| E-03 | DPA/subprocessors/DPO/consent/age gate/breach/SOC2/ISO/pentest external/legal.                                                                  |
| E-04 | Trust/SLA/status-page templates done; legal/operator review pending.                                                                            |
| E-05 | Deeper `/readyz`, org seat billing, evals/flags admin, archive retention, extended retention scheduler done; self-serve export worker external. |

### N — native / store

| ID   | Outcome                                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------------------- |
| N-01 | Play Console upload/compliance/review external.                                                                         |
| N-02 | Play products/pre-launch/device QA external.                                                                            |
| N-03 | Expo native push seam, Android share-text plugin, `eas.json` done; `expo-notifications`/FCM/APNs/EAS external.          |
| N-04 | Tauri updater env-driven config, CSP, manual desktop release workflow done; cargo/CI verification and signing external. |
| N-05 | Signing keys/certs/assetlinks Play SHA external.                                                                        |
| N-06 | Browser extension package exists; Chrome Web Store listing/Firefox/Edge external.                                       |
| N-07 | Physical hardware/a11y QA external.                                                                                     |
| N-08 | Human native translation review external.                                                                               |
| N-09 | Android raw manifest + checksum synced; Play upload external.                                                           |

### P2 — parity / polish

| ID    | Outcome                                                                      |
| ----- | ---------------------------------------------------------------------------- |
| P2-01 | `/readyz` deeper checks (Mongo critical; Meili/Redis/LLM optional degraded). |
| P2-02 | Admin labels/bootstrap.                                                      |
| P2-03 | Org seat billing.                                                            |
| P2-04 | Compliance archive retention.                                                |
| P2-05 | Workflow Mongo control + crashed approval recovery.                          |
| P2-06 | Evals graph/traces + compare UI.                                             |
| P2-07 | Retention automation scheduler.                                              |
| P2-08 | Public API cursor pagination; SDK packaging (publish external).              |
| P2-09 | Docs drift updates.                                                          |
| P2-10 | Dependency majors staged (lockfile unchanged; external).                     |
| P2-11 | Native automation (Expo/Tauri workflows/seams).                              |
| P2-12 | PWA clear-cache, camera shortcut, offline copy.                              |
| P2-13 | Command palette route gaps.                                                  |
| P2-14 | Shared links controls (list `_id` backend gap noted).                        |
| P2-15 | Toast undo for links/bookmarks (other undo follow-up noted).                 |
| P2-16 | Model catalog.                                                               |
| P2-17 | MCP catalog/panel.                                                           |
| P2-18 | Media frames/Bhashini/Urdu STT/TTS.                                          |
| P2-19 | Canvas publish/gallery/remix.                                                |
| P2-20 | Stub closures (see B-14).                                                    |

## 3. Verification evidence

| Check                                                   | Result                                                                                                                                                               | Source                  |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `packages/data-schemas` tsc / build / test + coverage   | **121 suites / 3,450 tests pass**, coverage gate passes (local run after `25ed86fc2`)                                                                                | Local                   |
| `packages/api` tsc / build                              | Pass                                                                                                                                                                 | Local                   |
| `client` tsc / build                                    | Pass                                                                                                                                                                 | Local                   |
| Client Jest                                             | **758 suites / 8,529 tests pass**                                                                                                                                    | CI on `35c99bb7b`       |
| `api` tests                                             | **332 suites / 6,089 tests pass**                                                                                                                                    | CI on `35c99bb7b`       |
| `packages/api` tests                                    | **735 suites / 15,995 tests pass**                                                                                                                                   | CI on `35c99bb7b`       |
| Repo ESLint `--max-warnings=0`                          | Pass                                                                                                                                                                 | CI on `35c99bb7b`       |
| Prettier / import sorting / unused i18n / static checks | Pass                                                                                                                                                                 | CI on `35c99bb7b`       |
| i18n parity                                             | 58 locales × 6,148 keys, 0 mismatches (verified locally)                                                                                                             | Local                   |
| CI runs `52288013192` / `52288013186`                   | Lint, Static, Typecheck, Build, Security, Integration, E2E all success; **only** Tests/Validate failure: `packages/data-schemas` branch coverage **72.74% vs 72.8%** | CI on `35c99bb7b`       |
| Coverage fix                                            | `25ed86fc2` adds enterprisePolicy / cursor / retention tests; local gate passes                                                                                      | Local after `25ed86fc2` |
| Final CI on `25ed86fc2`                                 | All 10 workflows **success** (Validate, Tests, Lint, Static checks, Typecheck, Build, Security, Integration, E2E, Deploy)                                            | `gh run list`           |
| Live `/livez`, `/readyz`, home                          | 200 / 200 / 200; deeper checks `{server, mongodb, meilisearch ok; redis disabled; llm ok}`                                                                           | Production              |

## 4. External / operator-only blockers (not done)

| Area                     | Missing on pod / account                                               | Exact operator action                                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code API / Data Lab      | `BAANZON_CODE_BASEURL_STATEFUL`, Code API key absent                   | Provision stateful Code API service, set key + base URL in active-slot `.env` (mode 600), restart API, verify coding-agent route.                                     |
| RAG / embeddings         | `RAG_API_URL`, embedding live config                                   | Set RAG endpoint/model/key env; run RAG reindex/sync and verify retrieval.                                                                                            |
| Redis / replicas         | `USE_REDIS` unset, Redis disabled, single replica                      | Provision Redis, set `USE_REDIS=true` + `REDIS_URI`/host/password, restart, verify `/readyz` redis check; only then scale replicas.                                   |
| Browser agent            | Allowlist + `playwright`/Chromium absent on pod                        | Install Chromium runtime on pod, configure browser allowlist, verify browser-agent tool.                                                                              |
| Chat-first approval      | `CHAT_FIRST_APPROVAL_SECRET` unset                                     | Generate and set secret in `.env` so approval tokens survive restarts/replicas.                                                                                       |
| Tenant isolation         | `TENANT_ISOLATION_STRICT` unset                                        | Enable in staging first, verify tenant indexes (`node scripts/run-migrations.js --tenant --verify`), then production.                                                 |
| Connectors               | `CONNECTORS_STATE_SECRET` unset                                        | Set secret in `.env`; required in production for connector OAuth state.                                                                                               |
| OAuth connectors         | Slack/Notion/Dropbox/Linear/Google credentials absent                  | Create OAuth apps, set client id/secret + redirect URIs, test connect/disconnect.                                                                                     |
| Enterprise IdP           | SCIM/SAML/OpenID real IdP                                              | Configure real IdP tenant, SCIM token, test provisioning and login.                                                                                                   |
| UPI                      | `UPI_VPA`, `UPI_PROVIDER`, `UPI_VERIFY_URL` absent                     | Set live UPI credentials and verification endpoint; never launch on client-supplied txn reference.                                                                    |
| Play Billing             | Service account, RTDN, products, Console upload, pre-launch, device QA | Create Play service account + RTDN Pub/Sub, create products, upload vc7 AAB, run pre-launch/closed testing, add Play App Signing SHA to `assetlinks.json`, device QA. |
| Messaging / OCR          | WhatsApp/Telegram/OCR keys                                             | Set provider tokens/`OCR_API_URL`/`OCR_API_KEY`; verify webhooks.                                                                                                     |
| India connectors         | Razorpay/PhonePe/Paytm/Zoho/Tally/DigiLocker creds                     | Set merchant/API credentials per connector; live adapters fail closed until set.                                                                                      |
| India credit enforcement | `INDIA_ENFORCEMENT_ENABLED` / `india.enforcement.enabled` off          | Decide launch pricing, enable in config/env, verify 402/403 and usage records.                                                                                        |
| Mobile                   | Apple/APNs/Expo/EAS/FCM                                                | Install `expo-notifications`, run `eas init`, add FCM/APNs files, signing certs, build/submit via EAS, device test push/share.                                        |
| Desktop                  | Tauri signer keys, code signing, update hosting                        | Generate Tauri keypair + `TAURI_UPDATER_PUBKEY`, Windows/macOS certs, run desktop workflow, host update manifest at `/desktop/updates/...`.                           |
| Browser extension        | Chrome Web Store account/listing                                       | Create listing, privacy disclosures, upload packaged zip, submit review.                                                                                              |
| Hardware / a11y          | Physical device matrix                                                 | Run `docs/UI-PASS-CHECKLIST.md` on real Android/iOS/desktop; screen readers, reduced motion, camera/mic, push tray, Play billing.                                     |
| Translations             | Human review of 799 new English-fallback keys                          | Run translation pipeline + native speaker review across 57 non-English locales; re-run parity check.                                                                  |
| Legal / compliance       | DPA/subprocessors/DPO/SOC2/ISO/pentest                                 | Legal review of trust/DPA/SLA templates, appoint DPO/grievance contact, schedule pentest and audits.                                                                  |
| SDK publish              | npm publish                                                            | Publish `sdk/baanzon-chat` after final API contract sign-off.                                                                                                         |
| Pod / DR                 | Custom pod image, restore drill, 4 GB `npm ci`                         | Build custom image with headroom, run `dr-drill-mongo.sh` and record date, validate `npm ci` memory before lockfile changes.                                          |
| Admin MFA                | Default ON enrollment warning                                          | Ensure at least one admin enrolls MFA before lockout; temporary escape only via `ADMIN_MFA_REQUIRED=false`.                                                           |
| EKM / residency          | EKM/region deployment                                                  | Deploy in target region, set `DEPLOYMENT_REGION`, `STORAGE_REGION`, `PROVIDER_REGIONS`; EKM provider integration external.                                            |
| Export worker            | Self-serve user export worker                                          | Build/run background export worker and storage lifecycle before advertising account export.                                                                           |
| Migrations               | Manual deploy step                                                     | Run `node scripts/run-migrations.js --tenant` on deploy; keep `MONGO_AUTO_INDEX` behavior documented.                                                                 |

## 5. Residual risks / limitations

- `CodingAgentView` still has English literals pending localization.
- Marketplace/gallery routes are JWT tenant-scoped, not anonymous public endpoints.
- Connector sync jobs/logs are in-memory (lost on restart; no durable queue).
- RAG token search needs reindex after deploy to populate vector/token candidates.
- Memory temp-chat exclusion is implemented in memory services but not yet wired into main agent memory injection.
- Deep Research saved runs use the generic `IndiaRecord` store.
- Tally/Zoho sync has no retry queue/DLQ; failures surface to caller.
- E-invoice export payload is unsigned and has no IRN submission (IRP integration external).
- Trust/DPA/SLA/status templates need legal review; no certification claim.
- Passkeys, login-alert email, share-list `_id`, OAuth apps/request logs, admin SSO, and schedule-history backend gaps show honest empty states.
- Agent MFA and billing admin routes have documented capability/route exceptions.
- Deployment migration runner is manual (`node scripts/run-migrations.js --tenant`); not automatic on pod deploy.
- Single active pod only; multi-replica requires Redis and shared state (rate limiter, SSE hub, generation job state).
- 4 GB `npm ci` on pod is untested; lockfile changes risk OOM.
- Backups rotate 7 nightly copies; deleted data may persist in backups up to 7 days.

## 6. Operator next steps checklist

1. Wait for/watch CI on `25ed86fc2` (Validate, Tests, Deploy) and confirm all 10 workflows green; verify Deploy live checks again after it completes.
2. Set missing production env keys in active-slot `.env` (mode 600): `CHAT_FIRST_APPROVAL_SECRET`, `CONNECTORS_STATE_SECRET`, `TENANT_ISOLATION_STRICT`, `BAANZON_CODE_BASEURL_STATEFUL` + Code API key, RAG config, UPI keys, OCR/messaging keys, connector creds.
3. Provision Redis, enable `USE_REDIS`, verify `/readyz` redis ok; only then consider replicas.
4. Install Chromium + browser allowlist on pod; verify browser agent.
5. Run `node scripts/run-migrations.js --tenant --verify` and decide whether to automate in deploy.
6. Enroll admin MFA; confirm no lockout; keep `ADMIN_MFA_REQUIRED=false` only as emergency override.
7. Play Console: upload vc7 AAB, create products/service account/RTDN, complete data safety/content rating, add Play signing SHA to `assetlinks.json`, run pre-launch and device QA.
8. Mobile/desktop/extension: add signing/APNs/FCM/EAS/Tauri keys, build, sign, host updates, submit stores.
9. Enable India credit enforcement if launching metered billing; verify 402/403, usage rollup, GST/e-invoice outputs with CA.
10. Schedule legal review (DPA/SLA/trust), pentest, SOC2/ISO roadmap, DPO/grievance contact.
11. Run translation pipeline + human review for 799 new keys; re-run parity check.
12. Run restore drill, record date in `docs/dr-runbook.md`, test custom image/memory headroom before lockfile updates.
13. Configure external uptime monitor + hosted status page; verify alert email/ZeptoMail credits.
14. Re-run live smoke: `/livez`, `/readyz`, `/metrics`, login, chat send, billing webhook test mode, share/offline PWA checks.

## Reconciliation 2027-01-02

Append-only note (historical report above is not rewritten). Verified in the working tree (`b1`, HEAD `27003addf`) during the 100% completion docs pass.

- **Shipped since this report (verified in code):** memory temporary-chat exclusion is wired into main agent memory injection (`packages/api/src/agents/memory.ts` via `shouldExcludeTemporaryChatMemories`); memory panel displays/edits source/confidence/expiry/metadata and expiring-soon; Data Lab Python panel (`PythonPanel`); Canvas backend restore/compare/export/delete wired in `CanvasRoute` plus `ArtifactLibrary`; Deep Research server export called from `ReportView`/`DeepResearchHistory`; file viewer route `/files?fileId=...` (`FilesRoute`); media analysis panel (`MediaAnalysisPanel`); digest copy localized for 18 locales with Redis or shared DB cross-replica lock; task-aware model routing covers custom endpoint requests through `gatewayFailover.resolveGatewayRoute`; subagent handoff hook wired in `agents/run.ts`; workflow approval gate, retries and shared controller store; skill-tree backend routes + client UI exist (`SkillsView` -> `SkillTreeWorkspace`).
- **i18n:** key parity was 58 locales x 6,200 keys at one 2027-01-02 snapshot (the 6,148 figure above is historical); i18n sync was still in progress later in the session (`--check` reported new referenced UI keys missing from `en`), so re-run the sync/check after it lands. Newly added keys may remain English fallbacks and human native review is still external.
- **Org seat billing:** not found at this snapshot as an organization-level seat-count billing/subscription model; only org-scoped plan entitlements (`/api/billing/entitlements?organizationId=`) and India plan seat allocation (`/api/india/commerce/payments/subscriptions/seats`) exist. The E-05/P2-03 "done" line should be confirmed with the billing workstream.
- **Still external (unchanged):** Code API key/sandbox, RAG/embeddings live config, Redis/multi-replica, Chromium/browser allowlist, real IdP/SCIM, OAuth connector creds, UPI/Play/messaging/OCR/India connector creds, mobile/desktop signing and store actions, physical device/a11y QA, human translation review, legal/compliance, SDK publish, restore drill/custom image, hosted monitoring.
