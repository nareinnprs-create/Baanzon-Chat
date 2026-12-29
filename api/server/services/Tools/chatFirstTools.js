const { z } = require('zod');
const { tool } = require('@librechat/agents/langchain/tools');
const { logger, getTenantId } = require('@librechat/data-schemas');
const {
  Constants,
  CHAT_FIRST_ACTION_TOOL_NAMES,
  CHAT_FIRST_TOOL_NAMES,
  getChatFirstToolIdForToolName,
  getChatFirstToolMeta,
  isChatFirstToolName,
} = require('librechat-data-provider');
const {
  createConnectorService,
  createConnectorToolProvider,
  createResidencyEvaluator,
  resolveResidencyDeployment,
  createBrowserAgentService,
  createDiskBrowserArtifactStore,
  createPlaywrightBrowserEngine,
  resolveBrowserAgentSettings,
  createBrowserAgentTools,
  generateStudyPlan,
  generateStudyQuiz,
  generateStudyFlashcards,
  createOfficeAssist,
  createDeepResearchLlm,
  createAudioOverviewLlm,
  generateAudioOverviewScript,
  synthesizeAudioOverview,
  prepareImageEditRequest,
  editImage,
  createImageEditProviderFromEnv,
  createGeneratedImageLoader,
  ImageEditError,
  resolveResearchTemplate,
  createDataLabPythonRunner,
  capToolResult,
  createChatFirstActionHandlers,
  createRateLimiter,
  recordChatFirstAudit,
} = require('@librechat/api');
const {
  persistGeneratedImage,
  IMAGES_ROOT,
} = require('~/server/services/Images/persistGeneratedImage');
const { synthesize: synthesizeSpeech } = require('~/server/services/Voice/ttsLadder');
const db = require('~/models');

const toolIdFor = (toolName) => getChatFirstToolIdForToolName(toolName) ?? 'chat';
const ACTION_TOOL_NAME_SET = new Set(Object.values(CHAT_FIRST_ACTION_TOOL_NAMES));

function ok(toolName, title, summary, extra = {}) {
  const toolId = toolIdFor(toolName);
  const meta = getChatFirstToolMeta(toolId);
  return capToolResult(
    JSON.stringify({
      ok: true,
      toolId,
      toolName,
      title,
      summary,
      ...(meta?.route ? { url: meta.route } : {}),
      ...extra,
    }),
  );
}

function fail(toolName, message, code = 'TOOL_ERROR') {
  return capToolResult(
    JSON.stringify({
      ok: false,
      toolId: toolIdFor(toolName),
      toolName,
      error: message,
      code,
    }),
  );
}

const toolRateLimiter = createRateLimiter({
  limit: Math.max(Number(process.env.CHAT_FIRST_TOOL_RATE_LIMIT) || 60, 1),
  windowMs: 60_000,
});

