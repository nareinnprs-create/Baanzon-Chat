# Security notes: residency gating and SSRF pinning (S-08 / S-12)

## Data residency (S-12)

- `packages/api/src/enterprise/residency.ts` provides `evaluateResidencyRouting` and
  `createResidencyEvaluator`. A policy that applies to the user/workspace and cannot be
  satisfied (deployment region, storage region, allowed provider/region) fails closed
  with `code: 'residency_unavailable'`. Policy lookup errors also fail closed.
- Connector tool execution (`POST /api/connectors/:provider/tools/:operation`, sync jobs,
  chat-first connector tools) is gated before any provider call. A blocked connector
  returns `451 residency_unavailable`.
- Model chat routes (`/api/agents/chat/*`) run `api/server/middleware/modelResidency.js`
  before generation. The configured model gateway provider is named by
  `RESIDENCY_MODEL_PROVIDER` (default `opraiz`) and must appear in the policy's
  `allowedProviders` and `PROVIDER_REGIONS` at the required region. If the policy cannot
  be satisfied the request fails closed with `451 residency_unavailable`.
- Limitation: model requests that bypass `/api/agents/chat` (e.g. direct internal gateway
  calls from background jobs, or any future fetch call site outside the chat router) are
  not individually gated. The gateway itself is a single operator-configured provider
  (`OPRAIZ_BASEURL`); actual regional deployment/EKM remains an operator task. Provider
  region facts come from `DEPLOYMENT_REGION`/`BAANZON_REGION`, `STORAGE_REGION`, and
  `PROVIDER_REGIONS` JSON.
- IP allowlist policy cache is per process with a 30s TTL; admin mutations reset only the
  handling process cache. Multi-replica deployments converge on TTL expiry.
- Admin IP allowlist upserts that would exclude the caller's current IP from their own
  user/workspace policy are rejected with `409 ip_allowlist_lockout` and audited.

## SSRF DNS-rebinding pinning (S-08)

- Webhook delivery (`packages/api/src/publicApi/webhooks.ts`) and Deep Research direct
  page reads (`packages/api/src/deepResearch/pageReader.ts`) validate every URL/DNS
  answer, then connect via `packages/api/src/protection/pinnedFetch.ts`, which uses a
  custom Node `lookup` that returns the already-validated IP. A second DNS answer cannot
  redirect the connection to a private address.
- Injected `fetchImpl` options are trusted/test seams; production uses the pinned path
  when no `fetchImpl` is supplied.
- Residual: redirects are re-validated per hop and capped; the pinned fetch uses
  `http`/`https` with `agent: false` (no connection reuse). CRW scraper calls use the
  operator-configured scraper endpoint, which is not user-controlled.
