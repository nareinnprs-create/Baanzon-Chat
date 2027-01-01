const { randomUUID } = require('crypto');
const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  cacheConfig,
  ioredisClient,
  preAuthTenantMiddleware,
  restoreTenantContextFromReq,
} = require('@librechat/api');
const {
  createPublicApiAuth,
  createRedisRateLimitConsumer,
  requirePublicApiScope,
  createWebhookHandlers,
  createWebhookDispatcher,
  createBatchHandlers,
  createBatchProcessor,
  createUsageHandlers,
  createRequestLogHandlers,
  createOAuthClientHandlers,
  createOAuthServer,
  createMemoryOAuthTokenStore,
  createRedisOAuthTokenStore,
  createFileHandlers,
  createCaptureRequest,
  createCaptureResponse,
  serializeOpenAIFile,
} = require('@librechat/api/publicApi');
const {
  OpenAIChatCompletionController,
  ListModelsController,
  GetModelController,
} = require('~/server/controllers/agents/openai');
const { configMiddleware, requireJwtAuth } = require('~/server/middleware');
const checkIpAllowlist = require('~/server/middleware/ipAllowlist');
const { getAppConfig } = require('~/server/services/Config');
const { processDeleteRequest } = require('~/server/services/Files/process');
const { createMulterInstance } = require('./files/multer');
const { handleFileUpload } = require('./files/files');
const { checkAgentPermission } = require('./agents/middleware');
const db = require('~/models');

const router = express.Router();
const developerRouter = express.Router();

/** Resolve `req.tenantId` into `req.user.tenantId` so agent runs and stores see it. */
const syncTenantFromRequest = (req, _res, next) => {
  if (req.user && req.tenantId != null && req.user.tenantId == null) {
    req.user.tenantId = req.tenantId;
  }
  next();
};

const recordUsage = async (input) => {
  try {
    await db.createUsageRecord({
      scope: 'user',
      userId: input.userId,
      key: input.key,
      value: input.value,
      unit: input.unit,
      metadata: input.metadata,
    });
  } catch (error) {
    logger.error('[publicApi] Failed to record usage:', error);
  }
};

/**
 * OAuth 2.0 authorization-code + PKCE server for public API clients. Requires
 * `db.verifyOAuthClient(clientId, clientSecret?)` (registered clients with
 * redirect URIs); until that data-schemas method exists the endpoints fail
 * closed (invalid_client). Codes/tokens use Redis when `USE_REDIS` is enabled
 * (shared across replicas) with an in-memory fallback otherwise.
 */
const oauthServer = createOAuthServer({
  verifyClient: async (clientId, clientSecret) =>
    typeof db.verifyOAuthClient === 'function'
      ? db.verifyOAuthClient(clientId, clientSecret)
      : null,
  store:
    cacheConfig?.USE_REDIS && ioredisClient
      ? createRedisOAuthTokenStore(ioredisClient)
      : createMemoryOAuthTokenStore(),
});

const publicApiAuth = createPublicApiAuth(
  {
    validateAgentApiKey: async (apiKey) => {
      const apiKeyValidation = await db.validateAgentApiKey(apiKey);
      if (apiKeyValidation) {
        return apiKeyValidation;
      }
      return await oauthServer.verifyAccessToken(apiKey);
    },
    findUser: db.findUser,
    isPrincipalActive: db.isAgentTriggerPrincipalActive,
    recordUsage,
  },
  {
    windowMs: Number(process.env.PUBLIC_API_RATE_LIMIT_WINDOW_MS) || 60_000,
    maxRequests: Number(process.env.PUBLIC_API_RATE_LIMIT_MAX) || 120,
    ...(cacheConfig?.USE_REDIS && ioredisClient
      ? { consume: createRedisRateLimitConsumer(ioredisClient) }
      : {}),
  },
);

/**
 * Per-request audit log for the public API: one usage record per completed
 * request with method/path/status/latency/requestId, correlated via
 * `X-Request-Id`. Written after auth so anonymous probes are not recorded.
 */
const recordPublicApiRequestLog = (req, res, next) => {
  const requestId =
    (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].trim()) ||
    randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  const startedAt = Date.now();
  res.on('finish', () => {
    const userId = req.user?.id;
    if (!userId) {
      return;
    }
    void Promise.resolve(
      db.createUsageRecord({
        scope: 'user',
        userId,
        key: 'public_api.request_log',
        value: 1,
        unit: 'request',
        ...(req.user.tenantId ? { tenantId: req.user.tenantId } : {}),
        metadata: {
          method: req.method,
          path: (req.originalUrl || req.url || req.path || '').split('?')[0],
          status: res.statusCode,
          latencyMs: Date.now() - startedAt,
          requestId,
          ...(req.apiKeyId ? { apiKeyId: req.apiKeyId } : {}),
        },
      }),
    ).catch((error) => logger.error('[publicApi] Failed to record request log:', error));
  });
  next();
};

