import type { Response } from 'express';
import type {
  StudyFlashcard,
  StudyLlm,
  StudyPlan,
  StudyQuiz,
  StudySession,
  StudySet,
  StudyStore,
} from './types';
import type { ServerRequest } from '~/types/http';
import {
  buildProgressSummary,
  computeMastery,
  scheduleFlashcardReview,
  toggleCompletedStep,
} from './progress';
import { generateStudyFlashcards, generateStudyPlan, generateStudyQuiz } from './generation';
import { exportStudySet, validatePortableStudySet } from './exportImport';
import { gradeQuestion, gradeQuizAttempt } from './grading';
import { createStudyHandlers } from './handlers';
import { runTutorTurn } from './tutor';

const USER_ID = '507f1f77bcf86cd799439011';
const SET_ID = '507f1f77bcf86cd799439022';
const SOURCE_TEXT =
  'Photosynthesis converts light energy into chemical energy. Chlorophyll absorbs light in the chloroplast. The Calvin cycle fixes carbon dioxide into glucose. Plants release oxygen as a byproduct of photosynthesis.';

const NOW = new Date('2026-03-01T12:00:00.000Z');

function llmReturning(reply: string): StudyLlm {
  return { complete: jest.fn().mockResolvedValue(reply) };
}

function llmFailing(error: Error = new Error('gateway down')): StudyLlm {
  return { complete: jest.fn().mockRejectedValue(error) };
}

function makePlan(): StudyPlan {
  return {
    id: 'plan-1',
    title: 'Study plan: Photosynthesis',
    overview: 'Overview',
    objectives: ['Explain chlorophyll'],
    estimatedMinutes: 30,
    generatedBy: 'template',
    steps: [
      {
        id: 'step-1',
        title: 'Foundations of photosynthesis',
        summary: 'Light energy becomes chemical energy.',
        objectives: ['Define chlorophyll'],
        estimatedMinutes: 15,
      },
      {
        id: 'step-2',
        title: 'Core concepts of photosynthesis',
        summary: 'The Calvin cycle fixes carbon dioxide.',
        objectives: ['Explain the Calvin cycle'],
        estimatedMinutes: 15,
      },
    ],
  };
}

function makeQuiz(): StudyQuiz {
  return {
    id: 'quiz-1',
    title: 'Quiz: Photosynthesis',
    difficulty: 'medium',
    generatedAt: NOW.toISOString(),
    questions: [
      {
        id: 'q-1',
        type: 'mcq',
        prompt: 'Which pigment absorbs light?',
        options: ['Chlorophyll', 'Glucose', 'Oxygen', 'Carbon dioxide'],
        answer: 'Chlorophyll',
        explanation: 'Chlorophyll absorbs light in the chloroplast.',
      },
      {
        id: 'q-2',
        type: 'short',
        prompt: 'What does the Calvin cycle fix?',
        answer: 'The Calvin cycle fixes carbon dioxide into glucose.',
        explanation: 'Carbon dioxide is fixed into glucose.',
      },
    ],
  };
}

function makeCard(overrides: Partial<StudyFlashcard> = {}): StudyFlashcard {
  return {
    id: 'card-1',
    front: 'What is chlorophyll?',
    back: 'A pigment that absorbs light.',
    ease: 2.5,
    intervalDays: 0,
    dueAt: NOW.toISOString(),
    reviews: 0,
    lapses: 0,
    ...overrides,
  };
}

