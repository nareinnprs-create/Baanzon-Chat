# Core AI readiness (Batch 2)

Updated: 2026-12-26. Scope: C1 code interpreter, C2 web search, C3 file search/RAG,
C4 MCP runtime, C13 workflow MCP audit, C16 browser agent, C17 attachFile/schedule,
C18 audit filters/export.

Status legend: **live** (wired, fails with a clear code when a dependency is missing)
/ **NOT_CONFIGURED** (explicit setup required) / **gap** (runtime seam missing).

## C1 — Code interpreter (`code_run`)

- Wiring: `api/server/services/Tools/chatFirstTools.js` exposes `runCode` in
  `actionServices()`. It checks deployment configuration, resolves the stateless
  context with `resolveCodeExecutionContext({ statefulSessions: false, userId, conversationId })`,
  builds per-request auth with `codeExecutionAuthHeaders(() => getCodeApiAuthHeaders(req), context)`,
  and invokes `createCodeExecutionTool` from `@librechat/agents`. Code is never
  evaluated in-process.
- Input: `{ code, language?, input? }`. Languages: `py` (default), `js`, `ts`,
  `c`, `cpp`, `java`, `php`, `rs`, `go`, `d`, `f90`, `r`, `bash`, plus aliases
  (`python`, `javascript`, `typescript`, `shell`, ...). `input` is forwarded as
  the tool's `args` only when it is an array of strings.
- Output: `{ stdout, stderr, exitCode: 0 }`. `createCodeExecutionTool` throws on
  non-2xx / sandbox failures, so failures surface as `CODE_EXECUTION_FAILED`;
  successful output has no per-process exit code in the tool contract.
- Configured when at least one of these is set: `LIBRECHAT_CODE_BASEURL`,
  `BAANZON_CODE_BASEURL`, `BAANZON_CODE_BASEURL_STATEFUL`, `BAANZON_CODE_API_KEY`,
  `CODEAPI_AUTH_PROVIDER=librechat-jwt|both`, or `CODEAPI_JWT_ENABLED=true`.
  Otherwise returns `{ ok: false, code: 'NOT_CONFIGURED', summary: 'Code execution sandbox is not configured on this deployment.' }`.
- Env for self-hosted Code API JWT auth (`.env.example`): `CODEAPI_AUTH_PROVIDER=librechat-jwt`,
  `CODEAPI_JWT_ENABLED=true`, one of `CODEAPI_JWT_PRIVATE_KEY` /
  `CODEAPI_JWT_PRIVATE_KEY_BASE64` / `CODEAPI_JWT_PRIVATE_JWK_JSON`, plus
  `CODEAPI_JWT_ALGORITHM`, `CODEAPI_JWT_KID`, `CODEAPI_JWT_ISSUER`,
  `CODEAPI_JWT_AUDIENCE`, `CODEAPI_JWT_TTL_SECONDS`, `CODEAPI_JWT_MINT_CACHE_SECONDS`.
  Multi-tenant: `TENANT_ISOLATION_STRICT` and matching Code API verifier settings.
- Note: `.env.example` documents `BAANZON_CODE_BASEURL`, while `@librechat/agents`
  reads `LIBRECHAT_CODE_BASEURL` by default. `runCode` explicitly honors both
  (`LIBRECHAT_CODE_BASEURL` first, then `BAANZON_CODE_BASEURL`) and passes the
  resolved URL to the tool. Stateful code sessions are not used by the chat-first
  shortcut (stateless only).

## C2 — Web search (`web_search_run`)

- Wiring: `webSearchService` uses `loadWebSearchAuth`, `resolveWebSearchSSRFAgents`
  and `createSearchTool` from `@librechat/agents`.
- Config (`baanzon.yaml`): `webSearch.searchProvider: searxng`,
  `webSearch.scraperProvider: crw`, `webSearch.searxngInstanceUrl: ${SEARXNG_INSTANCE_URL}`,
  `webSearch.allowedAddresses` pinning loopback SearXNG/crw ports
  (`127.0.0.1:8888`, `127.0.0.1:3999`). Keyed providers are supported by the
  same config block (`serperApiKey`, `tavilyApiKey`, `firecrawlApiKey`, ...).
- Env: `SEARXNG_INSTANCE_URL` (and provider keys when not using SearXNG/CRW).
- Behavior: returns `NOT_CONFIGURED` when `loadWebSearchAuth` reports
  `authenticated: false`; provider/network errors return `SEARCH_FAILED`.
  Results are normalized from `organic` / `results` / `items` and sliced to
  `limit`.

