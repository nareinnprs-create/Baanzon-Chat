# Reliability runbook — Baanzon Chat (Batch 1)

Last updated: 2026-12-26. Scope: current single-pod, blue-green deployment on
Runpod (pod `squrllcijupg4p`) with local MongoDB + Meilisearch and Cloudflare
fronting `https://baanzonchat.opraiz.com`. Pod/deploy changes are held per
`docs/approval-batch-2026-12-26.md`; this document describes the operating
procedures and the honest gaps.

## 1. Health, readiness and metrics

| Endpoint       | Source                                                         | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /livez`   | `api/server/index.js`                                          | Always `200 OK` once the process is up. Liveness only; no dependency checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /readyz`  | `api/server/index.js` + `api/server/services/health/readyz.js` | `503 NOT_READY` until boot completes; then checks MongoDB (`admin().command({ping:1})`, critical) plus optional Meilisearch (`MEILI_HOST/health`), Redis (`USE_REDIS` + `ioredisClient.ping()`) and the LLM gateway (`OPRAIZ_BASEURL`/`READYZ_LLM_PROBE_URL` `/models`). MongoDB down returns `503 {"status":"degraded","checks":{...}}`; an optional dependency down returns HTTP `200` with `"status":"degraded"` and a `degraded` array (each check is `ok`/`down`/`disabled`, 1.5s timeout) so Cloudflare health monitors keep the slot in rotation. |
| `GET /metrics` | `packages/api/src/app/metrics.ts`                              | Prometheus text output behind bearer auth: `Authorization: Bearer $METRICS_SECRET`. If `METRICS_SECRET` is unset every request gets `401` and startup logs a warning.                                                                                                                                                                                                                                                                                                                                                                                    |

Metric families exposed (from `packages/api/src/app/metrics.ts`): HTTP requests /
duration / in-flight / request bytes, SSE streams (count, in-flight, duration),
upload requests / duration / bytes, generation jobs and stream recovery,
MongoDB queries and duration, agent startup milestones, OpenID user lookups,
share-link rejections, RUM proxy.

Checks to run before an incident:

```bash
curl -fsS https://baanzonchat.opraiz.com/livez
curl -fsS https://baanzonchat.opraiz.com/readyz
curl -fsS -H "Authorization: Bearer $METRICS_SECRET" https://baanzonchat.opraiz.com/metrics | head
```

### Dashboards and alerts (R9)

Security/health alert rules, metric families and the operator checklist live
in `docs/security-observability.md` (S-25).

- There is no hosted Grafana/Datadog stack in the repo. Scrape `/metrics` from
  an external Prometheus/Cloudflare worker if a dashboard is required; keep
  `METRICS_SECRET` in the scraper secret store only.
- Minimum alert set to configure on the scraper:
  - `readyz` non-200 for 2 minutes (page).
  - HTTP 5xx rate > 2% over 5 minutes (ticket).
  - p95 latency > 2s over 10 minutes (ticket).
  - Upload failures or `sseStreamsInFlight` stuck at 0 during active traffic (ticket).
  - Disk/NFS errors and `db-backup.log` missing a nightly "backup ok" line.
- Log locations on the pod: active slot `logs/` (app), `/workspace/logs/db-backup.log`,
  `/workspace/baanzon/logs/uptime-state`. Use `supervisorctl status` and
  `supervisorctl tail -f baanzon-api` (or `baanzon-api-next` when green is active).

## 2. Uptime monitoring and status page (R2)

- `scripts/uptime-monitor.sh` polls `https://baanzonchat.opraiz.com/readyz`
  every run, looks for `"status":"ok"`, tracks consecutive failures in
  `/workspace/baanzon/logs/uptime-state`, and sends a ZeptoMail alert after 3
  consecutive failures (uses `ZEPTOMAIL_API_KEY`/`EMAIL_PASSWORD`, `EMAIL_FROM`,
  `ALERT_EMAIL`). It writes `uptime-state.recovered` on recovery.