function makeSet(overrides: Partial<StudySet> = {}): StudySet {
  return {
    id: SET_ID,
    userId: USER_ID,
    title: 'Photosynthesis',
    topic: 'photosynthesis',
    sourceType: 'notes',
    sourceText: SOURCE_TEXT,
    plan: makePlan(),
    quizzes: [makeQuiz()],
    flashcards: [makeCard()],
    progress: {
      mastery: 0,
      completedStepIds: [],
      quizAttempts: [],
      cardsReviewed: 0,
    },
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

describe('generateStudyPlan', () => {
  it('builds a deterministic multi-step plan from a topic and notes', async () => {
    const plan = await generateStudyPlan({
      topic: 'photosynthesis',
      sourceText: SOURCE_TEXT,
      id: 'plan-test',
    });

    expect(plan.id).toBe('plan-test');
    expect(plan.generatedBy).toBe('template');
    expect(plan.steps).toHaveLength(4);
    expect(plan.steps[0].objectives.length).toBeGreaterThan(0);
    expect(plan.overview).toContain('photosynthesis');
    expect(plan.estimatedMinutes).toBeGreaterThan(0);
  });

  it('uses a valid LLM plan response', async () => {
    const llm = llmReturning(
      JSON.stringify({
        title: 'Custom plan',
        overview: 'A focused plan.',
        objectives: ['Remember the light reactions'],
        steps: [
          {
            title: 'Light reactions',
            summary: 'Thylakoid membrane',
            objectives: ['Trace electrons'],
            estimatedMinutes: 20,
          },
          {
            title: 'Calvin cycle',
            summary: 'Stroma reactions',
            objectives: ['Follow carbon'],
            estimatedMinutes: 25,
          },
        ],
      }),
    );
    const plan = await generateStudyPlan({ topic: 'photosynthesis', llm, id: 'plan-llm' });

    expect(plan.generatedBy).toBe('llm');
    expect(plan.title).toBe('Custom plan');
    expect(plan.steps.map((step) => step.title)).toEqual(['Light reactions', 'Calvin cycle']);
    expect(plan.estimatedMinutes).toBe(45);
  });

  it('falls back to the template when the LLM returns invalid JSON or fails', async () => {
    const invalid = await generateStudyPlan({
      topic: 'photosynthesis',
      llm: llmReturning('not json'),
      id: 'plan-invalid',
    });
    expect(invalid.generatedBy).toBe('template');
    expect(invalid.steps).toHaveLength(4);

    const failed = await generateStudyPlan({
      topic: 'photosynthesis',
      llm: llmFailing(),
      id: 'plan-failed',
    });
    expect(failed.generatedBy).toBe('template');
  });
});

describe('generateStudyQuiz', () => {
  it('creates a mix of MCQ and short-answer questions from the source', async () => {
    const quiz = await generateStudyQuiz({
      topic: 'photosynthesis',
      sourceText: SOURCE_TEXT,
      plan: makePlan(),
      count: 6,
      difficulty: 'hard',
      id: 'quiz-test',
      now: NOW,
    });

    expect(quiz.id).toBe('quiz-test');
    expect(quiz.difficulty).toBe('hard');
    expect(quiz.questions).toHaveLength(6);
    expect(quiz.questions.some((question) => question.type === 'mcq')).toBe(true);
    expect(quiz.questions.some((question) => question.type === 'short')).toBe(true);
    for (const question of quiz.questions) {
      if (question.type === 'mcq') {
        expect(question.options).toHaveLength(4);
        expect(question.options).toContain(question.answer);
      } else {
        expect(question.answer.length).toBeGreaterThan(0);
      }
    }
  });

  it('parses an LLM quiz and rejects malformed MCQ answers', async () => {
    const llm = llmReturning(
      JSON.stringify({
        title: 'AI quiz',
        questions: [
          {
            type: 'mcq',
            prompt: 'Pick the pigment',
            options: ['Chlorophyll', 'Glucose', 'Oxygen', 'Water'],
            answer: 'chlorophyll',
          },
          { type: 'mcq', prompt: 'Bad one', options: ['A', 'B'], answer: 'C' },
          { type: 'short', prompt: 'Explain the Calvin cycle', answer: 'It fixes carbon.' },
        ],
      }),
    );
    const quiz = await generateStudyQuiz({
      topic: 'photosynthesis',
      sourceText: SOURCE_TEXT,
      llm,
      id: 'quiz-llm',
      now: NOW,
    });

    expect(quiz.title).toBe('AI quiz');
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0].answer).toBe('Chlorophyll');
  });

  it('falls back deterministically when the LLM is unavailable', async () => {
    const quiz = await generateStudyQuiz({
      topic: 'photosynthesis',
      sourceText: SOURCE_TEXT,
      plan: makePlan(),
      count: 4,
      llm: llmFailing(),
      id: 'quiz-fallback',
      now: NOW,
    });
    expect(quiz.questions).toHaveLength(4);
    expect(quiz.questions[0].type).toBe('mcq');
  });
});

