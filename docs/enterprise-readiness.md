# Enterprise readiness (Batch 4, N1-N8)

Status date: 2026-12-26. Scope: audit of what exists in this repository for the
enterprise/admin surface, with honest gaps. Nothing in this document is a
certification claim; see `docs/compliance-dpdp-gdpr.md` (status: not certified).

Legend: **done** = wired with UI/route/tests; **partial** = backend or UI exists
with a documented gap; **external** = needs operator accounts, legal review or
third-party access; **gap** = not present in this repo.

## Summary

| ID | Area | Status | Primary evidence |
|---|---|---|---|
| N1 | Admin console | done | `client/src/components/Admin/*`, `client/src/components/Enterprise/*`, `api/server/routes/admin/*` |
| N2 | RBAC / capabilities | done | `packages/api/src/acl/*`, `packages/api/src/admin/{roles,groups,grants}.ts`, `requireCapability` middleware |
| N3 | Retention / purge | partial | `packages/api/src/enterprise/retention.ts`, `api/server/routes/admin/enterprise.js`, `baanzon.example.yaml` chat retention |
| N4 | Compliance export | partial | `packages/api/src/enterprise/{audit,compliance}.ts`, `/api/admin/enterprise/compliance-exports`, `/api/admin/audit-log/export.{csv,json}` |
| N5 | Usage analytics | partial | `api/server/routes/usage.js`, `usage-records.js`, `/api/admin/usage` rollup, `packages/api/src/insights`, `metering`, `admin/telemetry.js` |
| N6 | Multi-tenancy | partial | `packages/api/src/organizations/*`, `middleware/tenant.ts`, `preAuthTenant.ts`, `TENANT_ISOLATION_STRICT`, tenant-scoped audit/retention |
| N7 | Support / onboarding | partial | `api/server/routes/feedback.js`, `packages/api/src/feedback`, `ops-summary` / `ops-action`, role onboarding in chat-first |
| N8 | SLA / reliability | partial / external | `docs/reliability-runbook.md`, `scripts/uptime-monitor.sh`, `/livez`, `/readyz`, `/metrics`; no contractual SLA or hosted status page |

## N1 - Admin console

**Exists**
- Client: `AdminLayout`, `UsersManagement`, `ProvidersManagement`,
  `BillingPaymentsManagement`, `FeedbackManagement`, `StudentVerifications`,
  and the Enterprise panels (`AuditLogPanel`, `ComplianceExportPanel`,
  `DomainVerificationPanel`, `RetentionPoliciesPanel`, `ScimTokensPanel`,
  `EnterpriseManagement`, `EnterpriseRoute`) under `client/src/components/`.
- API routes mounted in `api/server/index.js`: `/api/admin/auth`, `config`,
  `code-environments`, `langfuse`, `grants`, `groups`, `roles`, `skills`,
  `users`, `providers`, `audit-log`, `telemetry`, `enterprise`; plus
  `/api/admin/ops-summary` and `/api/admin/ops-action` behind key auth.
- Handlers live in `packages/api/src/admin/*` with specs next to each file
  (`users.spec.ts`, `roles.spec.ts`, `auditLog.spec.ts`, `config.spec.ts`, ...).

**Gaps / limits**
- Admin UI access still depends on `ACCESS_ADMIN` / capability wiring in the
  deployment's role documents; a fresh database needs an operator to assign
  admin capabilities before the console is usable.
- Some admin pages are English-only where labels are not in the locale bundle.

## N2 - RBAC / capabilities

**Exists**
- `packages/api/src/acl/accessControlService.ts` and `middleware.ts` provide
  permission-bit and capability checks; `api/server/middleware/roles/capabilities`
  exposes `requireCapability` used by every admin router.
- System capabilities (`ACCESS_ADMIN`, `READ_USERS`, `MANAGE_USERS`,
  `READ_AUDIT_LOG`, `READ_CONFIGS`, `MANAGE_CONFIGS`, ...) are enforced per
  route, e.g. `api/server/routes/admin/enterprise.js` and `admin/audit.js`.
- Role/group/grant management APIs and UI: `packages/api/src/admin/{roles,groups,grants}.ts`,
  `api/server/routes/admin/{roles,groups,grants}.js`.
- Tests: `packages/api/src/acl/*.spec.ts`, `packages/api/src/admin/*.spec.ts`,
  `packages/api/src/middleware/{access,admin}.spec.ts`.
- Route-level RBAC/denial tests for the admin audit surface
  (`api/server/routes/admin/audit.test.js`) and the usage rollup
  (`api/server/routes/admin/usage.test.js`) verify `ACCESS_ADMIN` plus the
  feature capability (`READ_AUDIT_LOG`, `READ_USAGE`), including 403s when
  either capability is absent.

**Gaps / limits**
- Enterprise SSO/MFA/SCIM against a real IdP tenant is **external** (S11 in the
  approval tracker): SCIM token/status routes and handlers exist
  (`packages/api/src/enterprise/scim.ts`, `/api/admin/enterprise/scim/*`,
  `/scim/v2`), but real IdP verification requires an operator IdP account.