- Setup checklist:
  1. Confirm the script is installed on the pod and scheduled (cron/supervisor)
     at least every 5 minutes; run it once by hand and check the state file.
  2. Confirm `ALERT_EMAIL` is set to a monitored mailbox and ZeptoMail credits
     are topped up (otherwise the alert silently does not send).
  3. Confirm external monitoring (Cloudflare Health Check or equivalent) also
     probes `/livez` and `/readyz` so a dead pod is caught even if the monitor
     itself is down.
- Status page: no public status page is wired in the repo. Use a hosted status
  page (e.g. Cloudflare/Statuspage) and document the URL here when created;
  update it manually for planned deploys and incidents. **External gap.**

## 3. Backup and restore drill (R5)

Existing assets (see `docs/dr-runbook.md` for the full DR detail):

- `scripts/db-backup.sh` (runs on the pod as the `db-backup` supervisor loop):
  nightly `mongodump --archive --gzip` of MongoDB, tar of the active slot's
  `uploads/`, and a Meilisearch HTTP dump. Each is pushed to Cloudflare R2 bucket
  `baanzon-backups` under `mongo/`, `uploads/`, `meili/` with 7-nightly
  retention; local copies under `/workspace/backups/` are also pruned to 7.
- `scripts/dr-drill-mongo.sh`: restores the newest `mongo-*.gz` into scratch
  database `drill_restore`, prints collection counts, checks `users` exists,
  drops the scratch DB. Safe against prod data.
- `scripts/dr-restore-mongo.sh <archive>`: `mongorestore --drop` into the live
  `MONGO_URI`, then restart the API (`supervisorctl restart baanzon-api` or the
  active slot program) to drop cached auth users.
- `.env` snapshots are manual (`env/env-<UTC>` in R2). Push a fresh snapshot
  whenever a secret changes.

Drill procedure (monthly, or after any backup-script change):

1. On the pod: `tail -n 50 /workspace/logs/db-backup.log` — confirm the latest
   run has `backup ok` and `mongo r2 push: 200` (same for uploads/meili).
2. Run `bash scripts/dr-drill-mongo.sh` and confirm `DRILL PASS` and plausible
   `users`/`messages`/`conversations` counts. Update the "Last run" date in
   `docs/dr-runbook.md`.
3. Verify one archive is downloadable from R2 using a separate credential path
   (do not rely only on the pod-local copy).
4. Restore procedure for real data loss: stop writes if possible, pick archive
   `ls -t /workspace/backups/mongo-*.gz | head -1` (or pull from R2), run
   `scripts/dr-restore-mongo.sh <archive>`, restore uploads tar to the active
   slot, re-dump/re-index Meilisearch if needed, restart the active API program,
   then verify `/readyz` and a login smoke test.

Known gaps: backups are not documented as encrypted at rest beyond R2 bucket
access control; the `CF_TOKEN` that can read the bucket lives in the same pod
`.env`; off-pod `.env` snapshots are manual; no automated restore drill alert.

## 4. Deployment rollback (R6)

Deploys are blue-green on the pod via `scripts/pod-apply-release.sh` (held until
pod/deploy work is approved; procedure documented here only):

- Blue slot: `/workspace/baanzon`, port `3090`, supervisor program `baanzon-api`.
- Green slot: `/workspace/baanzon-next`, port `3091`, program `baanzon-api-next`.
- Gate: `/workspace/gate/pod-gate.js` on `127.0.0.1:3080` (cloudflared target)
  proxies whichever port is in `/workspace/data/active-port`.
- Apply stages the inactive slot, health-gates it on its port, then flips
  `active-port`. The previous release stays installed in the other slot.

Rollback a bad release (flip already completed):

1. Read the current active port: `cat /workspace/data/active-port`.
2. If it is `3091` (green active), the previous release is blue (`3090`):
   ensure `supervisorctl status baanzon-api` is RUNNING (start it if not),
   check `curl -fsS http://127.0.0.1:3090/readyz`, then write `3090` to
   `/workspace/data/active-port`.