const webhookStore = {
  createWebhook: db.createWebhook,
  listWebhooks: db.listWebhooks,
  getWebhook: db.getWebhook,
  updateWebhook: db.updateWebhook,
  deleteWebhook: db.deleteWebhook,
  createWebhookDelivery: db.createWebhookDelivery,
  updateWebhookDelivery: db.updateWebhookDelivery,
  listWebhookDeliveries: db.listWebhookDeliveries,
};

const webhookDispatcher = createWebhookDispatcher({ store: webhookStore });
const webhookHandlers = createWebhookHandlers({
  store: webhookStore,
  dispatcher: webhookDispatcher,
});

const emitWebhookEvent = (event) => webhookDispatcher.emit(event);
require('~/server/controllers/agents/webhookEvents').setWebhookEmitter(emitWebhookEvent);

const batchStore = {
  createBatch: db.createBatch,
  getBatch: db.getBatch,
  getBatchById: db.getBatchById,
  listBatches: db.listBatches,
  updateBatch: db.updateBatch,
  startBatch: db.startBatch,
  updateBatchRequest: db.updateBatchRequest,
  cancelBatch: db.cancelBatch,
  listPendingBatches: db.listPendingBatches,
};

const runBatchCompletion = async (body, context) => {
  const { res, result } = createCaptureResponse();
  let user = null;
  try {
    user = await db.findUser({ _id: context.userId });
  } catch (error) {
    logger.error('[publicApi] Failed to load batch user:', error);
  }
  const principal = {
    ...(user ?? {}),
    id: context.userId,
    role: user?.role ?? 'USER',
    tenantId: context.tenantId ?? user?.tenantId,
  };
  let config;
  try {
    config = await getAppConfig({ tenantId: principal.tenantId });
  } catch (error) {
    logger.error('[publicApi] Failed to load batch config:', error);
  }
  const req = createCaptureRequest({
    body,
    user: principal,
    config,
    requestId: `batch-${context.batchId}-${context.customId}`,
  });
  const onAbort = () => {
    res.destroyed = true;
    res.emit('close');
  };
  if (context.signal.aborted) {
    onAbort();
    return {
      statusCode: 408,
      body: { error: { message: 'Request timed out', code: 'request_timeout' } },
    };
  }
  context.signal.addEventListener('abort', onAbort, { once: true });
  try {
    await OpenAIChatCompletionController(req, res);
    return await result;
  } finally {
    context.signal.removeEventListener('abort', onAbort);
  }
};

const batchProcessor = createBatchProcessor({
  store: batchStore,
  runCompletion: runBatchCompletion,
  emitEvent: emitWebhookEvent,
  concurrency: Number(process.env.PUBLIC_API_BATCH_CONCURRENCY) || 4,
  requestTimeoutMs: Number(process.env.PUBLIC_API_BATCH_TIMEOUT_MS) || 120_000,
});

const batchHandlers = createBatchHandlers({
  store: batchStore,
  processor: batchProcessor,
  emitEvent: emitWebhookEvent,
});

const usageHandlers = createUsageHandlers({
  listUsageRecords: db.listUsageRecords,
  sumUsageRecords: db.sumUsageRecords,
});

const requestLogHandlers = createRequestLogHandlers({
  listUsageRecords: (options) =>
    db.listUsageRecords({
      ...options,
      key: options.key ?? 'public_api.request_log',
    }),
});

const oauthClientHandlers = createOAuthClientHandlers({
  createOAuthClient: db.createOAuthClient,
  listOAuthClients: db.listOAuthClients,
  revokeOAuthClient: db.revokeOAuthClient,
});

const fileHandlers = createFileHandlers({
  listFiles: async ({ userId }) => (await db.getFiles({ user: userId })) ?? [],
  getFile: async (fileId, userId) => {
    const file = await db.findFileById(fileId);
    if (!file || String(file.user) !== String(userId)) {
      return null;
    }
    return file;
  },
  deleteFile: async (fileId, userId) => {
    const file = await db.findFileById(fileId);
    if (!file || String(file.user) !== String(userId)) {
      return false;
    }
    const config = await getAppConfig({ tenantId: file.tenantId });
    const req = { user: { id: userId, tenantId: file.tenantId }, config, body: {} };
    const result = await processDeleteRequest({ req, files: [file] });
    if (result?.failedFileIds?.includes(fileId)) {
      return false;
    }
    return true;
  },
});

