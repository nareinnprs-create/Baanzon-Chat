const express = require('express');
const { requireJwtAuth } = require('~/server/middleware');
const configMiddleware = require('~/server/middleware/config/app');
const { handlers } = require('~/server/services/Workflows/handlers');

const router = express.Router();

/** Public webhook trigger endpoint: authenticated by the per-trigger bearer token. */
router.post('/hooks/:triggerId', handlers.webhookTrigger);

router.use(requireJwtAuth);
router.use(configMiddleware);

router.get('/', handlers.list);
router.post('/', handlers.create);
router.patch('/:id', handlers.update);
router.delete('/:id', handlers.remove);
router.get('/runs', handlers.listRuns);
router.get('/runs/:id', handlers.getRun);
router.get('/runs/:runId/approvals', handlers.listRunApprovals);
router.get('/approvals/inbox', handlers.listPendingApprovals);
router.get('/approvals', handlers.listRunApprovals);
router.get('/triggers', handlers.listTriggers);
router.patch('/triggers/:triggerId', handlers.updateTrigger);
router.delete('/triggers/:triggerId', handlers.deleteTrigger);
router.post('/:id/triggers', handlers.createTrigger);
router.post('/:id/runs', handlers.startRun);
router.post('/runs/:runId/pause', handlers.pauseRun);
router.post('/runs/:runId/resume', handlers.resumeRun);
router.post('/runs/:runId/cancel', handlers.cancelRun);
router.post('/runs/:runId/approve', handlers.approveRun);
router.post('/runs/:runId/reject', handlers.rejectRun);

module.exports = router;
