import type {
  FlashcardRating,
  StudyFlashcard,
  StudyPlan,
  StudyProgress,
  StudyProgressSummary,
  StudyQuizAttempt,
  StudySet,
} from './types';

const MIN_EASE = 1.3;
const MAX_EASE = 5;
const DEFAULT_EASE = 2.5;
const AGAIN_DELAY_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CONSIDERED_ATTEMPTS = 5;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function quizComponent(attempts: StudyQuizAttempt[]): number | null {
  if (attempts.length === 0) {
    return null;
  }
  const recent = attempts.slice(-MAX_CONSIDERED_ATTEMPTS);
  const average = recent.reduce((sum, attempt) => sum + attempt.percent, 0) / recent.length;
  return clampPercent(average);
}

function flashcardComponent(cards: StudyFlashcard[]): number | null {
  const reviewed = cards.filter((card) => card.reviews > 0);
  if (reviewed.length === 0) {
    return null;
  }
  const total = reviewed.reduce((sum, card) => {
    const reviewScore = Math.min(60, card.reviews * 20);
    const easeScore = Math.min(
      20,
      Math.max(0, (card.ease - MIN_EASE) / (MAX_EASE - MIN_EASE)) * 20,
    );
    const intervalScore = Math.min(20, card.intervalDays * 4);
    const lapsePenalty = Math.min(20, card.lapses * 5);
    return sum + Math.max(0, reviewScore + easeScore + intervalScore - lapsePenalty);
  }, 0);
  return clampPercent(total / reviewed.length);
}

function planComponent(progress: StudyProgress, plan: StudyPlan | undefined): number | null {
  const total = plan?.steps?.length ?? 0;
  if (total === 0 || progress.completedStepIds.length === 0) {
    return null;
  }
  const validIds = new Set(plan?.steps.map((step) => step.id) ?? []);
  const completed = progress.completedStepIds.filter((id) => validIds.has(id)).length;
  return clampPercent((completed / total) * 100);
}

/**
 * Mastery is the weighted average of the evidence available so far:
 * quiz results (50%), flashcard recall (30%) and plan completion (20%).
 * Components with no evidence yet are left out and the remaining weights
 * are renormalized, so a fresh set starts at 0 and a perfect quiz alone
 * reaches 100.
 */
export function computeMastery(
  attempts: StudyQuizAttempt[],
  cards: StudyFlashcard[],
  progress?: Pick<StudyProgress, 'completedStepIds'>,
  plan?: StudyPlan,
): number {
  const components: Array<{ value: number; weight: number }> = [];
  const quiz = quizComponent(attempts);
  if (quiz != null) {
    components.push({ value: quiz, weight: 0.5 });
  }
  const flash = flashcardComponent(cards);
  if (flash != null) {
    components.push({ value: flash, weight: 0.3 });
  }
  const planScore = planComponent(
    {
      mastery: 0,
      completedStepIds: progress?.completedStepIds ?? [],
      quizAttempts: attempts,
      cardsReviewed: 0,
    },
    plan,
  );
  if (planScore != null) {
    components.push({ value: planScore, weight: 0.2 });
  }
  if (components.length === 0) {
    return 0;
  }
  const totalWeight = components.reduce((sum, component) => sum + component.weight, 0);
  const weighted = components.reduce(
    (sum, component) => sum + component.value * component.weight,
    0,
  );
  return clampPercent(weighted / totalWeight);
}

export interface FlashcardReviewOutcome {
  card: StudyFlashcard;
  ease: number;
  intervalDays: number;
  dueAt: string;
  reviews: number;
  lapses: number;
  lastRating: FlashcardRating;
}

/**
 * Spaced-repetition scheduling: `again` lapses and re-queues in 10 minutes,
 * `good` grows the interval by the card's ease, `easy` adds ease and a boost.
 */