/**
 * Emit chat completion webhook events without blocking the response.
 * Wraps res.json / res.end so both non-streaming and SSE paths are covered.
 */
function attachChatWebhookEvents(req, res, emit) {
  let emitted = false;
  const userId = req.user?.id;
  if (!userId) {
    return;
  }
  const emitOnce = (event, data) => {
    if (emitted) {
      return;
    }
    emitted = true;
    void Promise.resolve(emit({ userId, tenantId: req.user?.tenantId, event, data })).catch(
      (error) => logger.error('[publicApi] Failed to emit chat webhook event:', error),
    );
  };
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    const status = res.statusCode ?? 200;
    if (status >= 400 || body?.error) {
      emitOnce('chat.completion.failed', {
        model: req.body?.model,
        status_code: status,
        error: body?.error?.message ?? body?.message ?? 'Request failed',
      });
    } else {
      emitOnce('chat.completion.completed', {
        id: body?.id,
        model: body?.model ?? req.body?.model,
        stream: false,
        usage: body?.usage,
      });
    }
    return originalJson(body);
  };
  const originalEnd = res.end.bind(res);
  res.end = (...args) => {
    if (!emitted) {
      emitOnce('chat.completion.completed', {
        model: req.body?.model,
        stream: req.body?.stream === true,
      });
    }
    return originalEnd(...args);
  };
}

/* ------------------------------------------------------------------ */
/* Public API (/api/v1) — authenticated with Bearer API keys           */
/* ------------------------------------------------------------------ */

/** OAuth token endpoint is client-authenticated (no API key / session). */
router.post('/oauth/token', oauthServer.token);

router.use(preAuthTenantMiddleware);
router.use(publicApiAuth);
router.use(recordPublicApiRequestLog);
router.use(syncTenantFromRequest);
// API-key routes do not pass through requireJwtAuth, so enforce the enterprise IP allowlist here too.
router.use(checkIpAllowlist);

const modelsRouter = express.Router();
modelsRouter.use(requirePublicApiScope('models'));
modelsRouter.get('/', ListModelsController);
modelsRouter.get('/:model', GetModelController);
router.use('/models', modelsRouter);

const chatRouter = express.Router();
chatRouter.use(requirePublicApiScope('chat'));
chatRouter.use(configMiddleware);
chatRouter.post(
  '/completions',
  checkAgentPermission,
  (req, res, next) => {
    attachChatWebhookEvents(req, res, emitWebhookEvent);
    next();
  },
  OpenAIChatCompletionController,
);
router.use('/chat', chatRouter);

const filesRouter = express.Router();
filesRouter.use(requirePublicApiScope('files'));
let multerPromise;
const uploadSingle = async (req, res, next) => {
  try {
    multerPromise = multerPromise ?? createMulterInstance();
    const upload = await multerPromise;
    upload.single('file')(req, res, next);
  } catch (error) {
    next(error);
  }
};
filesRouter.post(
  '/',
  configMiddleware,
  uploadSingle,
  restoreTenantContextFromReq,
  async (req, res, next) => {
    if (!req.file) {
      return res.status(400).json({
        error: {
          message: 'file is required (multipart/form-data)',
          type: 'invalid_request_error',
          param: null,
          code: 'missing_file',
        },
      });
    }
    req.body = {
      ...(req.body ?? {}),
      endpoint: req.body?.endpoint || 'agents',
      message_file: req.body?.message_file || true,
    };
    const originalJson = res.json.bind(res);
    const originalStatus = res.status.bind(res);
    res.status = (code) => {
      res.statusCode = code;
      return originalStatus(code);
    };
    res.json = (body) => {
      if (res.statusCode >= 400 || body?.error) {
        return originalJson({
          error: {
            message: body?.message ?? body?.error?.message ?? 'File upload failed',
            type: 'invalid_request_error',
            param: null,
            code: body?.error?.code ?? null,
          },
        });
      }
      if (body && (body.file_id || body.id)) {
        return originalJson(serializeOpenAIFile(body));
      }
      return originalJson(body);
    };
    try {
      await handleFileUpload(req, res);
    } catch (error) {
      next(error);
    }
  },
);
filesRouter.get('/', fileHandlers.list);
filesRouter.get('/:id', fileHandlers.get);
filesRouter.delete('/:id', fileHandlers.remove);
router.use('/files', filesRouter);

