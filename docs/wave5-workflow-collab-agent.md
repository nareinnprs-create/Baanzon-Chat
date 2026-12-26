# Wave 5 depth: workflows, collaboration, subagent handoff (C13/C14/C15)

Updated: 2026-12-26. Scope: code-side C13/C14/C15 depth only; no deploy/Runpod
changes and no commit.

## C13 — Workflow shared run control and approval gate

### Shared controller store

`api/server/services/Workflows/engine.js` previously kept pause/resume/cancel
controllers in a process-local `Map`, so a control request routed to a replica
that did not own the run returned 404. That map is replaced by
`createWorkflowControllerStore` from
`packages/api/src/workflows/controllerStore.ts`.

- **In-memory store** (`createInMemoryWorkflowControllerStore`) — same behavior
  as the old Map; used when Redis is not configured.
- **Redis store** (`createRedisWorkflowControllerStore`) — each replica keeps
  its live controllers locally, writes a registration key
  `<prefix>workflow:control:run:<userId>:<runId>` (default TTL 24h), and
  subscribes to `<prefix>workflow:control`. `pause`, `resume`, `cancel`,
  `approve`, and `reject` first act on a local controller; for a run owned by
  another replica they verify the registration key exists and publish a JSON
  control command. The owning replica applies the command to its local
  controller. Commands are origin-tagged so a replica ignores its own echo.
- **Wiring** — `engine.js` builds the Redis store when `cacheConfig.USE_REDIS`
  is true and `ioredisClient.duplicate` exists, using
  `duplicateIoRedisClient(ioredisClient, { enableOfflineQueue: false })` and
  `createIoRedisSubscriber(ioredisClient, '[WorkflowControl] subscriber')`, the
  same pattern as the collab stream hub. Otherwise it uses the in-memory store.
- **Fail-soft** — Redis registration/publish/subscribe errors are logged and do
  not fail the HTTP request or strand a locally running controller. A failed
  publish is retried once (default 100ms delay) before returning false.
- **Handlers/routes** — `pauseRun`, `resumeRun`, `cancelRun`, and new
  `approveRun`/`rejectRun` handlers await the store. New routes:
  `POST /api/workflows/runs/:runId/approve` and
  `POST /api/workflows/runs/:runId/reject` (body `{ reason? }`).

Known limit: the registration key is a liveness hint, not a durable run
checkpoint. If Redis is unavailable, cross-replica control returns false and
the run continues on its owning replica; single-replica control still works.

### HITL approval gate step

The workflow engine now accepts a step type `approval`
(`packages/api/src/workflows/types.ts`, `engine.ts`). It requires no separate
approval DB model: it parks the run in the existing persisted `paused` state at
the step boundary and waits on the run controller.

- `WorkflowStep` of type `approval` supports `input.prompt` (optional message
  carried on the `run.approval_requested` event) and the existing `timeoutMs`
  (approval timeout).
- Events added: `run.approval_requested` and `run.approval_resolved`.
- `WorkflowRunController` adds optional `requestApproval`, `approve`, and
  `reject` methods; the built-in controller implements them. Cancellation
  settles a pending approval as rejected/cancelled.
- Approving records a succeeded step with output `{ approved: true, stepId }`
  and continues; rejecting fails the run with
  `approval_rejected: <reason>`; timeout fails with a timed-out reason.
- Because approval decisions go through the controller store, `approve`/
  `reject` work across replicas via Redis when enabled.

### Detached OAuth limitation (unchanged)

Detached workflow runs have no Express request/session. MCP auth still uses
stored user OAuth tokens and `customUserVars`, but an OAuth-required server
cannot start an interactive OAuth flow from a workflow run; the user must
connect it in `/mcp` first. The OpenID session token provider has no
`req.session.openidTokens` and returns `null`; request-body placeholders such
as `{{BAANZON_BODY_*}}` are unavailable (`requestBody: {}`). Tenant-scoped
operator MCP configs resolve with the default/absent request tenant context;
user-scoped DB servers are unaffected.

### Tests

- `packages/api/src/workflows/controllerStore.spec.ts` — in-memory control,
  Redis cross-replica pause/resume/approve/reject/cancel, origin echo
  suppression, unknown run 404 behavior, reconnect re-subscribe, fail-soft
  subscribe/publish with retry, close/disconnect.
- `packages/api/src/workflows/approval.spec.ts` — definition parsing, approve
  then continue, reject failure, cancel while waiting, timeout.
- `api/server/services/Workflows/handlers.spec.js` — pause/resume/approve/
  reject handler wiring.
- `api/server/services/Workflows/engine.mcp.spec.js` — controller store wiring
  alongside the existing MCP runtime test.

## C14 — Subagent handoff wired into the run runtime

`buildSubagentHandoff` was previously exported but unused. It is now consumed
by the real subagent runtime through a `PreToolUse` hook:

- `packages/api/src/agents/subagentHandoff.ts` adds
  `collectSubagentHandoffTargets` (flattens a run's subagent catalog into
  descriptors keyed by subagent type) and `createSubagentHandoffHook`.
