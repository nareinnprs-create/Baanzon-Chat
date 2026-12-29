# MCP remote trust policy and token handling review (S-27)

Status date: 2026-12-29.

## Remote catalog trust policy

The built-in MCP catalog (`api/server/routes/mcp.js`) can install remote
`streamable-http` servers and accepts per-install `config` overrides. Two env
levers control remote installs; both are read at request time:

| Env                                | Values                                                                  | Default                                                                                                      | Behaviour                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `MCP_CATALOG_REMOTE_TRUST_POLICY`  | `enforce`, `strict`, `true`, `1`, `on`                                  | off                                                                                                          | Enables the remote trust policy. Off preserves existing installs.                                            |
| `MCP_CATALOG_ALLOWED_REMOTE_HOSTS` | comma-separated hostnames, `*.example.com` wildcard for subdomains only | built-in catalog remote hosts (`api.githubcopilot.com`, `mcp.notion.com`, `mcp.linear.app`, `mcp.slack.com`) | Allowlist used when the policy is enforced. Explicit empty string denies every remote install (fail closed). |

When enforced, every catalog install validates the **merged** config (defaults

- overrides):

* remote configs are detected by a non-empty `url` or a remote transport type
  (`streamable-http`, `sse`, `websocket`, `http`, `https`), so a stdio catalog
  entry cannot be overridden into a remote URL;
* the URL must be `https:`, must not contain credentials, and its hostname
  must match the allowlist (exact or wildcard subdomain);
* failures return `403 { code: "MCP_REMOTE_NOT_TRUSTED", reason }` with
  `reason` in `missing_url | invalid_url | insecure_url | credentials_in_url | host_not_allowed`;
* `GET /api/mcp/catalog` adds `trusted` (and `trustReason` when false) per
  entry so the UI can disable untrusted installs.

Implementation: `packages/api/src/mcp/catalog/trust.ts` (unit tests in
`trust.spec.ts`; route tests in `api/server/routes/__tests__/mcp.spec.js`).

Operator recommendation: set
`MCP_CATALOG_REMOTE_TRUST_POLICY=enforce` in production and extend
`MCP_CATALOG_ALLOWED_REMOTE_HOSTS` only for reviewed hosts. This policy covers
the built-in catalog install route; user-created DB MCP servers still rely on
the MCP registry's domain/address allowlist and SSRF protection.

## OAuth handoff preservation

Chat-first MCP tool OAuth handoffs carry structured fields:
`code: "OAUTH_REQUIRED"`, `oauth_url`, `oauthUrl`, `action: "open_mcp"`,
`serverName`, `toolName`, `url`, `data` and `clientAction: { type: "open_mcp", url }`.

- `api/server/services/Tools/chatFirstTools.js` emits these from
  `runMcpToolService` / `mcpOAuthHandoff`; the action tool wrapper copies
  `clientAction` onto the failure JSON.
- `packages/api/src/chatFirst/actions/corePlatform.ts` (`mcp_actions` ->
  `run_tool`) now preserves `oauth_url`/`oauthUrl`/`clientAction`/`action`/
  `serverName`/`toolName`/`url`/`data` on failure instead of collapsing to
  `{ ok, code, summary, error }`; it derives
  `clientAction: { type: "open_mcp", url }` if only `oauth_url` is present.
- `packages/api/src/chatFirst/safety.ts` (`capToolResult`) keeps
  `oauth_url`/`oauthUrl`/`action` when truncating large results.
- `api/server/routes/chatFirst.js` (`normalizeResult`) already preserves
  `raw.clientAction` and `oauth_url`; the `/api/chat-first/execute` response
  therefore reaches the client with both fields.

## Token handling review (findings)

- OAuth flow ids are bound to `userId:serverName` (plus tenant), callbacks
  require CSRF cookie or same-user session or a fresh PENDING flow, and the
  stored per-attempt `state` must match; completed/failed/stale flows refuse
  token exchange. Tokens are stored before flow completion and rolled back
  (revoke + delete) if the server was deleted mid-flow.
- Callback/initiate logs log only `code: present/missing`, flow ids and
  booleans (`hasClientInfo`, `hasCodeVerifier`) - no access/refresh tokens,
  client secrets or authorization codes.
- `GET /api/mcp/oauth/tokens/:flowId` returns `flowState.result` only to an
  authenticated owner/system flow (`canAccessOAuthFlow`) and only after
  `COMPLETED`; it is the only endpoint that returns tokens. Tokens are stored
  in the encrypted token collection via `MCPTokenStorage.storeTokens`
  (`createToken`/`updateToken`); ensure `CREDS_KEY`/`CREDS_IV` rotation is
  handled per `docs/ROTATION.md`.
- `GET /api/mcp/catalog` returns only entry metadata and tool counts; it never
  returns `headers`, `oauth_headers`, `customUserVars` or tokens (tested in
  `corePlatform.spec.ts` for `list_servers`).
- Residual operator action: keep `MCP_OAUTH_FLOW_TTL`/`MCP_OAUTH_HANDLING_TIMEOUT`
  at defaults or shorter, keep `JWT_SECRET`/`CREDS_KEY` out of logs, and audit
  OAuth client registrations stored in `mcp_oauth_client` if a shared database
  is used.
