const express = require('express');
const { ResourceType } = require('librechat-data-provider');
const {
  createEvalHandlers,
  createEvalInvokers,
  createEvalService,
  getRequestMemories,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const { evalsLimiter } = require('~/server/middleware/limiters/evalsLimiter');
const { startDetachedRun, newRunId } = require('~/server/services/Workflows/engine');
const { loadAgentTools } = require('~/server/services/ToolService');
const { cleanupMCPRequestContextForReq } = require('~/server/services/MCPRequestContext');
const db = require('~/models');

const router = express.Router();

const store = {
  createEvalRun: db.createEvalRun,
  updateEvalRunResult: db.updateEvalRunResult,
  getEvalRunById: db.getEvalRunById,
  listEvalRuns: db.listEvalRuns,
};

/** Isolates tool events (MCP OAuth/web search SSE) from the eval JSON response. */
const evalToolResponse = {
  headersSent: false,
  writableEnded: false,
  finished: false,
  destroyed: false,
  once: () => {},
  write: () => true,
  end: () => {},
};

async function loadEvalAgentTools({ req, agentId, agent, provider, model, signal }) {
  const result = await loadAgentTools({
    req,
    res: evalToolResponse,
    agent: { ...agent, id: agentId, provider, model },
    signal,
    requestBody: req.body,
    tool_resources: agent.tool_resources,
    agentResourceType: ResourceType.AGENT,
    definitionsOnly: false,
  });
  const tools = Array.isArray(result?.tools)
    ? result.tools.filter((tool) => tool != null && typeof tool.name === 'string')
    : [];
  if (tools.length === 0) {
    return null;
  }
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
  return {
    tools,
    execute: async ({ name, args, id, signal: toolSignal }) => {
      const tool = toolsByName.get(name);
      if (!tool || typeof tool.invoke !== 'function') {
        throw new Error(`tool "${name}" is not available`);
      }
      const toolCall = { id: id ?? `eval-${name}`, name, args, type: 'tool_call', turn: 0 };
      return await tool.invoke(args, {
        signal: toolSignal,
        configurable: {
          user: req.user,
          user_id: req.user?.id,
          userMCPAuthMap: result.userMCPAuthMap,
          requestBody: req.body,
          requestScopedConnections: result.requestScopedConnections,
          toolRegistry: result.toolRegistry,
        },
        metadata: {
          user_id: req.user?.id,
          thread_id: `eval:${agentId}`,
          run_id: id ?? `eval:${agentId}`,
          provider,
        },
        toolCall,
      });
    },
    dispose: () => cleanupMCPRequestContextForReq(req),
  };
}

async function loadEvalAgentMemories({ req, agentId, agent }) {
  const userId = req.user?._id?.toString?.() ?? req.user?.id;
  if (!userId || typeof db.getFormattedMemories !== 'function') {
    return null;
  }
  const { withKeys } = await getRequestMemories({
    req,
    userId,
    agentId: agent?.memory_scope === 'agent' ? agentId : undefined,
    getFormattedMemories: db.getFormattedMemories,
    listIndiaRecords: db.listIndiaRecords,
  });
  return withKeys && withKeys.trim() !== '' ? withKeys : null;
}

function handlersFor(req) {
  const invokers = createEvalInvokers({
    req,
    db: {
      getUserKey: db.getUserKey,
      getUserKeyValues: db.getUserKeyValues,
      getAgent: db.getAgent,
      getWorkflow: db.getWorkflow,
      getWorkflowRun: db.getWorkflowRun,
    },
    startDetachedRun,
    newRunId,
    loadAgentTools: loadEvalAgentTools,
    loadAgentMemories: loadEvalAgentMemories,
    env: process.env,
  });
  return createEvalHandlers({ service: createEvalService({ store, invokers }) });
}

router.use(requireJwtAuth);
router.use(evalsLimiter);

router.post('/runs', configMiddleware, (req, res) => handlersFor(req).createRun(req, res));
router.get('/runs', (req, res) => handlersFor(req).listRuns(req, res));
router.get('/runs/:id', (req, res) => handlersFor(req).getRun(req, res));

/** Model catalog (cost/latency metadata + failover chains) and live gateway
 *  health for the UI/ops surfaces. Lazy requires keep route unit tests light. */
router.get('/catalog', (req, res) => {
  const { getModelCatalog } = require('~/server/services/billing/modelRouter');
  const { getGatewayHealthSnapshot } = require('~/server/services/Endpoints/gatewayFailover');
  const tier = String(req.user?.subscriptionTier || req.query?.tier || 'free').toLowerCase();
  return res.status(200).json({
    tier,
    models: getModelCatalog(tier),
    health: getGatewayHealthSnapshot(),
  });
});

module.exports = router;