3. If it is `3090` (blue active), roll back to green the same way using
   `baanzon-api-next` and `http://127.0.0.1:3091/readyz`, then write `3091`.
4. Verify `curl -fsS https://baanzonchat.opraiz.com/readyz` and a smoke login.
5. Roll the fix forward through the normal release pipeline; never leave both
   slots running as concurrent writers against the same database.

If the staged slot fails its health gate, `pod-apply-release.sh` does not flip;
the active slot keeps serving. `MODE=preview` stages a preview without flipping
(see `docs/preview-deploy.md`).

## 5. Environment and secrets validation (R7)

Operator-managed `.env` lives in the active slot and must be mode `600`.
`scripts/pod-env-apply.sh` merges key=value lines from stdin and can rebuild a
minimal `.env` (`JWT_SECRET`, `JWT_REFRESH_SECRET`, `CREDS_KEY`, `CREDS_IV`,
`MONGO_URI`, `MEILI_MASTER_KEY`, domain/registration flags) when the file is
lost. `pod-apply-release.sh` copies the active slot `.env` into the staged slot.

Minimum production variables to verify after any env change:

| Group         | Keys                                                                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core          | `MONGO_URI`, `DOMAIN_CLIENT`, `DOMAIN_SERVER`, `ALLOWED_ORIGINS`, `TRUST_PROXY`                                                                                                                                             |
| Auth/crypto   | `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CREDS_KEY`, `CREDS_IV` (rotating these invalidates sessions and encrypted stored credentials — see `docs/ROTATION.md`)                                                                 |
| Search        | `MEILI_HOST`, `MEILI_MASTER_KEY`                                                                                                                                                                                            |
| Observability | `METRICS_SECRET` (unset disables `/metrics` with 401), `ALERT_EMAIL`, `ZEPTOMAIL_API_KEY` or `EMAIL_PASSWORD`, `EMAIL_FROM`                                                                                                 |
| Chat-first    | `CHAT_FIRST_EXECUTE_RATE_LIMIT` (default 30/min/user), `CHAT_FIRST_APPROVAL_SECRET` (recommended; falls back to JWT/credentials derivation, then a process-local random key that breaks cross-replica/restart verification) |
| Billing       | `DODO_API_KEY`, `DODO_WEBHOOK_SECRET` (unset returns 503 on webhook)                                                                                                                                                        |
| Backups       | `CF_TOKEN` (R2 write/read for `baanzon-backups`)                                                                                                                                                                            |
| Integrations  | Provider keys per enabled connector (`OPRAIZ_BASEURL`/`OPRAIZ_API_KEY`, `RAZORPAY_*`, `PHONEPE_*`, `PAYTM_*`, `WHATSAPP_*`, `TELEGRAM_BOT_TOKEN`, `DIGILOCKER_*`, `ZOHO_*`, etc.)                                           |

Validation checklist:

1. `stat -c '%a' "$ACTIVE_SLOT/.env"` returns `600`.
2. Compare keys against the previous slot's `.env`; never log values.
3. Confirm `JWT_SECRET`/`JWT_REFRESH_SECRET`/`CREDS_KEY` are not the sample
   values and are unchanged unless a rotation is planned.
4. Confirm `METRICS_SECRET` is set and the startup log has no
   `[metrics] METRICS_SECRET is not set` warning.
5. Confirm `/readyz` is `ok` after restart and `/metrics` responds with the
   bearer token.
6. No central fail-fast env schema exists yet; treat the table above as the
   manual startup check and add new required keys here when introduced.

## 6. Redis and multi-replica readiness (R8, R11)

Current topology is one active API process behind the gate (blue-green swaps a
single active slot). State that is process-local today:

