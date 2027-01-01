/* eslint-disable no-nested-ternary */
const express = require('express');
const {
  createDeepResearchHandlers,
  createDeepResearchLlm,
  createDeepResearchPageReader,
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

/** Page reader: CRW scraper when configured, otherwise bounded direct fetch. */
const pageReader = createDeepResearchPageReader({
  crwApiUrl: process.env.DEEP_RESEARCH_CRW_API_URL || process.env.CRW_API_URL,
  crwApiKey: process.env.DEEP_RESEARCH_CRW_API_KEY || process.env.CRW_API_KEY,
});

/**
 * Saved-run store over the generic user-scoped record model (kind
 * `deep_research_run`). Loaded lazily so the route module does not require a
 * database connection at import time.
 *
 * Dedicated run model note: a first-class `DeepResearchRun` collection/index
 * would live in packages/data-schemas (owned outside this workstream). The
 * generic user-scoped record keeps the same fields (`plan`, `report`,
 * `stepCursor`, status) and owner scoping, so switching to a dedicated model
 * later is a store swap only; handlers/types do not change.
 */
const RUN_KIND = 'deep_research_run';

function runDb() {
  try {
    return require('~/models');
  } catch (_error) {
    return {};
  }
}

function toRunRecord(record) {
  const data = record?.data && typeof record.data === 'object' ? record.data : {};
  return {
    id: String(record.id),
    ...data,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

const runStore = {
  async save(userId, run) {
    const db = runDb();
    if (typeof db.createIndiaRecord !== 'function') {
      throw new Error('Run history storage is not configured');
    }
    const record = await db.createIndiaRecord(userId, RUN_KIND, {
      ...run,
      createdAt: new Date().toISOString(),
    });
    return toRunRecord(record);
  },
  async list(userId, limit = 20) {
    const db = runDb();
    if (typeof db.listIndiaRecords !== 'function') {
      return [];
    }
    const records = await db.listIndiaRecords(userId, RUN_KIND, { limit, sort: 'desc' });
    return (Array.isArray(records) ? records : []).map((record) => {
      const data = record?.data && typeof record.data === 'object' ? record.data : {};
      return {
        id: String(record.id),
        topic: String(data.topic ?? ''),
        status: String(data.status ?? 'saved'),
        ...(typeof data.templateId === 'string' ? { templateId: data.templateId } : {}),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        sectionCount: Array.isArray(data.report?.sections)
          ? data.report.sections.length
          : Array.isArray(data.plan?.steps)
            ? data.plan.steps.length
            : 0,
        citationCount: Array.isArray(data.report?.citations) ? data.report.citations.length : 0,
      };
    });
  },
  async get(userId, id) {
    const db = runDb();
    if (typeof db.getIndiaRecord !== 'function') {
      return null;
    }
    const record = await db.getIndiaRecord(userId, RUN_KIND, id);
    return record ? toRunRecord(record) : null;
  },
  async update(userId, id, patch) {
    const db = runDb();
    if (typeof db.updateIndiaRecord !== 'function') {
      return null;
    }
    const record = await db.updateIndiaRecord(userId, RUN_KIND, id, patch);
    return record ? toRunRecord(record) : null;
  },
  async remove(userId, id) {
    const db = runDb();
    if (typeof db.deleteIndiaRecord !== 'function') {
      return false;
    }
    return Boolean(await db.deleteIndiaRecord(userId, RUN_KIND, id));
  },
};

const handlers = createDeepResearchHandlers({
  runner: createDeepResearchRunner({ searchProvider, llm, pageReader }),
  runStore,
});

router.use(requireJwtAuth);
router.use(projectsLimiter);

router.post('/plan', handlers.createPlan);
router.get('/run', handlers.runStep);
router.post('/report', handlers.buildReport);
router.post('/report/ask', handlers.askReport);
router.post('/report/export', handlers.exportReport);
router.post('/runs', handlers.saveRun);
router.patch('/runs/:runId', handlers.updateRun);
router.get('/runs', handlers.listRuns);
router.get('/runs/:runId', handlers.getRun);
router.delete('/runs/:runId', handlers.deleteRun);
router.get('/runs/:runId/export', handlers.exportRun);

module.exports = router;
