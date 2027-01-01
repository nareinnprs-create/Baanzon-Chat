# Enterprise readiness (Batch 4, N1-N8)

Status date: 2026-12-28 (updated from 2026-12-26). Scope: audit of what exists
in this repository for the enterprise/admin surface, with honest gaps. Nothing
in this document is a certification claim; see `docs/compliance-dpdp-gdpr.md`
(status: not certified).

Legend: **done** = wired with UI/route/tests; **partial** = backend or UI exists
with a documented gap; **external** = needs operator accounts, legal review or
third-party access; **gap** = not present in this repo.

## Summary

| ID  | Area                 | Status             | Primary evidence                                                                                                                                                                                                                                                                                  |
| --- | -------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | Admin console        | done               | `client/src/components/Admin/*`, `client/src/components/Enterprise/*` (incl. `SystemStatusPanel`), `api/server/routes/admin/*` (incl. `/api/admin/status`)                                                                                                                                        |
| N2  | RBAC / capabilities  | done               | `packages/api/src/acl/*`, `packages/api/src/admin/{roles,groups,grants}.ts`, `requireCapability` middleware                                                                                                                                                                                       |
| N3  | Retention / purge    | partial            | `packages/api/src/enterprise/retention.ts`, `api/server/routes/admin/enterprise.js`, `baanzon.example.yaml` chat retention                                                                                                                                                                        |
| N4  | Compliance export    | partial            | `packages/api/src/enterprise/{audit,compliance}.ts`, `/api/admin/enterprise/compliance-exports`, `/api/admin/audit-log/export.{csv,json}`                                                                                                                                                         |
| N5  | Usage analytics      | partial            | `api/server/routes/usage.js`, `usage-records.js`, `/api/admin/usage` rollup, `UsageAnalyticsPanel` admin UI, `packages/api/src/insights`, `metering`, `admin/telemetry.js`                                                                                                                        |
| N6  | Multi-tenancy        | partial            | `packages/api/src/organizations/*`, `middleware/tenant.ts`, `preAuthTenant.ts`, `TENANT_ISOLATION_STRICT`, tenant-scoped audit/retention                                                                                                                                                          |
| N7  | Support / onboarding | partial            | `api/server/routes/feedback.js`, `packages/api/src/feedback`, `ops-summary` / `ops-action`, role onboarding in chat-first                                                                                                                                                                         |
| N8  | SLA / reliability    | partial / external | `docs/reliability-runbook.md`, `scripts/uptime-monitor.sh`, `/livez`, `/readyz`, `/metrics`; no contractual SLA or hosted status page                                                                                                                                                             |
| E1  | IP allowlist         | done (code)        | `packages/api/src/enterprise/ipAllowlist.ts`, `api/server/middleware/ipAllowlist.js`, `api/server/routes/admin/enterprise.js` (`/api/admin/enterprise/ip-allowlist`), `EnterprisePolicy` model/methods; enforcement opt-in via `ENTERPRISE_IP_ALLOWLIST` / `ENTERPRISE_IP_ALLOWLIST_ENABLED=true` |
| E2  | Data residency       | partial (policy)   | `packages/api/src/enterprise/residency.ts`, `/api/admin/enterprise/data-residency`; real constraint metadata + `residency_unavailable` evaluation, but deployment region/provider metadata and actual provider/storage pinning are operator/external                                              |

## N1 - Admin console

**Exists**

- Client: `AdminLayout`, `UsersManagement` (offset-paged list + server-side
  search/lookup), `ProvidersManagement`, `BillingPaymentsManagement`,
  `FeedbackManagement`, `StudentVerifications`, and the Enterprise panels
  (`AuditLogPanel`, `ComplianceExportPanel`, `DomainVerificationPanel`,
  `RetentionPoliciesPanel`, `ScimTokensPanel`, `UsageAnalyticsPanel`,
  `SystemStatusPanel`, `EnterpriseManagement`, `EnterpriseRoute`) under
  `client/src/components/`.
