/* eslint-disable no-nested-ternary -- concise fallback expressions in this module */
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type {
  FlashcardRating,
  StudyDifficulty,
  StudyHandlerDeps,
  StudyHandlers,
  StudySession,
  StudySessionMessage,
  StudySet,
} from './types';
import type { ServerRequest } from '~/types/http';
import {
  MAX_SOURCE_TEXT_LENGTH,
  STUDY_MAX_TITLE_LENGTH,
  MAX_TOPIC_LENGTH,
  clampText,
  normalizeWhitespace,
  titleFromTopic,
} from './text';
import {
  generateStudyFlashcards,
  generateStudyPlan,
  generateStudyQuiz,
  normalizeStudyTopic,
} from './generation';
import {
  computeMastery,
  buildProgressSummary,
  scheduleFlashcardReview,
  toggleCompletedStep,
} from './progress';
import { exportStudySet, validatePortableStudySet } from './exportImport';
import { gradeQuizAttempt } from './grading';
import { runTutorTurn } from './tutor';

const AUTH_REQUIRED = 'Authentication required';
const NOT_FOUND = 'Study set not found';

const sourceTypeSchema = z.enum(['topic', 'notes', 'chat', 'import']);
const difficultySchema = z.enum(['easy', 'medium', 'hard']);
const ratingSchema = z.enum(['again', 'good', 'easy']);

const createSetSchema = z
  .object({
    title: z.string().trim().min(1).max(STUDY_MAX_TITLE_LENGTH).optional(),
    topic: z.string().trim().max(MAX_TOPIC_LENGTH).optional(),
    sourceType: sourceTypeSchema.optional(),
    sourceText: z.string().max(60000).optional(),
    difficulty: difficultySchema.optional(),
  })
  .refine((value) => Boolean(value.topic?.trim() || value.sourceText?.trim()), {
    message: 'topic or sourceText is required',
  });

const updateSetSchema = z.object({
  title: z.string().trim().min(1).max(STUDY_MAX_TITLE_LENGTH).optional(),
  topic: z.string().trim().min(1).max(MAX_TOPIC_LENGTH).optional(),
});

const planPreviewSchema = z
  .object({
    topic: z.string().trim().max(MAX_TOPIC_LENGTH).optional(),
    sourceText: z.string().max(60000).optional(),
  })
  .refine((value) => Boolean(value.topic?.trim() || value.sourceText?.trim()), {
    message: 'topic or sourceText is required',
  });

const regeneratePlanSchema = z.object({
  sourceText: z.string().max(60000).optional(),
});

const quizGenerateSchema = z.object({
  count: z.number().int().min(3).max(20).optional(),
  difficulty: difficultySchema.optional(),
});

const flashcardsGenerateSchema = z.object({
  count: z.number().int().min(3).max(30).optional(),
});

const gradeSchema = z.object({
  quizId: z.string().trim().min(1).max(100),
  answers: z.union([
    z.record(z.string(), z.string()),
    z.array(z.object({ questionId: z.string().min(1), answer: z.string() })).max(100),
  ]),
});

const reviewSchema = z.object({
  rating: ratingSchema,
});

const progressSchema = z.object({
  stepId: z.string().trim().min(1).max(100),
  completed: z.boolean(),
});

const tutorSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  sessionId: z.string().trim().min(1).max(100).optional(),
});

function resolveUserId(req: ServerRequest): string | null {
  const user = req.user;
  if (!user) {
    return null;
  }
  const userId = user._id?.toString() ?? user.id;
  return userId || null;
}