describe('generateStudyFlashcards', () => {
  it('creates cards with initial scheduling from notes and plan', async () => {
    const cards = await generateStudyFlashcards({
      topic: 'photosynthesis',
      sourceText: SOURCE_TEXT,
      plan: makePlan(),
      count: 6,
      idPrefix: 'card-test',
      now: NOW,
    });

    expect(cards.length).toBeGreaterThanOrEqual(4);
    expect(cards.length).toBeLessThanOrEqual(6);
    expect(new Set(cards.map((card) => card.front)).size).toBe(cards.length);
    expect(cards[0]).toMatchObject({
      ease: 2.5,
      intervalDays: 0,
      reviews: 0,
      lapses: 0,
      dueAt: NOW.toISOString(),
    });
    expect(cards[0].id).toBe('card-test-1');
  });

  it('uses LLM cards when valid and falls back otherwise', async () => {
    const llm = llmReturning(
      JSON.stringify({
        cards: [
          { front: 'What is chlorophyll?', back: 'The light-absorbing pigment.' },
          { front: 'Where does the Calvin cycle happen?', back: 'In the stroma.' },
        ],
      }),
    );
    const cards = await generateStudyFlashcards({
      topic: 'photosynthesis',
      llm,
      count: 3,
      idPrefix: 'llm-card',
      now: NOW,
    });
    expect(cards.map((card) => card.front)).toEqual([
      'What is chlorophyll?',
      'Where does the Calvin cycle happen?',
    ]);

    const fallback = await generateStudyFlashcards({
      topic: 'photosynthesis',
      sourceText: SOURCE_TEXT,
      llm: llmReturning('{"cards":[]}'),
      count: 3,
      idPrefix: 'fallback-card',
      now: NOW,
    });
    expect(fallback.length).toBeGreaterThanOrEqual(1);
    expect(fallback[0].id).toBe('fallback-card-1');
  });
});

describe('grading', () => {
  const quiz = makeQuiz();

  it('grades MCQ by option text, letter or index and rejects wrong answers', () => {
    const question = quiz.questions[0];
    expect(gradeQuestion(question, 'Chlorophyll')).toMatchObject({ correct: true, score: 1 });
    expect(gradeQuestion(question, 'a')).toMatchObject({ correct: true, score: 1 });
    expect(gradeQuestion(question, '1')).toMatchObject({ correct: true, score: 1 });
    expect(gradeQuestion(question, 'Glucose')).toMatchObject({ correct: false, score: 0 });
    expect(gradeQuestion(question, '')).toMatchObject({ correct: false, score: 0 });
    expect(gradeQuestion(question, 'Glucose').expectedAnswer).toBe('Chlorophyll');
  });

  it('grades short answers by key-term coverage', () => {
    const question = quiz.questions[1];
    const strong = gradeQuestion(question, 'It fixes carbon dioxide into glucose');
    expect(strong.correct).toBe(true);
    expect(strong.score).toBeGreaterThanOrEqual(0.5);

    const partial = gradeQuestion(question, 'It fixes carbon');
    expect(partial.correct).toBe(false);

    const empty = gradeQuestion(question, '   ');
    expect(empty).toMatchObject({ correct: false, score: 0 });
  });

  it('grades a whole attempt with score, total and percent', () => {
    const attempt = gradeQuizAttempt(
      quiz,
      { 'q-1': 'Chlorophyll', 'q-2': 'The Calvin cycle fixes carbon dioxide into glucose.' },
      { id: 'attempt-1', now: NOW },
    );
    expect(attempt).toMatchObject({
      id: 'attempt-1',
      quizId: 'quiz-1',
      score: 2,
      total: 2,
      percent: 100,
      completedAt: NOW.toISOString(),
    });

    const partial = gradeQuizAttempt(quiz, [{ questionId: 'q-1', answer: 'Oxygen' }], {
      id: 'attempt-2',
      now: NOW,
    });
    expect(partial.score).toBe(0);
    expect(partial.percent).toBe(0);
    expect(partial.answers[1].feedback).toBe('No answer given.');
  });
});