- API routes mounted in `api/server/index.js`: `/api/admin/auth`, `config`,
  `code-environments`, `langfuse`, `grants`, `groups`, `roles`, `skills`,
  `users`, `providers`, `audit-log`, `usage`, `status`, `telemetry`,
  `enterprise`; plus `/api/admin/ops-summary` and `/api/admin/ops-action` behind
  key auth.
- Handlers live in `packages/api/src/admin/*` with specs next to each file
  (`users.spec.ts`, `roles.spec.ts`, `auditLog.spec.ts`, `config.spec.ts`,
  `usage.spec.ts`, `status.spec.ts`, ...).
- **System status surface (wave 5)**: `GET /api/admin/status`
  (`api/server/routes/admin/status.js`, `packages/api/src/admin/status.ts`)
  gated by `ACCESS_ADMIN` + `READ_CONFIGS` returns overall `ok|degraded`
  status, database ping result, environment/version/uptime and a whitelisted,
  secret-free config summary (`registrationEnabled`, `emailLoginEnabled`,
  `upiConfigured`, `indiaEnforcementEnabled`, `enterpriseScimEnabled`,
  `enterpriseRetentionConfigured`, `langfuseConfigured`, `searchConfigured`).
  Enterprise → **System status** (`SystemStatusPanel.tsx`) renders it with
  refresh, loading and error states. Tests:
  `packages/api/src/admin/status.spec.ts`,
  `api/server/routes/admin/status.test.js` (including 403 denials for missing
  `ACCESS_ADMIN` and missing `READ_CONFIGS`),
  `client/src/components/Enterprise/__tests__/EnterprisePanels.spec.tsx`.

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
- `api/server/routes/admin/enterprise.test.js` now includes denial tests for
  every enterprise capability pair: missing `READ_CONFIGS` on retention/domain
  reads, missing `MANAGE_CONFIGS` on retention run/domain create, missing
  `READ_AUDIT_LOG` on audit, missing `READ_USERS` on compliance exports, missing
  `MANAGE_USERS` on SCIM token creation, and compliance download denied when
  `READ_USERS` is present but `READ_AUDIT_LOG` is absent (handler not called).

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
- Admin UI: `RetentionPoliciesPanel` (Enterprise → Retention) exposes policy
  CRUD plus per-policy **Dry run** and **Run purge** actions with report counts
  in a toast; covered by `client/src/components/Enterprise/__tests__/EnterprisePanels.spec.tsx`.
- RBAC: list/get require `READ_CONFIGS`, create/update/delete/run require
  `MANAGE_CONFIGS`; route-level 403 denial tests were added in this wave.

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
- Admin UI: `ComplianceExportPanel` (Enterprise → Compliance) lists export
  jobs with status, counts, created/expiry timestamps and a download action for
  completed archives; it polls while any export is pending/processing and shows
  errors. `AuditLogPanel` exposes filters, CSV/JSON export and retention
  metadata. Covered by `EnterprisePanels.spec.tsx`.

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
- Admin UI: `UsageAnalyticsPanel` (Enterprise → Usage analytics) wires
  `useAdminUsageQuery` to `GET /api/admin/usage` with `from`, `to`, `key` and
  `scope` filters, renders rollup rows (key, scope, unit, total, records, last
  recorded) and total record count, and handles loading/empty/error/refresh.
  Covered by `EnterprisePanels.spec.tsx`. Audit log panel likewise exposes
  actor/action/resource-type/resource/from/to filters, CSV/JSON export and
  retention metadata; users lookup is available in `UsersManagement`.
- India credit charges from `packages/api/src/india/commerce/credits.ts` emit
  usage records under keys `india.<action>` (e.g. `india.invoice.create`), so
  they appear in the same rollup when enforcement is enabled.
- Tests: `packages/api/src/usageRecords/handlers.spec.ts`,
  `packages/data-schemas/src/methods/usageRecord.spec.ts` (rollup grouping,
  filters, tenant isolation), `packages/api/src/admin/usage.spec.ts`,
  `api/server/routes/admin/usage.test.js` (RBAC/403s),
  `packages/api/src/insights/*.spec.ts`, `packages/api/src/metering/meter.spec.ts`,
  `packages/api/src/chatFirst/actions/corePlatform.spec.ts`,
  `client/src/components/Enterprise/__tests__/EnterprisePanels.spec.tsx`.

