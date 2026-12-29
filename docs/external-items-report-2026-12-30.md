# Baanzon Chat — External / Operator Items Final Report

- **Report date:** 2026-12-30 (local +08:00)
- **Repo:** `C:\Users\manag\Baanzon Chat\BaanzonChat` — branch `b1`
- **HEAD:** `4e2cfe406` — runtime `de7d94516`
- **Pod:** `6nnynkgfesvwzs` (`root@38.80.152.147:49537`)
- **Active slot:** `3091` (`/workspace/baanzon-next` behind gate `:3080`)
- **Source records:** `EXTERNAL-ITEMS-EXECUTION-TRACKER-2026-12-30.md`, `SECURITY-EXECUTION-REPORT-2026-12-29.md`

Scope rule: only items actually executed and verified on the pod are marked `DONE_LIVE`. Everything needing third-party credentials, store accounts, legal review, signing keys, physical devices, or operator policy decisions is marked `BLOCKED_EXTERNAL` / `BLOCKED_OPERATOR` with exact actions. No blocked item is claimed complete. No secrets are printed.

## Status legend

| Mark | Meaning |
|---|---|
| `DONE_LIVE` | Executed on pod and verified live. |
| `BLOCKED_EXTERNAL` | Needs third-party account/credential/vendor/device/legal action outside the pod. |
| `BLOCKED_OPERATOR` | Needs an operator decision/action (data rollout, enrollment, dependency upgrade validation). |
| `PARTIAL / BLOCKED_EXTERNAL` | Some credentials/config present or code/docs ready; remaining activation is external. |

---

## 1. DONE_LIVE — completed and verified on pod (2026-12-30)

| ID | Item | What was done | Evidence |
|---|---|---|---|
| X-01 | Provision Redis / shared state | Installed `redis-server 6.0.16` on pod; config `/etc/redis-baanzon.conf` bound `127.0.0.1:6379` with `requirepass` (no persistence); supervisor program `redis-baanzon` RUNNING; set `USE_REDIS`, `USE_REDIS_STREAMS`, `REDIS_URI` in both slot `.env`; restarted active slot. | `/readyz` now reports `redis: ok`; active slot `3091`. |
| X-02 | Internal secrets | Generated random values on pod for `CHAT_FIRST_APPROVAL_SECRET`, `CONNECTORS_STATE_SECRET`, `ACCOUNTING_WEBHOOK_SECRET`; written to both slot `.env` (mode 600); backups in `/workspace/data/backups/` (mode 600); active slot restarted. Values not printed. | `.env` mode 600; backups mode 600. |
| X-03 | Persistent account export dir | Created `/workspace/data/user-exports` (mode 700); set `USER_EXPORT_DIR=/workspace/data/user-exports` in both slot `.env`. | Directory mode 700. |
| X-04 | Enforce MCP remote catalog trust | Set `MCP_CATALOG_REMOTE_TRUST_POLICY=enforce` in both slot `.env` (code also defaults enforce in production). Built-in catalog hosts remain default allowlist. | Env set in both slots. |
| X-05 | Tenant index verification | Ran `node scripts/run-migrations.js --verify` on active slot. | Returned `ok:true`, checked 13 collections, missing `[]`. |
| X-20 | Live verification after pod changes | Restarted active slot and probed live endpoints. | `/livez` 200; `/readyz` 200 (`server/mongodb/meilisearch/redis/llm ok`); home 200; security headers present (HSTS, X-Frame-Options SAMEORIGIN, X-Content-Type-Options nosniff, Referrer-Policy no-referrer, COOP/CORP, Permissions-Policy); active slot 3091. |

### Verification commands / evidence

```bash
# On pod 6nnynkgfesvwzs (active slot 3091 / /workspace/baanzon-next)
redis-cli -a "$REDIS_PASSWORD" ping                      # PONG (requirepass enforced)
supervisorctl status redis-baanzon                       # RUNNING
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3080/livez     # 200
curl -sS http://127.0.0.1:3080/readyz                    # redis: ok; server/mongodb/meilisearch/redis/llm ok
curl -sSI http://127.0.0.1:3080/ | grep -iE 'strict-transport|x-frame|x-content-type|referrer-policy|cross-origin|permissions-policy'
node scripts/run-migrations.js --verify                  # ok:true, 13 collections, missing []
stat -c '%a %n' /workspace/data/user-exports /workspace/data/backups   # 700 / 600
stat -c '%a %n' /workspace/baanzon-next/.env             # 600
```

## 2. BLOCKED — requires operator or external action (not complete)

