# Workflow MCP runtime & collaboration multi-replica readiness

Updated: 2026-12-26. Scope: C13 workflow MCP runtime seam, C15 collaboration
multi-replica SSE fan-out. No deploy/Runpod changes, no commit.

Status legend: **live** (wired, fails with a clear code when a dependency is
missing) / **NOT_CONFIGURED** (explicit setup required) / **gap** (runtime seam
missing).

## C13 — Workflow MCP runtime

### Wiring

- `packages/api/src/workflows/mcpTool.ts` — `createWorkflowMcpToolHandler(runtime)`
  builds the `mcpTool` seam consumed by `createLocalWorkflowExecutor`.
  Workflow tools of `type: 'mcp'` (`{ name, type: 'mcp', server, tool, args? }`)
  are validated by `parseWorkflowDefinition` and reach this handler from
  `createLocalWorkflowExecutor`.
- `api/server/services/Workflows/mcpRuntime.js` — `createWorkflowMcpRuntime()`
  adapts the deployment's existing MCP services to the seam. Services are
  required lazily so route loading and tests do not pull the MCP graph early.
- `api/server/services/Workflows/engine.js` — `buildEngine()` now constructs
  `createLocalWorkflowExecutor({ mcpTool: createWorkflowMcpToolHandler(createWorkflowMcpRuntime()) })`
  instead of an executor with no `mcpTool`.

### Execution path

1. The workflow executor calls `mcpTool({ server, tool, args }, context)` with
   merged tool-default + step args and the run `context.userId` / `signal`.
2. The handler resolves the run user from the database (`getUserById` +
   `createSafeUser`), then checks `MCP_SERVERS` `USE` through
   `createMCPPermissionContext().canUseServers(user)`.
3. `resolveAllMcpConfigs(user.id, user)` lists the servers visible to that user;
   the requested server is matched exactly or through `normalizeServerName`
   aliases, and name-collision shadowing is rejected via
   `findShadowedServerNames`.
4. `runtime.execute` loads `getUserMCPAuthMap` when the server declares
   `customUserVars`, loads cached tools via `getMCPServerTools`, creates a
   detached `createMCPRequestContext()`, builds the OpenID session token provider
   closure, and invokes `createMCPTool({ provider: 'agents', serverName,
toolKey: `${tool}_mcp_${normalizedName}`, signal, ... })` from
   `api/server/services/MCP.js`.
5. The tool is invoked with `configurable: { user, user_id, userMCPAuthMap,
requestBody: {} }`; request-scoped MCP connections are cleaned up in a
   `finally` block.

### Error codes

Step errors are prefixed with a stable code so workflow run records and logs
are actionable:

| Code                                                                         | When                                                                                    |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `NOT_CONFIGURED: Workflow MCP runtime is not configured on this deployment.` | Executor has no/incomplete `mcpTool` runtime (e.g. unit-level executor without wiring). |
| `NOT_CONFIGURED: Workflow MCP runtime could not resolve user "<id>".`        | Run user no longer exists / cannot be loaded.                                           |
| `NOT_CONFIGURED: MCP server "<name>" is not configured.`                     | No MCP server with that name is visible to the user.                                    |
| `FORBIDDEN: You do not have permission to use MCP servers.`                  | User role lacks `MCP_SERVERS` `USE`.                                                    |
| `MCP_ERROR: MCP server "<name>" is shadowed by a name collision.`            | Server name is shadowed by a duplicate normalized name.                                 |
| `MCP_TOOL_ERROR: <message>`                                                  | MCP runtime/tool invocation failure (OAuth required, upstream error, missing tool).     |

Existing MCP runtime errors that already carry one of these codes are preserved.

### Auth / approval behavior and limitations

- Auth uses the existing MCP runtime: user OAuth tokens and `customUserVars`
  stored for the user are honored; OAuth-required servers cannot start an
  interactive OAuth flow from a detached workflow run. The user must connect the
  server in `/mcp` first (same constraint as chat-first `run_tool`).
- Detached runs have no Express `req`/`res`/session. The OpenID session token
  provider therefore has no `req.session.openidTokens` and returns `null`;
  stored federated tokens/static headers still resolve. Runtime placeholders
  that need a chat turn body (`{{BAANZON_BODY_*}}`) are not available
  (`requestBody: {}`), so servers requiring them fail/defer as they would
  outside a chat turn.
- Multi-tenant note: `resolveUser` loads the user by `userId` without a request
  tenant context; tenant-scoped operator MCP configs are resolved with the
  default/absent tenant context. User-scoped DB servers are unaffected.
- Approval: the workflow engine now supports an optional `approval` HITL gate
  step resolved through the run controller (`approve`/`reject` routes). Starting
  a workflow run is still gated by JWT auth + `workflowExecutions` entitlement;
  MCP tool execution adds the `MCP_SERVERS` permission and stored-auth checks.
- Detached run pause/resume/cancel/approve control now goes through the shared
  controller store (`packages/api/src/workflows/controllerStore.ts`): Redis
  pub/sub when `USE_REDIS` is enabled, in-memory fallback otherwise. See
  `docs/wave5-workflow-collab-agent.md`.

### Tests

- `packages/api/src/workflows/mcpTool.spec.ts` — NOT_CONFIGURED without runtime,
  user/permission/server resolution, alias matching, shadowing, coded error
  wrapping, executor integration.
- `packages/api/src/workflows/localExecutor.spec.ts` — existing `mcpTool` seam
  behavior.
- `api/server/services/Workflows/mcpRuntime.spec.js` — user resolution,
  permission check, server config resolution, `createMCPTool` invocation with
  auth map/tool key/signal, cleanup on success and failure.
