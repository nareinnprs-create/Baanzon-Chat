const express = require('express');
const { createTasksHandlers } = require('@librechat/api');
const { requireJwtAuth, configMiddleware } = require('~/server/middleware');
const { createTaskService } = require('~/server/services/Tasks');
const methods = require('~/models');

const router = express.Router();
router.use(requireJwtAuth);
router.use(configMiddleware);

const service = createTaskService();
const handlers = createTasksHandlers({ methods, service });

router.get('/', handlers.listTasks);
router.get('/today', handlers.getTodayTasks);
router.get('/upcoming', handlers.getUpcomingTasks);
router.get('/preferences', handlers.getPreferences);
router.put('/preferences', handlers.updatePreferences);
router.get('/briefs', handlers.listBriefs);
router.get('/briefs/today', handlers.getTodayBrief);
router.post('/briefs/generate', handlers.generateBrief);
router.post('/briefs/:id/read', handlers.markBriefRead);
router.post('/:id/complete', handlers.completeTask);
router.post('/:id/snooze', handlers.snoozeTask);
router.get('/:id', handlers.getTask);
router.post('/', handlers.createTask);
router.patch('/:id', handlers.updateTask);
router.delete('/:id', handlers.deleteTask);

module.exports = router;
