const { Router } = require('express');
const { logger, getTenantId, tenantStorage } = require('@librechat/data-schemas');
const {
  CacheKeys,
  Constants,
  Permissions,
  PermissionBits,
  PermissionTypes,
} = require('librechat-data-provider');
const {
  getBasePath,
  createSafeUser,
  createAuthIdentityContext,
  MCPOAuthHandler,
  MCPTokenStorage,
  getMCPServerGeneration,
  setOAuthSession,
  PENDING_STALE_MS,
  getUserMCPAuthMap,
  validateOAuthCsrf,
  OAUTH_CSRF_COOKIE,
  setOAuthCsrfCookie,
  generateCheckAccess,
  validateOAuthSession,
  OAUTH_SESSION_COOKIE,
  mcpConfig: mcpSettings,
  getServerCustomUserVars,
  hasCustomUserVars,
  requiresEphemeralUserConnection,
  MCPAuthenticationRejectedError,
  MCPAuthenticationRefreshError,
  OpenIDReauthRequiredError,
  resolveMcpCatalogTrustPolicy,
  evaluateRemoteMcpConfig,
} = require('@librechat/api');
const {
  createMCPServerController,
  updateMCPServerController,
  deleteMCPServerController,
  getMCPServersList,
  getMCPServerById,
  getMCPTools,
} = require('~/server/controllers/mcp');
const {
  getOAuthReconnectionManager,
  getMCPServersRegistry,
  getFlowStateManager,
  getMCPManager,
} = require('~/config');
const {
  getServerConnectionStatus,
  resolveAllMcpConfigs,
  resolveConfigServers,
  getMCPSetupData,
} = require('~/server/services/MCP');
const { requireJwtAuth, canAccessMCPServerResource } = require('~/server/middleware');
const { getUserPluginAuthValue } = require('~/server/services/PluginService');
const { maybeUninstallOAuthMCP } = require('~/server/services/MCP/oauthCleanup');
const { invalidateCachedTools, getAppConfig } = require('~/server/services/Config');
const { updateMCPServerTools } = require('~/server/services/Config/mcp');
const { reinitMCPServer, loadMCPServerCatalogs } = require('~/server/services/Tools/mcp');
const { createOpenIDSessionTokenProvider } = require('~/server/services/OpenIDSessionRefresh');
const { getLogStores } = require('~/cache');
const db = require('~/models');

const router = Router();

const OAUTH_CSRF_COOKIE_PATH = '/api/mcp';

const getOAuthFlowId = (userId, serverName) =>
  MCPOAuthHandler.generateFlowId(userId, serverName, getTenantId());

const canAccessOAuthFlow = (flowId, userId) => {
  const parsed = MCPOAuthHandler.parseFlowId(flowId);
  if (!parsed) {
    return false;
  }
  if (parsed.tenantId && parsed.tenantId !== getTenantId()) {
    return false;
  }
  return parsed.userId === userId || parsed.userId === 'system';
};

const clearGetTokensFlow = async ({ flowManager, flowId, tokens }) => {
  const state = await flowManager.getFlowState(flowId, 'mcp_get_tokens');
  if (state?.type === 'mcp_get_tokens' && state.status === 'PENDING') {
    await flowManager.completeFlow(flowId, 'mcp_get_tokens', tokens);
    return;
  }
  await flowManager.deleteFlow(flowId, 'mcp_get_tokens');
};

const checkMCPUsePermissions = generateCheckAccess({
  permissionType: PermissionTypes.MCP_SERVERS,
  permissions: [Permissions.USE],
  getRoleByName: db.getRoleByName,
});

const checkMCPCreate = generateCheckAccess({
  permissionType: PermissionTypes.MCP_SERVERS,
  permissions: [Permissions.USE, Permissions.CREATE],
  getRoleByName: db.getRoleByName,
});

/**
 * Get all MCP tools available to the user
 * Returns only MCP tools, completely decoupled from regular LibreChat tools
 */
/**
 * Built-in MCP catalog. Each entry carries a schema-valid default config that
 * can be installed into the user's DB-backed servers with optional overrides
 * (e.g. filesystem roots, custom URL). Remote entries rely on OAuth/custom
 * auth after install; stdio entries run locally.
 */
const MCP_CATALOG = [
  {
    id: 'filesystem',
    name: 'Filesystem',
    description: 'Read, write and search files inside directories you allow.',
    category: 'developer',
    transport: 'stdio',
    docsUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem',
    config: {
      type: 'stdio',
      title: 'Filesystem',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
    },
  },
  {
    id: 'memory',
    name: 'Memory',
    description: 'Persistent knowledge-graph memory across conversations.',
    category: 'productivity',
    transport: 'stdio',
    docsUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory',
    config: {
      type: 'stdio',
      title: 'Memory',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-memory'],
    },
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential Thinking',
    description: 'Structured step-by-step reasoning helper.',
    category: 'productivity',
    transport: 'stdio',
    docsUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking',
    config: {
      type: 'stdio',
      title: 'Sequential Thinking',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
    },
  },
  {
    id: 'fetch',
    name: 'Fetch',
    description: 'Fetch and convert web pages to markdown for the model.',
    category: 'web',
    transport: 'stdio',
    docsUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/fetch',
    config: {
      type: 'stdio',
      title: 'Fetch',
      command: 'uvx',
      args: ['mcp-server-fetch'],
    },
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Repositories, issues, pull requests and code search via GitHub MCP.',
    category: 'developer',
    transport: 'streamable-http',
    docsUrl: 'https://github.com/github/github-mcp-server',
    config: {
      type: 'streamable-http',
      title: 'GitHub',
      url: 'https://api.githubcopilot.com/mcp/',
    },
  },
  {
    id: 'notion',
    name: 'Notion',
    description: 'Search and read Notion pages and databases.',
    category: 'docs',
    transport: 'streamable-http',
    docsUrl: 'https://developers.notion.com/docs/mcp',
    config: {
      type: 'streamable-http',
      title: 'Notion',
      url: 'https://mcp.notion.com/mcp',
    },
  },
  {
    id: 'linear',
    name: 'Linear',
    description: 'Issues, projects and cycles from Linear.',
    category: 'productivity',
    transport: 'streamable-http',
    docsUrl: 'https://linear.app/docs/mcp',
    config: {
      type: 'streamable-http',
      title: 'Linear',
      url: 'https://mcp.linear.app/mcp',
    },
  },
  {
    id: 'slack',
    name: 'Slack',
    description: 'Search channels, read messages and post updates in Slack.',
    category: 'messaging',
    transport: 'streamable-http',
    docsUrl: 'https://api.slack.com/docs/mcp',
    config: {
      type: 'streamable-http',
      title: 'Slack',
      url: 'https://mcp.slack.com/mcp',
    },
  },
];