- No self-serve "request access" workflow in this repo.
- Capability checks are only as good as the role documents an operator assigns;
  `READ_USAGE` is enforced on `/api/admin/usage`, but other admin routers still
  rely on `ACCESS_ADMIN` plus their own route-level capability (no central
  route-to-capability audit).

## N3 - Retention / purge

**Exists**
- Enterprise retention handlers in `packages/api/src/enterprise/retention.ts`
  (create/list/get/update/delete policies, dry-run and run purge) with routes
  under `/api/admin/enterprise/retention` and audit entries for every change/run.
- Purge job factory `createRetentionPurgeJob` supports dry-run/run; DB
  implementation is wired via `db.runRetentionPurge` in `api/server/routes/admin/enterprise.js`.
- Chat retention settings in `baanzon.example.yaml` (`retentionMode`,
  `temporaryChatRetention`, `generalChatRetention`, `retainAgentFiles`).
- Tests: `packages/api/src/enterprise/retention.spec.ts` and
  `api/server/routes/admin/enterprise.test.js`.

**Gaps / limits**
- No global automatic purge is documented or enabled for free-tier accounts;
  operators must configure policies and schedule `/retention/run` or the
  policy run endpoint.
- Backups rotate 7 nightly copies, so deleted records can persist in backups
  for up to 7 days (documented in `docs/compliance-dpdp-gdpr.md`).
- No in-app UI for a user to request erasure; account deletion is via ops
  action (`user.delete`) after confirmation, not a self-serve cascade.

## N4 - Compliance / audit export

**Exists**
- Audit log viewer + CSV/JSON export with filters, cursor pagination, chain
  verification and retention metadata: `packages/api/src/enterprise/audit.ts`,
  routes `/api/admin/enterprise/audit`, `/audit/export.csv|json`,
  `/audit/retention`, and `/api/admin/audit-log` (`admin/audit.js`, mounted at
  `/api/admin/audit-log` in `api/server/index.js`) with `/export.csv`,
  `/export.json` and `/verify`.
- Admin audit JSON export (`packages/api/src/admin/auditLog.ts`
  `exportAuditLogJson`) mirrors the enterprise JSON format
  (`exportedAt`, `entries`, `truncated`) and streams under the same row cap and
  abort handling as CSV; `packages/api/src/admin/auditLog.spec.ts` covers valid
  JSON, truncation flags, cancellation and 400/401 responses.
- Compliance export jobs: `packages/api/src/enterprise/compliance.ts` builds a
  zip archive and exposes create/list/get/download with TTL and max audit rows
  from config; routes under `/api/admin/enterprise/compliance-exports`.
- Domain verification (`domains.ts`) supports DNS TXT proof for enterprise
  domains.
- Tests: `packages/api/src/enterprise/{audit,compliance,domains}.spec.ts`,
  `packages/api/src/admin/auditLog.spec.ts`,
  `api/server/routes/admin/audit.test.js`.

**Gaps / limits**
- No self-serve full-account export worker (`user.export` ops action is
  disabled); per-user chat export exists only as conversation markdown/json/pdf
  via chat-first `export_actions`.
- Compliance archive download URLs are time-limited; long-term retention of
  archives is the operator's object-storage responsibility.

## N5 - Usage analytics

**Exists**
- Per-user usage summary and meters: `api/server/routes/usage.js` (`/summary`,
  `/meters`); usage records CRUD in `usage-records.js` +
  `packages/api/src/usageRecords/*`.
- Admin usage rollup endpoint: `GET /api/admin/usage` (`api/server/routes/admin/usage.js`,
  `packages/api/src/admin/usage.ts`) gated by `ACCESS_ADMIN` + `READ_USAGE`,
  scoped to the caller's tenant. Supports `from`, `to` (ISO-8601, date-only
  `to` widened to end of day UTC), `key` and `scope`
  (`user|organization|workspace`) filters, and returns totals grouped by
  key/scope/unit (`usage`, `totalRecords`, `from`, `to`) via
  `summarizeUsageRecords` in `packages/data-schemas/src/methods/usageRecord.ts`.
  No per-user rows or message content are returned.
- Insights handlers/access and metering primitives:
  `packages/api/src/insights/*`, `packages/api/src/metering/meter.ts`.
- Admin telemetry/Langfuse routes: `api/server/routes/admin/telemetry.js`,
  `admin/langfuse.js`; chat-first `insights_actions` (`usage`, `breakdown`)
  reports metered totals when configured, otherwise `NOT_CONFIGURED`.
- Tests: `packages/api/src/usageRecords/handlers.spec.ts`,
  `packages/data-schemas/src/methods/usageRecord.spec.ts` (rollup grouping,
  filters, tenant isolation), `packages/api/src/admin/usage.spec.ts`,
  `api/server/routes/admin/usage.test.js` (RBAC/403s),
  `packages/api/src/insights/*.spec.ts`, `packages/api/src/metering/meter.spec.ts`,
  `packages/api/src/chatFirst/actions/corePlatform.spec.ts`.

**Gaps / limits**
- No hosted analytics dashboard or data warehouse pipeline in this repo; RUM
  and metrics depend on the deployment's scraper (`/metrics`).