**Gaps / limits**

- No hosted analytics dashboard or data warehouse pipeline in this repo; RUM
  and metrics depend on the deployment's scraper (`/metrics`).
- No model price table exists in this repo, so spend/cost is not computed here;
  `ops-summary`'s `cost` section reports `{ available: false }` and operators
  must price tokens from the usage totals outside the app.
- Rollup totals are grouped by key/scope/unit per tenant; cross-tenant or
  per-user breakdowns are not exposed by this endpoint or the panel.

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
- Organization-scoped plan entitlements exist (`planEntitlement` scope
  `organization`, `/api/billing/entitlements?organizationId=`) and India
  group/college/SME plan seats are allocated per user
  (`/api/india/commerce/payments/subscriptions/seats`). A seat-count-based
  organization subscription/billing model was not found in this repo at the
  2027-01-02 snapshot (see Reconciliation below).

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

**Support and onboarding runbook (documented depth)**

- **Enterprise onboarding checklist** (operator, in order):
  1. Assign a role with `ACCESS_ADMIN` and the needed capabilities
     (`READ_USERS`, `MANAGE_USERS`, `READ_AUDIT_LOG`, `READ_CONFIGS`,
     `MANAGE_CONFIGS`, `READ_USAGE`) via `/api/admin/roles` or `user.set_role`
     ops action; verify the console at `/admin/enterprise`.
  2. Configure SCIM (`/api/admin/enterprise/scim/*`) and verify email domains
     (`/api/admin/enterprise/domains`) — real IdP checks remain external (S11).
  3. Create retention policies and run a **Dry run** first, then schedule
     `/api/admin/enterprise/retention/:id/run` (or the ops scheduler).
  4. Create a compliance export (`/api/admin/enterprise/compliance-exports`) and
     verify status/download before promising an export SLA; archives expire
     after `enterprise.compliance.downloadTtlHours`.
  5. Confirm `GET /api/admin/usage` and Enterprise → Usage analytics show
     metered usage for the tenant.
- **Support flow**: users report via `/api/feedback` (admin moderation in
  `FeedbackManagement`); operators triage with `GET /api/admin/ops-summary` and
  apply audited actions via `POST /api/admin/ops-action` (see
  `docs/ops-actions.md`; actor + reason + confirm required for destructive
  actions). Escalation path: on-call operator → repo owner; no ticket system is
  integrated in this repo.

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

**SLA / reliability operating targets (internal, not contractual)**

- Availability signal: `scripts/uptime-monitor.sh` polls `/readyz` and alerts
  after 3 consecutive failures; `/livez` is liveness only. Recommended internal
  target: acknowledge alerts within 30 minutes during business hours, restore
  `/readyz` to 200 within 4 hours, and publish incidents via the hosted status
  page once R2 is provisioned (external gap).
- Data durability: 7 nightly rotating backups (`scripts/db-backup.sh`) with
  restore drill in `docs/dr-runbook.md`; recovery objective is bounded by the
  backup schedule (up to 24h RPO) until continuous backup is configured.
- Release safety: blue-green rollback via `scripts/pod-apply-release.sh`
  (see `docs/reliability-runbook.md`); verify `/readyz` after every deploy.
- These are operator targets documented for enterprise questionnaires; a
  contractual SLA, credits/remedies and 24×7 paging require legal/ops sign-off
  and remain external.

**Gaps / limits**

- No contractual SLA, no hosted public status page in this repo (R2 external
  checklist), and no multi-replica Redis-backed rate limiter yet (collab SSE
  has a Redis pub/sub bridge; rate limiter remains in-process; documented in
  `docs/reliability-runbook.md`); single active pod is the
  supported topology.
