const express = require('express');
const mongoose = require('mongoose');
const {
  createDataLabHandlers,
  createDataLabPythonRunner,
  createDataLabQueryHandler,
  createMongoDataLabStore,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');

/**
 * Data Lab routes. Dashboard CRUD, share links, limits, the Python sandbox
 * bridge and the natural-language `/query` adapter live in
 * `packages/api/src/datalab`; this file wires them to the deployment's gateway
 * model chain and Cloudflare fallback credentials.
 */
const router = express.Router();
const handlers = createDataLabHandlers({
  store: createMongoDataLabStore(mongoose),
  runPython: createDataLabPythonRunner(),
});

const queryHandler = createDataLabQueryHandler({
  modelChain: [
    process.env.DATALAB_QUERY_MODEL,
    ...resolveModelChain('lite', 'baanzon-intelligence'),
  ].filter(Boolean),
  env: process.env,
});

/** Read-only share links are public by design; the token is the capability. */
router.get('/shared/:token', handlers.getSharedDashboard);

router.use(requireJwtAuth);

/**
 * Natural-language view change: the text model turns a question into a
 * filter/derive/sort/chart spec which is validated against the real columns
 * before the client applies it. Nothing the model says is trusted verbatim.
 */
router.post('/query', queryHandler);

router.get('/dashboards', handlers.listDashboards);
router.post('/dashboards', handlers.createDashboard);
router.get('/dashboards/:id', handlers.getDashboard);
router.delete('/dashboards/:id', handlers.deleteDashboard);
router.post('/dashboards/:id/share', handlers.shareDashboard);
router.delete('/dashboards/:id/share', handlers.unshareDashboard);
router.post('/python', handlers.runPython);

module.exports = router;