const webhooksRouter = express.Router();
webhooksRouter.use(requirePublicApiScope('webhooks'));
webhooksRouter.get('/', webhookHandlers.list);
webhooksRouter.post('/', webhookHandlers.create);
webhooksRouter.get('/:id', webhookHandlers.get);
webhooksRouter.patch('/:id', webhookHandlers.update);
webhooksRouter.delete('/:id', webhookHandlers.remove);
webhooksRouter.post('/:id/test', webhookHandlers.test);
webhooksRouter.get('/:id/deliveries', webhookHandlers.deliveries);
router.use('/webhooks', webhooksRouter);

const batchesRouter = express.Router();
batchesRouter.use(requirePublicApiScope('batches'));
const jsonlParser = express.text({
  type: ['text/plain', 'application/jsonl', 'application/x-ndjson'],
  limit: '10mb',
});
batchesRouter.post('/', jsonlParser, batchHandlers.create);
batchesRouter.get('/', batchHandlers.list);
batchesRouter.get('/:id', batchHandlers.get);
batchesRouter.post('/:id/cancel', batchHandlers.cancel);
batchesRouter.get('/:id/results', batchHandlers.results);
router.use('/batches', batchesRouter);

const usageRouter = express.Router();
usageRouter.use(requirePublicApiScope('usage'));
usageRouter.get('/', usageHandlers.getUsage);
router.use('/usage', usageRouter);

/**
 * Known OpenAI-compatible endpoints this deployment does not implement. They
 * answer 501 with an explicit message instead of a misleading 404 so SDK
 * clients can distinguish "unsupported" from "wrong path".
 */
const UNSUPPORTED_PUBLIC_ENDPOINTS = [
  '/responses',
  '/embeddings',
  '/images/generations',
  '/images/edits',
  '/audio/speech',
  '/audio/transcriptions',
  '/moderations',
];
for (const endpoint of UNSUPPORTED_PUBLIC_ENDPOINTS) {
  router.use(endpoint, (_req, res) => {
    res.status(501).json({
      error: {
        message: `Endpoint ${endpoint} is not supported by this public API. Supported: /models, /chat/completions, /files, /webhooks, /batches, /usage.`,
        type: 'invalid_request_error',
        param: null,
        code: 'not_implemented',
      },
    });
  });
}

router.use((_req, res) => {
  res.status(404).json({
    error: {
      message: 'Unknown public API endpoint',
      type: 'invalid_request_error',
      param: null,
      code: 'not_found',
    },
  });
});

/* ------------------------------------------------------------------ */
/* Developer dashboard (/api/developer) — JWT session authenticated    */
/* ------------------------------------------------------------------ */

developerRouter.use(requireJwtAuth);

developerRouter.post('/oauth/authorize', oauthServer.authorize);
developerRouter.get('/oauth/authorize', oauthServer.authorize);

const developerWebhooks = express.Router();
developerWebhooks.get('/', webhookHandlers.list);
developerWebhooks.post('/', webhookHandlers.create);
developerWebhooks.get('/:id', webhookHandlers.get);
developerWebhooks.patch('/:id', webhookHandlers.update);
developerWebhooks.delete('/:id', webhookHandlers.remove);
developerWebhooks.post('/:id/test', webhookHandlers.test);
developerWebhooks.get('/:id/deliveries', webhookHandlers.deliveries);
developerRouter.use('/webhooks', developerWebhooks);

const developerBatches = express.Router();
developerBatches.post('/', jsonlParser, batchHandlers.create);
developerBatches.get('/', batchHandlers.list);
developerBatches.get('/:id', batchHandlers.get);
developerBatches.post('/:id/cancel', batchHandlers.cancel);
developerBatches.get('/:id/results', batchHandlers.results);
developerRouter.use('/batches', developerBatches);

developerRouter.get('/usage', usageHandlers.getUsage);
developerRouter.get('/request-logs', requestLogHandlers.list);

const developerOAuthClients = express.Router();
developerOAuthClients.get('/', oauthClientHandlers.list);
developerOAuthClients.post('/', oauthClientHandlers.create);
developerOAuthClients.post('/:id/revoke', oauthClientHandlers.revoke);
developerRouter.use('/oauth-clients', developerOAuthClients);

router.developer = developerRouter;
router.emitWebhookEvent = emitWebhookEvent;
router.webhookDispatcher = webhookDispatcher;
router.batchProcessor = batchProcessor;
/** Boot hook: resumes validating/in-progress batches left by a restart (wire in server startup). */
router.resumePendingBatches = () => batchProcessor.resumePendingBatches();

module.exports = router;
