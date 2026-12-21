import type { Document, Types } from 'mongoose';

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

export interface IStudySetDocument extends Document {
  userId: Types.ObjectId;
  title: string;
  topic: string;
  sourceType: StudySourceType;
  sourceText?: string;
  plan: StudyPlan;
  quizzes: StudyQuiz[];
  flashcards: StudyFlashcard[];
  progress: StudyProgress;
  tenantId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IStudySessionDocument extends Document {
  userId: Types.ObjectId;
  setId: Types.ObjectId;
  kind: StudySessionKind;
  status: StudySessionStatus;
  messages: StudySessionMessage[];
  state?: Record<string, unknown>;
  tenantId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateStudySetInput {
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

export interface UpdateStudySetInput {
  title?: string;
  topic?: string;
  sourceType?: StudySourceType;
  sourceText?: string;
  plan?: StudyPlan;
  quizzes?: StudyQuiz[];
  flashcards?: StudyFlashcard[];
  progress?: StudyProgress;
}

export interface RecordQuizAttemptInput {
  userId: string;
  studySetId: string;
  attempt: StudyQuizAttempt;
  mastery: number;
}

export interface RecordFlashcardReviewInput {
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

export interface UpdateStudyProgressInput {
  userId: string;
  studySetId: string;
  mastery?: number;
  completedStepIds?: string[];
  cardsReviewed?: number;
}

export interface CreateStudySessionInput {
  userId: string;
  setId: string;
  kind?: StudySessionKind;
  messages?: StudySessionMessage[];
  state?: Record<string, unknown>;
}

export interface UpdateStudySessionInput {
  messages?: StudySessionMessage[];
  status?: StudySessionStatus;
  state?: Record<string, unknown>;
}
