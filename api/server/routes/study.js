const express = require('express');
const { createDeepResearchLlm, createStudyHandlers } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { projectsLimiter } = require('~/server/middleware/limiters');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');
const db = require('~/models');

const router = express.Router();

/**
 * Study Mode: plans, quizzes, flashcards, progress and the Socratic tutor.
 * LLM generation rides the Opraiz gateway when configured and degrades to the
 * deterministic generators in packages/api/src/study when it is not.
 */
const llmBaseUrl = process.env.OPRAIZ_BASEURL;
const llmApiKey = process.env.OPRAIZ_API_KEY;
const llm =
  llmBaseUrl && llmApiKey
    ? createDeepResearchLlm({
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        model: process.env.STUDY_MODEL || resolveModelChain('lite', 'baanzon-intelligence')[0],
      })
    : undefined;

const handlers = createStudyHandlers({
  store: {
    createStudySet: db.createStudySet,
    listStudySets: db.listStudySets,
    getStudySet: db.getStudySet,
    updateStudySet: db.updateStudySet,
    deleteStudySet: db.deleteStudySet,
    recordQuizAttempt: db.recordQuizAttempt,
    recordFlashcardReview: db.recordFlashcardReview,
    updateStudyProgress: db.updateStudyProgress,
    createStudySession: db.createStudySession,
    getStudySession: db.getStudySession,
    listStudySessions: db.listStudySessions,
    updateStudySession: db.updateStudySession,
    deleteStudySession: db.deleteStudySession,
  },
  llm,
});

router.use(requireJwtAuth);
router.use(projectsLimiter);

router.post('/sets', handlers.createSet);
router.get('/sets', handlers.listSets);
router.post('/sets/import', handlers.importSet);
router.post('/plan/generate', handlers.generatePlanPreview);
router.get('/sets/:id', handlers.getSet);
router.patch('/sets/:id', handlers.updateSet);
router.delete('/sets/:id', handlers.deleteSet);
router.get('/sets/:id/export', handlers.exportSet);
router.post('/sets/:id/plan/generate', handlers.regeneratePlan);
router.post('/sets/:id/quiz/generate', handlers.generateQuiz);
router.post('/sets/:id/quiz/grade', handlers.gradeQuiz);
router.post('/sets/:id/flashcards/generate', handlers.generateFlashcards);
router.post('/sets/:id/flashcards/:cardId/review', handlers.reviewFlashcard);
router.get('/sets/:id/progress', handlers.getProgress);
router.patch('/sets/:id/progress', handlers.updateProgress);
router.post('/sets/:id/tutor', handlers.tutorTurn);
router.get('/sets/:id/sessions', handlers.listSessions);
router.get('/sessions/:sessionId', handlers.getSession);
router.delete('/sessions/:sessionId', handlers.deleteSession);

module.exports = router;
