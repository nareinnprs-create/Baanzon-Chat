const express = require('express');
const {
  createIndiaCreditEnforcement,
  createIndiaResearchHandlers,
  createDeepResearchLlm,
  runIndiaCreditedAction,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const db = require('~/models');

const router = express.Router();

function createOptionalLlm() {
  const baseUrl = process.env.OPRAIZ_BASEURL;
  const apiKey = process.env.OPRAIZ_API_KEY;
  const model = process.env.INDIA_RESEARCH_MODEL || process.env.DEEP_RESEARCH_MODEL;
  if (!baseUrl || !apiKey || !model || typeof createDeepResearchLlm !== 'function') {
    return undefined;
  }
  try {
    return createDeepResearchLlm({ baseUrl, apiKey, model });
  } catch {
    return undefined;
  }
}

const handlers = createIndiaResearchHandlers({ db, llm: createOptionalLlm() });

router.use(requireJwtAuth, configMiddleware);

const requestIndiaConfig = (req) => req.config?.india ?? req.config?.config?.india;

const creditedHandler = (action, handler) => async (req, res) => {
  try {
    const userId = String(req.user?._id?.toString?.() ?? req.user?.id ?? '');
    const config = requestIndiaConfig(req);
    const result = await runIndiaCreditedAction({
      db,
      userId,
      action,
      config,
      enforcement: createIndiaCreditEnforcement({ db, env: process.env, config }),
      execute: async () => {
        let status = 200;
        let body;
        const capture = {
          headersSent: false,
          status(code) {
            status = code;
            return this;
          },
          json(payload) {
            body = payload;
            return this;
          },
          send(payload) {
            body = payload;
            return this;
          },
          setHeader() {
            return this;
          },
          end() {
            return this;
          },
        };
        await handler(req, capture);
        return { status, body };
      },
    });
    if (!res.headersSent) {
      return res.status(result.status).json(result.body);
    }
  } catch (error) {
    const status =
      typeof error?.status === 'number' && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
    return res.status(status).json({ error: error?.message || 'Request failed' });
  }
};

router.get('/research/papers', handlers.listPapers);
router.post('/research/papers', creditedHandler('research.paper.create', handlers.createPaper));
router.post('/research/papers/import', handlers.importPapers);
router.get('/research/papers/export', handlers.exportPapers);
router.patch('/research/papers/:id', handlers.updatePaper);
router.delete('/research/papers/:id', handlers.deletePaper);
router.get('/research/matrix', handlers.getMatrix);

router.get('/research/thesis/chapters', handlers.listChapters);
router.post('/research/thesis/chapters', handlers.createChapter);
router.patch('/research/thesis/chapters/:id', handlers.updateChapter);
router.delete('/research/thesis/chapters/:id', handlers.deleteChapter);
router.post('/research/thesis/chapters/:id/comments', handlers.addComment);
router.post(
  '/research/thesis/originality',
  creditedHandler('research.thesis.originality', handlers.checkOriginality),
);
router.post(
  '/research/thesis/format',
  creditedHandler('research.thesis.format', handlers.formatThesis),
);

router.post('/founder/validate', handlers.validateIdea);
router.post(
  '/founder/business-plan',
  creditedHandler('research.business_plan', handlers.createBusinessPlan),
);
router.post('/founder/schemes/match', handlers.matchSchemes);
router.get('/founder/schemes', handlers.listSchemes);
router.post(
  '/research/citations/lookup',
  creditedHandler('research.citation.lookup', handlers.lookupCitation),
);
router.post(
  '/research/thesis/originality/provider',
  creditedHandler('research.thesis.originality', handlers.checkOriginalityExternal),
);
router.get('/founder/dpr/templates', handlers.listBankDprTemplates);
router.post('/founder/dpr', creditedHandler('research.dpr.generate', handlers.generateBankDpr));
router.post('/founder/financials/export', handlers.exportFinancialModel);

module.exports = router;
