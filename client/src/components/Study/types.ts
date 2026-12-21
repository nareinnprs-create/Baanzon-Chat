export type StudySourceType = 'topic' | 'notes' | 'chat' | 'import';
export type StudyGeneratedBy = 'llm' | 'template';
export type StudyQuestionType = 'mcq' | 'short';
export type StudyDifficulty = 'easy' | 'medium' | 'hard';
export type FlashcardRating = 'again' | 'good' | 'easy';
export type StudySessionKind = 'tutor' | 'quiz' | 'flashcards' | 'plan';
export type StudySessionStatus = 'active' | 'completed';
export type StudyTab = 'plan' | 'tutor' | 'quiz' | 'flashcards' | 'progress';

export interface StudyPlanStep {
  id: string;
  title: string;
  summary: string;
  objectives: string[];
  estimatedMinutes: number;
}

export interface StudyPlan {
  id: string;
  title: string;
  overview: string;
  objectives: string[];
  estimatedMinutes: number;
  steps: StudyPlanStep[];
  generatedBy: StudyGeneratedBy;
}

export interface StudyQuizQuestion {
  id: string;
  type: StudyQuestionType;
  prompt: string;
  options?: string[];
  answer: string;
  explanation?: string;
}

export interface StudyQuiz {
  id: string;
  title: string;
  difficulty: StudyDifficulty;
  questions: StudyQuizQuestion[];
  generatedAt: string;
}

export interface StudyFlashcard {
  id: string;
  front: string;
  back: string;
  ease: number;
  intervalDays: number;
  dueAt: string;
  reviews: number;
  lapses: number;
  lastRating?: FlashcardRating;
}

export interface StudyQuizAnswerResult {
  questionId: string;
  answer: string;
  correct: boolean;
  score: number;
  feedback: string;
  expectedAnswer: string;
}

export interface StudyQuizAttempt {
  id: string;
  quizId: string;
  quizTitle: string;
  score: number;
  total: number;
  percent: number;
  answers: StudyQuizAnswerResult[];
  completedAt: string;
}

export interface StudyProgress {
  mastery: number;
  completedStepIds: string[];
  quizAttempts: StudyQuizAttempt[];
  cardsReviewed: number;
  updatedAt?: string;
}

export interface StudySet {
  id: string;
  userId: string;
  title: string;
  topic: string;
  sourceType: StudySourceType;
  sourceText?: string;
  plan: StudyPlan;
  quizzes: StudyQuiz[];
  flashcards: StudyFlashcard[];
  progress: StudyProgress;
  createdAt: string;
  updatedAt: string;
}

export interface StudySessionMessage {
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

export interface StudySession {
  id: string;
  userId: string;
  setId: string;
  kind: StudySessionKind;
  status: StudySessionStatus;
  messages: StudySessionMessage[];
  state?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface StudyProgressSummary {
  setId: string;
  mastery: number;
  planSteps: { completed: number; total: number; percent: number };
  quizzes: {
    count: number;
    attempts: number;
    averagePercent: number;
    bestPercent: number;
    lastPercent: number | null;
  };
  flashcards: {
    total: number;
    due: number;
    reviewed: number;
    mastered: number;
  };
  lastActivityAt: string | null;
}

export interface PortableStudySet {
  formatVersion: 1;
  exportedAt: string;
  title: string;
  topic: string;
  sourceType: StudySourceType;
  sourceText?: string;
  plan: StudyPlan;
  quizzes: StudyQuiz[];
  flashcards: StudyFlashcard[];
}