| ID | Item | Status | Exact operator action |
|---|---|---|---|
| X-06 | `TENANT_ISOLATION_STRICT` | `BLOCKED_OPERATOR` | Read-only DB audit: all 25 users, 136 conversations, 567 messages, 4 agents, 57 files lack `tenantId`; enabling strict mode now would fail closed. Action: backfill `tenantId` (default tenant rollout) across all collections, verify indexes on staging, re-run `node scripts/run-migrations.js --verify`, then set `TENANT_ISOLATION_STRICT=true` in both slots and restart. |
| X-07 | Admin MFA | `BLOCKED_OPERATOR` | DB audit: 1 admin account, 0 with `twoFactorEnabled`. Admin API returns `403 mfa_required` until admin enrolls TOTP in account settings. Action: enroll admin TOTP (ideally at least two admins per `docs/admin-mfa-runbook.md`); keep `ADMIN_MFA_REQUIRED` on/unset; `ADMIN_MFA_REQUIRED=false` is break-glass only. |
| X-08 | Play Billing | `BLOCKED_EXTERNAL` | Create Google Play Console account/app, service account, Pub/Sub OIDC push subscription (`PLAY_RTDN_OIDC_AUDIENCE`, optional `PLAY_RTDN_SERVICE_ACCOUNT_EMAIL`), product IDs, Play App Signing SHA, Console upload, device QA, update `assetlinks` fingerprints. Code fail-closed and ready. |
| X-09 | UPI live | `BLOCKED_EXTERNAL` | Provision merchant PSP/UPI account; set `UPI_VPA`, `UPI_PROVIDER`, `UPI_VERIFY_URL`; configure PSP settlement reconciliation. Code fail-closed with durable unique reference index. |
| X-10 | OAuth connectors / IdPs | `PARTIAL / BLOCKED_EXTERNAL` | Google OAuth keys present; Slack/Notion/Dropbox/Linear/extra Google and SCIM/SAML/OpenID provider credentials/real IdP not available. Set client IDs/secrets/issuer/SCIM token in `.env` for enabled providers. |
| X-11 | Code API / RAG legacy / browser | `BLOCKED_EXTERNAL` | No Code API service/key; `RAG_EMBEDDING_API_URL/KEY` present for embedding path, legacy `RAG_API_URL` absent; no Chromium/Playwright runtime on pod. Provision Code API base/key, RAG legacy provider config, browser allowlist values, install Chromium runtime. |
| X-12 | Messaging / OCR / IRP / Indian connectors | `BLOCKED_EXTERNAL` | Credentials not available for WhatsApp (`WHATSAPP_APP_SECRET`), Telegram (`TELEGRAM_WEBHOOK_SECRET`), OCR (`OCR_API_URL`, `OCR_API_KEY`), IRP (`IRP_ENDPOINT`, `IRP_CLIENT_ID`/`IRP_CLIENT_SECRET` or `IRP_API_KEY`, `IRP_GSTIN`, certified DSC/EVC signer), Tally, Zoho, Razorpay, PhonePe, Paytm, DigiLocker, Shiprocket, Delhivery. Code fail-closed. |
| X-13 | Dependency audit remediation | `PARTIAL / BLOCKED_OPERATOR` | Read-only `npm audit --omit=dev --json`: 47 prod advisories — 3 critical (`mongodb`, `mongoose`, `@langchain/langgraph-checkpoint-mongodb`), 16 high, 17 moderate, 11 low across 1797 prod deps. Plan in `docs/dependency-audit-2026-12-29.md`. Action: patch-level `npm audit fix --omit=dev` on a branch, then major upgrades (mongoose@9.13.x + mongodb@8.x, `@langchain/langgraph-checkpoint-mongodb@2.0.0`, `@librechat/agents@4.2.45`, `jsdom@31.3.0`, `rehype-katex@1.2.0`), re-audit; measure `npm ci` in a 4 GB capped container and record peak RSS/time. Not executed (lockfile/regression risk). |
| X-14 | DR / R2 / custom image / restore drill | `BLOCKED_EXTERNAL` | Requires R2 credentials/encryption/versioning + separate backup credentials, custom pod image build, off-pod restore environment. Run monthly `scripts/dr-drill-mongo.sh` and quarterly off-pod R2 restore; record date/initials; refresh `env/env-<UTC>`. Runbook: `docs/dr-runbook.md`. |
| X-15 | Legal / compliance / pentest | `BLOCKED_EXTERNAL` | Appoint DPO/grievance officer; counsel review of privacy/terms/data-deletion; execute DPAs (Runpod, Cloudflare, Dodo, Opraiz/model providers, ZeptoMail, connectors); ROPA/DPIA; breach tabletop; engage external pentest vendor and obtain retest letter; SOC 2 / ISO 27001 roadmap. No certification/pentest claimed. Runbook: `docs/compliance-dpdp-gdpr.md`. |
| X-16 | Native signing / stores / physical QA | `BLOCKED_EXTERNAL` | Apple/Google/Expo/Tauri/Chrome store accounts, signing certs, APNs/FCM credentials, EAS build, Tauri signing keys + `TAURI_UPDATER_PUBKEY`, extension store listing, replace `REPLACE_WITH_*` in `android-twa/assetlinks.template.json` from Play Console, physical device QA. |
| X-17 | External monitoring / load soak | `PARTIAL / BLOCKED_EXTERNAL` | Alert rules/spec in `docs/security-observability.md`; configure external scraper for `/livez`, `/readyz`, bearer `/metrics` (`METRICS_SECRET`), route alerts/tickets, publish status page, run one synthetic alert, run load soak. Not run. |
| X-18 | npm SDK publish | `BLOCKED_EXTERNAL` | Requires npm org/token/2FA and sign-off; follow `docs/go-to-market-sdk.md` §7 publish checklist with provenance from clean tag. Package not published. |
| X-19 | Real WebAuthn passkeys | `BLOCKED_EXTERNAL` | Add `@simplewebauthn/server` + `@simplewebauthn/browser` dependency/lockfile and implement; endpoints currently fail closed `501` naming the missing dependency. |