describe('spaced repetition and mastery', () => {
  it('schedules again, good and easy reviews', () => {
    const fresh = makeCard();
    const again = scheduleFlashcardReview(fresh, 'again', NOW);
    expect(again.intervalDays).toBe(0);
    expect(again.lapses).toBe(1);
    expect(again.reviews).toBe(1);
    expect(again.ease).toBe(2.3);
    expect(Date.parse(again.dueAt)).toBe(NOW.getTime() + 10 * 60 * 1000);

    const good = scheduleFlashcardReview(fresh, 'good', NOW);
    expect(good.intervalDays).toBe(1);
    expect(good.ease).toBe(2.5);
    expect(Date.parse(good.dueAt)).toBe(NOW.getTime() + 24 * 60 * 60 * 1000);

    const easy = scheduleFlashcardReview(fresh, 'easy', NOW);
    expect(easy.intervalDays).toBe(3);
    expect(easy.ease).toBe(2.65);

    const secondGood = scheduleFlashcardReview(good.card, 'good', NOW);
    expect(secondGood.intervalDays).toBe(3);
    expect(secondGood.reviews).toBe(2);
  });

  it('computes mastery from available evidence and renormalizes', () => {
    expect(computeMastery([], [makeCard()], undefined, makePlan())).toBe(0);

    const perfectAttempt = gradeQuizAttempt(
      makeQuiz(),
      { 'q-1': 'Chlorophyll', 'q-2': 'The Calvin cycle fixes carbon dioxide into glucose.' },
      { id: 'a1', now: NOW },
    );
    expect(
      computeMastery([perfectAttempt], [makeCard()], { completedStepIds: [] }, makePlan()),
    ).toBe(100);

    const halfAttempt = { ...perfectAttempt, percent: 50 };
    expect(computeMastery([halfAttempt], [makeCard()], { completedStepIds: [] }, makePlan())).toBe(
      50,
    );

    const reviewed = makeCard({ reviews: 3, intervalDays: 7, ease: 2.5, lapses: 0 });
    const mastery = computeMastery(
      [halfAttempt],
      [reviewed],
      { completedStepIds: ['step-1'] },
      makePlan(),
    );
    expect(mastery).toBeGreaterThan(50);
    expect(mastery).toBeLessThanOrEqual(100);
  });

  it('toggles completed steps and summarizes progress', () => {
    const ids = toggleCompletedStep(makeSet().progress, 'step-1', true);
    expect(ids).toEqual(['step-1']);
    expect(
      toggleCompletedStep({ ...makeSet().progress, completedStepIds: ids }, 'step-1', false),
    ).toEqual([]);

    const attempt = gradeQuizAttempt(
      makeQuiz(),
      { 'q-1': 'Chlorophyll', 'q-2': 'The Calvin cycle fixes carbon dioxide into glucose.' },
      { id: 'a1', now: NOW },
    );
    const set = makeSet({
      progress: {
        mastery: 75,
        completedStepIds: ['step-1', 'unknown-step'],
        quizAttempts: [attempt],
        cardsReviewed: 2,
        updatedAt: NOW.toISOString(),
      },
    });
    const summary = buildProgressSummary(set, NOW);
    expect(summary).toMatchObject({
      setId: SET_ID,
      mastery: 75,
      planSteps: { completed: 1, total: 2, percent: 50 },
      quizzes: { count: 1, attempts: 1, averagePercent: 100, bestPercent: 100, lastPercent: 100 },
      flashcards: { total: 1, due: 1, reviewed: 2, mastered: 0 },
    });
    expect(summary.lastActivityAt).toBe(NOW.toISOString());
  });
});

