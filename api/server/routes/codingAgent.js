const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const {
  createCodingAgentHttpHandlers,
  createCodingAgentService,
  createStatefulBridgeFromConfig,
  getCodeApiAuthHeaders,
  limiterCache,
  resolveCodingAgentSettings,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { getAppConfig } = require('~/server/services/Config');

const router = express.Router();

const CODING_AGENT_WINDOW_MS = parseInt(process.env.CODING_AGENT_RATE_WINDOW_MS, 10) || 60 * 1000;
const CODING_AGENT_MAX = parseInt(process.env.CODING_AGENT_RATE_LIMIT, 10) || 60;

const codingAgentKeyGenerator = (req) => {
  if (req.user?.id) {
    return String(req.user.id);
  }
  const ip = req.ip || req.socket?.remoteAddress || '';
  return ip ? ipKeyGenerator(ip) : 'unknown';
};

const codingAgentLimiter = rateLimit({
  windowMs: CODING_AGENT_WINDOW_MS,
  max: CODING_AGENT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      ok: false,
      code: 'rate_limited',
      error: 'Too many coding agent requests. Try again later.',
    });
  },
  keyGenerator: codingAgentKeyGenerator,
  store: limiterCache('coding_agent_limiter'),
});

router.use(requireJwtAuth);
router.use(codingAgentLimiter);

function buildService(req) {
  const settings = resolveCodingAgentSettings();
  return createCodingAgentService({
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
        userId: req.user?.id ?? '',
        conversationId:
          typeof req.body?.conversationId === 'string' ? req.body.conversationId : null,
        environmentId: typeof req.body?.environmentId === 'string' ? req.body.environmentId : null,
        authHeaders: async () => getCodeApiAuthHeaders(req),
      });
    },
  });
}

function withHandlers(handlerName) {
  return async (req, res, next) => {
    try {
      const handlers = createCodingAgentHttpHandlers({ service: buildService(req) });
      await handlers[handlerName](req, res);
    } catch (error) {
      next(error);
    }
  };
}

router.get('/status', withHandlers('getStatus'));
router.get('/tools', withHandlers('listTools'));
router.post('/tools/execute', withHandlers('executeTool'));
router.post('/run', withHandlers('runTask'));

module.exports = router;
module.exports.codingAgentKeyGenerator = codingAgentKeyGenerator;