| Component                   | Location                                                                                                                                                                   | Single-process behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                        | Multi-replica requirement                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat-first rate limiter     | `packages/api/src/chatFirst/safety.ts` (`createChatFirstRateLimiter`)                                                                                                      | In-memory sliding window per user; resets on restart; each replica/slot has its own counter, so N replicas allow up to N x limit.                                                                                                                                                                                                                                                                                                                               | Move to shared Redis store (sliding window `ZREMRANGEBYSCORE`/`ZCARD`/`ZADD` in a Lua script, or Redis `INCR`+expire fixed window). Requires async `check` and updating `api/server/routes/chatFirst.js` and tests. |
| Chat-first approval tokens  | `packages/api/src/chatFirst/safety.ts`                                                                                                                                     | HMAC-signed, stateless, 5 min TTL, bound to user/tool/name/canonical input hash. Single-use is not enforced (replay within TTL is possible).                                                                                                                                                                                                                                                                                                                    | Set `CHAT_FIRST_APPROVAL_SECRET` on every replica; optionally add a Redis jti store to reject replays.                                                                                                              |
| SSE / collab hub            | `packages/api/src/collab/events.ts`                                                                                                                                        | In-process subscriber map; events only reach clients connected to the same process.                                                                                                                                                                                                                                                                                                                                                                             | Needs Redis pub/sub (or sticky sessions + shared channel) so events reach all replicas.                                                                                                                             |
| Scheduler / leader election | `packages/api/src/cluster/LeaderElection.ts` (exported as `isLeader` from `@librechat/api`), `api/server/services/leader.js`, `api/server/services/Retention/scheduler.js` | Leader-guarded in-process timers: billing student expiry/cleanup (`billing/jobs.js`), task reminders/briefs/digests (`Tasks/index.js` -> `startTaskScheduler` `isLeader`), GitHub skill sync (`Skills/sync.js` -> scheduler `isLeader`) and automatic retention purge (`Retention/scheduler.js`). Each tick re-checks `isLeader()`; without Redis it resolves `true` (single-process fallback). Workflow triggers/schedules use atomic per-run claims in Mongo. | For multi-replica, enable Redis (`USE_REDIS=true` + `REDIS_URI`/host) so only the elected leader runs these timers; rate limiter, SSE hub and generation job state still need shared Redis/sticky routing.          |
| Generation jobs / streams   | `api/server/index.js`, `packages/api/src/app/metrics.ts`                                                                                                                   | In-memory job manager + graceful drain; resume relies on process state/cache.                                                                                                                                                                                                                                                                                                                                                                                   | Requires shared job state/cache (Redis via `USE_REDIS`/`REDIS_URI`) before running concurrent replicas.                                                                                                             |
| General cache / keyv        | `api/server/experimental.js`, `packages/api/src/cache`                                                                                                                     | Works with Redis when `USE_REDIS=true` (`REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD` or `REDIS_URI`); without Redis falls back to memory/Mongo.                                                                                                                                                                                                                                                                                                                   | Configure Redis before scaling.                                                                                                                                                                                     |

Rule: do not run two API replicas concurrently against the same database until
the rate limiter, SSE hub, scheduler and generation job state are shared (Redis)
and `CHAT_FIRST_APPROVAL_SECRET` is explicitly set.

## 7. Background jobs: retries and idempotency (R10)

- **Retention purge**: `api/server/services/Retention/scheduler.js`
  (`startRetentionScheduler`) runs every enabled enterprise retention policy on
  a leader-guarded interval (`RETENTION_SCHEDULER_INTERVAL_MS`, default 6h, `0`
  disables). Policy windows cover conversations/messages, uploads, audit prefix,
  and optional extended fields `memoryDays`, `artifactDays`, `workflowDays`,
  `indiaRecordDays`; live runs also call the best-effort Meili cleanup hook.
  Each policy failure is logged and isolated. Manual runs remain at
  `/api/admin/enterprise/retention`.
