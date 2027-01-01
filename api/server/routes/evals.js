const express = require('express');
const { ResourceType, PermissionBits } = require('librechat-data-provider');
const {
  createEvalHandlers,
  createEvalInvokers,
  createEvalService,
  getRequestMemories,
  resolveAgentScopedSkillIds,
  loadSkillStates,
  resolveSkillActive,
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

function getEvalSkillDbMethods() {
  try {
    const { getSkillDbMethods } = require('~/server/services/Endpoints/agents/skillDeps');
    return getSkillDbMethods();
  } catch {
    return db;
  }
}

async function loadEvalAgentSkills({ req, agentId, agent }) {
  const userId = req.user?._id?.toString?.() ?? req.user?.id;
  if (!userId) {
    return null;
  }
  const skillDb = getEvalSkillDbMethods();
  if (typeof skillDb.getSkillById !== 'function') {
    return null;
  }
  const { findAccessibleResources } = require('~/server/services/PermissionService');
  let accessibleSkillIds = await findAccessibleResources({
    userId,
    role: req.user?.role,
    resourceType: ResourceType.SKILL,
    requiredPermissions: PermissionBits.VIEW,
  });
  if (!Array.isArray(accessibleSkillIds) || accessibleSkillIds.length === 0) {
    return [];
  }
  try {
    const { withDeploymentSkillIds } = require('~/server/services/Endpoints/agents/skillDeps');
    if (typeof withDeploymentSkillIds === 'function') {
      accessibleSkillIds = withDeploymentSkillIds(accessibleSkillIds);
    }
  } catch {
    // Deployment skill methods are optional in lightweight route tests.
  }
  const scopedSkillIds = resolveAgentScopedSkillIds({
    agent: { ...agent, id: agent?.id ?? agentId },
    accessibleSkillIds,
    skillsCapabilityEnabled: true,
    ephemeralSkillsToggle: agent?.skills_enabled === true,
  });
  if (!Array.isArray(scopedSkillIds) || scopedSkillIds.length === 0) {
    return [];
  }
  const { skillStates, defaultActiveOnShare } = await loadSkillStates({
    userId,
    appConfig: req.config,
    getUserById: typeof db.getUserById === 'function' ? db.getUserById : async () => undefined,
    accessibleSkillIds,
  });
  const skills = await Promise.all(
    scopedSkillIds.map(async (skillId) => {
      const skill = await skillDb.getSkillById(skillId);
      if (!skill || typeof skill.name !== 'string' || typeof skill.body !== 'string') {
        return null;
      }
      if (!skill.body.trim()) {
        return null;
      }
      if (!resolveSkillActive({ skill, skillStates, userId, defaultActiveOnShare })) {
        return null;
      }
      return { name: skill.name, instructions: skill.body };
    }),
  );
  return skills.filter(Boolean);
}

/**
 * Evals are automated and have no interactive human. Resolve ask-user prompts
 * deterministically from the offered options so the HITL path is exercised and
 * recorded in the eval trace without inventing a provider response.
 */
async function resolveEvalHitl({ toolName, args }) {
  if (!/^ask_user/i.test(toolName)) {
    return { approved: true };
  }
  const questions = Array.isArray(args?.questions) ? args.questions : [];
  const first = questions[0];
  if (first && typeof first === 'object') {
    const options = Array.isArray(first.options) ? first.options : [];
    const firstOption = options[0];
    let label;
    if (typeof firstOption === 'string') {
      label = firstOption;
    } else if (firstOption && typeof firstOption === 'object') {
      label = firstOption.label ?? firstOption.value;
    }
    if (typeof label === 'string' && label.trim()) {
      return { approved: true, answer: label.trim() };
    }
  }
  return { approved: true, answer: 'Proceed' };
}

async function runEvalBackgroundTask({ req, agentId, agent, toolName, args, signal }) {
  const provider = typeof agent?.provider === 'string' ? agent.provider.trim() : '';
  const model = typeof agent?.model === 'string' ? agent.model.trim() : '';
  if (!provider || !model) {
    throw new Error(`agent ${agentId} is missing provider or model configuration`);
  }
  const toolset = await loadEvalAgentTools({ req, agentId, agent, provider, model, signal });
  if (!toolset) {
    throw new Error(`agent ${agentId} background tool "${toolName}" is not available`);
  }
  try {
    const toolArgs = args && typeof args === 'object' && !Array.isArray(args) ? { ...args } : {};
    delete toolArgs.run_in_background;
    return await toolset.execute({
      name: toolName,
      args: toolArgs,
      id: `eval-bg-${toolName}`,
      signal,
    });
  } finally {
    if (typeof toolset.dispose === 'function') {
      await toolset.dispose();
    }
  }
}

function extractEvalGraphOutput(run) {
  const runMessages = typeof run?.getRunMessages === 'function' ? run.getRunMessages() : undefined;
  if (!Array.isArray(runMessages)) {
    return '';
  }
  return runMessages
    .map((message) => {
      const content = message?.content;
      if (typeof content === 'string') {
        return content;
      }
      if (Array.isArray(content)) {
        return content
          .map((part) => {
            if (typeof part === 'string') return part;
            return typeof part?.text === 'string' ? part.text : '';
          })
          .join('');
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

async function buildEvalRunAgent(req, agent, signal, seen) {
  const agentId = agent?.id;
  if (!agentId || seen.has(agentId)) {
    return null;
  }
  seen.add(agentId);
  const provider = typeof agent.provider === 'string' ? agent.provider.trim() : '';
  const model = typeof agent.model === 'string' ? agent.model.trim() : '';
  let loaded = null;
  if (provider && model && Array.isArray(agent.tools) && agent.tools.length > 0) {
    loaded = await loadAgentTools({
      req,
      res: evalToolResponse,
      agent: { ...agent, id: agentId, provider, model },
      signal,
      requestBody: req.body,
      tool_resources: agent.tool_resources,
      agentResourceType: ResourceType.AGENT,
      definitionsOnly: false,
    });
  }

  let modelParameters = { ...(agent.model_parameters ?? {}), model };
  if (provider && model) {
    try {
      const { getProviderConfig } = require('@librechat/api');
      if (typeof getProviderConfig === 'function') {
        const providerConfig = getProviderConfig({ provider, appConfig: req.config });
        const options = await providerConfig.getOptions({
          req,
          endpoint: provider,
          model_parameters: modelParameters,
          db,
        });
        modelParameters = { ...(options?.llmConfig ?? {}), ...modelParameters };
        if (options?.configOptions) {
          modelParameters.configuration = options.configOptions;
        }
      }
    } catch {
      // Fall back to the stored model parameters; createRun reports provider failures.
    }
  }

  const subagents =
    agent.subagents && typeof agent.subagents === 'object' ? agent.subagents : undefined;
  const subagentAgentConfigs = [];
  const subagentGraphConfigs = [];
  if (subagents?.enabled) {
    const explicitIds = Array.isArray(subagents.agent_ids) ? subagents.agent_ids : [];
    for (const childId of explicitIds) {
      if (typeof childId !== 'string' || !childId || seen.has(childId)) continue;
      const child = await db.getAgent({ id: childId });
      if (!child) continue;
      const built = await buildEvalRunAgent(req, child, signal, seen);
      if (built) subagentAgentConfigs.push(built);
    }
    const graphs = Array.isArray(subagents.graphs) ? subagents.graphs : [];
    for (const definition of graphs) {
      const memberIds = Array.isArray(definition?.agent_ids) ? definition.agent_ids : [];
      const memberConfigs = [];
      for (const memberId of memberIds) {
        if (typeof memberId !== 'string' || !memberId || seen.has(memberId)) continue;
        const member = await db.getAgent({ id: memberId });
        if (!member) continue;
        const built = await buildEvalRunAgent(req, member, signal, seen);
        if (built) memberConfigs.push(built);
      }
      if (memberConfigs.length > 0) {
        subagentGraphConfigs.push({ definition, memberConfigs });
      }
    }
  }

  return {
    ...agent,
    id: agentId,
    name: agent.name ?? agentId,
    provider,
    endpoint: provider,
    instructions: typeof agent.instructions === 'string' ? agent.instructions : '',
    model,
    model_parameters: modelParameters,
    tools: loaded?.tools ?? [],
    toolDefinitions: loaded?.toolDefinitions ?? [],
    toolRegistry: loaded?.toolRegistry,
    toolContextMap: loaded?.toolContextMap ?? {},
    dynamicToolContextMap: loaded?.dynamicToolContextMap ?? {},
    maxContextTokens: agent.maxContextTokens ?? 100000,
    recursion_limit: agent.recursion_limit,
    ...(subagents ? { subagents } : {}),
    ...(subagentAgentConfigs.length > 0 ? { subagentAgentConfigs } : {}),
    ...(subagentGraphConfigs.length > 0 ? { subagentGraphConfigs } : {}),
  };
}

async function runEvalAgentGraph({ req, agentId, agent, input, signal }) {
  const { createRun } = require('@librechat/api');
  const { GraphEvents, HumanMessage } = require('@librechat/agents');
  const primary = await buildEvalRunAgent(req, agent, signal, new Set());
  if (!primary) {
    throw new Error(`agent ${agentId} could not be initialized for graph execution`);
  }
  const messages = [new HumanMessage(input)];
  const steps = [];
  const handlers = {};
  if (GraphEvents?.ON_SUBAGENT_UPDATE) {
    handlers[GraphEvents.ON_SUBAGENT_UPDATE] = {
      handle: (_event, data) => {
        const memberId = data?.memberAgentId ?? data?.data?.agentId ?? data?.agentId;
        if (typeof memberId === 'string' && memberId) {
          steps.push({
            type: 'subagent',
            name: memberId,
            ...(typeof data?.phase === 'string' ? { result: data.phase } : {}),
          });
        }
      },
    };
  }
  const runId = `eval-${agentId}-${Date.now()}`;
  try {
    const run = await createRun({
      agents: [primary],
      messages,
      runId,
      signal,
      streaming: false,
      streamUsage: false,
      appConfig: req.config,
      user: req.user,
      requestBody: req.body,
      conversationId: req.body?.conversationId,
      customHandlers: handlers,
    });
    if (!run || typeof run.processStream !== 'function') {
      throw new Error(`agent ${agentId} graph transport did not return a runnable graph`);
    }
    await run.processStream(
      { messages },
      {
        configurable: { thread_id: runId },
        recursionLimit:
          typeof agent?.recursion_limit === 'number' && agent.recursion_limit > 0
            ? agent.recursion_limit
            : 25,
        version: 'v2',
      },
    );
    return {
      output: extractEvalGraphOutput(run),
      ...(steps.length > 0 ? { steps } : {}),
    };
  } finally {
    try {
      cleanupMCPRequestContextForReq(req);
    } catch {
      // Best-effort request-scoped cleanup.
    }
  }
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
    loadAgentSkills: loadEvalAgentSkills,
    resolveHitl: resolveEvalHitl,
    runBackgroundTask: runEvalBackgroundTask,
    runAgentGraph: runEvalAgentGraph,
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