function normalizeCatalogName(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function findCatalogEntry(catalogId) {
  return MCP_CATALOG.find(
    (entry) =>
      entry.id ===
      String(catalogId ?? '')
        .trim()
        .toLowerCase(),
  );
}

const DEFAULT_REMOTE_CATALOG_HOSTS = MCP_CATALOG.filter(
  (entry) => entry.transport !== 'stdio' && typeof entry.config?.url === 'string',
).map((entry) => {
  try {
    return new URL(entry.config.url).hostname;
  } catch {
    return '';
  }
});

function currentCatalogTrustPolicy() {
  return resolveMcpCatalogTrustPolicy(process.env, DEFAULT_REMOTE_CATALOG_HOSTS);
}

function catalogEntryMatchesServer(entry, serverName, serverConfig) {
  const normalizedServer = normalizeCatalogName(serverName);
  const normalizedTitle = normalizeCatalogName(serverConfig?.title);
  return (
    normalizedServer === entry.id ||
    normalizedTitle === normalizeCatalogName(entry.name) ||
    normalizedServer === normalizeCatalogName(entry.name)
  );
}

/**
 * GET /api/mcp/catalog
 * Lists the built-in MCP catalog merged with the caller's installed servers
 * and their recovered tool counts (reuses the bounded catalog recovery).
 */
router.get('/catalog', requireJwtAuth, checkMCPUsePermissions, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'User not authenticated' });
    }
    let configs = {};
    try {
      configs = (await resolveAllMcpConfigs(userId, req.user)) ?? {};
    } catch (error) {
      logger.warn('[MCP Catalog] Could not resolve installed servers:', error?.message);
    }
    const installedEntries = Object.entries(configs);
    const toolCounts = {};
    if (installedEntries.length > 0 && typeof loadMCPServerCatalogs === 'function') {
      try {
        const user = createSafeUser(req.user) ?? req.user;
        const result = await loadMCPServerCatalogs({
          user,
          servers: installedEntries.map(([serverName, serverConfig]) => ({
            serverName,
            serverConfig,
          })),
        });
        const serverTools = result?.serverTools;
        if (serverTools && typeof serverTools.forEach === 'function') {
          serverTools.forEach((tools, serverName) => {
            toolCounts[serverName] = Object.keys(tools ?? {}).length;
          });
        }
      } catch (error) {
        logger.warn('[MCP Catalog] Tool recovery unavailable:', error?.message);
      }
    }

    const trustPolicy = currentCatalogTrustPolicy();
    const catalog = MCP_CATALOG.map((entry) => {
      const installed = installedEntries
        .filter(([serverName, serverConfig]) =>
          catalogEntryMatchesServer(entry, serverName, serverConfig),
        )
        .map(([serverName, serverConfig]) => ({
          serverName,
          title: serverConfig?.title ?? entry.name,
          toolCount: toolCounts[serverName] ?? null,
        }));
      const trust = evaluateRemoteMcpConfig(entry.config, trustPolicy);
      return {
        id: entry.id,
        name: entry.name,
        description: entry.description,
        category: entry.category,
        transport: entry.transport,
        docsUrl: entry.docsUrl,
        defaultConfig: entry.config,
        trusted: trust.allowed,
        ...(trust.allowed ? {} : { trustReason: trust.reason }),
        installed: installed.length > 0,
        installedServers: installed,
      };
    });

    const installedServers = installedEntries.map(([serverName, serverConfig]) => ({
      serverName,
      title: serverConfig?.title ?? serverName,
      description: serverConfig?.description ?? '',
      toolCount: toolCounts[serverName] ?? null,
    }));

    return res.json({ catalog, installedServers });
  } catch (error) {
    logger.error('[MCP Catalog] Failed to list catalog', error);
    return res.status(500).json({ error: 'Failed to load MCP catalog' });
  }
});

/**
 * POST /api/mcp/catalog/:catalogId/install
 * Installs a catalog entry as a user-managed MCP server, delegating to the
 * existing create controller (schema validation, inspection, OBO gate).
 */
router.post('/catalog/:catalogId/install', requireJwtAuth, checkMCPCreate, async (req, res) => {
  try {
    const entry = findCatalogEntry(req.params.catalogId);
    if (!entry) {
      return res.status(404).json({ error: 'Catalog entry not found' });
    }
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'User not authenticated' });
    }
    let configs = {};
    try {
      configs = (await resolveAllMcpConfigs(userId, req.user)) ?? {};
    } catch (_error) {
      configs = {};
    }
    const existing = Object.entries(configs).find(([serverName, serverConfig]) =>
      catalogEntryMatchesServer(entry, serverName, serverConfig),
    );
    if (existing) {
      return res.status(409).json({
        error: `${entry.name} is already installed`,
        serverName: existing[0],
      });
    }
    const overrides = req.body?.config;
    if (
      overrides !== undefined &&
      (overrides == null || typeof overrides !== 'object' || Array.isArray(overrides))
    ) {
      return res.status(400).json({ error: 'config must be an object' });
    }
    const mergedConfig = { ...entry.config, ...(overrides ?? {}) };
    const trustPolicy = currentCatalogTrustPolicy();
    const trust = evaluateRemoteMcpConfig(mergedConfig, trustPolicy);
    if (!trust.allowed) {
      logger.warn('[MCP Catalog] Rejected untrusted remote MCP install', {
        catalogId: entry.id,
        reason: trust.reason,
      });
      return res.status(403).json({
        error: 'Remote MCP server is not allowed by the catalog trust policy',
        code: 'MCP_REMOTE_NOT_TRUSTED',
        reason: trust.reason,
      });
    }
    const originalBody = req.body;
    req.body = { ...(originalBody ?? {}), config: mergedConfig };
    try {
      return await createMCPServerController(req, res);
    } finally {
      req.body = originalBody;
    }
  } catch (error) {
    logger.error('[MCP Catalog] Failed to install catalog entry', error);
    return res.status(500).json({ error: 'Failed to install MCP server' });
  }
});

router.get('/tools', requireJwtAuth, checkMCPUsePermissions, async (req, res) => {
  return getMCPTools(req, res);
});