- `packages/api/src/agents/run.ts` collects the resolved subagent descriptors
  from each agent's `subagentConfigs`, builds source descriptors from the run's
  agents/catalog, and registers the hook on the `subagent` tool
  (`PreToolUse`, pattern `Constants.SUBAGENT`).
- On a `subagent` tool call with a known target type and non-empty
  `description`, the hook replaces `toolInput.description` with the bounded,
  structured handoff prompt from `buildSubagentHandoff` (carrying source/target
  names, task, conversation/thread id and tool-use id). Unknown targets, empty
  descriptions, non-subagent tools, and already-wrapped prompts are left
  untouched so SDK validation/defaults still apply. Validation errors fail open
  to the original input rather than breaking delegation.

Known limits: the hook covers the top-level run's subagent catalog collected
in `run.ts`; a nested child graph spawned by the SDK does not go through
`createRun` again, so nested grandchildren are not rewritten by this hook (the
handoff helper itself remains reusable there). The hook rewrites the child's
initial task prompt only; it does not alter tool arguments inside the child.

### Tests

- `packages/api/src/agents/subagentHandoff.spec.ts` — existing handoff builder
  tests plus target catalog flattening, prompt rewrite with source/thread/tool
  ids, ignore rules (other tool, unknown target, empty task, already wrapped),
  record catalog and source resolver.

## C15 — Collaboration bridge reconnect/replay/soak

`packages/api/src/collab/redisBridge.ts` now handles Redis lifecycle events:

- Attaches `message`, `ready`, `reconnect`, `close`, `end`, and `error`
  listeners to the subscriber. On reconnect the bridge re-subscribes to the
  channel (idempotent when ioredis also auto-resubscribes). Subscriber errors
  are logged instead of bubbling as unhandled events.
- Subscribe failures are logged and do not reject; a later `ready` retries.
  Publish failures are retried once (default 100ms) then logged; the bridge
  never rejects a publish into the hub.
- `resubscribeOnReconnect` (default true) and `publishRetryDelayMs` are optional
  bridge options.

Replay and recovery semantics:

- **Sequenced activity** (comments, draft updates, activity, etc.) is durable
  in the collab DB with a per-room `seq`. The SSE hub loads missed activity
  through `loadMissed` (`listCollabActivity`) on subscribe and dedupes by
  `lastSeq`; Redis pub/sub is best-effort fan-out. A subscriber that was
  disconnected during a Redis outage or replica restart recovers missed
  sequenced events from the database on reconnect/refresh.
- **Presence** events are ephemeral (`seq: null`). They are fanned out live
  over Redis but are never replayed from the DB after a disconnect, Redis
  outage, or page reload; clients show presence from the presence table/API
  and live updates. Presence rows themselves are durable in the DB via
  `upsertCollabPresence`/`listCollabPresence`, but the transient event stream is
  not replayed.
- The bridge is not an exactly-once transport; hub sequence dedupe plus DB
  replay gives at-least-once recovery for sequenced events and at-most-once
  live delivery for presence.

### Tests

- `packages/api/src/collab/redisBridge.spec.ts` — existing broadcast/filter/
  close tests plus reconnect re-subscribe and delivery, subscribe/publish
  failure recovery, hub replay after reconnect (sequenced DB replay, no
  ephemeral presence replay, no duplicate live seq), and a 3-replica 120-event
  soak with a mid-stream disconnect/reconnect verifying no duplicates and
  correct per-replica own-echo suppression.
- Existing `packages/api/src/collab/events.spec.ts`,
  `handlers.spec.ts`, and `api/server/routes/__tests__/collab.redis.spec.js`
  continue to cover hub replay/heartbeat and route wiring.

## Verification run

- `packages/api`: focused jest for workflows (`controllerStore`, `approval`,
  `engine`, `mcpTool`, `localExecutor`), collab (`redisBridge`, `events`,
  `handlers`), agents (`subagentHandoff`, `subagentDelivery`, `lazySubagents`,
  `runtime`) — passed.
- `api`: `npx jest server/services/Workflows
server/routes/__tests__/collab.redis.spec.js --coverage=false --runInBand
--no-cache` — 4 suites, 15 tests passed.
- `packages/api` build: `npm run build` passed (rebuilds `dist` consumed by the
  `api` workspace junction).
- Typecheck: `npx tsc --noEmit` in `packages/api` — see final report for any
  pre-existing unrelated errors.
- Formatting: prettier and `node scripts/sort-imports.mts` on touched files.

## Honest gaps

- No live Redis server was exercised; reconnect/replay/soak tests use an
  in-memory fake bus matching the ioredis pub/sub surface.
- Workflow run registration keys are TTL hints, not durable control records; a
  replica crash leaves the run row in `running`/`paused` with no live
  controller until resumed/expired.
- Approval gate uses the existing `paused` run status and controller methods;
  there is no separate approval audit collection or UI for workflow approval
  steps yet (API routes only).
- Nested (grandchild) subagent handoffs and handoff prompt rewriting inside the
  SDK's child graph are not separately wired; only the top-level run's
  `PreToolUse` hook is registered.