export function scheduleFlashcardReview(
  card: StudyFlashcard,
  rating: FlashcardRating,
  now: Date = new Date(),
): FlashcardReviewOutcome {
  const ease = typeof card.ease === 'number' && card.ease > 0 ? card.ease : DEFAULT_EASE;
  const previousInterval = Math.max(0, card.intervalDays ?? 0);
  const reviews = (card.reviews ?? 0) + 1;
  let nextEase = ease;
  let intervalDays = previousInterval;
  let lapses = card.lapses ?? 0;
  let dueAtMs: number;

  if (rating === 'again') {
    nextEase = Math.max(MIN_EASE, ease - 0.2);
    lapses += 1;
    intervalDays = 0;
    dueAtMs = now.getTime() + AGAIN_DELAY_MS;
  } else if (rating === 'good') {
    intervalDays =
      (card.reviews ?? 0) === 0 ? 1 : Math.max(1, Math.round(Math.max(1, previousInterval) * ease));
    dueAtMs = now.getTime() + intervalDays * DAY_MS;
  } else {
    nextEase = Math.min(MAX_EASE, ease + 0.15);
    intervalDays =
      (card.reviews ?? 0) === 0
        ? 3
        : Math.max(2, Math.round(Math.max(1, previousInterval) * nextEase * 1.3) + 1);
    dueAtMs = now.getTime() + intervalDays * DAY_MS;
  }

  const roundedEase = round2(nextEase);
  const dueAt = new Date(dueAtMs).toISOString();
  return {
    card: {
      ...card,
      ease: roundedEase,
      intervalDays,
      dueAt,
      reviews,
      lapses,
      lastRating: rating,
    },
    ease: roundedEase,
    intervalDays,
    dueAt,
    reviews,
    lapses,
    lastRating: rating,
  };
}

export function toggleCompletedStep(
  progress: StudyProgress,
  stepId: string,
  completed: boolean,
): string[] {
  const current = new Set(progress.completedStepIds);
  if (completed) {
    current.add(stepId);
  } else {
    current.delete(stepId);
  }
  return Array.from(current);
}

export function isFlashcardDue(card: StudyFlashcard, now: Date = new Date()): boolean {
  const due = Date.parse(card.dueAt);
  if (Number.isNaN(due)) {
    return true;
  }
  return due <= now.getTime();
}

export function buildProgressSummary(set: StudySet, now: Date = new Date()): StudyProgressSummary {
  const { plan, progress, flashcards } = set;
  const stepIds = new Set(plan.steps.map((step) => step.id));
  const completed = progress.completedStepIds.filter((id) => stepIds.has(id)).length;
  const totalSteps = plan.steps.length;
  const attempts = progress.quizAttempts;
  const percents = attempts.map((attempt) => attempt.percent);
  const averagePercent =
    percents.length > 0
      ? Math.round(percents.reduce((sum, value) => sum + value, 0) / percents.length)
      : 0;
  const bestPercent = percents.length > 0 ? Math.max(...percents) : 0;
  const lastPercent = percents.length > 0 ? percents[percents.length - 1] : null;
  const due = flashcards.filter((card) => isFlashcardDue(card, now)).length;
  const mastered = flashcards.filter((card) => card.intervalDays >= 7 && card.lapses === 0).length;

  const activityDates = [
    progress.updatedAt,
    ...attempts.map((attempt) => attempt.completedAt),
  ].filter((value): value is string => typeof value === 'string' && value !== '');
  const lastActivityAt =
    activityDates.length > 0
      ? activityDates.reduce((latest, value) =>
          Date.parse(value) > Date.parse(latest) ? value : latest,
        )
      : null;

  return {
    setId: set.id,
    mastery: clampPercent(progress.mastery),
    planSteps: {
      completed,
      total: totalSteps,
      percent: totalSteps > 0 ? Math.round((completed / totalSteps) * 100) : 0,
    },
    quizzes: {
      count: set.quizzes.length,
      attempts: attempts.length,
      averagePercent,
      bestPercent,
      lastPercent,
    },
    flashcards: {
      total: flashcards.length,
      due,
      reviewed: progress.cardsReviewed,
      mastered,
    },
    lastActivityAt,
  };
}
