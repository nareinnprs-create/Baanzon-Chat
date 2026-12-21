import { z } from 'zod';
import type {
  PortableStudySet,
  StudyDifficulty,
  StudyFlashcard,
  StudyPlan,
  StudyQuiz,
  StudyQuizQuestion,
  StudySet,
  StudySourceType,
} from './types';
import { STUDY_MAX_TITLE_LENGTH, MAX_TOPIC_LENGTH, clampText, titleFromTopic } from './text';

const stepSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(1).max(300),
  summary: z.string().max(4000).optional(),
  objectives: z.array(z.string().max(300)).max(10).optional(),
  estimatedMinutes: z.number().min(0).max(1440).optional(),
});

const planSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  overview: z.string().max(8000).optional(),
  objectives: z.array(z.string().max(300)).max(20).optional(),
  estimatedMinutes: z.number().min(0).max(100000).optional(),
  steps: z.array(stepSchema).min(1).max(30),
});

const questionSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  type: z.enum(['mcq', 'short']),
  prompt: z.string().trim().min(1).max(4000),
  options: z.array(z.string().max(500)).max(8).optional(),
  answer: z.string().trim().min(1).max(4000),
  explanation: z.string().max(4000).optional(),
});

const quizSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  questions: z.array(questionSchema).min(1).max(50),
  generatedAt: z.string().optional(),
});

const cardSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  front: z.string().trim().min(1).max(4000),
  back: z.string().trim().min(1).max(8000),
});

const portableSchema = z.object({
  formatVersion: z.number().optional(),
  title: z.string().trim().min(1).max(STUDY_MAX_TITLE_LENGTH).optional(),
  topic: z.string().trim().min(1).max(MAX_TOPIC_LENGTH).optional(),
  sourceType: z.enum(['topic', 'notes', 'chat', 'import']).optional(),
  sourceText: z.string().max(60000).optional(),
  plan: planSchema,
  quizzes: z.array(quizSchema).max(20).optional(),
  flashcards: z.array(cardSchema).max(200).optional(),
});

export function exportStudySet(set: StudySet, now: Date = new Date()): PortableStudySet {
  const exportedAt = now.toISOString();
  return {
    formatVersion: 1,
    exportedAt,
    title: set.title,
    topic: set.topic,
    sourceType: set.sourceType,
    ...(set.sourceText ? { sourceText: set.sourceText } : {}),
    plan: {
      id: set.plan.id || 'plan-1',
      title: set.plan.title,
      overview: set.plan.overview,
      objectives: [...set.plan.objectives],
      estimatedMinutes: set.plan.estimatedMinutes,
      steps: set.plan.steps.map((step) => ({
        id: step.id,
        title: step.title,
        summary: step.summary,
        objectives: [...step.objectives],
        estimatedMinutes: step.estimatedMinutes,
      })),
      generatedBy: set.plan.generatedBy,
    },
    quizzes: set.quizzes.map((quiz) => ({
      id: quiz.id,
      title: quiz.title,
      difficulty: quiz.difficulty,
      generatedAt: quiz.generatedAt,
      questions: quiz.questions.map((question) => ({
        id: question.id,
        type: question.type,
        prompt: question.prompt,
        ...(question.options ? { options: [...question.options] } : {}),
        answer: question.answer,
        ...(question.explanation ? { explanation: question.explanation } : {}),
      })),
    })),
    flashcards: set.flashcards.map((card) => ({
      id: card.id,
      front: card.front,
      back: card.back,
      ease: 2.5,
      intervalDays: 0,
      dueAt: exportedAt,
      reviews: 0,
      lapses: 0,
    })),
  };
}

export type ImportValidationResult =
  | { ok: true; value: PortableStudySet }
  | { ok: false; error: string };

/** Validates an exported or hand-written study set and resets scheduling. */
export function validatePortableStudySet(
  raw: unknown,
  now: Date = new Date(),
): ImportValidationResult {
  const parsed = portableSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid study set payload' };
  }
  const data = parsed.data;
  const topic = data.topic ?? data.title;
  if (!topic) {
    return { ok: false, error: 'topic or title is required' };
  }
  const nowIso = now.toISOString();
  const plan: StudyPlan = {
    id: data.plan.id ?? 'plan-1',
    title: data.plan.title ?? `Study plan: ${titleFromTopic(topic)}`,
    overview: data.plan.overview ?? '',
    objectives: (data.plan.objectives ?? []).filter((entry) => entry.trim() !== ''),
    estimatedMinutes:
      data.plan.estimatedMinutes ??
      data.plan.steps.reduce((sum, step) => sum + (step.estimatedMinutes ?? 15), 0),
    steps: data.plan.steps.map((step, index) => ({
      id: step.id ?? `step-${index + 1}`,
      title: step.title,
      summary: step.summary ?? '',
      objectives: (step.objectives ?? []).filter((entry) => entry.trim() !== ''),
      estimatedMinutes: step.estimatedMinutes ?? 15,
    })),
    generatedBy: 'template',
  };

  const quizzes: StudyQuiz[] = [];
  for (const quiz of data.quizzes ?? []) {
    const questions: StudyQuizQuestion[] = [];
    for (const question of quiz.questions) {
      if (question.type === 'mcq') {
        const options = (question.options ?? []).filter((option) => option.trim() !== '');
        if (options.length < 2) {
          continue;
        }
        const answer =
          options.find((option) => option.toLowerCase() === question.answer.toLowerCase()) ??
          question.answer;
        if (!options.some((option) => option.toLowerCase() === answer.toLowerCase())) {
          continue;
        }
        questions.push({
          id: question.id ?? `q-${questions.length + 1}`,
          type: 'mcq',
          prompt: question.prompt,
          options,
          answer,
          ...(question.explanation ? { explanation: question.explanation } : {}),
        });
      } else {
        questions.push({
          id: question.id ?? `q-${questions.length + 1}`,
          type: 'short',
          prompt: question.prompt,
          answer: question.answer,
          ...(question.explanation ? { explanation: question.explanation } : {}),
        });
      }
    }
    if (questions.length === 0) {
      continue;
    }
    const difficulty: StudyDifficulty =
      quiz.difficulty === 'easy' || quiz.difficulty === 'hard' ? quiz.difficulty : 'medium';
    quizzes.push({
      id: quiz.id ?? `quiz-${quizzes.length + 1}`,
      title: quiz.title ?? `Quiz: ${titleFromTopic(topic)}`,
      difficulty,
      questions,
      generatedAt: quiz.generatedAt ?? nowIso,
    });
  }

  const flashcards: StudyFlashcard[] = (data.flashcards ?? []).map((card, index) => ({
    id: card.id ?? `card-${index + 1}`,
    front: card.front,
    back: card.back,
    ease: 2.5,
    intervalDays: 0,
    dueAt: nowIso,
    reviews: 0,
    lapses: 0,
  }));

  const sourceType: StudySourceType =
    data.sourceType === 'topic' ||
    data.sourceType === 'notes' ||
    data.sourceType === 'chat' ||
    data.sourceType === 'import'
      ? data.sourceType
      : 'import';

  return {
    ok: true,
    value: {
      formatVersion: 1,
      exportedAt: nowIso,
      title: clampText(data.title ?? titleFromTopic(topic), STUDY_MAX_TITLE_LENGTH),
      topic: clampText(topic, MAX_TOPIC_LENGTH),
      sourceType,
      ...(data.sourceText ? { sourceText: data.sourceText } : {}),
      plan,
      quizzes,
      flashcards,
    },
  };
}
