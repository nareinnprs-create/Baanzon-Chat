const express = require('express');
const {
  createOfficeHandlers,
  createOfficeAssist,
  createDeepResearchLlm,
} = require('@librechat/api');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');
const {
  createOfficeDocument,
  getOfficeDocument,
  listOfficeDocuments,
  updateOfficeDocument,
  addOfficeComment,
  updateOfficeComment,
  deleteOfficeComment,
  deleteOfficeDocument,
  duplicateOfficeDocument,
  recordOfficeExport,
} = require('~/models');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

/** Reuses the Deep Research gateway caller; without gateway credentials the
 *  assist endpoint still works through the deterministic writer. */
const llmBaseUrl = process.env.OPRAIZ_BASEURL;
const llmApiKey = process.env.OPRAIZ_API_KEY;
const llm =
  llmBaseUrl && llmApiKey
    ? createDeepResearchLlm({
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        model:
          process.env.OFFICE_ASSIST_MODEL || resolveModelChain('lite', 'baanzon-intelligence')[0],
        maxTokens: 3000,
        timeoutMs: 30000,
      })
    : undefined;

const handlers = createOfficeHandlers({
  createOfficeDocument,
  getOfficeDocument,
  listOfficeDocuments,
  updateOfficeDocument,
  addOfficeComment,
  updateOfficeComment,
  deleteOfficeComment,
  deleteOfficeDocument,
  duplicateOfficeDocument,
  recordOfficeExport,
  assist: createOfficeAssist({ llm }),
});

router.use(requireJwtAuth);

router.get('/documents', handlers.listDocuments);
router.post('/documents', handlers.createDocument);
router.get('/documents/:documentId', handlers.getDocument);
router.patch('/documents/:documentId', handlers.updateDocument);
router.delete('/documents/:documentId', handlers.deleteDocument);
router.post('/documents/:documentId/duplicate', handlers.duplicateDocument);
router.post('/documents/:documentId/comments', handlers.addComment);
router.patch('/documents/:documentId/comments/:commentId', handlers.updateComment);
router.delete('/documents/:documentId/comments/:commentId', handlers.deleteComment);
router.get('/documents/:documentId/export', handlers.exportDocument);
router.post('/documents/import', handlers.importDocument);
router.post('/assist', handlers.assist);

module.exports = router;