describe('runTutorTurn', () => {
  it('returns a Socratic fallback question without an LLM', async () => {
    const result = await runTutorTurn({
      topic: 'photosynthesis',
      plan: makePlan(),
      history: [],
      message: 'What is chlorophyll?',
    });
    expect(result.generatedBy).toBe('template');
    expect(result.reply).toContain('?');
    expect(result.reply.toLowerCase()).not.toContain('chlorophyll absorbs light');
  });

  it('uses the LLM reply when available and degrades on failure', async () => {
    const llm = llmReturning('What do you think absorbs the light?');
    const result = await runTutorTurn({
      topic: 'photosynthesis',
      history: [],
      message: 'Help me understand',
      llm,
    });
    expect(result).toEqual({ reply: 'What do you think absorbs the light?', generatedBy: 'llm' });

    const fallback = await runTutorTurn({
      topic: 'photosynthesis',
      history: [],
      message: "I don't know",
      llm: llmFailing(),
    });
    expect(fallback.generatedBy).toBe('template');
    expect(fallback.reply).toContain('?');
  });
});

describe('export and import', () => {
  it('round-trips a study set and resets scheduling on import', () => {
    const set = makeSet({
      flashcards: [
        makeCard({ reviews: 4, intervalDays: 12, ease: 3.1, dueAt: '2026-04-01T00:00:00.000Z' }),
      ],
    });
    const exported = exportStudySet(set, NOW);
    expect(exported.formatVersion).toBe(1);
    expect(exported.flashcards[0]).toMatchObject({
      reviews: 0,
      intervalDays: 0,
      ease: 2.5,
      dueAt: NOW.toISOString(),
    });

    const validated = validatePortableStudySet(exported, NOW);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.value.title).toBe(set.title);
      expect(validated.value.plan.steps).toHaveLength(2);
      expect(validated.value.quizzes[0].questions).toHaveLength(2);
      expect(validated.value.flashcards).toHaveLength(1);
    }
  });

  it('rejects invalid payloads and drops malformed quiz questions', () => {
    expect(validatePortableStudySet({ title: 'x' }, NOW).ok).toBe(false);
    expect(validatePortableStudySet('nope', NOW).ok).toBe(false);

    const result = validatePortableStudySet(
      {
        topic: 'cells',
        plan: { steps: [{ title: 'Step one' }] },
        quizzes: [
          {
            questions: [
              { type: 'mcq', prompt: 'Broken', options: ['Only one'], answer: 'Only one' },
              { type: 'short', prompt: 'Define a cell', answer: 'Basic unit of life' },
            ],
          },
        ],
      },
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.plan.steps[0].id).toBe('step-1');
      expect(result.value.quizzes[0].questions).toHaveLength(1);
      expect(result.value.quizzes[0].questions[0].type).toBe('short');
    }
  });
});

interface MockResponse {
  res: Response;
  statusCode: number;
  body: Record<string, unknown> | undefined;
  ended: boolean;
  on(event: string, listener: () => void): unknown;
}

function mockResponse(): MockResponse {
  const state: MockResponse = {
    res: undefined as unknown as Response,
    statusCode: 200,
    body: undefined,
    ended: false,
    on: () => undefined,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      return res;
    },
    end() {
      state.ended = true;
      return res;
    },
    on() {
      return res;
    },
  };
  state.res = res as unknown as Response;
  return state;
}

function serverRequest(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: USER_ID },
    params: {},
    body: {},
    ...overrides,
  } as unknown as ServerRequest;
}