- The `/api/admin/usage` rollup has no admin UI panel yet (API-only), and no
  model price table exists in this repo, so spend/cost is not computed here;
  `ops-summary`'s `cost` section reports `{ available: false }` and operators
  must price tokens from the usage totals outside the app.
- Rollup totals are grouped by key/scope/unit per tenant; cross-tenant or
  per-user breakdowns are not exposed by this endpoint.

## N6 - Multi-tenancy

**Exists**
- Tenant resolution: `packages/api/src/middleware/tenant.ts`,
  `preAuthTenant.ts` (`TRUST_TENANT_HEADER` disabled by default), tenant
  propagation in admin routes and audit context.
- Organizations and memberships: `packages/api/src/organizations/{handlers,access,types}.ts`,
  routes `/api/organizations` (CRUD + members with owner/admin/member/viewer
  roles), 404 for non-members/tenant mismatch to avoid existence leaks.
- Tenant-scoped storage paths (images/avatars/files) documented in
  `baanzon.example.yaml`; `TENANT_ISOLATION_STRICT` and Code API tenant
  isolation in `.env.example`.
- Tests: `packages/api/src/organizations/handlers.spec.ts`,
  `packages/api/src/middleware/preAuthTenant.spec.ts`,
  `api/server/routes/skills.tenant.test.js`, `files/index.tenant.test.js`.

**Gaps / limits**
- Tenant isolation is per-collection/user scoping, not separate databases;
  strict mode must be enabled and verified in staging before selling
  multi-tenant isolation. `TRUST_TENANT_HEADER` must stay off unless a trusted
  proxy strips client-supplied values.
- Billing/plan entitlements per organization are not modeled end-to-end in
  this repo (org membership exists; org-level seat billing is a gap).

## N7 - Support / onboarding

**Exists**
- Feedback/reporting API with admin moderation: `api/server/routes/feedback.js`
  (`/api/feedback`, `/api/feedback/admin`, `.../moderate`) and admin UI
  `FeedbackManagement`.
- Operator support actions: `/api/admin/ops-summary` and `/api/admin/ops-action`
  (key-authenticated with `OPS_SUMMARY_KEY`, actor + reason + confirm for
  destructive actions; see `docs/ops-actions.md` and `docs/reliability-runbook.md`).
- First-run chat-first role onboarding (`RoleOnboarding.tsx`) and Tools Hub
  role switching; translation/fallback status in `docs/translation-status.md`.
- Tests: `packages/api/src/feedback` specs, ops-action tests under `api/server/routes/__tests__`,
  chat-first client specs.

**Gaps / limits**
- No ticketing/helpdesk integration or in-app live support chat in this repo;
  support runs through email/ops actions.
- No end-user help center beyond legal pages (`/privacy`, `/terms`,
  `/data-deletion`) and onboarding docs in `docs/`.

## N8 - SLA / reliability

**Exists**
- Health/readiness: `/livez` (process liveness) and `/readyz` (MongoDB ping,
  503 degraded when down) in `api/server/index.js`; Prometheus `/metrics`
  behind `METRICS_SECRET`.
- Uptime monitor script `scripts/uptime-monitor.sh`; backup/restore and
  rollback procedures in `docs/reliability-runbook.md` and `docs/dr-runbook.md`;
  backup assets `scripts/db-backup.sh`, `dr-restore-mongo.sh`, `dr-drill-mongo.sh`,
  `cloudflare-backup.sh`; blue-green rollback via `scripts/pod-apply-release.sh`.
- Load/soak smoke: `scripts/load-smoke.mjs` (localhost-only by default,
  configurable concurrency/duration, `/livez` plus optional authenticated
  chat-first execute).
- Tests: `packages/api/src/chatFirst/safety.spec.ts`,
  `packages/api/src/chatFirst/actions/failureInjection.spec.ts`,
  `e2e/chat-first-authenticated.spec.ts` (route-mocked auth).

**Gaps / limits**
- No contractual SLA, no hosted public status page in this repo (R2 external
  checklist), and no multi-replica Redis-backed rate limiter/SSE yet
  (documented in `docs/reliability-runbook.md`); single active pod is the
  supported topology.
- Only MongoDB gates `/readyz`; Meilisearch/Redis/LLM gateway availability is
  not checked there. Pen test (S2), SOC 2/ISO roadmap (S12) and real IdP
  verification (S11) are external.

## Local verification (2026-12-26)

Focused checks run on branch `b1` (no deploy/Runpod changes):

- `packages/data-schemas`: `npx jest src/methods/usageRecord.spec.ts --runInBand --coverage=false` (19 passed) and `npx tsc --noEmit`.
- `packages/api`: `npx jest src/admin/usage.spec.ts src/admin/auditLog.spec.ts --runInBand --coverage=false` (50 passed) and `npx tsc --noEmit`.
- `api`: `npx jest server/routes/admin/usage.test.js server/routes/admin/audit.test.js server/routes/admin/enterprise.test.js --runInBand --coverage=false` (37 passed).
- Rebuilt `packages/data-schemas` and `packages/api` (`npm run build`) so the new exports are present in `dist`.