/**
 * Initiate OAuth flow
 * This endpoint is called when the user clicks the auth link in the UI
 */
router.get('/:serverName/oauth/initiate', requireJwtAuth, setOAuthSession, async (req, res) => {
  try {
    const { serverName } = req.params;
    const { userId, flowId } = req.query;
    const user = req.user;

    // Verify the userId matches the authenticated user
    if (typeof userId !== 'string' || userId !== user.id) {
      return res.status(403).json({ error: 'User mismatch' });
    }

    const expectedFlowId = getOAuthFlowId(user.id, serverName);
    if (typeof flowId !== 'string' || flowId !== expectedFlowId) {
      logger.error('[MCP OAuth] Invalid flow ID for initiate request', {
        serverName,
        userId,
        flowId,
        expectedFlowId,
      });
      return res.status(403).json({ error: 'Flow mismatch' });
    }

    logger.debug('[MCP OAuth] Initiate request', { serverName, userId, flowId });

    const flowsCache = getLogStores(CacheKeys.FLOWS);
    const flowManager = getFlowStateManager(flowsCache);

    /** Flow state to retrieve OAuth config */
    const flowState = await flowManager.getFlowState(flowId, 'mcp_oauth');
    if (!flowState) {
      logger.error('[MCP OAuth] Flow state not found', { flowId });
      return res.status(404).json({ error: 'Flow not found' });
    }

    const {
      authorizationUrl: storedAuthorizationUrl,
      serverName: flowServerName,
      userId: flowUserId,
      serverUrl,
      oauth: oauthConfig,
    } = flowState.metadata || {};

    if (flowUserId && flowUserId !== user.id) {
      logger.error('[MCP OAuth] Flow user mismatch', { flowId, userId, flowUserId });
      return res.status(403).json({ error: 'User mismatch' });
    }

    if (flowServerName && flowServerName !== serverName) {
      logger.error('[MCP OAuth] Flow server mismatch', { flowId, serverName, flowServerName });
      return res.status(400).json({ error: 'Invalid flow state' });
    }

    const pendingAge = flowState.createdAt ? Date.now() - flowState.createdAt : Infinity;
    const isFreshPendingFlow = flowState.status === 'PENDING' && pendingAge < PENDING_STALE_MS;
    if (!isFreshPendingFlow) {
      logger.error('[MCP OAuth] Flow is not active for initiation', {
        flowId,
        status: flowState.status,
        pendingAge,
      });
      return res.status(400).json({ error: 'Invalid flow state' });
    }

    if (typeof storedAuthorizationUrl === 'string' && storedAuthorizationUrl.length > 0) {
      logger.debug('[MCP OAuth] Reusing stored authorization URL', {
        serverName,
        userId,
        flowId,
      });
      setOAuthCsrfCookie(res, flowId, OAUTH_CSRF_COOKIE_PATH);
      return res.redirect(storedAuthorizationUrl);
    }

    if (!serverUrl || !oauthConfig) {
      logger.error('[MCP OAuth] Missing server URL or OAuth config in flow state');
      return res.status(400).json({ error: 'Invalid flow state' });
    }

    const configServers = await resolveConfigServers(req);
    const oauthHeaders = await getOAuthHeaders(serverName, userId, configServers);
    const registry = getMCPServersRegistry();
    const { allowedDomains, allowedAddresses } = await registry.resolveAllowlists({
      userId,
      role: req.user?.role,
    });
    const {
      authorizationUrl,
      flowId: oauthFlowId,
      flowMetadata,
    } = await MCPOAuthHandler.initiateOAuthFlow(
      serverName,
      serverUrl,
      userId,
      oauthHeaders,
      oauthConfig,
      allowedDomains,
      undefined,
      allowedAddresses,
      getTenantId(),
    );

    logger.debug('[MCP OAuth] OAuth flow initiated', { oauthFlowId, authorizationUrl });

    const oldState = flowState.metadata?.state;
    if (typeof oldState === 'string') {
      await MCPOAuthHandler.deleteStateMapping(oldState, flowManager);
    }
    const effectiveConfig = (await resolveAllMcpConfigs(userId))?.[serverName];
    const metadataWithUrl = {
      ...flowMetadata,
      authorizationUrl,
      tenantId: getTenantId(),
      ...(effectiveConfig && { serverGeneration: getMCPServerGeneration(effectiveConfig) }),
    };
    await flowManager.initFlow(oauthFlowId, 'mcp_oauth', metadataWithUrl);
    await MCPOAuthHandler.storeStateMapping(flowMetadata.state, oauthFlowId, flowManager);
    setOAuthCsrfCookie(res, oauthFlowId, OAUTH_CSRF_COOKIE_PATH);
    res.redirect(authorizationUrl);
  } catch (error) {
    logger.error('[MCP OAuth] Failed to initiate OAuth', error);
    res.status(500).json({ error: 'Failed to initiate OAuth' });
  }
});

/**
 * OAuth callback handler
 * This handles the OAuth callback after the user has authorized the application
 */