- **Migrations / indexes**: `runBootMigrations` in `api/server/index.js` applies
  the versioned ledger migrations (chat project workspace index, workflow
  controls/triggers/runs/workflows, notifications, India records, artifacts)
  even with `MONGO_AUTO_INDEX=false`. Standalone/CI runner:
  `node scripts/run-migrations.js [--tenant] [--verify]` (exits non-zero on
  failure or when a tenant-scoped collection lacks a `tenantId` index).
- **Schedules / workflows**: planned/executed via chat-first actions and
  workflow scheduler; failures return structured `ok:false`/`code` and are
  audited. No generic durable retry queue/DLQ is implemented — retry by
  re-running the schedule or action.
- **Billing webhook** (`api/server/routes/billing-payments.js`): verifies Dodo
  signature (`webhook-id`/`webhook-timestamp`/`webhook-signature` over raw body,
  timing-safe compare); returns 503 when `DODO_WEBHOOK_SECRET` is unset, 401 on
  bad signature. Admin endpoint can replay a missed payment via the same logic.
  Keep the handler idempotent by transaction id (check existing payment records
  before granting).
- **Ops actions** (`api/server/routes/opsAction.js`, `docs/ops-actions.md`):
  `idempotencyKey` (8–200 chars) is unique; replay with same body returns first
  result, different body returns 409; every applied action writes one
  `ops_audit` row before mutating; rate limits 30/min and 5 destructive/hour.
- **Notification digest** (`scripts/pod-notification-digest.js`): runs as a pod
  job; check its log/schedule; failures should be retried on next run.
- **Connector/provider calls**: no automatic retry queue; individual handlers
  surface provider errors and callers can retry. External side effects (send
  message, create invoice) are not deduplicated across retries — use provider
  idempotency keys where available.
- **Audit persistence**: `recordChatFirstAudit` is best-effort; persistence
  failure logs a warning and never fails the tool call.

## 8. Incident runbooks (R13)

### Pod down / unreachable

1. Confirm from outside: `curl -fsS https://baanzonchat.opraiz.com/livez` and
   `/readyz`; check Cloudflare/uptime alert.
2. SSH to pod (or Runpod console); `supervisorctl status` — check `baanzon-api`
   or `baanzon-api-next` (whichever `active-port` selects), gate, mongod,
   meilisearch, db-backup, cloudflared.
3. If the pod is stopped/evicted, start it (operator action; see
   `docs/dr-runbook.md`); expect 5–10 min cold start. Verify via SSH/URL, not
   the Runpod console state.
4. If NFS is degraded (slow boots), check `/proc/<pid>/io` growth before
   killing anything; a pod stop/start resets the NFS session.
5. After recovery, verify `/readyz`, login, one chat send, and backup loop.

### MongoDB down / degraded

1. `/readyz` returns `503` with `mongodb: down`. Check `supervisorctl status mongod`
   and mongod logs; restart if crashed.
2. If data is corrupted or lost, follow §3 restore (`dr-restore-mongo.sh`), then
   restart the API to clear cached auth users.
3. If disk is full, free space by pruning `/workspace/backups` (R2 has 7
   nightly copies) and old logs; do not delete the active slot `.env`.
4. Post-incident: run `dr-drill-mongo.sh` and confirm backups are healthy.

### LLM gateway / provider down

1. Chat-first deterministic actions that do not call an LLM keep working.
2. India handlers using the Opraiz gateway (`packages/api/src/india/core/llm.ts`)
   return `undefined`/fallback when `OPRAIZ_BASEURL` or `OPRAIZ_API_KEY` is
   missing; callers should surface a clear not-configured/fallback response.
3. If gateway returns 5xx/timeout: check `OPRAIZ_BASEURL`, key validity, and
   provider status; `/api/chat-first/execute` returns `503 NOT_CONFIGURED` /
   `CREDENTIAL_MISSING` for tools missing setup, otherwise structured tool
   errors (`TOOL_ERROR` 500).
4. Check Cloudflare Workers AI/provider status; communicate degraded AI
   features while deterministic features remain up.

