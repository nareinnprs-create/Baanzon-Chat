import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';

export type StudySourceType = 'topic' | 'notes' | 'chat' | 'import';
export type StudyGeneratedBy = 'llm' | 'template';
export type StudyQuestionType = 'mcq' | 'short';
export type StudyDifficulty = 'easy' | 'medium' | 'hard';
export type FlashcardRating = 'again' | 'good' | 'easy';
export type StudySessionKind = 'tutor' | 'quiz' | 'flashcards' | 'plan';
export type StudySessionStatus = 'active' | 'completed';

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

/** The LLM seam: DeepResearch's Opraiz-gateway caller satisfies this shape. */
export interface StudyLlm {
  complete(prompt: string, signal: AbortSignal): Promise<string>;
}

export interface CreateStudySetRecord {
  userId: string;
  title: string;
  topic: string;
  sourceType: StudySourceType;
  sourceText?: string;
  plan: StudyPlan;
  quizzes?: StudyQuiz[];
  flashcards?: StudyFlashcard[];
  progress?: StudyProgress;
}

export interface UpdateStudySetRecord {
  title?: string;
  topic?: string;
  sourceType?: StudySourceType;
  sourceText?: string;
  plan?: StudyPlan;
  quizzes?: StudyQuiz[];
  flashcards?: StudyFlashcard[];
  progress?: StudyProgress;
}

export interface RecordQuizAttemptRecord {
  userId: string;
  studySetId: string;
  attempt: StudyQuizAttempt;
  mastery: number;
}

export interface RecordFlashcardReviewRecord {
  userId: string;
  studySetId: string;
  cardId: string;
  ease: number;
  intervalDays: number;
  dueAt: string;
  reviews: number;
  lapses: number;
  lastRating: FlashcardRating;
  mastery: number;
}

export interface UpdateStudyProgressRecord {
  userId: string;
  studySetId: string;
  mastery?: number;
  completedStepIds?: string[];
  cardsReviewed?: number;
}

export interface CreateStudySessionRecord {
  userId: string;
  setId: string;
  kind?: StudySessionKind;
  messages?: StudySessionMessage[];
  state?: Record<string, unknown>;
}

export interface UpdateStudySessionRecord {
  messages?: StudySessionMessage[];
  status?: StudySessionStatus;
  state?: Record<string, unknown>;
}

export interface StudyStore {
  createStudySet(input: CreateStudySetRecord): Promise<StudySet>;
  listStudySets(userId: string): Promise<StudySet[]>;
  getStudySet(userId: string, studySetId: string): Promise<StudySet | null>;
  updateStudySet(
    userId: string,
    studySetId: string,
    patch: UpdateStudySetRecord,
  ): Promise<StudySet | null>;
  deleteStudySet(userId: string, studySetId: string): Promise<boolean>;
  recordQuizAttempt(input: RecordQuizAttemptRecord): Promise<StudySet | null>;
  recordFlashcardReview(input: RecordFlashcardReviewRecord): Promise<StudySet | null>;
  updateStudyProgress(input: UpdateStudyProgressRecord): Promise<StudySet | null>;
  createStudySession(input: CreateStudySessionRecord): Promise<StudySession>;
  getStudySession(userId: string, sessionId: string): Promise<StudySession | null>;
  listStudySessions(userId: string, studySetId?: string): Promise<StudySession[]>;
  updateStudySession(
    userId: string,
    sessionId: string,
    patch: UpdateStudySessionRecord,
  ): Promise<StudySession | null>;
  deleteStudySession(userId: string, sessionId: string): Promise<boolean>;
}

export interface StudyHandlerDeps {
  store: StudyStore;
  llm?: StudyLlm;
  now?: () => Date;
  generateId?: () => string;
}

export interface StudyHandlers {
  createSet(req: ServerRequest, res: Response): Promise<Response>;
  listSets(req: ServerRequest, res: Response): Promise<Response>;
  getSet(req: ServerRequest, res: Response): Promise<Response>;
  updateSet(req: ServerRequest, res: Response): Promise<Response>;
  deleteSet(req: ServerRequest, res: Response): Promise<Response>;
  generatePlanPreview(req: ServerRequest, res: Response): Promise<Response>;
  regeneratePlan(req: ServerRequest, res: Response): Promise<Response>;
  generateQuiz(req: ServerRequest, res: Response): Promise<Response>;
  generateFlashcards(req: ServerRequest, res: Response): Promise<Response>;
  gradeQuiz(req: ServerRequest, res: Response): Promise<Response>;
  reviewFlashcard(req: ServerRequest, res: Response): Promise<Response>;
  getProgress(req: ServerRequest, res: Response): Promise<Response>;
  updateProgress(req: ServerRequest, res: Response): Promise<Response>;
  tutorTurn(req: ServerRequest, res: Response): Promise<Response>;
  listSessions(req: ServerRequest, res: Response): Promise<Response>;
  getSession(req: ServerRequest, res: Response): Promise<Response>;
  deleteSession(req: ServerRequest, res: Response): Promise<Response>;
  exportSet(req: ServerRequest, res: Response): Promise<Response>;
  importSet(req: ServerRequest, res: Response): Promise<Response>;
}
