const express = require('express');
const { createIndiaResearchHandlers, createDeepResearchLlm } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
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

router.use(requireJwtAuth);

router.get('/research/papers', handlers.listPapers);
router.post('/research/papers', handlers.createPaper);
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
router.post('/research/thesis/originality', handlers.checkOriginality);
router.post('/research/thesis/format', handlers.formatThesis);

router.post('/founder/validate', handlers.validateIdea);
router.post('/founder/business-plan', handlers.createBusinessPlan);
router.post('/founder/schemes/match', handlers.matchSchemes);
router.get('/founder/schemes', handlers.listSchemes);

module.exports = router;