function createFakeStore(initial: StudySet = makeSet()) {
  let current: StudySet | null = initial;
  const sessions: StudySession[] = [];
  const store: StudyStore = {
    createStudySet: jest.fn(async (input) => ({
      ...makeSet(),
      ...input,
      id: SET_ID,
      progress: { mastery: 0, completedStepIds: [], quizAttempts: [], cardsReviewed: 0 },
    })),
    listStudySets: jest.fn(async () => (current ? [current] : [])),
    getStudySet: jest.fn(async () => current),
    updateStudySet: jest.fn(async (_userId, _id, patch) => {
      if (!current) {
        return null;
      }
      current = { ...current, ...patch } as StudySet;
      return current;
    }),
    deleteStudySet: jest.fn(async () => {
      current = null;
      return true;
    }),
    recordQuizAttempt: jest.fn(async (input) => {
      if (!current) {
        return null;
      }
      current = {
        ...current,
        progress: {
          ...current.progress,
          mastery: input.mastery,
          quizAttempts: [...current.progress.quizAttempts, input.attempt],
        },
      };
      return current;
    }),
    recordFlashcardReview: jest.fn(async (input) => {
      if (!current) {
        return null;
      }
      current = {
        ...current,
        flashcards: current.flashcards.map((card) =>
          card.id === input.cardId
            ? {
                ...card,
                ease: input.ease,
                intervalDays: input.intervalDays,
                dueAt: input.dueAt,
                reviews: input.reviews,
                lapses: input.lapses,
                lastRating: input.lastRating,
              }
            : card,
        ),
        progress: {
          ...current.progress,
          mastery: input.mastery,
          cardsReviewed: current.progress.cardsReviewed + 1,
        },
      };
      return current;
    }),
    updateStudyProgress: jest.fn(async (input) => {
      if (!current) {
        return null;
      }
      current = {
        ...current,
        progress: {
          ...current.progress,
          ...(input.completedStepIds ? { completedStepIds: input.completedStepIds } : {}),
          ...(typeof input.mastery === 'number' ? { mastery: input.mastery } : {}),
        },
      };
      return current;
    }),
    createStudySession: jest.fn(async (input) => {
      const session: StudySession = {
        id: 'session-1',
        userId: input.userId,
        setId: input.setId,
        kind: input.kind ?? 'tutor',
        status: 'active',
        messages: input.messages ?? [],
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      };
      sessions.push(session);
      return session;
    }),
    getStudySession: jest.fn(
      async (_userId, sessionId) => sessions.find((s) => s.id === sessionId) ?? null,
    ),
    listStudySessions: jest.fn(async () => sessions),
    updateStudySession: jest.fn(async (_userId, sessionId, patch) => {
      const index = sessions.findIndex((session) => session.id === sessionId);
      if (index === -1) {
        return null;
      }
      sessions[index] = { ...sessions[index], ...patch } as StudySession;
      return sessions[index];
    }),
    deleteStudySession: jest.fn(async () => true),
  };
  return { store, sessions };
}