## C3 — File search / RAG (`file_search_run`)

- Wiring: `fileSearchService` requires `RAG_API_URL`; otherwise returns
  `NOT_CONFIGURED`. It mints a short-lived token with `generateShortLivedToken(userId)`,
  loads the user's files from `db.getFiles({ user: userId, ...fileIds })` (max 20),
  and POSTs `{ file_id, query, k }` to `${RAG_API_URL}/query` for each file.
- Output: `{ results: [{ filename, fileId, content, distance, page }] }` sorted
  by distance and sliced to `limit`. Citations are exposed via `filename`,
  `fileId` and `page` in the result data; the chat-first action returns them
  under `data.results`.
- Env: `RAG_API_URL`, `RAG_OPENAI_BASEURL`, `RAG_OPENAI_API_KEY`,
  `RAG_USE_FULL_CONTEXT`, `EMBEDDINGS_PROVIDER`, `EMBEDDINGS_MODEL`.
  Knowledge-base semantic retrieval additionally uses `RAG_EMBEDDING_API_URL`,
  `RAG_EMBEDDING_API_KEY`, `RAG_EMBEDDING_MODEL`, `RAG_EMBEDDING_DIMENSION`
  (keyword fallback works without embeddings).
- Agent `file_search` tool is separately wired in `handleTools.js` via
  `createFileSearchTool`; chat-first `file_search_run` is the RAG query path above.

## C4 — MCP runtime (`mcp_actions`)

- `list_servers` / `list_tools`: `actionServices()` exposes getters that return
  `getMCPServersList` / `getMCPTools` from `~/server/controllers/mcp`. The
  chat-first action calls them through `callHttpHandler` with the request user,
  so results are scoped to the signed-in user's configs/permissions.
- `run_tool`: `runMcpTool` in `chatFirstTools.js` uses `createMCPPermissionContext`,
  `resolveAllMcpConfigs(userId, user)`, `getMCPServerTools` cache,
  `getUserMCPAuthMap` (when `customUserVars` are configured) and
  `createMCPTool` from `~/server/services/MCP`. It invokes the tool with
  `configurable: { user, user_id, userMCPAuthMap, requestBody }`.
  - Missing server: `NOT_FOUND` (`MCP server "..." is not configured.`).
  - Permission denied: `FORBIDDEN`.
  - Runtime/upstream error: `MCP_TOOL_ERROR`.
  - OAuth-required servers cannot complete an interactive OAuth flow from a
    slash command; the tool call fails with an MCP error and the user must
    connect/authorize the server in `/mcp` first.
- Prereqs: `mcpServers` in `baanzon.yaml` or user-managed DB servers via
  `/api/mcp/servers`; role permission `MCP_SERVERS` USE; OAuth tokens or
  `customUserVars` stored for the user.
- Live when at least one MCP server is configured and authorized; without
  configured servers `list_servers` returns an empty list and `run_tool` returns
  `NOT_FOUND`.

## C13 — Workflow MCP runtime

- `packages/api/src/workflows` supports workflow-defined tools of `type: 'mcp'`
  (`{ name, type: 'mcp', server, tool, args? }`) and `createLocalWorkflowExecutor`
  accepts an injected `mcpTool` handler seam.
- Wired: `api/server/services/Workflows/engine.js` builds the executor with
  `createWorkflowMcpToolHandler(createWorkflowMcpRuntime())`. The handler
  (`packages/api/src/workflows/mcpTool.ts`) resolves the run user, enforces
  `MCP_SERVERS` `USE`, resolves configured servers/aliases, and delegates to
  `createMCPTool` in `api/server/services/MCP.js` through
  `api/server/services/Workflows/mcpRuntime.js` (user auth map, cached tools,
  OAuth token provider, request-scoped connection cleanup). Failures carry
  `NOT_CONFIGURED` / `FORBIDDEN` / `MCP_ERROR` / `MCP_TOOL_ERROR` prefixes.
- Limitations: detached runs have no Express request/session; interactive OAuth
  must be completed in `/mcp` first, `{{BAANZON_BODY_*}}` placeholders and
  OpenID session-token refresh have no request context, tenant-scoped operator
  configs resolve without a request tenant. An optional per-step `approval`
  HITL gate is supported by the workflow engine and resolved through the run
  controller (`approve`/`reject`). See `docs/workflow-collab-readiness.md`.
