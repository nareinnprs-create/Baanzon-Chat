const express = require('express');
const { createIndiaCoreHandlers, createIndiaCreditEnforcement } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const db = require('~/models');

const router = express.Router();
const handlers = createIndiaCoreHandlers({
  db,
  enforcement: createIndiaCreditEnforcement({ db, env: process.env }),
});

router.get('/messaging/:channel/webhook', handlers.messagingWebhookVerify);
router.post('/messaging/:channel/webhook', handlers.messagingWebhook);

router.use(requireJwtAuth);

router.get('/language/languages', handlers.getLanguages);
router.post('/language/detect', handlers.detectLanguage);
router.post('/language/transform', handlers.transformLanguage);

router.get('/messaging/status', handlers.getMessagingStatus);
router.post('/messaging/send', handlers.sendMessage);
router.get('/messaging/conversations', handlers.listConversations);
router.get('/messaging/conversations/:id/messages', handlers.listConversationMessages);

router.get('/today', handlers.getToday);

router.get('/habits', handlers.listHabits);
router.post('/habits', handlers.createHabit);
router.post('/habits/:id/checkin', handlers.checkinHabit);

router.get('/documents', handlers.listDocuments);
router.post('/documents/ocr', handlers.ocrDocument);
router.delete('/documents/:id', handlers.deleteDocument);
router.post('/documents/:id/actions', handlers.documentAction);

router.get('/trust/settings', handlers.getTrustSettings);
router.put('/trust/settings', handlers.updateTrustSettings);
router.post('/trust/redact', handlers.redactText);
router.get('/trust/audit', handlers.listTrustAudit);
router.post('/trust/citations/verify', handlers.verifyCitations);

module.exports = router;
