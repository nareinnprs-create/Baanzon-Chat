const { logger, getTenantId, tenantStorage } = require('@librechat/data-schemas');
const {
  createSafeUser,
  normalizeServerName,
  findShadowedServerNames,
  getUserMCPAuthMap,
} = require('@librechat/api');
const { Constants } = require('librechat-data-provider');

/** Minimal response shim: detached workflow runs have no HTTP response to stream to. */
function fakeMcpResponse() {
  const res = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    status() {
      return res;
    },
    json() {
      res.headersSent = true;
      return res;
    },
    send() {
      res.headersSent = true;
      return res;
    },
    setHeader() {
      return res;
    },
    write() {
      return true;
    },
    end() {
      res.headersSent = true;
      res.writableEnded = true;
      return res;
    },
    once() {
      return res;
    },
    off() {
      return res;
    },
    on() {
      return res;
    },
  };
  return res;
}

/**
 * Wires the workflow MCP seam to the deployment's MCP runtime. Services are
 * required lazily so route loading and tests never pull the MCP graph early.
 * Detached runs have no Express request/session: auth relies on stored user
 * OAuth tokens / custom vars and MCP_SERVERS role permission.
 */
function createWorkflowMcpRuntime() {
  return {
    async resolveUser(userId, tenantId) {
      const db = require('~/models');
      if (typeof db.getUserById !== 'function') {
        return null;
      }
      const expectedTenant =
        typeof tenantId === 'string' && tenantId.trim() !== '' ? tenantId.trim() : getTenantId();
      const load = () => db.getUserById(userId);
      const user = expectedTenant
        ? await tenantStorage.run({ tenantId: expectedTenant }, load)
        : await load();
      if (!user) {
        return null;
      }
      // Detached runs execute outside the HTTP request; refuse a user that belongs
      // to a different tenant than the run context rather than crossing tenants.
      if (
        expectedTenant &&
        typeof user.tenantId === 'string' &&
        user.tenantId !== '' &&
        user.tenantId !== expectedTenant
      ) {
        logger.warn('[Workflows] Refused MCP user resolution across tenants', {
          userId,
        });
        return null;
      }
      const safeUser = createSafeUser(user);
      if (!safeUser.id) {
        safeUser.id = userId;
      }
      if (expectedTenant && safeUser.tenantId == null) {
        safeUser.tenantId = expectedTenant;
      }
      return safeUser;
    },

    async canUseServers(user) {
      const mcpService = require('~/server/services/MCP');
      if (typeof mcpService.createMCPPermissionContext !== 'function') {
        return false;
      }
      const permissionContext = mcpService.createMCPPermissionContext();
      return await permissionContext.canUseServers(user);
    },

    async resolveServers(user) {
      const mcpService = require('~/server/services/MCP');
      if (typeof mcpService.resolveAllMcpConfigs !== 'function') {
        return {};
      }
      return await mcpService.resolveAllMcpConfigs(user.id, user);
    },

    normalizeServerName,
    findShadowedServerNames,

    async execute({ user, userId, serverName, serverConfig, toolName, args, signal }) {
      const mcpService = require('~/server/services/MCP');
      const {
        createOpenIDSessionTokenProvider,
      } = require('~/server/services/OpenIDSessionRefresh');
      const {
        createMCPRequestContext,
        cleanupMCPRequestContext,
      } = require('~/server/services/MCPRequestContext');
      const { getMCPServerTools } = require('~/server/services/Config');
      const db = require('~/models');

      let userMCPAuthMap;
      if (serverConfig?.customUserVars && typeof getUserMCPAuthMap === 'function') {
        userMCPAuthMap = await getUserMCPAuthMap({
          userId,
          servers: [serverName],
          findPluginAuthsByKeys: db.findPluginAuthsByKeys,
        });
      }

      let availableTools;
      try {
        availableTools = await getMCPServerTools(userId, serverName, serverConfig);
      } catch (error) {
        logger.warn('[Workflows] Could not load cached MCP tools:', error?.message);
      }

      const res = fakeMcpResponse();
      const requestBody = {};
      const requestScopedConnections =
        typeof createMCPRequestContext === 'function' ? createMCPRequestContext() : undefined;
      const upstreamTokenProvider = createOpenIDSessionTokenProvider({
        res,
        user,
        tokenPreference: 'access_token',
      });
      const mcpPermissionContext =
        typeof mcpService.createMCPPermissionContext === 'function'
          ? mcpService.createMCPPermissionContext()
          : undefined;

      let toolInstance;
      try {
        toolInstance = await mcpService.createMCPTool({
          res,
          mcpPermissionContext,
          user,
          provider: 'agents',
          userMCPAuthMap,
          availableTools,
          requestBody,
          requestScopedConnections,
          config: serverConfig,
          upstreamTokenProvider,
          serverName,
          signal,
          toolKey: `${toolName}${Constants.mcp_delimiter}${normalizeServerName(serverName)}`,
        });
        if (!toolInstance) {
          throw new Error(`MCP tool "${toolName}" is not available on server "${serverName}".`);
        }
        return await toolInstance.invoke(args ?? {}, {
          metadata: {},
          signal,
          configurable: {
            user,
            user_id: userId,
            userMCPAuthMap,
            requestBody,
          },
        });
      } finally {
        if (requestScopedConnections && typeof cleanupMCPRequestContext === 'function') {
          await cleanupMCPRequestContext(requestScopedConnections).catch(() => {
            logger.warn('[Workflows] Failed to clean up request-scoped MCP connections');
          });
        }
      }
    },
  };
}

module.exports = { createWorkflowMcpRuntime };