- Only MongoDB gates `/readyz`; Meilisearch/Redis/LLM gateway availability is
  not checked there. Pen test (S2), SOC 2/ISO roadmap (S12) and real IdP
  verification (S11) are external.

## E1 - IP allowlist (2026-12-28)

**Exists**

- Pure CIDR/IP engine in `packages/api/src/enterprise/ipAllowlist.ts`: IPv4 and
  IPv6 parsing, IPv4-mapped IPv6 (`::ffff:a.b.c.d`), bracketed IPv6, bare IPs
  (implicit `/32` or `/128`), prefix validation, `evaluateIpAllowlist`
  precedence (enabled user policy > enabled workspace/tenant policy > global
  env/config entries) and fail-closed behaviour on unparseable IPs, invalid
  CIDRs, empty enabled lists or non-matching IPs.
- Admin CRUD: `GET/POST /api/admin/enterprise/ip-allowlist` and
  `DELETE /api/admin/enterprise/ip-allowlist/:id` (`api/server/routes/admin/enterprise.js`),
  gated by `ACCESS_ADMIN` + `READ_CONFIGS` (reads) / `MANAGE_CONFIGS` (writes),
  with audit entries `enterprise.ip_allowlist_updated` /
  `enterprise.ip_allowlist_deleted`.
- Persistence: `EnterprisePolicy` collection (`kind: 'ip_allowlist'`,
  tenantId, scope `workspace|user`, targetId, enabled, cidrs) in
  `packages/data-schemas/src/{schema,methods}/enterprisePolicy.ts`, wired as
  `listEnterprisePolicies`, `upsertEnterprisePolicy`, `deleteEnterprisePolicy`.
- Enforcement middleware `api/server/middleware/ipAllowlist.js`, chained from
  `requireJwtAuth` after authentication so per-user/per-tenant policies resolve.
  Denials return `403 { error: 'IP address is not allowed', code: 'ip_not_allowed' }`
  and emit audit action `enterprise.ip_allowlist_denied` (actor, IP, route,
  policy id, source); a policy lookup failure returns
  `503 { code: 'ip_allowlist_unavailable' }` (fail closed). Policy lookups are
  cached for 30 s and reset after local admin writes.
- Configuration:
  - `ENTERPRISE_IP_ALLOWLIST` — comma/space-separated global IP/CIDR list,
    always enforced when set.
  - `ENTERPRISE_IP_ALLOWLIST_ENABLED=true` — enables DB-backed per-user /
    per-workspace policies (default off, so existing deployments behave as
    before). `ENTERPRISE_IP_ALLOWLIST` still applies even when the flag is off.
  - Global entries are env-only: `enterpriseConfigSchema` in
    `packages/data-provider/src/config.ts` does not declare an
    `enterprise.ipAllowlist` block, so the admin handler also reads
    `req.config.enterprise.ipAllowlist.entries` only if a deployment adds it.
- Tests: `packages/api/src/enterprise/ipAllowlist.spec.ts`,
  `api/server/middleware/ipAllowlist.test.js`, and the route wiring/RBAC cases
  in `api/server/routes/admin/enterprise.test.js`.

**Gaps / limits**

- Enforcement only covers JWT-authenticated routes that pass through
  `requireJwtAuth`; API-key/public-API/SCIM/OAuth/health routes are not gated by
  this middleware. `requireRumProxyAuth` and session-only routes are also not
  covered.
- An admin can lock themselves out by saving a policy that excludes their own
  IP; recovery is via DB edit/delete of the `enterprisepolicies` document or
  clearing the env allowlist. There is no self-service bypass token.
- Cache invalidation is per-process (30 s TTL); multi-replica deployments may
  take up to 30 s to see a policy change on other replicas.
- No admin UI panel is included in this change (API + middleware only).

## E2 - Data residency policy (2026-12-28)

**Exists**