## 3. Residual risks (honest limits)

1. **Redis container persistence:** Redis 6.0.16 was installed into the container filesystem and its supervisor program lives under `/etc` on the pod; this may **not persist across a pod rebuild/redeploy**. Mitigation: bake Redis into a custom pod image or switch to managed Redis, then update `REDIS_URI` in both slots.
2. **Redis has no persistence configured:** `requirepass` set, `127.0.0.1:6379`, no AOF/RDB persistence; Redis restart loses in-memory rate-limit/session/SSE/leader state (acceptable for ephemeral security state; durable data remains in MongoDB). `/readyz` reports `redis: ok` as of this report.
3. **Tenant isolation strict mode remains OFF** — legacy documents lack `tenantId`; strict mode would fail closed until backfilled.
4. **Admin MFA unenrolled** — admin API gated `403 mfa_required`; break-glass `ADMIN_MFA_REQUIRED=false` is not a fix.
5. **Dependency advisories remain open** — 47 prod advisories including 3 critical / 16 high.
6. **Passkeys** return 501; **OAuth apps** full authorize/token flow not built; **admin SSO** status endpoint read-only; **account export** is local disk not object storage; **RAG legacy rows** lack tenant tags until reindexed; **Atlas `$vectorSearch`** index creation external; **Tauri CSP** still has `script-src 'unsafe-inline'`.
7. **Connector sync** runs inline with durable history/DLQ; no background worker. **Accounting retry/DLQ** is in-process + best-effort DLQ records.
8. **No claim of legal compliance, pentest, SOC 2/ISO, store publication, SDK publication, or device QA** — all remain external.

## 4. Operator next-step checklist

- [x] Redis 6.0.16 installed, `requirepass`, supervisor `redis-baanzon` running, env set in both slots, active slot restarted; `/readyz` `redis: ok`.
- [x] Internal secrets generated and set (`CHAT_FIRST_APPROVAL_SECRET`, `CONNECTORS_STATE_SECRET`, `ACCOUNTING_WEBHOOK_SECRET`), `.env` mode 600, backups in `/workspace/data/backups` mode 600.
- [x] `USER_EXPORT_DIR=/workspace/data/user-exports` mode 700 set in both slots.
- [x] `MCP_CATALOG_REMOTE_TRUST_POLICY=enforce` set in both slots.
- [x] Tenant index verify `ok:true` (13 collections, missing `[]`).
- [ ] Bake Redis into custom pod image or move to managed Redis (container install may not survive rebuild); decide on enabling Redis persistence if state must survive Redis restarts.
- [ ] Backfill `tenantId` for 25 users / 136 conversations / 567 messages / 4 agents / 57 files; verify on staging; then enable `TENANT_ISOLATION_STRICT`.
- [ ] Enroll admin TOTP in account settings (at least two admins); keep `ADMIN_MFA_REQUIRED` on.
- [ ] Set `WHATSAPP_APP_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `DODO_WEBHOOK_SECRET`, `METRICS_SECRET`, SMTP/ZeptoMail credentials; verify startup warnings clear.
- [ ] Provision Play Billing (service account, Pub/Sub OIDC, products, assetlinks SHA, device QA), UPI PSP credentials + reconciliation, OCR, IRP credentials + certified signer, Tally/Zoho/Razorpay/PhonePe/Paytm/DigiLocker/Shiprocket/Delhivery.
- [ ] Configure OAuth/SCIM/SAML/OpenID providers; Code API base/key, legacy RAG config, browser allowlist + Chromium runtime.
- [ ] Execute dependency remediation (`npm audit fix --omit=dev`, major upgrades, re-audit) and measure 4 GB `npm ci`.
- [ ] Run DR restore drill + off-pod R2 restore; enable R2 encryption/versioning and separate credentials; build custom image.
- [ ] Engage counsel/DPO/auditors/pentest vendor; execute DPAs, ROPA/DPIA, breach tabletop.
- [ ] Provision native signing/APNs/FCM/EAS/Tauri/extension store accounts; replace assetlinks placeholders; physical device QA.
- [ ] Configure external monitoring/alerts/status page, run synthetic alert and load soak.
- [ ] Publish npm SDK with provenance after npm org/token/2FA sign-off.
- [ ] Add real WebAuthn dependency (`@simplewebauthn/server` + `@simplewebauthn/browser`) and implement passkey flow.

---

*Generated 2026-12-30 from `EXTERNAL-ITEMS-EXECUTION-TRACKER-2026-12-30.md` and `SECURITY-EXECUTION-REPORT-2026-12-29.md`. Only X-01..X-05 and X-20 are DONE_LIVE; all other items remain blocked as listed.*