### Payment webhook failure

1. Check `/api/billing/payments/webhook` responses in logs: `503` means
   `DODO_WEBHOOK_SECRET` missing; `401` means signature mismatch (secret
   rotation mismatch or tampering); `5xx` means downstream persistence error.
2. Verify `DODO_WEBHOOK_SECRET` in the active slot `.env` matches the Dodo
   dashboard; never echo the secret.
3. For missed payments, use the admin replay endpoint (`billing-payments.js`
   admin apply-missed-payment) after confirming the payment id/amount; confirm
   no duplicate entitlement grant.
4. Check pending user reports; reconcile against Dodo dashboard.

### Connector outage

1. India connectors report `live` / `mock` / `unconfigured` status
   (`packages/api/src/india/commerce/connectors.ts`); unconfigured providers
   return clear setup errors instead of faking success.
2. On provider outage (Razorpay/PhonePe/Paytm/Zoho/Tally/DigiLocker/etc.):
   check `/api/india/...` status and connector status; tool calls return the
   provider error with `ok:false`. Disable/avoid mutating actions until provider
   recovers; reads may be retried.
3. Messaging webhooks (`/api/india/messaging/:channel/webhook`) verify
   signatures in the handler; if messages stop, confirm webhook URL and
   provider tokens in `.env`.
4. Never mark a connector connected or fake success when credentials are
   missing; use `connect` only with real credentials.

## 9. Performance budgets (R14)

Budgets are targets for dashboards/load tests, not CI-enforced limits except
where noted in tests. Baseline single 1 GB pod; lockfile upgrades are blocked
(see R4), so treat memory as the tightest resource.

| Area                      | Budget / guard                                                             | Where enforced                |
| ------------------------- | -------------------------------------------------------------------------- | ----------------------------- |
| `/livez`                  | p95 < 100 ms                                                               | target                        |
| `/readyz`                 | p95 < 2 s (Mongo ping + optional checks capped at 1.5 s each)              | target                        |
| Chat-first execute        | 30 requests/min/user default (`CHAT_FIRST_EXECUTE_RATE_LIMIT`)             | route limiter                 |
| Chat-first prompt         | max 50,000 chars (`MAX_PROMPT_CHARS`)                                      | `execute.ts` validation       |
| Tool output               | max 100,000 chars, structured truncation (`MAX_TOOL_OUTPUT_CHARS`)         | `capToolResult` + tests       |
| JSON request body         | 3 MB                                                                       | `express.json({limit:'3mb'})` |
| Billing webhook body      | 256 KB                                                                     | `express.raw` limit           |
| Uploads                   | per-endpoint multer `fileSize` limits; agent file size limit from config   | route wiring                  |
| API p95                   | < 2 s for non-streaming JSON routes under normal load                      | target                        |
| SSE first token           | track `generationStreamFirstAttachmentDelay` / agent startup metrics       | metrics                       |
| Mongo queries per request | avoid serial N+1 on startup/auth/message-loading; batch reads              | code review + metrics         |
| Backup window             | nightly dump + uploads tar + Meili dump; watch duration in `db-backup.log` | ops                           |

Hot-path notes: `/readyz` runs the Mongo ping plus optional Meili/Redis/LLM probes in parallel with per-probe timeouts; chat-first execute
audits are async best-effort; `capToolResult` truncates oversized data before
serializing response; rate limiter is O(limit) per user.

## 10. Security and compliance checklist (R12, S3–S14)

Use this as the pre-release/security review checklist; details in
`docs/compliance-dpdp-gdpr.md`.

- [ ] **Approval hardening (S4)**: chat-first risky actions issue an HMAC-signed
      token (`createApprovalToken`) bound to userId/toolId/toolName/canonical
      input hash with 5 min TTL. `approved:true` without a valid, unexpired,
      matching token returns `403 APPROVAL_INVALID`/`APPROVAL_EXPIRED` and is
      audited. Set `CHAT_FIRST_APPROVAL_SECRET` in production; stateless tokens
      are not single-use (replay within TTL possible — accepted limitation).