describe('createStudyHandlers', () => {
  it('creates a set with generated plan, quiz and flashcards', async () => {
    const { store } = createFakeStore();
    const handlers = createStudyHandlers({ store, now: () => NOW });
    const res = mockResponse();

    await handlers.createSet(
      serverRequest({ body: { topic: 'photosynthesis', sourceText: SOURCE_TEXT } }),
      res.res,
    );

    expect(res.statusCode).toBe(201);
    expect(store.createStudySet).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        topic: 'photosynthesis',
        sourceType: 'notes',
        plan: expect.objectContaining({ generatedBy: 'template' }),
        quizzes: expect.any(Array),
        flashcards: expect.any(Array),
      }),
    );
    const set = res.body?.set as StudySet;
    expect(set.quizzes[0].questions.length).toBeGreaterThan(0);
    expect(set.flashcards.length).toBeGreaterThan(0);
  });

  it('rejects unauthenticated and invalid create requests', async () => {
    const { store } = createFakeStore();
    const handlers = createStudyHandlers({ store });
    const unauth = mockResponse();
    await handlers.listSets(serverRequest({ user: undefined }), unauth.res);
    expect(unauth.statusCode).toBe(401);

    const invalid = mockResponse();
    await handlers.createSet(serverRequest({ body: {} }), invalid.res);
    expect(invalid.statusCode).toBe(400);
    expect(store.createStudySet).not.toHaveBeenCalled();
  });

  it('grades a quiz, records the attempt and updates mastery', async () => {
    const { store } = createFakeStore();
    const handlers = createStudyHandlers({ store, now: () => NOW });
    const res = mockResponse();

    await handlers.gradeQuiz(
      serverRequest({
        params: { id: SET_ID },
        body: {
          quizId: 'quiz-1',
          answers: {
            'q-1': 'Chlorophyll',
            'q-2': 'The Calvin cycle fixes carbon dioxide into glucose.',
          },
        },
      }),
      res.res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body?.attempt).toMatchObject({ percent: 100, total: 2 });
    expect(res.body?.set).toMatchObject({ progress: { mastery: 100 } });
    expect((res.body?.progress as { mastery: number }).mastery).toBe(100);
  });

  it('reviews a flashcard, saves the schedule and returns the updated card', async () => {
    const { store } = createFakeStore();
    const handlers = createStudyHandlers({ store, now: () => NOW });
    const res = mockResponse();

    await handlers.reviewFlashcard(
      serverRequest({ params: { id: SET_ID, cardId: 'card-1' }, body: { rating: 'easy' } }),
      res.res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body?.card).toMatchObject({ intervalDays: 3, reviews: 1, lastRating: 'easy' });
    expect(store.recordFlashcardReview).toHaveBeenCalledWith(
      expect.objectContaining({ studySetId: SET_ID, cardId: 'card-1', intervalDays: 3 }),
    );
  });

  it('runs a Socratic tutor turn and persists the session transcript', async () => {
    const { store, sessions } = createFakeStore();
    const handlers = createStudyHandlers({ store, now: () => NOW });
    const res = mockResponse();

    await handlers.tutorTurn(
      serverRequest({ params: { id: SET_ID }, body: { message: 'What is chlorophyll?' } }),
      res.res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body?.reply).toEqual(expect.any(String));
    expect(sessions).toHaveLength(1);
    expect(sessions[0].messages).toHaveLength(2);
    expect(sessions[0].messages[0]).toMatchObject({
      role: 'user',
      content: 'What is chlorophyll?',
    });
    expect(sessions[0].messages[1]).toMatchObject({ role: 'assistant' });
  });

  it('exports and imports a portable study set', async () => {
    const { store } = createFakeStore();
    const handlers = createStudyHandlers({ store, now: () => NOW });

    const exported = mockResponse();
    await handlers.exportSet(serverRequest({ params: { id: SET_ID } }), exported.res);
    expect(exported.statusCode).toBe(200);
    expect(exported.body).toMatchObject({ formatVersion: 1, topic: 'photosynthesis' });

    const imported = mockResponse();
    await handlers.importSet(serverRequest({ body: exported.body }), imported.res);
    expect(imported.statusCode).toBe(201);
    expect(store.createStudySet).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: 'import', topic: 'photosynthesis' }),
    );
  });

  it('returns 404 for unknown sets and validates progress step ids', async () => {
    const { store } = createFakeStore();
    store.getStudySet = jest.fn(async () => null);
    const handlers = createStudyHandlers({ store });
    const missing = mockResponse();
    await handlers.getSet(serverRequest({ params: { id: SET_ID } }), missing.res);
    expect(missing.statusCode).toBe(404);

    const { store: store2 } = createFakeStore();
    const handlers2 = createStudyHandlers({ store: store2 });
    const badStep = mockResponse();
    await handlers2.updateProgress(
      serverRequest({ params: { id: SET_ID }, body: { stepId: 'nope', completed: true } }),
      badStep.res,
    );
    expect(badStep.statusCode).toBe(400);
  });
});
