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
 * Saved-run store over the dedicated `DeepResearchRun` collection
 * (`deep_research_runs`, owned by packages/data-schemas). Loaded lazily so the
 * route module does not require a database connection at import time.
 */
function runDb() {
  try {
    return require('~/models');
  } catch (_error) {
    return {};
  }
}

function toIsoString(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return value;
}

function toRunRecord(record) {
  return {
    id: String(record._id ?? record.id),
    topic: String(record.topic ?? ''),
    status: String(record.status ?? 'saved'),
    ...(typeof record.templateId === 'string' ? { templateId: record.templateId } : {}),
    ...(record.scope !== undefined ? { scope: record.scope } : {}),
    ...(record.plan !== undefined ? { plan: record.plan } : {}),
    ...(record.report !== undefined ? { report: record.report } : {}),
    ...(record.stepCursor !== undefined ? { stepCursor: record.stepCursor } : {}),
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
  };
}

const runStore = {
  async save(userId, run) {
    const db = runDb();
    if (typeof db.createDeepResearchRun !== 'function') {
      throw new Error('Run history storage is not configured');
    }
    const record = await db.createDeepResearchRun({ user: userId, ...run });
    return toRunRecord(record);
  },
  async list(userId, limit = 20) {
    const db = runDb();
    if (typeof db.listDeepResearchRuns !== 'function') {
      return [];
    }
    const records = await db.listDeepResearchRuns(userId, limit);
    return (Array.isArray(records) ? records : []).map((record) => {
      const run = toRunRecord(record);
      return {
        id: run.id,
        topic: run.topic,
        status: run.status,
        ...(run.templateId != null ? { templateId: run.templateId } : {}),
        createdAt: run.createdAt,
        updatedAt: run.updatedAt,
        sectionCount: Array.isArray(run.report?.sections)
          ? run.report.sections.length
          : Array.isArray(run.plan?.steps)
            ? run.plan.steps.length
            : 0,
        citationCount: Array.isArray(run.report?.citations) ? run.report.citations.length : 0,
      };
    });
  },
  async get(userId, id) {
    const db = runDb();
    if (typeof db.getDeepResearchRun !== 'function') {
      return null;
    }
    const record = await db.getDeepResearchRun(userId, id);
    return record ? toRunRecord(record) : null;
  },
  async update(userId, id, patch) {
    const db = runDb();
    if (typeof db.updateDeepResearchRun !== 'function') {
      return null;
    }
    const record = await db.updateDeepResearchRun(userId, id, patch);
    return record ? toRunRecord(record) : null;
  },
  async remove(userId, id) {
    const db = runDb();
    if (typeof db.deleteDeepResearchRun !== 'function') {
      return false;
    }
    return Boolean(await db.deleteDeepResearchRun(userId, id));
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