- [ ] **PII redaction (S5)**: `recordChatFirstAudit` redacts `promptPreview`
      with `redactPII` (Aadhaar/PAN/Indian mobile/email) before slicing to 300
      chars, logging and persisting. Trust redaction tool exposes the same
      helper. Check new audit/log fields for PII before adding them.
- [ ] **Prompt-injection / tool abuse (S3)**: action tools are allowlisted by
      tool id/name (`planChatFirstExecution`, `CONNECTOR_TOOL_NAMES`,
      `BROWSER_AGENT_TOOL_NAMES`); unknown tools return `INVALID_TOOL`; risky
      actions pause via `assessActionApproval` + PreToolUse hook; outputs are
      capped. Tests cover risky action names, unknown connector/browser tools,
      token tampering, output cap.
- [ ] **Graceful degradation (R12)**: missing provider config returns
      `NOT_CONFIGURED`/`CREDENTIAL_MISSING` with HTTP 503 from `/execute` and
      structured errors from actions; webhook returns 503 when unconfigured;
      connectors report `unconfigured`/`mock` rather than faking success.
- [ ] **Connector token security (S8)**: provider credentials come from `.env`
      (mode 600) and connector connection records (`india_connector_connection`)
      store status/metadata; `disconnect` clears the connection. Verify before
      enabling OAuth connectors: tokens are encrypted at rest (CREDS_KEY),
      refresh tokens rotate, revoke calls provider endpoint. Current repo does
      not implement OAuth token refresh/revoke flows for India connectors —
      treat as gap and keep credentials in env for now.
- [ ] **Upload safety (S9)**: multer size limits per route; agent image writes
      validate magic bytes + trailer truncation (`packages/api/src/agents/handlers.ts`);
      document parsing validates magic bytes/ZIP (`files/documents/*`); scan
      uploads for PII/redaction where configured. Gap: not every upload route
      runs a full magic-byte/MIME consistency check — verify before accepting
      untrusted file types.
- [ ] **Admin/audit hardening (S10)**: admin audit export endpoints
      (`/api/admin/enterprise/audit/export.csv|json`, `/api/admin/audit/export.csv`)
      require `read:audit_log`; ops actions require `OPS_SUMMARY_KEY` header
      (timing-safe) + `X-Ops-Actor`, reason/confirm for destructive actions,
      idempotency key, and write one `ops_audit` row before mutation. Chat-first
      audit is per-user via `/api/chat-first/audit`.
- [ ] **Content moderation (S13)**: content filter middleware on message/
      conversation/prompt routes; image prompt moderation (`checkImagePrompt`);
      user content reports with admin moderation actions (`remove_content`,
      `dismiss`, `resolve`); feedback reporting. Gap: no ML moderation for all
      generated text or India chat-first action outputs — rely on filters +
      reports.
- [ ] **Dependency/secret hygiene (S14)**: `.github/workflows/security.yml`
      runs `audit-ci --high` against `package-lock.json` with allowlist in
      `.audit-ci.jsonc`, and gitleaks with `.gitleaks.toml`; high/critical
      advisories not allowlisted fail. Allowlisted debt is tracked as S1; do not
      add new entries without review. Never commit `.env` or real provider keys.
- [ ] **Data residency (S6)**: trust settings default `dataResidency: 'IN'`
      (allowed `IN`/`GLOBAL`), exposed via `trust_actions` `get_settings`/
      `update_settings`. This is a stored preference/flag today, not a physical
      routing guarantee; actual storage/compute regions depend on hosting and
      subprocessors. State this honestly in customer docs.
- [ ] **DPDP/GDPR readiness (S7)**: see `docs/compliance-dpdp-gdpr.md` — data
      map, rights, retention, subprocessors, checklist. Status: not certified.