router.get('/:serverName/oauth/callback', async (req, res) => {
  const basePath = getBasePath();
  try {
    const { serverName } = req.params;
    const { code, state, error: oauthError } = req.query;

    logger.debug('[MCP OAuth] Callback received', {
      serverName,
      code: code ? 'present' : 'missing',
      state,
      error: oauthError,
    });

    if (oauthError) {
      logger.error('[MCP OAuth] OAuth error received', { error: oauthError });
      // Gate failFlow behind callback validation to prevent DoS via leaked state
      if (state && typeof state === 'string') {
        try {
          const flowsCache = getLogStores(CacheKeys.FLOWS);
          const flowManager = getFlowStateManager(flowsCache);
          const flowId = await MCPOAuthHandler.resolveStateToFlowId(state, flowManager);
          if (flowId) {
            const parsed = MCPOAuthHandler.parseFlowId(flowId);
            if (!parsed) {
              logger.warn('[MCP OAuth] Invalid flow ID format for OAuth error callback', {
                flowId,
              });
            } else {
              const hasCsrf = validateOAuthCsrf(req, res, flowId, OAUTH_CSRF_COOKIE_PATH);
              const hasSession = !hasCsrf && validateOAuthSession(req, parsed.userId);
              if (hasCsrf || hasSession) {
                /** A stale mapping can resolve a superseded attempt's state to the
                 *  current flow (deterministic flow ids); only fail the flow this
                 *  error callback actually belongs to */
                const currentFlow = await flowManager.getFlowState(flowId, 'mcp_oauth');
                const flowMeta = currentFlow?.metadata;
                if (currentFlow && flowMeta?.state === state) {
                  await flowManager.failFlowIfCurrent(
                    flowId,
                    'mcp_oauth',
                    currentFlow.createdAt,
                    state,
                    String(oauthError),
                  );
                  logger.debug('[MCP OAuth] Marked flow as FAILED with OAuth error', {
                    flowId,
                    error: oauthError,
                  });
                } else {
                  logger.warn('[MCP OAuth] Skipping failFlow for superseded OAuth error callback', {
                    flowId,
                  });
                }
              }
            }
          }
        } catch (err) {
          logger.debug('[MCP OAuth] Could not mark flow as failed', err);
        }
      }
      return res.redirect(
        `${basePath}/oauth/error?error=${encodeURIComponent(String(oauthError))}`,
      );
    }

    if (!code || typeof code !== 'string') {
      logger.error('[MCP OAuth] Missing or invalid code');
      return res.redirect(`${basePath}/oauth/error?error=missing_code`);
    }

    if (!state || typeof state !== 'string') {
      logger.error('[MCP OAuth] Missing or invalid state');
      return res.redirect(`${basePath}/oauth/error?error=missing_state`);
    }

    const flowsCache = getLogStores(CacheKeys.FLOWS);
    const flowManager = getFlowStateManager(flowsCache);

    const flowId = await MCPOAuthHandler.resolveStateToFlowId(state, flowManager);
    if (!flowId) {
      logger.error('[MCP OAuth] Could not resolve state to flow ID', { state });
      return res.redirect(`${basePath}/oauth/error?error=invalid_state`);
    }
    logger.debug('[MCP OAuth] Resolved flow ID from state', { flowId });

    const parsedFlowId = MCPOAuthHandler.parseFlowId(flowId);
    if (!parsedFlowId) {
      logger.error('[MCP OAuth] Invalid flow ID format', { flowId });
      return res.redirect(`${basePath}/oauth/error?error=invalid_state`);
    }

    const hasCsrf = validateOAuthCsrf(req, res, flowId, OAUTH_CSRF_COOKIE_PATH);
    const hasSession = !hasCsrf && validateOAuthSession(req, parsedFlowId.userId);
    let hasActiveFlow = false;
    if (!hasCsrf && !hasSession) {
      const pendingFlow = await flowManager.getFlowState(flowId, 'mcp_oauth');
      const pendingAge = pendingFlow?.createdAt ? Date.now() - pendingFlow.createdAt : Infinity;
      hasActiveFlow = pendingFlow?.status === 'PENDING' && pendingAge < PENDING_STALE_MS;
      if (hasActiveFlow) {
        logger.debug(
          '[MCP OAuth] CSRF/session cookies absent, validating via active PENDING flow',
          {
            flowId,
          },
        );
      }
    }

    if (!hasCsrf && !hasSession && !hasActiveFlow) {
      logger.error(
        '[MCP OAuth] CSRF validation failed: no valid CSRF cookie, session cookie, or active flow',
        {
          flowId,
          hasCsrfCookie: !!req.cookies?.[OAUTH_CSRF_COOKIE],
          hasSessionCookie: !!req.cookies?.[OAUTH_SESSION_COOKIE],
        },
      );
      return res.redirect(`${basePath}/oauth/error?error=csrf_validation_failed`);
    }

    logger.debug('[MCP OAuth] Getting flow state for flowId: ' + flowId);
    const flowState = await MCPOAuthHandler.getFlowState(flowId, flowManager);

    if (!flowState) {
      logger.error('[MCP OAuth] Flow state not found for flowId:', flowId);
      return res.redirect(`${basePath}/oauth/error?error=invalid_state`);
    }

    /**
     * Flow ids are deterministic (userId:serverName), so a stale state mapping
     * can resolve to a newer flow for the same server. The stored state is the
     * only per-attempt nonce; a mismatch means this callback belongs to a
     * superseded authorization attempt and must not consume the current flow.
     */
    if (flowState.state !== state) {
      logger.error('[MCP OAuth] State mismatch for flow', { flowId, serverName });
      return res.redirect(`${basePath}/oauth/error?error=invalid_state`);
    }

    logger.debug('[MCP OAuth] Flow state details', {
      serverName: flowState.serverName,
      userId: flowState.userId,
      hasMetadata: !!flowState.metadata,
      hasClientInfo: !!flowState.clientInfo,
      hasCodeVerifier: !!flowState.codeVerifier,
    });

    /** Check if this flow has already been completed (idempotency protection) */
    const currentFlowState = await flowManager.getFlowState(flowId, 'mcp_oauth');
    if (!currentFlowState) {
      logger.warn('[MCP OAuth] Flow disappeared before token exchange', { flowId, serverName });
      return res.redirect(`${basePath}/oauth/error?error=invalid_state`);
    }
    if (currentFlowState.status === 'COMPLETED') {
      logger.warn('[MCP OAuth] Flow already completed, preventing duplicate token exchange', {
        flowId,
        serverName,
      });
      return res.redirect(`${basePath}/oauth/success?serverName=${encodeURIComponent(serverName)}`);
    }
    const isStalePendingFlow =
      currentFlowState?.status === 'PENDING' &&
      (!currentFlowState.createdAt || Date.now() - currentFlowState.createdAt >= PENDING_STALE_MS);
    if (currentFlowState?.status === 'FAILED' || isStalePendingFlow) {
      logger.warn('[MCP OAuth] Refusing token exchange for terminal flow', {
        flowId,
        serverName,
        status: currentFlowState.status,
      });
      return res.redirect(`${basePath}/oauth/error?error=invalid_state`);
    }

    logger.debug('[MCP OAuth] Completing OAuth flow');
    /**
     * Restore tenant context for the callback body. The callback is a cross-origin
     * redirect from the OAuth provider, so SameSite=Strict cookies (including the
     * JWT) are not sent. The tenantId was stored in the flow metadata at initiation
     * time when the user was authenticated.
     */
    const runWithTenant = async (fn) => {
      const flowTenantId = flowState.tenantId;
      if (flowTenantId && !getTenantId()) {
        return tenantStorage.run({ tenantId: flowTenantId }, fn);
      }
      return fn();
    };

    await runWithTenant(async () => {
      const oauthHeaders =
        flowState.oauthHeaders ?? (await getOAuthHeaders(serverName, flowState.userId));
      const resolveActiveServer = async () => {
        const [configs, appConfig] = await Promise.all([
          resolveAllMcpConfigs(flowState.userId),
          getAppConfig({ userId: flowState.userId, tenantId: getTenantId() }),
        ]);
        const activeConfig =
          configs?.[serverName] ??
          appConfig?.mcpConfig?.[serverName] ??
          (await getMCPServersRegistry().getServerConfig(serverName, flowState.userId));
        if (!activeConfig) {
          return false;
        }
        if (flowState.serverGeneration) {
          return getMCPServerGeneration(activeConfig) === flowState.serverGeneration;
        }
        return activeConfig.url === flowState.serverUrl;
      };
      if (!(await resolveActiveServer())) {
        throw new Error(`MCP server ${serverName} was deleted during OAuth authorization`);
      }
      const rollbackStoredTokens = async (storedTokens) => {
        const storedMetadata = MCPOAuthHandler.buildStoredClientMetadata(
          flowState.metadata,
          flowState.resourceMetadata,
          flowState.serverUrl,
          flowState.clientSource,
        );
        const revocationMetadata = {
          serverUrl: flowState.serverUrl,
          clientId: flowState.clientInfo?.client_id ?? '',
          clientSecret: flowState.clientInfo?.client_secret ?? '',
          revocationEndpoint: storedMetadata?.revocation_endpoint,
          revocationEndpointAuthMethodsSupported:
            storedMetadata?.revocation_endpoint_auth_methods_supported,
        };
        for (const [tokenType, token] of [
          ['access', storedTokens.access_token],
          ['refresh', storedTokens.refresh_token],
        ]) {
          if (!token) {
            continue;
          }
          try {
            await MCPOAuthHandler.revokeOAuthToken(
              serverName,
              token,
              tokenType,
              revocationMetadata,
              oauthHeaders,
              flowState.allowedDomains,
              flowState.allowedAddresses,
            );
          } catch (error) {
            logger.warn(
              `[MCP OAuth] Failed to revoke ${tokenType} token after callback cancellation:`,
              error,
            );
          }
        }
        await MCPTokenStorage.deleteUserTokens({
          userId: flowState.userId,
          serverName,
          deleteToken: async (filter) => {
            await db.deleteTokens({
              ...filter,
              metadataCredentialSetId: storedTokens.credential_set_id,
            });
          },
        });
      };
      const tokens = await MCPOAuthHandler.completeOAuthFlow(
        flowId,
        code,
        flowManager,
        oauthHeaders,
        async (exchangedTokens) => {
          if (!flowState?.userId) {
            return exchangedTokens;
          }

          let storedTokens;
          try {
            storedTokens =
              (await MCPTokenStorage.storeTokens({
                userId: flowState.userId,
                serverName,
                tokens: exchangedTokens,
                createToken: db.createToken,
                updateToken: db.updateToken,
                deleteTokens: db.deleteTokens,
                findToken: db.findToken,
                clientInfo: flowState.clientInfo,
                metadata: MCPOAuthHandler.buildStoredClientMetadata(
                  flowState.metadata,
                  flowState.resourceMetadata,
                  flowState.serverUrl,
                  flowState.clientSource,
                ),
              })) ?? exchangedTokens;
            if (!(await resolveActiveServer())) {
              await rollbackStoredTokens(storedTokens);
              throw new Error(`MCP server ${serverName} was deleted during OAuth authorization`);
            }
            logger.debug('[MCP OAuth] Stored OAuth tokens before completing callback flow', {
              serverName,
              userId: flowState.userId,
            });
          } catch (error) {
            logger.error('[MCP OAuth] Failed to store OAuth tokens before flow completion', error);
            throw error;
          }

          /**
           * Clear any cached `mcp_get_tokens` flow result before the OAuth flow wakes its
           * waiters, so they cannot observe stale credentials after completion.
           */
          if (typeof flowManager?.deleteFlow === 'function') {
            try {
              const tokenFlowId = MCPOAuthHandler.generateTokenFlowId(
                flowState.userId,
                serverName,
                flowState.tenantId,
              );
              await clearGetTokensFlow({
                flowManager,
                flowId: tokenFlowId,
                tokens: storedTokens,
              });
              if (tokenFlowId !== flowId) {
                await clearGetTokensFlow({
                  flowManager,
                  flowId,
                  tokens: storedTokens,
                });
              }
            } catch (error) {
              logger.warn('[MCP OAuth] Failed to clear cached token flow state', error);
            }
          }

          return storedTokens;
        },
        rollbackStoredTokens,
        { createdAt: currentFlowState.createdAt, state },
      );
      logger.info('[MCP OAuth] OAuth flow completed, tokens received in callback route');

      try {
        if (flowState.userId !== 'system') {
          const user = { id: flowState.userId };

          /** Merged config (incl. Config-tier overlays) so the reconnection and
           *  the cache gate both see request-scoped servers the base registry
           *  lookup misses */
          let serverConfig;
          try {
            const allConfigs = await resolveAllMcpConfigs(flowState.userId);
            serverConfig = allConfigs?.[serverName];
          } catch (error) {
            logger.warn(
              `[MCP OAuth] Could not resolve server config for ${serverName} before reconnecting:`,
              error,
            );
          }

          const requestScoped = serverConfig
            ? requiresEphemeralUserConnection(serverConfig)
            : false;
          if (requestScoped) {
            logger.info(
              `[MCP OAuth] Deferring post-OAuth connection for request-scoped server ${serverName} until its first chat use`,
            );
            getOAuthReconnectionManager().clearReconnection(flowState.userId, serverName);
          } else {
            const mcpManager = getMCPManager(flowState.userId);
            logger.debug(`[MCP OAuth] Attempting to reconnect ${serverName} with new OAuth tokens`);

            /**
             * Without this, getUserConnection resolves `headers`/`oauth_headers`
             * customUserVars templates (e.g. `{{MY_VAR}}`) with no substitution
             * data, so the literal placeholder is sent on this first post-callback
             * connection attempt even though the user's value is already saved -
             * surfaces upstream as a generic auth rejection from the MCP server.
             * The other reconnect path (oauth/reinitialize route below) already
             * resolves this the same way; this one was missing it.
             */
            let userMCPAuthMap;
            if (serverConfig?.customUserVars && typeof serverConfig.customUserVars === 'object') {
              try {
                userMCPAuthMap = await getUserMCPAuthMap({
                  userId: flowState.userId,
                  servers: [serverName],
                  findPluginAuthsByKeys: db.findPluginAuthsByKeys,
                });
              } catch (error) {
                logger.warn(
                  `[MCP OAuth] Could not resolve customUserVars for ${serverName} before reconnecting:`,
                  error,
                );
              }
            }
            const customUserVars = getServerCustomUserVars(userMCPAuthMap, serverName);

            const { snapshot, publicationGeneration } = await mcpManager.withUserConnectionLease(
              {
                user,
                serverName,
                flowManager,
                serverConfig,
                customUserVars,
                tokenMethods: {
                  findToken: db.findToken,
                  updateToken: db.updateToken,
                  createToken: db.createToken,
                  deleteTokens: db.deleteTokens,
                },
              },
              async (userConnection) => {
                logger.info(
                  `[MCP OAuth] Successfully reconnected ${serverName} for user ${flowState.userId}`,
                );

                const oauthReconnectionManager = getOAuthReconnectionManager();
                oauthReconnectionManager.clearReconnection(flowState.userId, serverName);

                const snapshot =
                  typeof userConnection.fetchOrderedToolsSnapshot === 'function'
                    ? await userConnection.fetchOrderedToolsSnapshot()
                    : await userConnection.fetchToolsSnapshot();
                return {
                  snapshot,
                  publicationGeneration: mcpManager.getToolPublicationGeneration?.(userConnection),
                };
              },
            );
            if (snapshot.complete) {
              await updateMCPServerTools({
                userId: flowState.userId,
                serverName,
                tools: snapshot.tools,
                serverConfig,
                publicationGeneration,
              });
            } else {
              logger.warn(
                `[MCP OAuth] Preserving cached tools for ${serverName} because tools/list returned an incomplete snapshot`,
              );
            }
          }
        } else {
          logger.debug(`[MCP OAuth] System-level OAuth completed for ${serverName}`);
        }
      } catch (error) {
        logger.warn(
          `[MCP OAuth] Failed to reconnect ${serverName} after OAuth, but tokens are saved:`,
          error,
        );
      }

      /** ID of the flow that the tool/connection is waiting for */
      const toolFlowId = flowState.metadata?.toolFlowId;
      if (toolFlowId) {
        logger.debug('[MCP OAuth] Completing tool flow', { toolFlowId });
        const completed = await flowManager.completeFlow(toolFlowId, 'mcp_oauth', tokens);
        if (!completed) {
          logger.warn(
            '[MCP OAuth] Tool flow state not found during completion — waiter will time out',
            { toolFlowId },
          );
        }
      }
    }); /* end runWithTenant */

    /** Redirect to success page with flowId and serverName */
    const redirectUrl = `${basePath}/oauth/success?serverName=${encodeURIComponent(serverName)}`;
    res.redirect(redirectUrl);
  } catch (error) {
    logger.error('[MCP OAuth] OAuth callback error', error);
    res.redirect(`${basePath}/oauth/error?error=callback_failed`);
  }
});

