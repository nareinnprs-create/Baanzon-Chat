const express = require('express');
const {
  createDeepResearchHandlers,
  createDeepResearchLlm,
  createDeepResearchRunner,
  createDeepResearchSearchProvider,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { projectsLimiter } = require('~/server/middleware/limiters');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');

const router = express.Router();

/**
 * Search: the self-hosted SearXNG instance (SEARXNG_INSTANCE_URL with a <query>
 * placeholder or plain base URL). LLM: the Opraiz gateway. With either absent
 * the runner degrades gracefully, so the route stays usable on unconfigured
 * deployments.
 */
const searchProvider = createDeepResearchSearchProvider({
  instanceUrl: process.env.SEARXNG_INSTANCE_URL,
});

const llmBaseUrl = process.env.OPRAIZ_BASEURL;
const llmApiKey = process.env.OPRAIZ_API_KEY;
const llm =
  llmBaseUrl && llmApiKey
    ? createDeepResearchLlm({
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        // Long-source synthesis rides the Baanzon Intelligence chain (1M-context
        // backings); the fetch failover wrapper hops the chain on upstream errors.
        model:
          process.env.DEEP_RESEARCH_MODEL || resolveModelChain('lite', 'baanzon-intelligence')[0],
      })
    : undefined;

const handlers = createDeepResearchHandlers({
  runner: createDeepResearchRunner({ searchProvider, llm }),
});

router.use(requireJwtAuth);
router.use(projectsLimiter);

router.post('/plan', handlers.createPlan);
router.get('/run', handlers.runStep);
router.post('/report', handlers.buildReport);
router.post('/report/ask', handlers.askReport);
router.post('/report/export', handlers.exportReport);

module.exports = router;