function wrapToolInstance(instance, userId) {
  const originalInvoke = instance.invoke.bind(instance);
  return new Proxy(instance, {
    get(target, prop, receiver) {
      if (prop === 'invoke') {
        return async (input, config) => {
          const startedAt = Date.now();
          const decision = toolRateLimiter.check(userId);
          if (!decision.allowed) {
            const output = fail(
              instance.name,
              `Too many chat-first tool calls. Try again in ${Math.max(
                1,
                Math.ceil(decision.retryAfterMs / 1000),
              )}s.`,
              'RATE_LIMITED',
            );
            await recordChatFirstAudit(
              { logger },
              {
                userId,
                source: 'tool',
                toolId: toolIdFor(instance.name),
                toolName: instance.name,
                ok: false,
                code: 'RATE_LIMITED',
                durationMs: Date.now() - startedAt,
              },
            );
            return output;
          }
          try {
            const raw = await originalInvoke(input, config);
            const output = capToolResult(typeof raw === 'string' ? raw : JSON.stringify(raw));
            let ok = true;
            let code;
            try {
              const parsed = JSON.parse(output);
              if (parsed && parsed.ok === false) {
                ok = false;
                code = parsed.code;
              }
            } catch {
              // Non-JSON tool output is still considered completed.
            }
            await recordChatFirstAudit(
              { logger },
              {
                userId,
                source: 'tool',
                toolId: toolIdFor(instance.name),
                toolName: instance.name,
                ok,
                ...(code ? { code } : {}),
                durationMs: Date.now() - startedAt,
              },
            );
            return output;
          } catch (error) {
            await recordChatFirstAudit(
              { logger },
              {
                userId,
                source: 'tool',
                toolId: toolIdFor(instance.name),
                toolName: instance.name,
                ok: false,
                code: 'TOOL_ERROR',
                durationMs: Date.now() - startedAt,
              },
            );
            throw error;
          }
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function userIdOf(req, fallback) {
  return String(req?.user?._id?.toString?.() ?? req?.user?.id ?? fallback ?? '');
}

function parseDate(value) {
  if (value == null || value === '') {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function makeLlm(env) {
  const baseUrl = env.OPRAIZ_BASEURL;
  const apiKey = env.OPRAIZ_API_KEY;
  if (!baseUrl || !apiKey) {
    return undefined;
  }
  return createDeepResearchLlm({
    baseUrl,
    apiKey,
    model: env.STUDY_MODEL || 'baanzon-intelligence',
    maxTokens: 2500,
    timeoutMs: 25000,
  });
}

const studyLlm = makeLlm(process.env);
const officeLlm = makeLlm(process.env);
const audioLlm =
  process.env.OPRAIZ_BASEURL && process.env.OPRAIZ_API_KEY
    ? createAudioOverviewLlm({
        baseUrl: process.env.OPRAIZ_BASEURL,
        apiKey: process.env.OPRAIZ_API_KEY,
        model: process.env.AUDIO_OVERVIEWS_MODEL || 'baanzon-intelligence',
      })
    : undefined;

const residencyEvaluator =
  typeof createResidencyEvaluator === 'function'
    ? createResidencyEvaluator({
        listPolicies: (tenantId) =>
          typeof db.listEnterprisePolicies === 'function'
            ? db.listEnterprisePolicies('data_residency', tenantId)
            : Promise.resolve([]),
        getDeployment: () => resolveResidencyDeployment(undefined, process.env),
      })
    : null;
const connectorService = createConnectorService({
  store: db,
  env: process.env,
  ...(residencyEvaluator
    ? {
        residencyCheck: async ({ userId, provider }) => {
          let tenantId;
          try {
            const user =
              typeof db.findUser === 'function' ? await db.findUser({ _id: userId }) : null;
            tenantId = user?.tenantId;
          } catch {
            return { ok: false, code: 'residency_unavailable', reason: 'tenant_lookup_failed' };
          }
          return residencyEvaluator({ userId, tenantId, provider });
        },
      }
    : {}),
});
const connectorProvider = createConnectorToolProvider({ service: connectorService });

const browserSettings = resolveBrowserAgentSettings(undefined, process.env);
const browserService = createBrowserAgentService({
  store: {
    createBrowserRun: db.createBrowserRun,
    getBrowserRun: db.getBrowserRun,
    listBrowserRuns: db.listBrowserRuns,
    markBrowserRunRunning: db.markBrowserRunRunning,
    approveBrowserRun: db.approveBrowserRun,
    rejectBrowserRun: db.rejectBrowserRun,
    cancelBrowserRun: db.cancelBrowserRun,
    updateBrowserRunStep: db.updateBrowserRunStep,
    completeBrowserRun: db.completeBrowserRun,
  },
  engine: createPlaywrightBrowserEngine(),
  artifacts: createDiskBrowserArtifactStore(browserSettings.screenshotDir),
});

let cachedActionHandlers = null;

let ragRuntimeCache;

function buildRagRuntime() {
  if (ragRuntimeCache !== undefined) {
    return ragRuntimeCache;
  }
  try {
    const rag = require('@librechat/api');
    if (
      typeof rag.createRagRuntime !== 'function' ||
      typeof rag.InMemoryVectorStore !== 'function' ||
      typeof rag.createRagIntegration !== 'function'
    ) {
      ragRuntimeCache = null;
      return ragRuntimeCache;
    }
    const mongoose = require('mongoose');
    const maxCollections = rag.RAG_DEFAULTS?.inMemoryMaxCollections;
    const maxChunks = rag.RAG_DEFAULTS?.inMemoryMaxChunks;
    const memoryStore = new rag.InMemoryVectorStore({ maxCollections, maxChunks });
    const useMemory = (process.env.RAG_VECTOR_STORE || '').toLowerCase() === 'memory';
    const mongoStore =
      !useMemory && typeof rag.MongoVectorStore === 'function'
        ? new rag.MongoVectorStore({
            collection: () =>
              mongoose.connection.db.collection(rag.DEFAULT_MONGO_VECTOR_COLLECTION),
            maxCollections,
            maxChunks,
          })
        : null;
    const active = () =>
      mongoStore != null && mongoose.connection?.db != null ? mongoStore : memoryStore;
    const vectorStore = {
      upsertChunk: (collectionId, chunk) => active().upsertChunk(collectionId, chunk),
      upsertChunks: (collectionId, chunks) => active().upsertChunks(collectionId, chunks),
      semanticSearch: (collectionId, query, limit) =>
        active().semanticSearch(collectionId, query, limit),
      deleteDocument: (collectionId, documentId) =>
        active().deleteDocument(collectionId, documentId),
      deleteCollection: (collectionId) => active().deleteCollection(collectionId),
      countChunks: (collectionId) => active().countChunks(collectionId),
      applyLimits: (options) => active().applyLimits?.(options),
    };
    const integration = rag.createRagIntegration({ vectorStore });
    ragRuntimeCache = rag.createRagRuntime(
      {
        knowledgeMethods: db,
        vectorStore,
        ...(integration.semantic ? { semantic: integration.semantic } : {}),
        ...(integration.embedder ? { embedder: integration.embedder } : {}),
        ...(integration.reranker ? { reranker: integration.reranker } : {}),
      },
      {},
    );
  } catch (error) {
    logger.warn('[chatFirstTools] RAG runtime unavailable:', error?.message);
    ragRuntimeCache = null;
  }
  return ragRuntimeCache;
}

async function webSearchService({ query, limit, userId, req }) {
  try {
    const { createSearchTool } = require('@librechat/agents');
    const { loadWebSearchAuth, resolveWebSearchSSRFAgents } = require('@librechat/api');
    const { loadAuthValues } = require('~/server/services/Tools/credentials');
    const webSearchConfig = req?.config?.webSearch;
    const auth = await loadWebSearchAuth({ userId, loadAuthValues, webSearchConfig });
    if (!auth?.authenticated) {
      return {
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'Web search is not configured on this deployment.',
      };
    }
    const { httpAgent, httpsAgent } = resolveWebSearchSSRFAgents(
      auth.authResult,
      webSearchConfig?.allowedAddresses,
    );
    const searchTool = createSearchTool({
      ...auth.authResult,
      httpAgent,
      httpsAgent,
      logger,
    });
    const output = await searchTool.invoke({ query });
    let raw = output;
    if (typeof output === 'string') {
      try {
        raw = JSON.parse(output);
      } catch {
        raw = { results: [{ title: 'Search result', url: '', snippet: output.slice(0, 2000) }] };
      }
    }
    const data = raw?.data ?? raw;
    if (Array.isArray(data?.organic)) {
      return {
        results: data.organic.slice(0, limit).map((item) => ({
          title: item?.title ?? '',
          url: item?.link ?? item?.url ?? '',
          snippet: item?.snippet ?? item?.description ?? '',
        })),
      };
    }
    if (Array.isArray(data?.results)) {
      return { results: data.results.slice(0, limit) };
    }
    if (Array.isArray(data?.items)) {
      return { results: data.items.slice(0, limit) };
    }
    return { results: Array.isArray(data) ? data.slice(0, limit) : [] };
  } catch (error) {
    return {
      ok: false,
      code: 'SEARCH_FAILED',
      summary: error?.message || 'Web search failed.',
    };
  }
}

async function fileSearchService({ query, fileIds, limit, userId }) {
  try {
    const ragUrl = process.env.RAG_API_URL;
    if (!ragUrl) {
      return {
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'File search is not configured on this deployment.',
      };
    }
    const { generateShortLivedToken } = require('@librechat/api');
    const jwtToken = generateShortLivedToken(userId);
    if (!jwtToken) {
      return { ok: false, code: 'SEARCH_FAILED', summary: 'Could not authenticate file search.' };
    }
    const filter =
      Array.isArray(fileIds) && fileIds.length > 0
        ? { file_id: { $in: fileIds }, user: userId }
        : { user: userId };
    const files = (await db.getFiles(filter, null, { text: 0 })) ?? [];
    const targets = files.slice(0, 20);
    const results = [];
    for (const file of targets) {
      try {
        const response = await fetch(`${ragUrl.replace(/\/+$/, '')}/query`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${jwtToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ file_id: file.file_id, query, k: limit || 5 }),
        });
        if (!response.ok) {
          continue;
        }
        const data = await response.json();
        for (const entry of Array.isArray(data) ? data : []) {
          const docInfo = Array.isArray(entry) ? entry[0] : entry;
          const distance = Array.isArray(entry) ? entry[1] : 0;
          results.push({
            filename: file.filename,
            fileId: file.file_id,
            content: docInfo?.page_content ?? '',
            distance,
            page: Number.isInteger(docInfo?.metadata?.page) ? docInfo.metadata.page + 1 : null,
          });
        }
      } catch {
        // Skip a file that the RAG API cannot query; other files still return.
      }
    }
    results.sort((a, b) => Number(a.distance) - Number(b.distance));
    return { results: results.slice(0, limit || 5) };
  } catch (error) {
    return {
      ok: false,
      code: 'FILE_SEARCH_FAILED',
      summary: error?.message || 'File search failed.',
    };
  }
}

const CODE_LANGUAGE_ALIASES = {
  python: 'py',
  python3: 'py',
  javascript: 'js',
  node: 'js',
  nodejs: 'js',
  typescript: 'ts',
  rust: 'rs',
  golang: 'go',
  shell: 'bash',
  sh: 'bash',
  'c++': 'cpp',
};
const SUPPORTED_CODE_LANGUAGES = new Set([
  'py',
  'js',
  'ts',
  'c',
  'cpp',
  'java',
  'php',
  'rs',
  'go',
  'd',
  'f90',
  'r',
  'bash',
]);

function isCodeExecutionConfigured() {
  return Boolean(
    process.env.LIBRECHAT_CODE_BASEURL?.trim() ||
      process.env.BAANZON_CODE_BASEURL?.trim() ||
      process.env.BAANZON_CODE_BASEURL_STATEFUL?.trim() ||
      process.env.BAANZON_CODE_API_KEY?.trim() ||
      process.env.CODEAPI_AUTH_PROVIDER === 'librechat-jwt' ||
      process.env.CODEAPI_AUTH_PROVIDER === 'both' ||
      /^(1|true|yes|on)$/i.test(String(process.env.CODEAPI_JWT_ENABLED || '').trim()),
  );
}

function parseCodeToolOutput(raw) {
  let text = '';
  if (typeof raw === 'string') {
    text = raw;
  } else if (typeof raw?.content === 'string') {
    text = raw.content;
  } else if (Array.isArray(raw) && typeof raw[0] === 'string') {
    text = raw[0];
  }
  let stdout = '';
  let stderr = '';
  let rest = text;
  let sawHeader = false;
  if (rest.startsWith('stdout:\n')) {
    rest = rest.slice('stdout:\n'.length);
    sawHeader = true;
  } else if (rest.startsWith('stdout: Empty.')) {
    const newline = rest.indexOf('\n');
    rest = newline === -1 ? '' : rest.slice(newline + 1);
    sawHeader = true;
  }
  if (sawHeader) {
    if (rest.startsWith('stderr:\n')) {
      stderr = rest.slice('stderr:\n'.length);
    } else {
      const stderrIndex = rest.indexOf('\nstderr:\n');
      if (stderrIndex === -1) {
        stdout = rest;
      } else {
        stdout = rest.slice(0, stderrIndex);
        stderr = rest.slice(stderrIndex + '\nstderr:\n'.length);
      }
    }
  } else {
    stdout = rest;
  }
  const stripReminder = (value) =>
    value
      .replace(
        /\n?Note: \/tmp files are same-call scratch only and were not persisted; use \/mnt\/data for files needed later\.\s*$/,
        '',
      )
      .trimEnd();
  return { stdout: stripReminder(stdout), stderr: stripReminder(stderr), exitCode: 0 };
}

async function runCodeService({ code, language, input, userId, req }) {
  try {
    const source = String(code ?? '').trim();
    if (!source) {
      return { ok: false, code: 'VALIDATION', summary: 'Provide code to run.' };
    }
    if (!isCodeExecutionConfigured()) {
      return {
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'Code execution sandbox is not configured on this deployment.',
      };
    }
    const rawLanguage = String(language ?? 'py')
      .trim()
      .toLowerCase();
    const lang = rawLanguage ? (CODE_LANGUAGE_ALIASES[rawLanguage] ?? rawLanguage) : 'py';
    if (!SUPPORTED_CODE_LANGUAGES.has(lang)) {
      return {
        ok: false,
        code: 'VALIDATION',
        summary: `Unsupported language "${language}".`,
      };
    }
    const api = require('@librechat/api');
    const { createCodeExecutionTool } = require('@librechat/agents');
    if (
      typeof api.resolveCodeExecutionContext !== 'function' ||
      typeof api.codeExecutionAuthHeaders !== 'function' ||
      typeof api.getCodeApiAuthHeaders !== 'function' ||
      typeof createCodeExecutionTool !== 'function'
    ) {
      return {
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'Code execution sandbox is not configured on this deployment.',
      };
    }
    const context = api.resolveCodeExecutionContext({
      statefulSessions: false,
      userId,
      conversationId: req?.body?.conversationId,
    });
    const configuredBaseUrl = (
      process.env.LIBRECHAT_CODE_BASEURL ||
      process.env.BAANZON_CODE_BASEURL ||
      ''
    )
      .trim()
      .replace(/\/+$/, '');
    const codeTool = createCodeExecutionTool({
      user_id: userId,
      files: [],
      authHeaders: () =>
        api.codeExecutionAuthHeaders(
          (bridgeWorkerId) => api.getCodeApiAuthHeaders(req, bridgeWorkerId),
          context,
        ),
      ...context,
      ...(configuredBaseUrl ? { baseUrl: configuredBaseUrl } : {}),
    });
    const args = Array.isArray(input) ? input.map((value) => String(value)) : undefined;
    const raw = await codeTool.invoke({
      lang,
      code: source,
      ...(args ? { args } : {}),
    });
    return parseCodeToolOutput(raw);
  } catch (error) {
    return {
      ok: false,
      code: 'CODE_EXECUTION_FAILED',
      summary: error?.message || 'Code execution failed.',
    };
  }
}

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

function isMcpOAuthRequired(error, serverConfig) {
  const code = String(error?.code ?? error?.name ?? '').toLowerCase();
  const message = String(error?.message ?? error ?? '').toLowerCase();
  if (code.includes('oauth') || code.includes('reauth') || code.includes('unauthor')) {
    return true;
  }
  if (
    message.includes('oauth') ||
    message.includes('authentication required') ||
    message.includes('not authenticated') ||
    message.includes('unauthorized') ||
    message.includes('needs auth') ||
    message.includes('requires auth') ||
    message.includes('connect your account')
  ) {
    return true;
  }
  return Boolean(serverConfig?.requiresOAuth === true && !error?.message);
}

function mcpOAuthHandoff(serverName, toolName, detail) {
  const oauthUrl = `/mcp?server=${encodeURIComponent(serverName)}&connect=oauth`;
  const guidance = `${serverName} needs you to connect your account before running ${toolName}. Open MCP settings (${oauthUrl}) to authorize it, then try again.`;
  return {
    ok: false,
    code: 'OAUTH_REQUIRED',
    summary: detail ? `${guidance} (${detail})` : guidance,
    error: guidance,
    oauth_url: oauthUrl,
    oauthUrl,
    serverName,
    toolName,
    action: 'open_mcp',
    url: oauthUrl,
  };
}

async function runMcpToolService({ userId, serverName, toolName, args, req }) {
  try {
    const api = require('@librechat/api');
    const mcpService = require('~/server/services/MCP');
    const { createOpenIDSessionTokenProvider } = require('~/server/services/OpenIDSessionRefresh');
    const { getMCPRequestContext } = require('~/server/services/MCPRequestContext');
    const { getMCPServerTools } = require('~/server/services/Config');
    const requestUser = req?.user ?? {};
    const user =
      typeof api.createSafeUser === 'function' && (requestUser.id || requestUser._id)
        ? api.createSafeUser(requestUser)
        : { id: userId, role: requestUser.role };
    if (!user?.id) {
      user.id = userId;
    }
    const mcpPermissionContext =
      typeof mcpService.createMCPPermissionContext === 'function'
        ? mcpService.createMCPPermissionContext(req)
        : undefined;
    if (mcpPermissionContext) {
      const allowed = await mcpPermissionContext.canUseServers(user);
      if (!allowed) {
        return {
          ok: false,
          code: 'FORBIDDEN',
          summary: 'You do not have permission to use MCP servers.',
        };
      }
    }
    const configs = await mcpService.resolveAllMcpConfigs(userId, user);
    const normalize =
      typeof api.normalizeServerName === 'function' ? api.normalizeServerName : null;
    let resolvedServerName = configs?.[serverName] ? serverName : undefined;
    if (!resolvedServerName && normalize) {
      const normalizedTarget = normalize(serverName);
      resolvedServerName = Object.keys(configs ?? {}).find(
        (name) => normalize(name) === normalizedTarget,
      );
    }
    if (!resolvedServerName) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        summary: `MCP server "${serverName}" is not configured.`,
      };
    }
    const serverConfig = configs[resolvedServerName];
    if (typeof api.findShadowedServerNames === 'function') {
      const shadowed = api.findShadowedServerNames(Object.keys(configs ?? {}));
      if (shadowed?.has?.(resolvedServerName)) {
        return {
          ok: false,
          code: 'MCP_ERROR',
          summary: `MCP server "${resolvedServerName}" is shadowed by a name collision.`,
        };
      }
    }
    let userMCPAuthMap;
    if (serverConfig?.customUserVars && typeof api.getUserMCPAuthMap === 'function') {
      userMCPAuthMap = await api.getUserMCPAuthMap({
        userId,
        servers: [resolvedServerName],
        findPluginAuthsByKeys: db.findPluginAuthsByKeys,
      });
    }
    let availableTools;
    try {
      availableTools = await getMCPServerTools(userId, resolvedServerName, serverConfig);
    } catch (error) {
      logger.warn('[chatFirstTools] Could not load cached MCP tools:', error?.message);
    }
    const res = req?.res ?? fakeMcpResponse();
    const oboIdentityContext =
      typeof api.createAuthIdentityContext === 'function'
        ? api.createAuthIdentityContext({ user: requestUser, tenantId: getTenantId?.() })
        : undefined;
    const upstreamTokenProvider = createOpenIDSessionTokenProvider({
      req,
      res,
      user: requestUser,
      identityContext: oboIdentityContext,
      tokenPreference: 'access_token',
    });
    const requestScopedConnections = getMCPRequestContext(req, res);
    const toolInstance = await mcpService.createMCPTool({
      res,
      mcpPermissionContext,
      user,
      provider: 'agents',
      userMCPAuthMap,
      availableTools,
      requestBody: req?.body ?? {},
      requestScopedConnections,
      config: serverConfig,
      upstreamTokenProvider,
      oboIdentityContext,
      serverName: resolvedServerName,
      toolKey: `${toolName}${Constants.mcp_delimiter}${normalize ? normalize(resolvedServerName) : resolvedServerName}`,
    });
    if (!toolInstance) {
      if (serverConfig?.requiresOAuth === true || serverConfig?.oauth) {
        return mcpOAuthHandoff(
          resolvedServerName,
          toolName,
          'MCP server requires account authorization',
        );
      }
      return {
        ok: false,
        code: 'MCP_ERROR',
        summary: `MCP tool "${toolName}" is not available on server "${resolvedServerName}".`,
      };
    }
    const result = await toolInstance.invoke(args ?? {}, {
      metadata: {},
      configurable: {
        user: requestUser,
        user_id: userId,
        userMCPAuthMap,
        requestBody: req?.body ?? {},
      },
    });
    return { result };
  } catch (error) {
    if (isMcpOAuthRequired(error)) {
      return mcpOAuthHandoff(serverName, toolName, error?.message);
    }
    return {
      ok: false,
      code: 'MCP_TOOL_ERROR',
      summary: error?.message || 'MCP tool failed.',
    };
  }
}

function mcpControllerGetter(name) {
  return () => {
    try {
      const controllers = require('~/server/controllers/mcp');
      return typeof controllers[name] === 'function' ? controllers[name] : undefined;
    } catch (error) {
      logger.warn('[chatFirstTools] MCP controller unavailable:', error?.message);
      return undefined;
    }
  };
}

function actionServices() {
  const services = {
    persistGeneratedImage,
    webSearch: webSearchService,
    fileSearch: fileSearchService,
    runCode: runCodeService,
    runMcpTool: runMcpToolService,
  };
  Object.defineProperty(services, 'ragRuntime', {
    enumerable: true,
    get: () => buildRagRuntime(),
  });
  Object.defineProperty(services, 'getMCPServersList', {
    enumerable: true,
    configurable: true,
    get: mcpControllerGetter('getMCPServersList'),
  });
  Object.defineProperty(services, 'getMCPTools', {
    enumerable: true,
    configurable: true,
    get: mcpControllerGetter('getMCPTools'),
  });
  try {
    const schedules = require('~/server/services/Schedules');
    if (typeof schedules.getLimits === 'function') {
      services.getLimits = schedules.getLimits;
    }
    if (typeof schedules.fireScheduleNow === 'function') {
      services.fireScheduleNow = schedules.fireScheduleNow;
    }
    if (typeof schedules.deleteScheduleForOwner === 'function') {
      services.deleteScheduleForOwner = schedules.deleteScheduleForOwner;
    }
    if (typeof schedules.isUserDeleting === 'function') {
      services.isUserDeleting = schedules.isUserDeleting;
    }
  } catch (error) {
    logger.warn('[chatFirstTools] schedule services unavailable:', error?.message);
  }
  services.resolveDefaultAgentId = async (ctx) => {
    if (process.env.CHAT_FIRST_DEFAULT_AGENT_ID) {
      return process.env.CHAT_FIRST_DEFAULT_AGENT_ID;
    }
    try {
      if (typeof db.getAgents === 'function') {
        const agents = await db.getAgents({ author: ctx?.userId });
        const first = Array.isArray(agents) ? agents[0] : null;
        return String(first?.id ?? first?._id?.toString?.() ?? '');
      }
    } catch {
      // Fall through to empty id; the action returns a clear validation error.
    }
    return '';
  };
  return services;
}

function getActionHandlers() {
  if (cachedActionHandlers != null) {
    return cachedActionHandlers;
  }
  if (typeof createChatFirstActionHandlers !== 'function') {
    cachedActionHandlers = {};
    return cachedActionHandlers;
  }
  cachedActionHandlers = createChatFirstActionHandlers({
    db,
    env: process.env,
    services: actionServices(),
  });
  return cachedActionHandlers;
}

function actionToolInstances(userId, req, wanted) {
  const handlers = getActionHandlers();
  const instances = [];
  for (const [toolName, handler] of Object.entries(handlers)) {
    if (!wanted.has(toolName)) {
      continue;
    }
    const toolId = getChatFirstToolIdForToolName(toolName);
    const meta = toolId ? getChatFirstToolMeta(toolId) : undefined;
    instances.push(
      tool(
        async (input) => {
          try {
            const result = await handler(input ?? {}, {
              userId,
              req,
              body: req?.body ?? {},
              env: process.env,
              now: () => new Date(),
            });
            if (result && result.ok === false) {
              const failure = JSON.parse(
                fail(
                  toolName,
                  result.summary || result.error || 'Action failed.',
                  result.code || 'TOOL_ERROR',
                ),
              );
              if (result.code === 'OAUTH_REQUIRED' || result.oauth_url || result.oauthUrl) {
                const oauthUrl = result.oauth_url || result.oauthUrl || '/mcp';
                failure.oauth_url = oauthUrl;
                failure.oauthUrl = oauthUrl;
                failure.action = 'open_mcp';
                failure.url = oauthUrl;
                if (result.serverName) {
                  failure.data = {
                    serverName: result.serverName,
                    toolName: result.toolName || toolName,
                    oauthUrl,
                    action: 'open_mcp',
                  };
                }
              }
              if (result.clientAction) {
                failure.clientAction = result.clientAction;
              }
              return capToolResult(JSON.stringify(failure));
            }
            return capToolResult(
              JSON.stringify({
                ok: true,
                toolId,
                toolName,
                title: result?.title || meta?.fallbackTitle || 'Result',
                summary: result?.summary || 'Completed.',
                ...(result?.data !== undefined ? { data: result.data } : {}),
                ...(result?.url || meta?.route ? { url: result?.url || meta?.route } : {}),
                ...(result?.clientAction ? { clientAction: result.clientAction } : {}),
              }),
            );
          } catch (error) {
            logger.error(`[chatFirstTools] ${toolName} failed:`, error);
            return fail(toolName, error?.message || 'Action failed.', error?.code || 'TOOL_ERROR');
          }
        },
        {
          name: toolName,
          description: meta?.fallbackDescription || `Run ${toolName}`,
          schema: z.object({}).passthrough(),
        },
      ),
    );
  }
  return instances;
}

function studyTools(userId) {
  return [
    tool(
      async ({ topic, title, sourceText, includeQuiz = true, includeFlashcards = true }) => {
        try {
          const cleanTopic = String(topic ?? '').trim();
          if (!cleanTopic) {
            return fail(CHAT_FIRST_TOOL_NAMES.studyCreateSet, 'A topic is required.', 'VALIDATION');
          }
          const plan = await generateStudyPlan({ topic: cleanTopic, sourceText, llm: studyLlm });
          const quizzes = includeQuiz
            ? [
                await generateStudyQuiz({
                  topic: cleanTopic,
                  sourceText,
                  plan,
                  count: 6,
                  llm: studyLlm,
                }),
              ]
            : [];
          const flashcards = includeFlashcards
            ? await generateStudyFlashcards({
                topic: cleanTopic,
                sourceText,
                plan,
                count: 8,
                llm: studyLlm,
              })
            : [];
          const created = await db.createStudySet({
            userId,
            title: title || plan.title,
            topic: cleanTopic,
            sourceType: sourceText ? 'notes' : 'topic',
            sourceText,
            plan,
            quizzes,
            flashcards,
          });
          const setId = String(created?.id ?? created?._id ?? '');
          return ok(
            CHAT_FIRST_TOOL_NAMES.studyCreateSet,
            created?.title ?? plan.title,
            `Created a study set with ${plan.steps?.length ?? 0} plan steps, ${quizzes.length} quiz and ${flashcards.length} flashcards.`,
            {
              data: {
                setId,
                steps: plan.steps?.length ?? 0,
                quizCount: quizzes.length,
                flashcardCount: flashcards.length,
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] study_create_set failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.studyCreateSet, 'Could not create the study set.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.studyCreateSet,
        description:
          'Create a Study Mode set with a study plan, quiz and flashcards from a topic or notes.',
        schema: z.object({
          topic: z.string().min(1).describe('Topic to study.'),
          title: z.string().optional().describe('Optional study set title.'),
          sourceText: z.string().optional().describe('Notes or source material.'),
          includeQuiz: z.boolean().optional().describe('Generate a quiz (default true).'),
          includeFlashcards: z.boolean().optional().describe('Generate flashcards (default true).'),
        }),
      },
    ),
    tool(
      async ({ limit }) => {
        try {
          const sets = await db.listStudySets(userId);
          const sliced = sets.slice(0, Math.min(Math.max(Number(limit) || 10, 1), 50));
          return ok(
            CHAT_FIRST_TOOL_NAMES.studyListSets,
            'Study sets',
            `Found ${sliced.length} study set(s).`,
            {
              data: {
                sets: sliced.map((set) => ({
                  id: String(set.id ?? set._id ?? ''),
                  title: set.title,
                  topic: set.topic,
                  mastery: set.progress?.mastery ?? 0,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] study_list_sets failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.studyListSets, 'Could not list study sets.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.studyListSets,
        description: "List the user's Study Mode sets.",
        schema: z.object({
          limit: z.number().int().min(1).max(50).optional(),
        }),
      },
    ),
  ];
}

function taskTools(userId, req) {
  const defaultTimezone = String(req?.body?.timezone || 'UTC');
  return [
    tool(
      async ({ title, notes, dueAt, remindAt, priority, recurrence, timezone }) => {
        try {
          const cleanTitle = String(title ?? '').trim();
          if (!cleanTitle) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.taskCreate,
              'A task title is required.',
              'VALIDATION',
            );
          }
          const created = await db.createTask({
            user: userId,
            title: cleanTitle,
            notes,
            dueAt: parseDate(dueAt),
            remindAt: parseDate(remindAt),
            recurrence: recurrence ?? { frequency: 'none' },
            priority: priority ?? 'medium',
            status: 'open',
            timezone: timezone || defaultTimezone,
            conversationId: req?.body?.conversationId,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.taskCreate,
            created.title,
            `Task created${created.dueAt ? ` for ${new Date(created.dueAt).toISOString()}` : ''}.`,
            { data: { taskId: String(created.id ?? created._id ?? ''), task: created } },
          );
        } catch (error) {
          logger.error('[chatFirstTools] task_create failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.taskCreate, 'Could not create the task.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.taskCreate,
        description: 'Create a task or reminder for the user.',
        schema: z.object({
          title: z.string().min(1),
          notes: z.string().optional(),
          dueAt: z.string().optional(),
          remindAt: z.string().optional(),
          priority: z.enum(['low', 'medium', 'high']).optional(),
          recurrence: z
            .object({
              frequency: z.enum(['none', 'daily', 'weekly', 'monthly', 'custom']),
              interval: z.number().int().min(1).max(365).optional(),
              daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
              dayOfMonth: z.number().int().min(1).max(31).optional(),
            })
            .optional(),
          timezone: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ status, limit }) => {
        try {
          const tasks = await db.listTasks(userId, {
            ...(status ? { status } : {}),
            limit: limit ?? 25,
          });
          return ok(CHAT_FIRST_TOOL_NAMES.taskList, 'Tasks', `Found ${tasks.length} task(s).`, {
            data: {
              tasks: tasks.map((task) => ({
                id: task.id,
                title: task.title,
                status: task.status,
                priority: task.priority,
                dueAt: task.dueAt ?? null,
                remindAt: task.remindAt ?? null,
              })),
            },
          });
        } catch (error) {
          logger.error('[chatFirstTools] task_list failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.taskList, 'Could not list tasks.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.taskList,
        description: "List the user's tasks and reminders.",
        schema: z.object({
          status: z.enum(['open', 'completed']).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        }),
      },
    ),
    tool(
      async ({ taskId, completed = true }) => {
        try {
          const updated = await db.completeTask(String(taskId), userId, completed !== false);
          if (!updated) {
            return fail(CHAT_FIRST_TOOL_NAMES.taskComplete, 'Task not found.', 'NOT_FOUND');
          }
          return ok(
            CHAT_FIRST_TOOL_NAMES.taskComplete,
            updated.title,
            completed !== false ? 'Task marked completed.' : 'Task reopened.',
            { data: { taskId: updated.id, status: updated.status } },
          );
        } catch (error) {
          logger.error('[chatFirstTools] task_complete failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.taskComplete, 'Could not update the task.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.taskComplete,
        description: 'Complete or reopen a task.',
        schema: z.object({
          taskId: z.string().min(1),
          completed: z.boolean().optional(),
        }),
      },
    ),
  ];
}

function officeTools(userId) {
  const assist = createOfficeAssist({ llm: officeLlm });
  return [
    tool(
      async ({ kind, title, prompt }) => {
        try {
          const cleanPrompt = String(prompt ?? '').trim();
          if (!cleanPrompt) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
              'A prompt is required.',
              'VALIDATION',
            );
          }
          const generated = await assist({ kind, action: 'generate', prompt: cleanPrompt });
          const kindLabel =
            { doc: 'Document', slides: 'Slides', sheet: 'Sheet' }[kind] || 'Document';
          const docTitle = title || `${kindLabel} - ${cleanPrompt.slice(0, 48)}`;
          const created = await db.createOfficeDocument({
            user: userId,
            kind,
            title: docTitle,
            content: generated.content,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
            created.title,
            `Created a ${kind} document.`,
            {
              data: {
                documentId: String(created.id ?? created._id ?? ''),
                kind,
                source: generated.source,
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] office_create_document failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.officeCreateDocument, 'Could not create the document.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
        description: 'Create a Docs, Slides or Sheets document from a prompt.',
        schema: z.object({
          kind: z.enum(['doc', 'slides', 'sheet']),
          title: z.string().optional(),
          prompt: z.string().min(1),
        }),
      },
    ),
    tool(
      async ({ kind, limit }) => {
        try {
          const docs = await db.listOfficeDocuments(userId, {
            ...(kind ? { kind } : {}),
            limit: limit ?? 20,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.officeListDocuments,
            'Office documents',
            `Found ${docs.length} document(s).`,
            {
              data: {
                documents: docs.map((doc) => ({
                  id: String(doc.id ?? doc._id ?? ''),
                  kind: doc.kind,
                  title: doc.title,
                  updatedAt: doc.updatedAt ?? null,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] office_list_documents failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.officeListDocuments, 'Could not list documents.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.officeListDocuments,
        description: "List the user's Office documents.",
        schema: z.object({
          kind: z.enum(['doc', 'slides', 'sheet']).optional(),
          limit: z.number().int().min(1).max(50).optional(),
        }),
      },
    ),
  ];
}

function audioTools(userId) {
  return [
    tool(
      async ({ prompt, title, style = 'conversational', length = 'short', language = 'en' }) => {
        try {
          const sourceText = String(prompt ?? '').trim();
          if (!sourceText) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
              'Source text or a topic is required.',
              'VALIDATION',
            );
          }
          const source = {
            title: title || sourceText.slice(0, 60),
            documents: [{ title: 'Prompt', text: sourceText }],
          };
          const script = await generateAudioOverviewScript(
            { source, style, length, language, title },
            { llm: audioLlm, llmTimeoutMs: 25000 },
          );
          const audio = await synthesizeAudioOverview(script, {
            synthesize: async ({ text, language: lang }) => {
              const result = await synthesizeSpeech(text, lang);
              return { buffer: result.buffer, mime: result.mime, engine: result.engine || 'tts' };
            },
            silentFallback: true,
          });
          const transcript = script.segments
            .map((segment) => `${segment.speaker === 'host' ? 'Host' : 'Guest'}: ${segment.text}`)
            .join('\n');
          const created = await db.createAudioOverview({
            user: userId,
            title: script.title,
            description: script.description,
            sourceType: 'paste',
            sourceId: null,
            sourceTitle: source.title,
            sourceText,
            style,
            length,
            language: script.language,
            status: 'ready',
            segments: audio.segments,
            sources: script.sources,
            transcript,
            audio: audio.buffer,
            audioMime: audio.mime,
            audioSize: audio.buffer.length,
            audioDurationMs: audio.durationMs,
            audioEngine: audio.engine,
            scriptEngine: script.engine,
            error: null,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
            script.title,
            `Created an audio overview (${Math.round(audio.durationMs / 1000)}s, ${script.segments.length} segments).`,
            {
              data: {
                overviewId: String(created?._id ?? created?.id ?? ''),
                durationMs: audio.durationMs,
                engine: audio.engine,
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] audio_overview_create failed:', error);
          return fail(
            CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
            'Could not create the audio overview.',
          );
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
        description: 'Create a two-voice Audio Overview from a topic or pasted text.',
        schema: z.object({
          prompt: z.string().min(1),
          title: z.string().optional(),
          style: z.enum(['conversational', 'educational', 'news', 'debate']).optional(),
          length: z.enum(['short', 'medium', 'long']).optional(),
          language: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ limit }) => {
        try {
          const rows = await db.listAudioOverviews(userId, { limit: limit ?? 10 });
          return ok(
            CHAT_FIRST_TOOL_NAMES.audioOverviewList,
            'Audio overviews',
            `Found ${rows.length} audio overview(s).`,
            {
              data: {
                overviews: rows.map((row) => ({
                  id: String(row._id ?? row.id ?? ''),
                  title: row.title,
                  status: row.status,
                  durationMs: row.audioDurationMs ?? null,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] audio_overview_list failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.audioOverviewList, 'Could not list audio overviews.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.audioOverviewList,
        description: "List the user's Audio Overviews.",
        schema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      },
    ),
  ];
}

function imageTools(userId, req) {
  const loader = createGeneratedImageLoader({ getFiles: db.getFiles, imagesRoot: IMAGES_ROOT });
  return [
    tool(
      async ({ prompt, operation = 'variation', sourceFileId, size, quality }) => {
        const provider = createImageEditProviderFromEnv();
        if (!provider) {
          return fail(
            CHAT_FIRST_TOOL_NAMES.imageEdit,
            'Image editing is not configured on this deployment. Open the Image Editor to use it once a provider key is added.',
            'NOT_CONFIGURED',
          );
        }
        try {
          const request = await prepareImageEditRequest(
            {
              operation,
              prompt,
              ...(sourceFileId ? { sourceFileId } : {}),
              ...(size ? { size } : {}),
              ...(quality ? { quality } : {}),
              count: 1,
              ...(req?.body?.conversationId ? { conversationId: req.body.conversationId } : {}),
            },
            { loadGeneratedImage: (fileId) => loader(userId, fileId) },
          );
          const result = await editImage(request, { provider });
          const first = result.images[0];
          let fileId = null;
          if (first) {
            const persisted = await persistGeneratedImage({
              db,
              userId,
              buffer: first.buffer,
              mime: first.mime,
              model: result.model,
              conversationId: request.conversationId,
            });
            fileId = persisted?.fileId ?? null;
          }
          return ok(
            CHAT_FIRST_TOOL_NAMES.imageEdit,
            'Image edited',
            `Created ${result.images.length} edited image(s).`,
            {
              data: {
                operation,
                model: result.model,
                provider: result.provider,
                fileId,
                images: result.images.length,
              },
            },
          );
        } catch (error) {
          if (error instanceof ImageEditError) {
            return fail(CHAT_FIRST_TOOL_NAMES.imageEdit, error.message, error.code);
          }
          logger.error('[chatFirstTools] image_edit failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.imageEdit, 'Image editing failed.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.imageEdit,
        description: 'Edit an image from a prompt and optional generated image file id.',
        schema: z.object({
          prompt: z.string().min(1),
          operation: z
            .enum([
              'inpaint',
              'remove_object',
              'outpaint',
              'replace_background',
              'upscale',
              'variation',
            ])
            .optional(),
          sourceFileId: z.string().optional(),
          size: z.enum(['auto', '1024x1024', '1536x1024', '1024x1536']).optional(),
          quality: z.enum(['auto', 'low', 'medium', 'high']).optional(),
        }),
      },
    ),
  ];
}

function collabTools(userId, req) {
  return [
    tool(
      async ({ limit }) => {
        try {
          const rooms = await db.listCollabRooms(userId, { limit: limit ?? 20 });
          return ok(
            CHAT_FIRST_TOOL_NAMES.collabListRooms,
            'Collaboration rooms',
            `Found ${rooms.length} room(s).`,
            {
              data: {
                rooms: rooms.map((room) => ({
                  id: String(room._id ?? room.id ?? ''),
                  name: room.name,
                  role:
                    room.owner === userId
                      ? 'owner'
                      : (room.members?.find((m) => m.userId === userId)?.role ?? 'viewer'),
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] collab_list_rooms failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.collabListRooms, 'Could not list rooms.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.collabListRooms,
        description: "List the user's collaboration rooms.",
        schema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      },
    ),
    tool(
      async ({ name, description, conversationId }) => {
        try {
          const cleanName = String(name ?? '').trim();
          if (!cleanName) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
              'A room name is required.',
              'VALIDATION',
            );
          }
          const room = await db.createCollabRoom(userId, {
            name: cleanName,
            description,
            conversationId: conversationId || req?.body?.conversationId || null,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
            room.name,
            'Created a collaboration room.',
            { data: { roomId: String(room._id ?? room.id ?? ''), name: room.name } },
          );
        } catch (error) {
          logger.error('[chatFirstTools] collab_create_room failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.collabCreateRoom, 'Could not create the room.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
        description: 'Create a collaboration room.',
        schema: z.object({
          name: z.string().min(1),
          description: z.string().optional(),
          conversationId: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ roomId, body }) => {
        try {
          const room = await db.getCollabRoomForUser(String(roomId), userId);
          if (!room) {
            return fail(CHAT_FIRST_TOOL_NAMES.collabAddComment, 'Room not found.', 'NOT_FOUND');
          }
          const comment = await db.createCollabComment(String(roomId), userId, {
            body: String(body ?? '').trim(),
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.collabAddComment,
            'Comment added',
            'Added a comment to the collaboration room.',
            {
              data: {
                roomId: String(roomId),
                commentId: String(comment._id ?? comment.id ?? ''),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] collab_add_comment failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.collabAddComment, 'Could not add the comment.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.collabAddComment,
        description: 'Add a comment to a collaboration room.',
        schema: z.object({
          roomId: z.string().min(1),
          body: z.string().min(1),
        }),
      },
    ),
  ];
}

function splitDelimitedLine(line, delimiter) {
  const out = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function parseDelimitedTable(text, explicitDelimiter) {
  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');
  if (lines.length === 0) {
    return null;
  }
  const first = lines[0];
  let delimiter = explicitDelimiter;
  if (!delimiter) {
    if (first.includes('\t')) {
      delimiter = '\t';
    } else if (first.includes(';') && !first.includes(',')) {
      delimiter = ';';
    } else {
      delimiter = ',';
    }
  }
  const headers = splitDelimitedLine(first, delimiter).map(
    (name, index) => name || `column_${index + 1}`,
  );
  const dataRows = lines.slice(1).map((line) => splitDelimitedLine(line, delimiter));
  return { headers, dataRows };
}

function analyzeDelimitedText(text, explicitDelimiter) {
  const parsed = parseDelimitedTable(text, explicitDelimiter);
  if (!parsed) {
    return null;
  }
  const { headers, dataRows } = parsed;
  const columns = headers.map((name, index) => {
    const raw = dataRows.map((row) => row[index] ?? '');
    const nonEmpty = raw.filter((value) => value !== '');
    const unique = new Set(nonEmpty).size;
    const numeric = nonEmpty.map((value) => Number(value));
    const isNumeric = nonEmpty.length > 0 && numeric.every((value) => Number.isFinite(value));
    const column = {
      name,
      type: isNumeric ? 'number' : 'string',
      nonEmpty: nonEmpty.length,
      missing: raw.length - nonEmpty.length,
      unique,
    };
    if (isNumeric) {
      const sum = numeric.reduce((acc, value) => acc + value, 0);
      column.min = Math.min(...numeric);
      column.max = Math.max(...numeric);
      column.sum = Number(sum.toFixed(6));
      column.mean = Number((sum / numeric.length).toFixed(6));
    }
    return column;
  });
  const preview = dataRows.slice(0, 5).map((row) =>
    headers.reduce((acc, name, index) => {
      acc[name] = row[index] ?? '';
      return acc;
    }, {}),
  );
  return { rows: dataRows.length, columns, preview };
}

const DATA_LAB_PYTHON_ANALYSIS = [
  'import json',
  'summary = {}',
  'for i, col in enumerate(COLUMNS):',
  '    vals = [row[i] for row in ROWS if i < len(row) and row[i] != ""]',
  '    nums = []',
  '    for v in vals:',
  '        try:',
  '            nums.append(float(v))',
  '        except Exception:',
  '            pass',
  '    entry = {"nonEmpty": len(vals), "missing": len(ROWS) - len(vals), "unique": len(set(vals))}',
  '    if vals and len(nums) == len(vals):',
  '        entry["type"] = "number"',
  '        entry["sum"] = round(sum(nums), 6)',
  '        entry["mean"] = round(sum(nums) / len(nums), 6)',
  '        entry["min"] = min(nums)',
  '        entry["max"] = max(nums)',
  '    else:',
  '        entry["type"] = "string"',
  '    summary[col] = entry',
  'print(json.dumps({"rows": len(ROWS), "columns": summary}))',
].join('\n');

function dataLabTools(userId, req) {
  return [
    tool(
      async ({ text, delimiter }) => {
        try {
          const cleanText = String(text ?? '').trim();
          if (!cleanText) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
              'CSV or text data is required.',
              'VALIDATION',
            );
          }
          const stats = analyzeDelimitedText(cleanText, delimiter);
          if (!stats) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
              'Could not find any rows to analyze.',
              'VALIDATION',
            );
          }
          const parsed = parseDelimitedTable(cleanText, delimiter);
          if (parsed && typeof createDataLabPythonRunner === 'function') {
            try {
              const runner = createDataLabPythonRunner(process.env);
              if (runner) {
                const pythonResult = await runner({
                  code: DATA_LAB_PYTHON_ANALYSIS,
                  userId,
                  table: { columns: parsed.headers, rows: parsed.dataRows },
                  req,
                });
                if (pythonResult && pythonResult.exitCode === 0 && pythonResult.stdout) {
                  let pythonSummary;
                  try {
                    const lastLine = pythonResult.stdout.trim().split('\n').pop();
                    pythonSummary = JSON.parse(lastLine);
                  } catch {
                    pythonSummary = undefined;
                  }
                  return ok(
                    CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
                    'Data analysis',
                    `Analyzed ${stats.rows} row(s) across ${stats.columns.length} column(s) with the Python sandbox.`,
                    {
                      data: {
                        ...stats,
                        ...(pythonSummary && typeof pythonSummary === 'object'
                          ? { pythonSummary }
                          : {}),
                        engine: 'python',
                        python: {
                          stdout: pythonResult.stdout,
                          stderr: pythonResult.stderr,
                          exitCode: pythonResult.exitCode,
                        },
                      },
                    },
                  );
                }
                logger.warn('[chatFirstTools] data_lab_analyze Python run failed; using CSV stats');
              }
            } catch (pythonError) {
              logger.warn(
                '[chatFirstTools] data_lab_analyze Python sandbox unavailable; using CSV stats:',
                pythonError?.message,
              );
            }
          }
          return ok(
            CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
            'Data analysis',
            `Analyzed ${stats.rows} row(s) across ${stats.columns.length} column(s).`,
            { data: { ...stats, engine: 'csv' } },
          );
        } catch (error) {
          logger.error('[chatFirstTools] data_lab_analyze failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze, 'Could not analyze the data.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
        description: 'Analyze CSV or delimited text and return column statistics and a preview.',
        schema: z.object({
          text: z.string().min(1).describe('CSV or delimited text to analyze.'),
          delimiter: z.string().optional().describe('Optional delimiter character.'),
        }),
      },
    ),
  ];
}

function deepResearchTools(userId) {
  return [
    tool(
      async ({ topic, templateId }) => {
        try {
          const cleanTopic = String(topic ?? '').trim();
          if (!cleanTopic) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
              'A research topic is required.',
              'VALIDATION',
            );
          }
          const template = resolveResearchTemplate(templateId);
          const steps = template.sections.map((section, index) => ({
            id: `step-${index + 1}`,
            title: section,
            query: `${cleanTopic}: ${section}`,
          }));
          const plan = {
            id: `plan-${require('crypto').randomUUID()}`,
            topic: cleanTopic,
            steps,
          };
          let runId = '';
          if (typeof db.createIndiaRecord === 'function') {
            try {
              const created = await db.createIndiaRecord(userId, 'deep_research_run', {
                topic: cleanTopic,
                templateId: template.id,
                status: 'plan_ready',
                plan,
                createdAt: new Date().toISOString(),
              });
              runId = String(created?.id ?? created?._id ?? '');
            } catch (persistError) {
              logger.warn(
                '[chatFirstTools] deep_research_create could not persist run:',
                persistError?.message,
              );
            }
          }
          const runUrl = runId
            ? `/deep-research?runId=${encodeURIComponent(runId)}`
            : `/deep-research?topic=${encodeURIComponent(cleanTopic)}`;
          return ok(
            CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
            `${template.label} research plan`,
            runId
              ? `Started a ${template.label} research run (${runId}) with ${steps.length} sections. Open Deep Research to run and track it.`
              : `Created a ${template.label} research plan with ${steps.length} sections.`,
            {
              data: {
                runId: runId || null,
                topic: cleanTopic,
                templateId: template.id,
                status: 'plan_ready',
                sections: template.sections,
                steps,
                plan,
              },
              url: runUrl,
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] deep_research_create failed:', error);
          return fail(
            CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
            'Could not create the research plan.',
          );
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
        description: 'Create a structured deep-research plan with sections for a topic.',
        schema: z.object({
          topic: z.string().min(1),
          templateId: z.string().optional(),
        }),
      },
    ),
  ];
}

function canvasTools(userId, req) {
  return [
    tool(
      async ({ prompt, title }) => {
        try {
          const cleanPrompt = String(prompt ?? '').trim();
          if (!cleanPrompt) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
              'Describe what the canvas draft should contain.',
              'VALIDATION',
            );
          }
          if (
            typeof db.createArtifact !== 'function' ||
            typeof db.createArtifactVersion !== 'function'
          ) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
              'Canvas storage is not configured on this deployment.',
              'NOT_CONFIGURED',
            );
          }
          const draftTitle = String(title ?? '').trim() || cleanPrompt.slice(0, 60);
          const conversationId =
            typeof req?.body?.conversationId === 'string' && req.body.conversationId.trim()
              ? req.body.conversationId.trim()
              : undefined;
          const created = await db.createArtifact({
            user: userId,
            title: draftTitle,
            type: 'document',
            ...(conversationId ? { conversationId } : {}),
            metadata: { source: 'chat_first', prompt: cleanPrompt },
          });
          const artifactId = String(created?._id ?? created?.id ?? '');
          if (!artifactId) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
              'Could not create the canvas document.',
            );
          }
          const canvasDocument = {
            title: draftTitle,
            blocks: [{ id: 'block-1', kind: 'markdown', text: cleanPrompt }],
          };
          await db.createArtifactVersion({
            artifactId,
            content: JSON.stringify(canvasDocument),
            language: 'canvas',
            createdBy: userId,
            expectedVersion: 0,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
            draftTitle,
            'Created a canvas document.',
            {
              data: {
                artifactId,
                draftId: artifactId,
                title: draftTitle,
                characters: cleanPrompt.length,
              },
              url: `/canvas?artifactId=${encodeURIComponent(artifactId)}`,
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] canvas_create_draft failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.canvasCreateDraft, 'Could not create the draft.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
        description: 'Create a long-form Canvas draft from a prompt.',
        schema: z.object({
          prompt: z.string().min(1),
          title: z.string().optional(),
        }),
      },
    ),
  ];
}

function voiceTools(_userId) {
  return [
    tool(
      async ({ topic }) => {
        try {
          const cleanTopic = String(topic ?? '').trim();
          return ok(
            CHAT_FIRST_TOOL_NAMES.voiceOpenGuide,
            'Voice',
            cleanTopic
              ? `Open Voice to start a spoken conversation about ${cleanTopic.slice(0, 80)}.`
              : 'Open Voice to start a spoken conversation with Diya.',
            {
              data: {
                topic: cleanTopic || null,
                modes: ['voice-conversation'],
                capabilities: [
                  'Browser speech recognition for your speech (Web Speech API)',
                  'Spoken replies through the browser speech synthesizer',
                  'Camera or screen visual sharing in live voice sessions',
                  'Conversations are saved through the normal chat pipeline',
                ],
                requiresBrowserSupport: true,
                tips: [
                  'Allow microphone access when prompted.',
                  'Use a browser with speech recognition and speech synthesis support.',
                  'Share your camera or screen from the voice toolbar when available.',
                ],
              },
              url: '/voice',
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] voice_open_guide failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.voiceOpenGuide, 'Could not prepare the voice guide.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.voiceOpenGuide,
        description: 'Return a guide and entry link for starting a live Voice session.',
        schema: z.object({ topic: z.string().optional() }),
      },
    ),
  ];
}

function workflowTools(userId) {
  return [
    tool(
      async ({ limit }) => {
        try {
          if (typeof db.listWorkflows !== 'function') {
            return fail(
              CHAT_FIRST_TOOL_NAMES.workflowList,
              'Workflows are not configured on this deployment.',
              'NOT_CONFIGURED',
            );
          }
          const rows = await db.listWorkflows({});
          const sliced = rows.slice(0, Math.min(Math.max(Number(limit) || 20, 1), 50));
          return ok(
            CHAT_FIRST_TOOL_NAMES.workflowList,
            'Workflows',
            `Found ${sliced.length} workflow(s).`,
            {
              data: {
                workflows: sliced.map((workflow) => ({
                  id: String(workflow._id ?? workflow.id ?? ''),
                  name: workflow.name,
                  slug: workflow.slug ?? null,
                  enabled: workflow.enabled !== false,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] workflow_list failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.workflowList, 'Could not list workflows.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.workflowList,
        description: 'List available workflows.',
        schema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      },
    ),
    tool(
      async ({ name, description, definition }) => {
        try {
          const cleanName = String(name ?? '').trim();
          if (!cleanName) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.workflowCreate,
              'A workflow name is required.',
              'VALIDATION',
            );
          }
          if (typeof db.createWorkflow !== 'function') {
            return fail(
              CHAT_FIRST_TOOL_NAMES.workflowCreate,
              'Workflows are not configured on this deployment.',
              'NOT_CONFIGURED',
            );
          }
          const resolvedDefinition =
            definition != null && typeof definition === 'object' && !Array.isArray(definition)
              ? definition
              : {
                  steps: [
                    {
                      id: 'start',
                      type: 'transform',
                      name: 'Start',
                      input: { note: description || cleanName },
                    },
                  ],
                };
          const created = await db.createWorkflow({
            name: cleanName,
            description,
            definition: resolvedDefinition,
            createdBy: userId,
          });
          const workflowId = String(created?._id ?? created?.id ?? '');
          return ok(
            CHAT_FIRST_TOOL_NAMES.workflowCreate,
            created?.name ?? cleanName,
            'Created a workflow.',
            {
              data: { workflowId, name: created?.name ?? cleanName, slug: created?.slug ?? null },
              url: workflowId
                ? `/workflow?workflowId=${encodeURIComponent(workflowId)}`
                : '/workflow',
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] workflow_create failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.workflowCreate, 'Could not create the workflow.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.workflowCreate,
        description: 'Create a workflow with a name and optional definition.',
        schema: z.object({
          name: z.string().min(1),
          description: z.string().optional(),
          definition: z.record(z.string(), z.unknown()).optional(),
        }),
      },
    ),
  ];
}

function developerTools(userId) {
  return [
    tool(
      async ({ limit }) => {
        try {
          if (typeof db.listAgentApiKeys !== 'function') {
            return fail(
              CHAT_FIRST_TOOL_NAMES.developerListApiKeys,
              'Developer API keys are not configured on this deployment.',
              'NOT_CONFIGURED',
            );
          }
          const keys = await db.listAgentApiKeys(userId);
          const sliced = keys.slice(0, Math.min(Math.max(Number(limit) || 20, 1), 50));
          return ok(
            CHAT_FIRST_TOOL_NAMES.developerListApiKeys,
            'API keys',
            `Found ${sliced.length} API key(s).`,
            {
              data: {
                keys: sliced.map((key) => ({
                  id: String(key.id ?? key._id ?? ''),
                  name: key.name ?? null,
                  keyPrefix: key.keyPrefix ?? null,
                  createdAt: key.createdAt ?? null,
                  expiresAt: key.expiresAt ?? null,
                  lastUsedAt: key.lastUsedAt ?? null,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] developer_list_api_keys failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.developerListApiKeys, 'Could not list API keys.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.developerListApiKeys,
        description: 'List the user API keys without secrets.',
        schema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      },
    ),
    tool(
      async () => {
        try {
          if (typeof db.getMessageUsageSummary !== 'function') {
            return fail(
              CHAT_FIRST_TOOL_NAMES.developerGetUsage,
              'Usage reporting is not configured on this deployment.',
              'NOT_CONFIGURED',
            );
          }
          const usage = await db.getMessageUsageSummary(userId);
          const messages = Number(usage?.messages) || 0;
          const totalTokens = Number(usage?.totalTokens) || 0;
          return ok(
            CHAT_FIRST_TOOL_NAMES.developerGetUsage,
            'API usage',
            `${messages} message(s), ${totalTokens} token(s) used all-time.`,
            {
              data: {
                messages,
                tokensIn: Number(usage?.tokensIn) || 0,
                tokensOut: Number(usage?.tokensOut) || 0,
                totalTokens,
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] developer_get_usage failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.developerGetUsage, 'Could not load usage totals.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.developerGetUsage,
        description: 'Show the user all-time message and token usage.',
        schema: z.object({}),
      },
    ),
  ];
}

/**
 * Build the requested chat-first tool instances for one authenticated user.
 * Connector and browser tools reuse their existing providers so chat and the
 * standalone workspaces share one approval/policy implementation.
 */
async function createChatFirstTools({ toolNames, userId, req }) {
  const wanted = new Set((toolNames ?? []).filter(isChatFirstToolName));
  if (wanted.size === 0) {
    return [];
  }
  const resolvedUserId = userIdOf(req, userId);
  const instances = [];

  const hasFeature = (prefix) => [...wanted].some((name) => name.startsWith(prefix));

  if (hasFeature('study_')) {
    instances.push(...studyTools(resolvedUserId).filter((instance) => wanted.has(instance.name)));
  }
  if (hasFeature('task_')) {
    instances.push(
      ...taskTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('office_')) {
    instances.push(...officeTools(resolvedUserId).filter((instance) => wanted.has(instance.name)));
  }
  if (hasFeature('audio_overview_')) {
    instances.push(...audioTools(resolvedUserId).filter((instance) => wanted.has(instance.name)));
  }
  if (wanted.has(CHAT_FIRST_TOOL_NAMES.imageEdit)) {
    instances.push(
      ...imageTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('collab_')) {
    instances.push(
      ...collabTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('data_lab_')) {
    instances.push(
      ...dataLabTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('deep_research_')) {
    instances.push(
      ...deepResearchTools(resolvedUserId).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('canvas_')) {
    instances.push(
      ...canvasTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('voice_')) {
    instances.push(...voiceTools(resolvedUserId).filter((instance) => wanted.has(instance.name)));
  }
  if (hasFeature('workflow_')) {
    instances.push(
      ...workflowTools(resolvedUserId).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('developer_')) {
    instances.push(
      ...developerTools(resolvedUserId).filter((instance) => wanted.has(instance.name)),
    );
  }
  if ([...wanted].some((name) => ACTION_TOOL_NAME_SET.has(name))) {
    instances.push(...actionToolInstances(resolvedUserId, req, wanted));
  }
  if (hasFeature('connector_')) {
    const connectorTools = await connectorProvider.loadTools({
      userId: resolvedUserId,
      toolNames: [...wanted].filter((name) => name.startsWith('connector_')),
    });
    instances.push(...connectorTools);
  }
  if (hasFeature('browser_')) {
    const browserTools = createBrowserAgentTools({
      service: browserService,
      settings: browserSettings,
      userId: resolvedUserId,
    }).filter((instance) => wanted.has(instance.name));
    instances.push(...browserTools);
  }

  // Keep only requested names and drop duplicates (e.g. shared provider keys).
  const seen = new Set();
  return instances
    .filter((instance) => {
      if (!wanted.has(instance.name) || seen.has(instance.name)) {
        return false;
      }
      seen.add(instance.name);
      return true;
    })
    .map((instance) => wrapToolInstance(instance, resolvedUserId));
}

async function createChatFirstTool({ toolName, userId, req }) {
  const instances = await createChatFirstTools({ toolNames: [toolName], userId, req });
  return instances[0];
}

module.exports = {
  createChatFirstTools,
  createChatFirstTool,
};
