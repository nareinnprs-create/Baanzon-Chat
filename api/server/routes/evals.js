const express = require('express');
const { createEvalHandlers, createEvalInvokers, createEvalService } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const { evalsLimiter } = require('~/server/middleware/limiters/evalsLimiter');
const { startDetachedRun, newRunId } = require('~/server/services/Workflows/engine');
const db = require('~/models');

const router = express.Router();

const store = {
  createEvalRun: db.createEvalRun,
  updateEvalRunResult: db.updateEvalRunResult,
  getEvalRunById: db.getEvalRunById,
  listEvalRuns: db.listEvalRuns,
};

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
    env: process.env,
  });
  return createEvalHandlers({ service: createEvalService({ store, invokers }) });
}

router.use(requireJwtAuth);
router.use(evalsLimiter);

router.post('/runs', configMiddleware, (req, res) => handlersFor(req).createRun(req, res));
router.get('/runs', (req, res) => handlersFor(req).listRuns(req, res));
router.get('/runs/:id', (req, res) => handlersFor(req).getRun(req, res));

module.exports = router;