- `packages/api/src/enterprise/residency.ts`: constraint validation
  (`region`, optional `storageRegion`, optional `allowedProviders`),
  `evaluateDataResidency(constraint, deployment)` returning per-dimension
  checks and explicit `code: 'residency_unavailable'` whenever deployment
  region, storage region or any allowed provider's region is missing or does
  not match, `selectProviderForResidency` (hard stop instead of out-of-region
  fallback), `resolveEffectiveResidencyPolicy` (user > workspace) and
  `resolveResidencyDeployment` (reads `DEPLOYMENT_REGION`/`BAANZON_REGION`,
  `STORAGE_REGION`, `PROVIDER_REGIONS` JSON map and `config.cloudfront.storageRegion`).
- Admin CRUD: `GET/POST /api/admin/enterprise/data-residency`,
  `DELETE /api/admin/enterprise/data-residency/:id` (`ACCESS_ADMIN` +
  `READ_CONFIGS`/`MANAGE_CONFIGS`), persisted in `EnterprisePolicy`
  (`kind: 'data_residency'`, `residency` metadata). `POST` evaluates the
  constraint against the current deployment; if unsatisfied it returns
  `409 { error: 'residency_unavailable', code: 'residency_unavailable', enforcement }`
  and does not store the policy (audited as
  `enterprise.data_residency_rejected`). `GET` returns each policy with its
  live `enforcement` status and the deployment metadata actually observed.
- The trust-settings `dataResidency` flag remains a stored preference only (see
  `docs/compliance-dpdp-gdpr.md` §6); this policy layer is the enforceable
  metadata/route check and does not by itself move MongoDB, object storage or
  LLM provider traffic.
- Tests: `packages/api/src/enterprise/residency.spec.ts`, route wiring in
  `api/server/routes/admin/enterprise.test.js`.

**Gaps / limits**

- Physical residency depends on the operator: deploy the API/MongoDB/storage
  in the target region and set `DEPLOYMENT_REGION`, `STORAGE_REGION` and
  `PROVIDER_REGIONS` (or `cloudfront.storageRegion`). Without those values any
  policy evaluates to `residency_unavailable` (by design).
- Provider/storage routing is enforced only where the caller consults
  `selectProviderForResidency`/`evaluateDataResidency`; model inference and
  connector calls are not globally gated yet. There is no admin UI panel.
- No per-tenant separate databases; residency is a deployment-wide fact plus
  policy metadata. A multi-region deployment would need region-aware routing
  and per-region deployment metadata first.

## Local verification (2026-12-26, wave 4)

Focused checks run on branch `b1` (no deploy/Runpod changes):

- `packages/data-schemas`: `npx jest src/methods/usageRecord.spec.ts --runInBand --coverage=false` (19 passed) and `npx tsc --noEmit`.
- `packages/api`: `npx jest src/admin/usage.spec.ts src/admin/auditLog.spec.ts --runInBand --coverage=false` (50 passed) and `npx tsc --noEmit`.
- `api`: `npx jest server/routes/admin/usage.test.js server/routes/admin/audit.test.js server/routes/admin/enterprise.test.js --runInBand --coverage=false` (37 passed).
- `api` (wave 4): `npx jest server/routes/admin/enterprise.test.js server/routes/admin/usage.test.js server/routes/india/business.test.js server/routes/india/commerce.test.js --runInBand --coverage=false` (46 passed; includes new enterprise RBAC 403 denial tests).
- `packages/api` (wave 4): `npx jest src/india/commerce/credits.spec.ts src/india/commerce/payments.spec.ts src/india/business/business.spec.ts --runInBand --coverage=false` (59 passed; includes G1/G2 enforcement tests).
- `client` (wave 4): `npx jest src/components/Enterprise/__tests__/EnterprisePanels.spec.tsx --runInBand --coverage=false` (13 passed; includes `UsageAnalyticsPanel`).
- Rebuilt `packages/data-schemas` and `packages/api` (`npm run build`) so the new exports are present in `dist` (earlier wave; not rerun here).
- `packages/data-provider`: `npx tsc --noEmit` passed after adding `indiaConfigSchema`.
- `packages/api`: `npx tsc --noEmit` had no diagnostics in the India files changed here; the workspace run reported pre-existing missing-file errors from concurrent unrelated worktree changes.

