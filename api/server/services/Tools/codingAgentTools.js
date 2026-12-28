const {
  createCodingAgentLangChainTools,
  createCodingAgentService,
  createStatefulBridgeFromConfig,
  getCodeApiAuthHeaders,
  isCodingAgentToolName,
  resolveCodingAgentSettings,
} = require('@librechat/api');
const { getAppConfig } = require('~/server/services/Config');

function isCodingAgentEnabled(env = process.env) {
  return resolveCodingAgentSettings(env).enabled;
}

/**
 * Builds bounded coding-agent tools for agents/chat-first callers. Mutating
 * tools require explicit approval (`approved: true` option or
 * `req.body.codingAgentApproved === true`); otherwise they return
 * `approval_required` without touching the workspace.
 */
async function createCodingAgentTools({ toolNames, userId, req, approved } = {}) {
  const wanted = (toolNames ?? []).filter(isCodingAgentToolName);
  if (wanted.length === 0) return [];
  const settings = resolveCodingAgentSettings();
  if (!settings.enabled) return [];
  const service = createCodingAgentService({
    workspaceDir: settings.workspaceDir,
    maxSteps: settings.maxSteps,
    bridgeFactory: async () => {
      let appConfig = null;
      try {
        appConfig = await getAppConfig({ baseOnly: true });
      } catch {
        appConfig = null;
      }
      return createStatefulBridgeFromConfig({
        appConfig,
        env: process.env,
        userId: userId ?? req?.user?.id ?? '',
        conversationId:
          typeof req?.body?.conversationId === 'string' ? req.body.conversationId : null,
        environmentId: typeof req?.body?.environmentId === 'string' ? req.body.environmentId : null,
        authHeaders: req ? async () => getCodeApiAuthHeaders(req) : undefined,
      });
    },
  });
  const effectiveApproved = approved === true || req?.body?.codingAgentApproved === true;
  return createCodingAgentLangChainTools({
    service,
    toolNames: wanted,
    approved: effectiveApproved,
  });
}

module.exports = {
  createCodingAgentTools,
  isCodingAgentToolName,
  isCodingAgentEnabled,
};