/**
 * Get OAuth tokens for a completed flow
 * This is primarily for user-level OAuth flows
 */
router.get('/oauth/tokens/:flowId', requireJwtAuth, async (req, res) => {
  try {
    const { flowId } = req.params;
    const user = req.user;

    if (!user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    if (!canAccessOAuthFlow(flowId, user.id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const flowsCache = getLogStores(CacheKeys.FLOWS);
    const flowManager = getFlowStateManager(flowsCache);

    const flowState = await flowManager.getFlowState(flowId, 'mcp_oauth');
    if (!flowState) {
      return res.status(404).json({ error: 'Flow not found' });
    }

    if (flowState.status !== 'COMPLETED') {
      return res.status(400).json({ error: 'Flow not completed' });
    }

    res.json({ tokens: flowState.result });
  } catch (error) {
    logger.error('[MCP OAuth] Failed to get tokens', error);
    res.status(500).json({ error: 'Failed to get tokens' });
  }
});

/**
 * Set CSRF binding cookie for OAuth flows initiated outside of HTTP request/response
 * (e.g. during chat via SSE). The frontend should call this before opening the OAuth URL
 * so the callback can verify the browser matches the flow initiator.
 */
router.post('/:serverName/oauth/bind', requireJwtAuth, setOAuthSession, async (req, res) => {
  try {
    const { serverName } = req.params;
    const user = req.user;

    if (!user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const flowId = getOAuthFlowId(user.id, serverName);
    setOAuthCsrfCookie(res, flowId, OAUTH_CSRF_COOKIE_PATH);

    res.json({ success: true });
  } catch (error) {
    logger.error('[MCP OAuth] Failed to set CSRF binding cookie', error);
    res.status(500).json({ error: 'Failed to bind OAuth flow' });
  }
});

/**
 * Check OAuth flow status
 * This endpoint can be used to poll the status of an OAuth flow
 */
router.get('/oauth/status/:flowId', requireJwtAuth, async (req, res) => {
  try {
    const { flowId } = req.params;
    const user = req.user;

    if (!user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    if (!canAccessOAuthFlow(flowId, user.id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const flowsCache = getLogStores(CacheKeys.FLOWS);
    const flowManager = getFlowStateManager(flowsCache);

    const flowState = await flowManager.getFlowState(flowId, 'mcp_oauth');
    if (!flowState) {
      return res.status(404).json({ error: 'Flow not found' });
    }

    res.json({
      status: flowState.status,
      completed: flowState.status === 'COMPLETED',
      failed: flowState.status === 'FAILED',
      error: flowState.error,
    });
  } catch (error) {
    logger.error('[MCP OAuth] Failed to get flow status', error);
    res.status(500).json({ error: 'Failed to get flow status' });
  }
});

/**
 * Cancel OAuth flow
 * This endpoint cancels a pending OAuth flow
 */
router.post('/oauth/cancel/:serverName', requireJwtAuth, async (req, res) => {
  try {
    const { serverName } = req.params;
    const user = req.user;

    if (!user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    logger.info(`[MCP OAuth Cancel] Cancelling OAuth flow for ${serverName} by user ${user.id}`);

    const flowsCache = getLogStores(CacheKeys.FLOWS);
    const flowManager = getFlowStateManager(flowsCache);
    const flowId = getOAuthFlowId(user.id, serverName);
    const flowState = await flowManager.getFlowState(flowId, 'mcp_oauth');

    if (!flowState) {
      logger.debug(`[MCP OAuth Cancel] No active flow found for ${serverName}`);
      return res.json({
        success: true,
        message: 'No active OAuth flow to cancel',
      });
    }

    await MCPOAuthHandler.failFlowAndDeleteStateMapping(
      flowId,
      flowState,
      flowManager,
      'User cancelled OAuth flow',
    );

    logger.info(`[MCP OAuth Cancel] Successfully cancelled OAuth flow for ${serverName}`);

    res.json({
      success: true,
      message: `OAuth flow for ${serverName} cancelled successfully`,
    });
  } catch (error) {
    logger.error('[MCP OAuth Cancel] Failed to cancel OAuth flow', error);
    res.status(500).json({ error: 'Failed to cancel OAuth flow' });
  }
});

function createMCPStatusRuntimeContext(user, mcpConfig, serverNames) {
  const customUserVarServers = serverNames.filter((serverName) => {
    const customUserVars = mcpConfig[serverName]?.customUserVars;
    return (
      customUserVars && typeof customUserVars === 'object' && Object.keys(customUserVars).length > 0
    );
  });
  let userMCPAuthMapPromise;
  let mcpAllowlistsPromise;
  const loadUserMCPAuthMap = () => {
    if (!customUserVarServers.length) {
      return Promise.resolve(undefined);
    }
    userMCPAuthMapPromise ??= getUserMCPAuthMap({
      userId: user.id,
      servers: customUserVarServers,
      findPluginAuthsByKeys: db.findPluginAuthsByKeys,
    });
    return userMCPAuthMapPromise;
  };
  const loadMCPAllowlists = () => {
    mcpAllowlistsPromise ??= getMCPServersRegistry().resolveAllowlists({
      userId: user.id,
      role: user.role,
    });
    return mcpAllowlistsPromise;
  };
  return { user: createSafeUser(user), loadUserMCPAuthMap, loadMCPAllowlists };
}

function getMCPReinitializeOAuthTimeout(oauthExpiresAt) {
  if (typeof oauthExpiresAt !== 'number' || !Number.isFinite(oauthExpiresAt)) {
    return mcpSettings.OAUTH_HANDLING_TIMEOUT;
  }
  return Math.max(0, oauthExpiresAt - Date.now());
}

/**
 * Reinitialize MCP server
 * This endpoint allows reinitializing a specific MCP server
 */
router.post(
  '/:serverName/reinitialize',
  requireJwtAuth,
  checkMCPUsePermissions,
  setOAuthSession,
  async (req, res, next) => {
    try {
      const { serverName } = req.params;
      const user = createSafeUser(req.user);

      if (!user.id) {
        return res.status(401).json({ error: 'User not authenticated' });
      }

      logger.info(`[MCP Reinitialize] Reinitializing server: ${serverName}`);

      const mcpManager = getMCPManager();
      const configServers = await resolveConfigServers(req);
      const serverConfig = await getMCPServersRegistry().getServerConfig(
        serverName,
        user.id,
        configServers,
      );
      if (!serverConfig) {
        return res.status(404).json({
          error: `MCP server '${serverName}' not found in configuration`,
        });
      }

      try {
        await invalidateCachedTools({ userId: user.id, serverName });
      } finally {
        await mcpManager.disconnectUserConnection(user.id, serverName);
      }
      logger.info(
        `[MCP Reinitialize] Disconnected existing user connection for server: ${serverName}`,
      );

      /** @type {Record<string, Record<string, string>> | undefined} */
      let userMCPAuthMap;
      if (serverConfig.customUserVars && typeof serverConfig.customUserVars === 'object') {
        userMCPAuthMap = await getUserMCPAuthMap({
          userId: user.id,
          servers: [serverName],
          findPluginAuthsByKeys: db.findPluginAuthsByKeys,
        });
      }
      const oboIdentityContext = createAuthIdentityContext({
        user: req.user,
        tenantId: getTenantId(),
      });

      const result = await reinitMCPServer({
        user,
        serverName,
        serverConfig,
        configServers,
        userMCPAuthMap,
        upstreamTokenProvider: createOpenIDSessionTokenProvider({
          req,
          res,
          user: req.user,
          identityContext: oboIdentityContext,
          tokenPreference: 'access_token',
        }),
        oboIdentityContext,
      });

      if (!result) {
        return res.status(500).json({ error: 'Failed to reinitialize MCP server for user' });
      }

      const {
        success,
        message,
        oauthRequired,
        oauthUrl,
        oauthExpiresAt,
        failureReason,
        missingUserVars,
        connectionDeferred,
      } = result;

      let flowId;
      if (oauthRequired) {
        flowId = getOAuthFlowId(user.id, serverName);
        setOAuthCsrfCookie(res, flowId, OAUTH_CSRF_COOKIE_PATH);
      }

      res.json({
        success,
        message,
        oauthUrl,
        flowId,
        oauthTimeout: oauthRequired ? getMCPReinitializeOAuthTimeout(oauthExpiresAt) : undefined,
        serverName,
        oauthRequired,
        failureReason,
        missingUserVars,
        connectionDeferred,
      });
    } catch (error) {
      if (
        error instanceof MCPAuthenticationRejectedError ||
        error instanceof MCPAuthenticationRefreshError ||
        error instanceof OpenIDReauthRequiredError
      ) {
        return next(error);
      }
      logger.error('[MCP Reinitialize] Unexpected error', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

/**
 * Get connection status for all MCP servers
 * This endpoint returns all app level and user-scoped connection statuses from MCPManager without disconnecting idle connections
 */
router.get('/connection/status', requireJwtAuth, async (req, res) => {
  try {
    const user = req.user;

    if (!user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const { mcpConfig, appConnections, userConnections, oauthServers } = await getMCPSetupData(
      user.id,
      { role: user.role, tenantId: getTenantId() },
    );
    const runtimeContext = createMCPStatusRuntimeContext(user, mcpConfig, Object.keys(mcpConfig));
    const connectionStatus = Object.fromEntries(
      await Promise.all(
        Object.entries(mcpConfig).map(async ([serverName, config]) => {
          try {
            const status = await getServerConnectionStatus(
              user.id,
              serverName,
              config,
              appConnections,
              userConnections,
              oauthServers,
              runtimeContext,
            );
            return [serverName, status];
          } catch (error) {
            const message = `Failed to get status for server "${serverName}"`;
            logger.error(`[MCP Connection Status] ${message},`, error);
            return [
              serverName,
              {
                connectionState: 'error',
                requiresOAuth: oauthServers.has(serverName),
                ...(requiresEphemeralUserConnection(config) && { requestScoped: true }),
                ...(requiresEphemeralUserConnection(config) &&
                  hasCustomUserVars(config) && { configurationState: 'needs_configuration' }),
                authorizationState: oauthServers.has(serverName) ? 'error' : 'not_required',
                error: message,
              },
            ];
          }
        }),
      ),
    );

    res.json({
      success: true,
      connectionStatus,
      oauthTimeout: mcpSettings.OAUTH_HANDLING_TIMEOUT,
    });
  } catch (error) {
    logger.error('[MCP Connection Status] Failed to get connection status', error);
    res.status(500).json({ error: 'Failed to get connection status' });
  }
});

/**
 * Get connection status for a single MCP server
 * This endpoint returns the connection status for a specific server for a given user
 */
router.get('/connection/status/:serverName', requireJwtAuth, async (req, res) => {
  try {
    const user = req.user;
    const { serverName } = req.params;

    if (!user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const { mcpConfig, appConnections, userConnections, oauthServers } = await getMCPSetupData(
      user.id,
      { role: user.role, tenantId: getTenantId() },
    );

    if (!mcpConfig[serverName]) {
      return res
        .status(404)
        .json({ error: `MCP server '${serverName}' not found in configuration` });
    }

    const runtimeContext = createMCPStatusRuntimeContext(user, mcpConfig, [serverName]);

    const serverStatus = await getServerConnectionStatus(
      user.id,
      serverName,
      mcpConfig[serverName],
      appConnections,
      userConnections,
      oauthServers,
      runtimeContext,
    );

    res.json({
      success: true,
      serverName,
      connectionStatus: serverStatus.connectionState,
      requiresOAuth: serverStatus.requiresOAuth,
      requestScoped: serverStatus.requestScoped,
      configurationState: serverStatus.configurationState,
      authorizationState: serverStatus.authorizationState,
    });
  } catch (error) {
    logger.error(
      `[MCP Per-Server Status] Failed to get connection status for ${req.params.serverName}`,
      error,
    );
    res.status(500).json({ error: 'Failed to get connection status' });
  }
});

/**
 * Check which authentication values exist for a specific MCP server
 * This endpoint returns only boolean flags indicating if values are set, not the actual values
 */
router.get('/:serverName/auth-values', requireJwtAuth, checkMCPUsePermissions, async (req, res) => {
  try {
    const { serverName } = req.params;
    const user = req.user;

    if (!user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const configServers = await resolveConfigServers(req);
    const serverConfig = await getMCPServersRegistry().getServerConfig(
      serverName,
      user.id,
      configServers,
    );
    if (!serverConfig) {
      return res.status(404).json({
        error: `MCP server '${serverName}' not found in configuration`,
      });
    }

    const pluginKey = `${Constants.mcp_prefix}${serverName}`;
    const authValueFlags = {};

    if (serverConfig.customUserVars && typeof serverConfig.customUserVars === 'object') {
      for (const varName of Object.keys(serverConfig.customUserVars)) {
        try {
          const value = await getUserPluginAuthValue(user.id, varName, false, pluginKey);
          authValueFlags[varName] = !!(value && value.length > 0);
        } catch (err) {
          logger.error(
            `[MCP Auth Value Flags] Error checking ${varName} for user ${user.id}:`,
            err,
          );
          authValueFlags[varName] = false;
        }
      }
    }

    res.json({
      success: true,
      serverName,
      authValueFlags,
    });
  } catch (error) {
    logger.error(
      `[MCP Auth Value Flags] Failed to check auth value flags for ${req.params.serverName}`,
      error,
    );
    res.status(500).json({ error: 'Failed to check auth value flags' });
  }
});

async function getOAuthHeaders(serverName, userId, configServers) {
  const serverConfig = await getMCPServersRegistry().getServerConfig(
    serverName,
    userId,
    configServers,
  );
  return serverConfig?.oauth_headers ?? {};
}

/**
MCP Server CRUD Routes (User-Managed MCP Servers)
*/

/**
 * Get list of accessible MCP servers
 * @route GET /api/mcp/servers
 * @param {Object} req.query - Query parameters for pagination and search
 * @param {number} [req.query.limit] - Number of results per page
 * @param {string} [req.query.after] - Pagination cursor
 * @param {string} [req.query.search] - Search query for title/description
 * @returns {MCPServerListResponse} 200 - Success response - application/json
 */
router.get('/servers', requireJwtAuth, checkMCPUsePermissions, getMCPServersList);

/**
 * Create a new MCP server
 * @route POST /api/mcp/servers
 * @param {MCPServerCreateParams} req.body - The MCP server creation parameters.
 * @returns {MCPServer} 201 - Success response - application/json
 */
router.post('/servers', requireJwtAuth, checkMCPCreate, createMCPServerController);

/**
 * Get single MCP server by ID
 * @route GET /api/mcp/servers/:serverName
 * @param {string} req.params.serverName - MCP server identifier.
 * @returns {MCPServer} 200 - Success response - application/json
 */
router.get(
  '/servers/:serverName',
  requireJwtAuth,
  checkMCPUsePermissions,
  canAccessMCPServerResource({
    requiredPermission: PermissionBits.VIEW,
    resourceIdParam: 'serverName',
  }),
  getMCPServerById,
);

/**
 * Update MCP server
 * @route PATCH /api/mcp/servers/:serverName
 * @param {string} req.params.serverName - MCP server identifier.
 * @param {MCPServerUpdateParams} req.body - The MCP server update parameters.
 * @returns {MCPServer} 200 - Success response - application/json
 */
router.patch(
  '/servers/:serverName',
  requireJwtAuth,
  checkMCPCreate,
  canAccessMCPServerResource({
    requiredPermission: PermissionBits.EDIT,
    resourceIdParam: 'serverName',
  }),
  updateMCPServerController,
);

/**
 * Delete MCP server
 * @route DELETE /api/mcp/servers/:serverName
 * @param {string} req.params.serverName - MCP server identifier.
 * @returns {Object} 200 - Success response - application/json
 */
router.delete(
  '/servers/:serverName',
  requireJwtAuth,
  checkMCPCreate,
  canAccessMCPServerResource({
    requiredPermission: PermissionBits.DELETE,
    resourceIdParam: 'serverName',
  }),
  (req, res) => deleteMCPServerController(req, res, maybeUninstallOAuthMCP),
);

module.exports = router;