## Local verification (2026-12-26, wave 5)

- `packages/api`: `npx jest src/india/commerce/credits.spec.ts src/india/commerce/payments.spec.ts src/india/business/business.spec.ts --runInBand --coverage=false` and `src/admin/status.spec.ts` — see `docs/wave5-credits-admin-gtm.md` for counts.
- `api`: `npx jest server/routes/admin/status.test.js server/routes/admin/usage.test.js server/routes/admin/audit.test.js server/routes/india/commerce.test.js --runInBand --coverage=false`.
- `client`: `npx jest src/components/Enterprise/__tests__/EnterprisePanels.spec.tsx --runInBand --coverage=false`.
- `sdk/baanzon-chat`: `npm test` and `npm run pack:check` (packaging check only; no publish).

## Local verification (2026-12-28, wave 2 agent 14)

- `packages/api`: `npx jest src/enterprise/ipAllowlist.spec.ts src/enterprise/residency.spec.ts src/devices/handlers.spec.ts --runInBand --coverage=false` -> 3 suites, 37 tests passed.
- `packages/data-schemas`: `npx tsc --noEmit` passed. `packages/data-schemas` and `packages/api` were rebuilt (programmatic tsdown, dts included) so `@librechat/api` exports `evaluateIpAllowlist`, `createIpAllowlistHandlers`, `createDataResidencyHandlers`, `resolveResidencyDeployment` and `@librechat/data-schemas` exposes `listEnterprisePolicies`/`upsertEnterprisePolicy`/`deleteEnterprisePolicy`.
- `api`: `server/middleware/ipAllowlist.test.js` -> 5 tests passed; `server/routes/admin/enterprise.test.js` -> 38 tests passed in the combined run (new ip-allowlist/data-residency routes and RBAC cases). The middleware unit test uses injected evaluator/loader stubs so it does not depend on the built `@librechat/api` dist, which concurrent `npm run clean` rebuilds by other agents repeatedly removed mid-run. `server/middleware/__tests__/requireJwtAuth.spec.js` could not complete in that window because `packages/api/dist/credentials.cjs` was deleted by a concurrent rebuild; the only change to `requireJwtAuth.js` is chaining `checkIpAllowlist` after `tenantContextMiddleware` (and the middleware returns immediately when no allowlist is configured).
- `packages/api`: `npx tsc --noEmit` was started but hit the 420 s timeout under concurrent build load; the tsdown build with declaration emit (`dts`) completed successfully.
- `packages/data-provider` was not modified; `enterpriseConfigSchema` does not declare `enterprise.ipAllowlist` / `dataResidency` (global IP entries use `ENTERPRISE_IP_ALLOWLIST`).

## Reconciliation 2027-01-02

Verified in the working tree (branch `b1`, HEAD `27003addf`) during the 100% completion docs pass; historical sections above are kept.

- **Org billing/seat claim corrected:** org-scoped plan entitlement overrides are modeled (`packages/data-schemas/src/schema/planEntitlement.ts`, `packages/api/src/billing/*`, `/api/billing/entitlements?organizationId=`), and India group/college/SME plan seats are allocated per user (`allocateIndiaPlanSeats`, `POST /api/india/commerce/payments/subscriptions/seats`). No organization-level seat-count subscription/billing model was found in code at this snapshot; `docs/final-gap-report-2026-12-29.md` E-05/P2-03 ("org seat billing done") is not corroborated here and should be confirmed with the billing workstream before launch.
- **Shipped elsewhere and relevant to enterprise:** collab SSE Redis bridge (multi-replica fan-out when `USE_REDIS`), workflow shared controller store (Redis pub/sub or in-memory), digest cross-replica lock (Redis or shared DB), and admin MFA default-on (`requireAdminMfa`).
- **Still external:** real IdP/SCIM/SAML verification, physical data residency/provider pinning, contractual SLA/status page, self-serve export worker, legal/DPA/SOC2/ISO/pentest, hosted monitoring, Redis multi-replica soak.