- `api/server/services/Workflows/engine.mcp.spec.js` — `engine.js` wires the
  MCP runtime into the local executor.

## C15 — Collaboration multi-replica SSE fan-out

### Wiring

- `packages/api/src/collab/events.ts` — `createCollabStreamHub(options?)` accepts
  an optional `bridge: CollabStreamBridge`. Local publishes are delivered to
  in-process connections first, then forwarded to `bridge.publish`. Remote
  events arrive through `bridge.subscribe(listener)` and are delivered locally
  without re-publishing. `hub.close()` also closes the bridge. Without a bridge
  the hub keeps the existing in-process single-replica behavior.
- `packages/api/src/collab/redisBridge.ts` — `createCollabRedisBridge({ publisher,
subscriber, channel?, instanceId?, disconnectOnClose? })` implements the
  bridge over Redis pub/sub (ioredis-compatible clients). Messages are JSON
  envelopes `{ origin, roomId, event }`; each replica ignores its own `origin`
  so ephemeral seq-less presence events are not duplicated. Malformed envelopes,
  foreign channels and invalid events are ignored. Default channel is
  `collab:stream`.
- `api/server/routes/collab.js` — when `cacheConfig.USE_REDIS` is true and
  `ioredisClient.duplicate` exists, the route creates a dedicated publisher
  (`duplicateIoRedisClient(ioredisClient, { enableOfflineQueue: false })`) and a
  dedicated subscriber (`createIoRedisSubscriber(ioredisClient,
'[CollabStream] subscriber')`, with error logging + heartbeat), passes them
  to `createCollabRedisBridge` with channel
  `${REDIS_KEY_PREFIX ? REDIS_KEY_PREFIX + ':' : ''}collab:stream` and
  `disconnectOnClose: true`, and builds the hub with that bridge. A shutdown task
  (`collab stream hub`, priority 80) closes the hub and bridge. When Redis is not
  enabled (or no ioredis client exists), the route falls back to the in-process
  hub.

### Configuration / operations

- Multi-replica fan-out requires `USE_REDIS=true` + `REDIS_URI` (optionally
  `REDIS_KEY_PREFIX` to isolate deployments sharing one Redis). No new config
  field is required; behavior reproduces the existing single-replica path when
  Redis is absent.
- Cross-replica correctness relies on durable activity rows for replay:
  `streamEvents` loads missed activity via `listCollabActivity` on subscribe, and
  every sequenced event carries a DB `seq` that the hub dedupes per connection.
  Presence events are ephemeral (`seq: null`) and are not replayed after a
  disconnect or a Redis outage.
- The Redis bridge is best-effort pub/sub: a publish failure is logged and does
  not fail the HTTP request that recorded the activity; clients recover the
  sequenced event through replay on reconnect/refresh. A replica that starts
  while Redis is unavailable keeps serving local SSE connections and logs the
  bridge subscribe failure.
- Without Redis, the hub is in-process only: SSE clients connected to replica A
  will not receive live events published on replica B. Use a single replica,
  sticky routing, or enable Redis for multi-replica deployments.

### Tests

- `packages/api/src/collab/events.spec.ts` — existing replay/heartbeat/close
  behavior plus bridge forwarding, remote delivery and duplicate suppression,
  and bridge close.
- `packages/api/src/collab/redisBridge.spec.ts` — cross-replica broadcast,
  own-origin echo suppression (sequenced + ephemeral events), malformed envelope
  and foreign-channel filtering, close/unsubscribe/disconnect behavior.
- `api/server/routes/__tests__/collab.redis.spec.js` — route falls back to the
  in-process hub without Redis; wires prefixed Redis bridge with dedicated
  publisher/subscriber when Redis is enabled.
- `packages/api/src/collab/handlers.spec.ts` — existing collab handler suite.

## Verification run

- `packages/api`: `npx jest --runTestsByPath src/workflows/mcpTool.spec.ts
src/workflows/localExecutor.spec.ts src/workflows/engine.spec.ts
src/collab/events.spec.ts src/collab/redisBridge.spec.ts
src/collab/handlers.spec.ts --coverage=false --runInBand` — 6 suites, 61 tests
  passed.
- `api`: `npx jest server/services/Workflows server/routes/__tests__/collab.redis.spec.js
--coverage=false --runInBand --no-cache` — 4 suites, 14 tests passed.
- `packages/api` build: `npm run build:api` passed.
- Typecheck: `npx tsc --noEmit` in `packages/api` reports no errors in touched
  files; unrelated in-progress files from another agent (`src/admin/usage.ts`,
  `src/admin/usage.spec.ts`) currently fail on missing `@librechat/data-schemas`
  exports (`UsageRecordSummary`, `SummarizeUsageRecordsOptions`).
- Formatting: `npx prettier --write` and `node scripts/sort-imports.mts` on
  touched files.

## Reconciliation 2027-01-02

Verified in the working tree (branch `b1`, HEAD `27003addf`) during the 100% completion docs pass.

- **Shipped:** workflow MCP runtime wiring (unchanged from above); workflow engine now supports optional `approval` HITL gate steps resolved through the run controller, per-step/default retry with backoff (`packages/api/src/workflows/engine.ts`), and detached-run pause/resume/cancel/approve state in the shared controller store (`controllerStore.ts`: Redis pub/sub when `USE_REDIS`, in-memory fallback); collab SSE fan-out Redis bridge as described above.
- **Still external / not exercised:** real Redis/multi-replica soak, interactive OAuth from detached runs (complete in `/mcp` first), live MCP provider calls, and tenant-scoped operator MCP configs without request context.
