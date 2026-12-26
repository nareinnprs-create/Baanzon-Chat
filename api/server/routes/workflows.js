const express = require('express');
const { requireJwtAuth } = require('~/server/middleware');
const configMiddleware = require('~/server/middleware/config/app');
const { handlers } = require('~/server/services/Workflows/handlers');

const router = express.Router();

router.use(requireJwtAuth);
router.use(configMiddleware);

router.get('/', handlers.list);
router.post('/', handlers.create);
router.get('/runs/:id', handlers.getRun);
router.get('/runs/:runId/approvals', handlers.listRunApprovals);
router.get('/approvals', handlers.listRunApprovals);
router.post('/:id/runs', handlers.startRun);
router.post('/runs/:runId/pause', handlers.pauseRun);
router.post('/runs/:runId/resume', handlers.resumeRun);
router.post('/runs/:runId/cancel', handlers.cancelRun);
router.post('/runs/:runId/approve', handlers.approveRun);
router.post('/runs/:runId/reject', handlers.rejectRun);

module.exports = router;
