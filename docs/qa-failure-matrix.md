# QA failure-injection matrix (Batch 4, Q5)

Status date: 2026-12-26. Maps failure scenarios to deterministic tests and
operator runbooks. All tests are fast and offline (no live providers, no
network); provider paths use injected `fetchImpl`/service mocks.

## Automated tests

| Scenario | Expected behavior | Test(s) |
|---|---|---|
| Tool handler throws (guarded India/platform tools) | Handler returns `{ ok: false, code, summary }` instead of throwing; code falls back to `TOOL_ERROR`/`VALIDATION` | `packages/api/src/chatFirst/actions/failureInjection.spec.ts` (`tool handler throws`), `packages/api/src/chatFirst/actions/actionsCoverage.spec.ts` (`surfaces guarded errors...`) |
| Core content store throws | Error propagates to the route boundary (so the route returns 500, not a fake success) | `packages/api/src/chatFirst/actions/failureInjection.spec.ts` (`propagates unexpected store errors...`) |
| Unknown action / missing fields / bad payload | `{ ok: false, code: 'VALIDATION' }` with a specific summary; never throws | `actionsCoverage.spec.ts` (unknown action loop over every tool), `indiaCore.spec.ts`, `coreContent.spec.ts`, `corePlatform.spec.ts`, `indiaResearchBusiness.spec.ts`, `indiaStudent.spec.ts` |
| WhatsApp/Telegram unconfigured in production | `status` reports `configured:false, mode:'unconfigured'`; `send` returns `ok:false, code:'SEND_FAILED', error:'not_configured'`, no fetch | `providerContracts.spec.ts` (`WhatsApp / Telegram messaging`) |
| WhatsApp/Telegram provider 5xx or network error | `SEND_FAILED` with `provider_error_<status>` or thrown message; no success record | `providerContracts.spec.ts`, `failureInjection.spec.ts` (`maps messaging provider 5xx...`) |
| OCR provider missing in production | Document saved with `mode:'unconfigured'`, `configured:false`, `confidence:0`, empty text | `providerContracts.spec.ts` (`OCR document scanning`) |
| OCR provider returns error | No live text/confidence; production marks `mode:'unconfigured'` with `ocrError` persisted, non-production uses mock mode | `providerContracts.spec.ts`, `failureInjection.spec.ts` (`does not persist OCR output...`) |
| UPI unconfigured in production | `upi_create`/`upi_verify` return `ok:false` with "UPI payments are not configured" | `providerContracts.spec.ts` (`UPI payments`), `indiaCore.spec.ts` (`returns ok:false instead of throwing...`) |
| UPI verify provider throws/returns 5xx/not paid | `ok:false` with clear message; payment record stays `pending` | `providerContracts.spec.ts`, `failureInjection.spec.ts` (`reports UPI provider verification errors...`) |
| India connector unconfigured in production | `status` shows `mode:'unconfigured'`, `missingEnvKeys`; `connect`/`execute` fail with 503-style message | `providerContracts.spec.ts` (`India connectors`) |
| India connector live mode in this build | `connect`/`execute` return 501-style "not available in this build" instead of faking live | `providerContracts.spec.ts` (`refuses live connector flows...`) |
| LLM gateway (Opraiz) missing or failing | Missing env -> `undefined` completer (deterministic fallback); provider 5xx/empty -> throws, action falls back to deterministic map | `providerContracts.spec.ts` (`LLM gateway (Opraiz)`) |
| Web search / code interpreter / file search / MCP not configured | `{ ok:false, code:'NOT_CONFIGURED' }`; provider `{ok:false}` propagates its code/summary; MCP 401 -> `UNAUTHORIZED`, 5xx -> `MCP_ERROR` | `providerContracts.spec.ts` (`core platform provider adapters`), `corePlatform.spec.ts` |
| Audit persistence failure | `recordChatFirstAudit` never throws; logs warning, redacts PII preview before persist/log | `failureInjection.spec.ts` (`audit persistence failure`), `packages/api/src/chatFirst/safety.spec.ts` |
| Audit warning logger throws | Still resolves; no secondary throw | `failureInjection.spec.ts` (`does not throw when the warning logger itself fails`) |
| Approval token missing/malformed/tampered/wrong user-tool-input | `verifyApprovalToken` returns `{ ok:false, code:'APPROVAL_INVALID' }` | `failureInjection.spec.ts` (`approval token invalid / expired`), `safety.spec.ts` |
| Approval token expired | `{ ok:false, code:'APPROVAL_EXPIRED' }` at/after expiry; accepted 1 ms before | `failureInjection.spec.ts`, `safety.spec.ts` |
| Chat-first rate limit exceeded | 429 decision with retryAfter; limiter is per-process (single pod) | `packages/api/src/chatFirst/safety.spec.ts` |
| Output cap exceeded | Result capped/parseable JSON when possible | `packages/api/src/chatFirst/safety.spec.ts` |
| Authenticated UI: approval-required action | Inline card shows Approve/Reject; Approve re-posts `approved:true` (and `approvalToken` when issued by server); Reject dismisses without execute | `e2e/chat-first-authenticated.spec.ts` |
| Unauthenticated UI / local stub | Existing smoke stays green; auth wall handled gracefully | `e2e/chat-first.spec.ts` |
| Migration dry-run and rollback | Dry-run makes no writes; reruns are idempotent; backups exist before applying | `docs/release-checklist.md` (migration safety), migration scripts under `config/migrate-*.js` |

## Operator runbooks

| Failure | Runbook |
|---|---|
| Pod down / unreachable, MongoDB degraded, LLM gateway/provider down, payment webhook failure, connector outage | `docs/reliability-runbook.md` (sections 8, 1) |
| Backup restore / DR drill / blue-green rollback | `docs/dr-runbook.md`, `docs/reliability-runbook.md` (sections 3-4) |
| Deploy / canary / rollback checklist | `docs/release-checklist.md`, `docs/deployment.md` |
| Data subject rights, retention/backup lag, residency limits | `docs/compliance-dpdp-gdpr.md` |
| Load/soak smoke | `scripts/load-smoke.mjs` (`--help`) |

## Commands

```bash
# Targeted failure-injection + provider contract + coverage specs
cd packages/api
npx jest src/chatFirst/actions/failureInjection.spec.ts \
  src/chatFirst/actions/providerContracts.spec.ts \
  src/chatFirst/actions/actionsCoverage.spec.ts \
  src/chatFirst/safety.spec.ts --coverage=false --runInBand

# Authenticated Playwright lane (route-mocked, local stub server)
npx playwright test e2e/chat-first-authenticated.spec.ts \
  --config e2e/playwright.config.ts --reporter=list
```

## Known gaps

- No live-provider contract tests (WhatsApp/Telegram/OCR/UPI/connectors/LLM
  gateway) run in CI; those require operator credentials and are listed as
  external in `docs/approval-batch-2026-12-26.md` (D1-D7, D17).
- Rate limiter is in-memory; multi-replica shared-store rate limiting is not
  tested here (see `docs/reliability-runbook.md` section 6).
- No chaos/fault-injection at the network or process level; tests inject
  failures at handler/service/fetch boundaries.