function param(req: ServerRequest, key: string): string {
  const params = req.params as Record<string, string | undefined> | undefined;
  return String(params?.[key] ?? '');
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function deriveTopicFromSource(sourceText: string): string {
  const normalized = normalizeWhitespace(sourceText);
  const firstSentence = normalized.split(/(?<=[.!?])\s/)[0] ?? normalized;
  return clampText(firstSentence.replace(/[.!?]+$/, ''), 120);
}

function deriveTitleFromSource(sourceText: string): string {
  const topic = deriveTopicFromSource(sourceText);
  return topic.length > 0 ? titleFromTopic(topic) : 'Imported notes';
}

/**
 * Express handlers for Study Mode. Every persistence call goes through the
 * injected store and every generation/grading decision is delegated to the
 * pure study modules; the LLM is optional so unconfigured deployments still
 * generate plans, quizzes, flashcards and tutor replies deterministically.
 */
export function createStudyHandlers(deps: StudyHandlerDeps): StudyHandlers {
  const { store, llm } = deps;
  const now = (): Date => deps.now?.() ?? new Date();
  const generateId = (prefix: string): string => deps.generateId?.() ?? `${prefix}-${randomUUID()}`;

  function gate(req: ServerRequest, res: Response): string | null {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(401).json({ error: AUTH_REQUIRED });
      return null;
    }
    return userId;
  }

  function abortController(res: Response): AbortController {
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    return controller;
  }

  async function loadSet(
    userId: string,
    studySetId: string,
    res: Response,
  ): Promise<StudySet | null> {
    const set = await store.getStudySet(userId, studySetId);
    if (!set) {
      res.status(404).json({ error: NOT_FOUND });
      return null;
    }
    return set;
  }

  async function createSet(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = createSetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'topic or sourceText is required' });
    }
    const body = parsed.data;
    const sourceText = body.sourceText?.trim()
      ? clampText(body.sourceText, MAX_SOURCE_TEXT_LENGTH)
      : undefined;
    const topic = normalizeStudyTopic(
      body.topic?.trim() ? body.topic : deriveTopicFromSource(sourceText ?? ''),
    );
    if (!topic) {
      return res.status(400).json({ error: 'topic or sourceText is required' });
    }
    const title = clampText(
      body.title?.trim()
        ? body.title
        : sourceText && !body.topic?.trim()
          ? deriveTitleFromSource(sourceText)
          : titleFromTopic(topic),
      STUDY_MAX_TITLE_LENGTH,
    );
    const sourceType = body.sourceType ?? (sourceText ? 'notes' : 'topic');
    const controller = abortController(res);
    const current = now();
    try {
      const plan = await generateStudyPlan({
        topic,
        sourceText,
        llm,
        signal: controller.signal,
        id: generateId('plan'),
      });
      const [quiz, flashcards] = await Promise.all([
        generateStudyQuiz({
          topic,
          sourceText,
          plan,
          difficulty: (body.difficulty ?? 'medium') as StudyDifficulty,
          llm,
          signal: controller.signal,
          id: generateId('quiz'),
          now: current,
        }),
        generateStudyFlashcards({
          topic,
          sourceText,
          plan,
          llm,
          signal: controller.signal,
          idPrefix: generateId('card'),
          now: current,
        }),
      ]);
      const set = await store.createStudySet({
        userId,
        title,
        topic,
        sourceType,
        ...(sourceText ? { sourceText } : {}),
        plan,
        quizzes: [quiz],
        flashcards,
      });
      return res.status(201).json({ set });
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      logger.error('[study] Error creating study set', error);
      return res.status(500).json({ error: 'Error creating study set' });
    }
  }

  async function listSets(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const sets = await store.listStudySets(userId);
      return res.json({ sets });
    } catch (error) {
      logger.error('[study] Error listing study sets', error);
      return res.status(500).json({ error: 'Error listing study sets' });
    }
  }

  async function getSet(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      return res.json({ set });
    } catch (error) {
      logger.error('[study] Error getting study set', error);
      return res.status(500).json({ error: 'Error getting study set' });
    }
  }

  async function updateSet(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = updateSetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid study set update' });
    }
    if (parsed.data.title === undefined && parsed.data.topic === undefined) {
      return res.status(400).json({ error: 'Nothing to update' });
    }
    try {
      const set = await store.updateStudySet(userId, param(req, 'id'), parsed.data);
      if (!set) {
        return res.status(404).json({ error: NOT_FOUND });
      }
      return res.json({ set });
    } catch (error) {
      logger.error('[study] Error updating study set', error);
      return res.status(500).json({ error: 'Error updating study set' });
    }
  }

  async function deleteSet(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const deleted = await store.deleteStudySet(userId, param(req, 'id'));
      if (!deleted) {
        return res.status(404).json({ error: NOT_FOUND });
      }
      return res.json({ deleted: true });
    } catch (error) {
      logger.error('[study] Error deleting study set', error);
      return res.status(500).json({ error: 'Error deleting study set' });
    }
  }

  async function generatePlanPreview(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = planPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'topic or sourceText is required' });
    }
    const sourceText = parsed.data.sourceText?.trim()
      ? clampText(parsed.data.sourceText, MAX_SOURCE_TEXT_LENGTH)
      : undefined;
    const topic = normalizeStudyTopic(
      parsed.data.topic?.trim() ? parsed.data.topic : deriveTopicFromSource(sourceText ?? ''),
    );
    if (!topic) {
      return res.status(400).json({ error: 'topic or sourceText is required' });
    }
    const controller = abortController(res);
    try {
      const plan = await generateStudyPlan({
        topic,
        sourceText,
        llm,
        signal: controller.signal,
        id: generateId('plan'),
      });
      return res.json({ plan });
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      logger.error('[study] Error generating plan', error);
      return res.status(500).json({ error: 'Error generating plan' });
    }
  }

  async function regeneratePlan(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = regeneratePlanSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid plan request' });
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      const sourceText = parsed.data.sourceText?.trim()
        ? clampText(parsed.data.sourceText, MAX_SOURCE_TEXT_LENGTH)
        : set.sourceText;
      const controller = abortController(res);
      const current = now();
      const plan = await generateStudyPlan({
        topic: set.topic,
        sourceText,
        llm,
        signal: controller.signal,
        id: generateId('plan'),
      });
      const completedStepIds: string[] = [];
      const mastery = computeMastery(
        set.progress.quizAttempts,
        set.flashcards,
        { completedStepIds },
        plan,
      );
      const updated = await store.updateStudySet(userId, set.id, {
        plan,
        progress: { ...set.progress, completedStepIds, mastery, updatedAt: current.toISOString() },
      });
      if (!updated) {
        return res.status(404).json({ error: NOT_FOUND });
      }
      return res.json({ set: updated, plan });
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      logger.error('[study] Error regenerating plan', error);
      return res.status(500).json({ error: 'Error regenerating plan' });
    }
  }

  async function generateQuiz(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = quizGenerateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid quiz options' });
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      const controller = abortController(res);
      const current = now();
      const quiz = await generateStudyQuiz({
        topic: set.topic,
        sourceText: set.sourceText,
        plan: set.plan,
        count: parsed.data.count,
        difficulty: parsed.data.difficulty,
        llm,
        signal: controller.signal,
        id: generateId('quiz'),
        now: current,
      });
      const quizzes = [...set.quizzes, quiz].slice(-20);
      const updated = await store.updateStudySet(userId, set.id, { quizzes });
      if (!updated) {
        return res.status(404).json({ error: NOT_FOUND });
      }
      return res.status(201).json({ set: updated, quiz });
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      logger.error('[study] Error generating quiz', error);
      return res.status(500).json({ error: 'Error generating quiz' });
    }
  }

  async function generateFlashcards(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = flashcardsGenerateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid flashcard options' });
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      const controller = abortController(res);
      const current = now();
      const generated = await generateStudyFlashcards({
        topic: set.topic,
        sourceText: set.sourceText,
        plan: set.plan,
        count: parsed.data.count,
        llm,
        signal: controller.signal,
        idPrefix: generateId('card'),
        now: current,
      });
      const seen = new Set(set.flashcards.map((card) => card.front.trim().toLowerCase()));
      const fresh = generated.filter((card) => {
        const key = card.front.trim().toLowerCase();
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
      const flashcards = [...set.flashcards, ...fresh].slice(-200);
      const updated = await store.updateStudySet(userId, set.id, { flashcards });
      if (!updated) {
        return res.status(404).json({ error: NOT_FOUND });
      }
      return res.status(201).json({ set: updated, flashcards: fresh });
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      logger.error('[study] Error generating flashcards', error);
      return res.status(500).json({ error: 'Error generating flashcards' });
    }
  }

  async function gradeQuiz(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = gradeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'quizId and answers are required' });
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      const quiz = set.quizzes.find((entry) => entry.id === parsed.data.quizId);
      if (!quiz) {
        return res.status(404).json({ error: 'Quiz not found' });
      }
      const current = now();
      const attempt = gradeQuizAttempt(
        quiz,
        parsed.data.answers as
          | Record<string, string>
          | Array<{ questionId: string; answer: string }>,
        {
          id: generateId('attempt'),
          now: current,
        },
      );
      const attempts = [...set.progress.quizAttempts, attempt];
      const mastery = computeMastery(attempts, set.flashcards, set.progress, set.plan);
      const updated = await store.recordQuizAttempt({
        userId,
        studySetId: set.id,
        attempt,
        mastery,
      });
      if (!updated) {
        return res.status(404).json({ error: NOT_FOUND });
      }
      return res.json({
        attempt,
        set: updated,
        progress: buildProgressSummary(updated, current),
      });
    } catch (error) {
      logger.error('[study] Error grading quiz', error);
      return res.status(500).json({ error: 'Error grading quiz' });
    }
  }

  async function reviewFlashcard(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "rating must be 'again', 'good' or 'easy'" });
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      const cardId = param(req, 'cardId');
      const card = set.flashcards.find((entry) => entry.id === cardId);
      if (!card) {
        return res.status(404).json({ error: 'Flashcard not found' });
      }
      const current = now();
      const rating = parsed.data.rating as FlashcardRating;
      const outcome = scheduleFlashcardReview(card, rating, current);
      const nextCards = set.flashcards.map((entry) => (entry.id === cardId ? outcome.card : entry));
      const mastery = computeMastery(set.progress.quizAttempts, nextCards, set.progress, set.plan);
      const updated = await store.recordFlashcardReview({
        userId,
        studySetId: set.id,
        cardId,
        ease: outcome.ease,
        intervalDays: outcome.intervalDays,
        dueAt: outcome.dueAt,
        reviews: outcome.reviews,
        lapses: outcome.lapses,
        lastRating: outcome.lastRating,
        mastery,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Flashcard not found' });
      }
      return res.json({
        card: outcome.card,
        set: updated,
        progress: buildProgressSummary(updated, current),
      });
    } catch (error) {
      logger.error('[study] Error reviewing flashcard', error);
      return res.status(500).json({ error: 'Error reviewing flashcard' });
    }
  }

  async function getProgress(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      return res.json({ progress: buildProgressSummary(set, now()) });
    } catch (error) {
      logger.error('[study] Error getting progress', error);
      return res.status(500).json({ error: 'Error getting progress' });
    }
  }

  async function updateProgress(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = progressSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'stepId and completed are required' });
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      const stepExists = set.plan.steps.some((step) => step.id === parsed.data.stepId);
      if (!stepExists) {
        return res.status(400).json({ error: 'Step not found in plan' });
      }
      const current = now();
      const completedStepIds = toggleCompletedStep(
        set.progress,
        parsed.data.stepId,
        parsed.data.completed,
      );
      const mastery = computeMastery(
        set.progress.quizAttempts,
        set.flashcards,
        { completedStepIds },
        set.plan,
      );
      const updated = await store.updateStudyProgress({
        userId,
        studySetId: set.id,
        completedStepIds,
        mastery,
      });
      if (!updated) {
        return res.status(404).json({ error: NOT_FOUND });
      }
      return res.json({
        set: updated,
        progress: buildProgressSummary(updated, current),
      });
    } catch (error) {
      logger.error('[study] Error updating progress', error);
      return res.status(500).json({ error: 'Error updating progress' });
    }
  }

  async function tutorTurn(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = tutorSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'message is required' });
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      let session: StudySession | null = null;
      if (parsed.data.sessionId) {
        session = await store.getStudySession(userId, parsed.data.sessionId);
        if (!session || session.setId !== set.id) {
          return res.status(404).json({ error: 'Tutor session not found' });
        }
      } else {
        session = await store.createStudySession({
          userId,
          setId: set.id,
          kind: 'tutor',
          messages: [],
        });
      }
      const controller = abortController(res);
      const current = now();
      const userMessage: StudySessionMessage = {
        role: 'user',
        content: parsed.data.message,
        at: current.toISOString(),
      };
      const result = await runTutorTurn({
        topic: set.topic,
        plan: set.plan,
        history: session.messages,
        message: parsed.data.message,
        llm,
        signal: controller.signal,
      });
      const assistantMessage: StudySessionMessage = {
        role: 'assistant',
        content: result.reply,
        at: now().toISOString(),
      };
      const messages = [...session.messages, userMessage, assistantMessage].slice(-200);
      const updated = await store.updateStudySession(userId, session.id, {
        messages,
        status: 'active',
      });
      if (!updated) {
        return res.status(404).json({ error: 'Tutor session not found' });
      }
      return res.json({
        session: updated,
        reply: result.reply,
        generatedBy: result.generatedBy,
      });
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      logger.error('[study] Error in tutor turn', error);
      return res.status(500).json({ error: 'Error in tutor turn' });
    }
  }

  async function listSessions(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      const sessions = await store.listStudySessions(userId, set.id);
      return res.json({ sessions });
    } catch (error) {
      logger.error('[study] Error listing sessions', error);
      return res.status(500).json({ error: 'Error listing sessions' });
    }
  }

  async function getSession(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const session = await store.getStudySession(userId, param(req, 'sessionId'));
      if (!session) {
        return res.status(404).json({ error: 'Tutor session not found' });
      }
      return res.json({ session });
    } catch (error) {
      logger.error('[study] Error getting session', error);
      return res.status(500).json({ error: 'Error getting session' });
    }
  }

  async function deleteSession(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const deleted = await store.deleteStudySession(userId, param(req, 'sessionId'));
      if (!deleted) {
        return res.status(404).json({ error: 'Tutor session not found' });
      }
      return res.json({ deleted: true });
    } catch (error) {
      logger.error('[study] Error deleting session', error);
      return res.status(500).json({ error: 'Error deleting session' });
    }
  }

  async function exportSet(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const set = await loadSet(userId, param(req, 'id'), res);
      if (!set) {
        return res;
      }
      return res.json(exportStudySet(set, now()));
    } catch (error) {
      logger.error('[study] Error exporting study set', error);
      return res.status(500).json({ error: 'Error exporting study set' });
    }
  }

  async function importSet(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const body = req.body as Record<string, unknown> | null | undefined;
    const payload =
      body != null && typeof body === 'object' && 'studySet' in body ? body.studySet : body;
    const current = now();
    const validation = validatePortableStudySet(payload, current);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    try {
      const portable = validation.value;
      const set = await store.createStudySet({
        userId,
        title: portable.title,
        topic: portable.topic,
        sourceType: 'import',
        ...(portable.sourceText ? { sourceText: portable.sourceText } : {}),
        plan: portable.plan,
        quizzes: portable.quizzes,
        flashcards: portable.flashcards,
      });
      return res.status(201).json({ set });
    } catch (error) {
      logger.error('[study] Error importing study set', error);
      return res.status(500).json({ error: 'Error importing study set' });
    }
  }

  return {
    createSet,
    listSets,
    getSet,
    updateSet,
    deleteSet,
    generatePlanPreview,
    regeneratePlan,
    generateQuiz,
    generateFlashcards,
    gradeQuiz,
    reviewFlashcard,
    getProgress,
    updateProgress,
    tutorTurn,
    listSessions,
    getSession,
    deleteSession,
    exportSet,
    importSet,
  };
}