- Retries: the workflow engine supports per-step or default retry policies with
  backoff (`packages/api/src/workflows/engine.ts`); steps without a retry policy
  run once and a failed step marks the run failed with the step error.
- Detached run controllers (`pause`/`resume`/`cancel`/`approve`) use the shared
  controller store (`packages/api/src/workflows/controllerStore.ts`): Redis
  pub/sub when `USE_REDIS` is enabled, in-memory fallback otherwise.

## C16 — Browser agent

- Route: `api/server/routes/browserAgent.js` mounts `/api/browser-agent` with JWT
  auth and `projectsLimiter`; handlers in `@librechat/api` gate on
  `resolveBrowserAgentSettings`.
- Settings (`config.browserAgent` in `baanzon.yaml`, then env):
  - `enabled` / `BROWSER_AGENT_ENABLED` (default `true`)
  - `allowedOrigins` / `BROWSER_AGENT_ALLOWED_ORIGINS` (comma-separated; **empty
    list denies every origin** — navigation is fail-closed until allowlisted)
  - `allowPrivateNetwork` / `BROWSER_AGENT_ALLOW_PRIVATE_NETWORK` (default `false`)
  - `maxSteps`, `stepTimeoutMs`, `runTimeoutMs`, `maxOutputChars`
  - `screenshotDir` / `BROWSER_AGENT_SCREENSHOT_DIR` (default `uploads/browser-agent`)
  - `headless` / `BROWSER_AGENT_HEADLESS` (default `true`)
- Runtime requirement: `playwright` package plus Chromium binary. If missing,
  the engine surfaces `Browser binary unavailable. Install Chromium on the server
with "npx playwright install chromium".` and handlers return HTTP 503
  `browser_unavailable`.
- Live only when Chromium is installed and the target origin is allowlisted;
  risky browser actions still require explicit approval in chat-first
  (`pendingApproval: true`).

## C17 — attachFile and `/schedule`

- `files_actions` `attach` returns `clientAction: { type: 'attachFile', fileId, filename }`
  with the full file record in `data.file`.
- `client/src/components/Chat/Input/ChatForm.tsx` now stages the file into the
  composer attachment map (`setFiles`) with `file_id`, `filename`, `filepath`,
  `type`, `size`, `progress: 1`, `attached: true` (mirroring edit-to-composer
  restoration), shows an "Attached <filename>" toast, and falls back to
  `GET /api/files` metadata lookup when `data.file.filepath` is absent. If
  metadata still cannot be resolved, it navigates to `/files` rather than
  staging an incomplete attachment.
- `/schedule`: `schedules_actions` `create` resolves `agentId` from input,
  `services.defaultAgentId`, or `services.resolveDefaultAgentId`
  (`CHAT_FIRST_DEFAULT_AGENT_ID` or the user's first agent). With no agent it
  returns `VALIDATION` with `agentId is required for scheduled chats.`
  Verified in `packages/api/src/chatFirst/actions/coreContent.ts`.

## C18 — Audit filters/export

- `GET /api/chat-first/audit` (JWT-authenticated, always scoped to the signed-in
  user) supports `toolId`, `ok=true|false`, `from`, `to`, `limit` (max 200) and
  `format=csv`.
- `toolId` and `ok` are passed as DB equality filters (`data.toolId`, `data.ok`);
  `from`/`to` accept ISO timestamps or `YYYY-MM-DD` (UTC day bounds) and are
  applied in memory after fetching up to the `listIndiaRecords` cap of 200
  records, then sliced to `limit`. For very large histories, date-range exports
  only see the latest 200 matching records.
- CSV: header row
  `id,createdAt,source,toolId,toolName,ok,code,status,durationMs,conversationId,role,promptPreview`,
  RFC 4180 escaping (quotes doubled, fields with comma/quote/newline quoted),
  CRLF line endings, `Content-Type: text/csv; charset=utf-8`,
  `Content-Disposition: attachment; filename="chat-first-audit-YYYY-MM-DD.csv"`.
  Default (no `format=csv`) remains JSON `{ entries }`.

## Reconciliation 2027-01-02

Verified in the working tree (branch `b1`, HEAD `27003addf`) during the 100% completion docs pass. C1-C4, C16-C18 remain as described; C13 workflow limitations were corrected inline (approval gate, retry/backoff, shared controller store). Still external: live Code API sandbox, live MCP OAuth/provider calls, Chromium/allowlist on pod for the browser agent, live search/crawl/LLM providers, and real Redis multi-replica operation.
