const express = require('express');
const {
  createBrowserAgentHandlers,
  createBrowserAgentService,
  createDiskBrowserArtifactStore,
  createPlaywrightBrowserEngine,
  resolveBrowserAgentSettings,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { projectsLimiter } = require('~/server/middleware/limiters');
const db = require('~/models');

const router = express.Router();

const store = {
  createBrowserRun: db.createBrowserRun,
  getBrowserRun: db.getBrowserRun,
  listBrowserRuns: db.listBrowserRuns,
  markBrowserRunRunning: db.markBrowserRunRunning,
  approveBrowserRun: db.approveBrowserRun,
  rejectBrowserRun: db.rejectBrowserRun,
  cancelBrowserRun: db.cancelBrowserRun,
  updateBrowserRunStep: db.updateBrowserRunStep,
  completeBrowserRun: db.completeBrowserRun,
};

const defaultSettings = resolveBrowserAgentSettings(undefined, process.env);
const artifacts = createDiskBrowserArtifactStore(defaultSettings.screenshotDir);
const engine = createPlaywrightBrowserEngine();
const service = createBrowserAgentService({ store, engine, artifacts });
const handlers = createBrowserAgentHandlers({ service });

router.use(requireJwtAuth);
router.use(projectsLimiter);

router.get('/status', handlers.getStatus);
router.post('/runs', handlers.createRun);
router.get('/runs', handlers.listRuns);
router.get('/runs/:id', handlers.getRun);
router.post('/runs/:id/approve', handlers.approveRun);
router.post('/runs/:id/reject', handlers.rejectRun);
router.post('/runs/:id/cancel', handlers.cancelRun);
router.post('/runs/:id/steps/:stepId/execute', handlers.executeStep);
router.get('/runs/:id/steps/:stepId/screenshot', handlers.getScreenshot);

module.exports = router;
