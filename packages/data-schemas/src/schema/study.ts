import { Schema } from 'mongoose';
import type { IStudySessionDocument, IStudySetDocument } from '~/types/study';

const studyPlanStepSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true, maxlength: 300 },
    summary: { type: String, default: '', maxlength: 4000 },
    objectives: { type: [String], default: [] },
    estimatedMinutes: { type: Number, default: 15, min: 0, max: 1440 },
  },
  { _id: false },
);

const studyPlanSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true, maxlength: 300 },
    overview: { type: String, default: '', maxlength: 8000 },
    objectives: { type: [String], default: [] },
    estimatedMinutes: { type: Number, default: 60, min: 0, max: 100000 },
    steps: { type: [studyPlanStepSchema], default: [] },
    generatedBy: { type: String, enum: ['llm', 'template'], default: 'template' },
  },
  { _id: false },
);

const studyQuizQuestionSchema = new Schema(
  {
    id: { type: String, required: true },
    type: { type: String, enum: ['mcq', 'short'], required: true },
    prompt: { type: String, required: true, maxlength: 4000 },
    options: { type: [String], default: undefined },
    answer: { type: String, required: true, maxlength: 4000 },
    explanation: { type: String, maxlength: 4000 },
  },
  { _id: false },
);

const studyQuizSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true, maxlength: 300 },
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
    questions: { type: [studyQuizQuestionSchema], default: [] },
    generatedAt: { type: String, required: true },
  },
  { _id: false },
);

const studyFlashcardSchema = new Schema(
  {
    id: { type: String, required: true },
    front: { type: String, required: true, maxlength: 4000 },
    back: { type: String, required: true, maxlength: 8000 },
    ease: { type: Number, default: 2.5, min: 1.3, max: 5 },
    intervalDays: { type: Number, default: 0, min: 0, max: 36500 },
    dueAt: { type: String, required: true },
    reviews: { type: Number, default: 0, min: 0 },
    lapses: { type: Number, default: 0, min: 0 },
    lastRating: { type: String, enum: ['again', 'good', 'easy'] },
  },
  { _id: false },
);

const studyQuizAnswerResultSchema = new Schema(
  {
    questionId: { type: String, required: true },
    answer: { type: String, default: '' },
    correct: { type: Boolean, required: true },
    score: { type: Number, required: true, min: 0, max: 1 },
    feedback: { type: String, default: '' },
    expectedAnswer: { type: String, default: '' },
  },
  { _id: false },
);

const studyQuizAttemptSchema = new Schema(
  {
    id: { type: String, required: true },
    quizId: { type: String, required: true },
    quizTitle: { type: String, default: '' },
    score: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    percent: { type: Number, required: true, min: 0, max: 100 },
    answers: { type: [studyQuizAnswerResultSchema], default: [] },
    completedAt: { type: String, required: true },
  },
  { _id: false },
);

const studyProgressSchema = new Schema(
  {
    mastery: { type: Number, default: 0, min: 0, max: 100 },
    completedStepIds: { type: [String], default: [] },
    quizAttempts: { type: [studyQuizAttemptSchema], default: [] },
    cardsReviewed: { type: Number, default: 0, min: 0 },
    updatedAt: { type: String },
  },
  { _id: false },
);

export const studySetSchema: Schema<IStudySetDocument> = new Schema<IStudySetDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    topic: { type: String, required: true, trim: true, maxlength: 500 },
    sourceType: {
      type: String,
      enum: ['topic', 'notes', 'chat', 'import'],
      default: 'topic',
      required: true,
    },
    sourceText: { type: String, maxlength: 60000 },
    plan: { type: studyPlanSchema, required: true },
    quizzes: { type: [studyQuizSchema], default: [] },
    flashcards: { type: [studyFlashcardSchema], default: [] },
    progress: {
      type: studyProgressSchema,
      default: () => ({ mastery: 0, completedStepIds: [], quizAttempts: [], cardsReviewed: 0 }),
    },
    tenantId: { type: String, index: true },
  },
  { timestamps: true },
);

studySetSchema.index({ userId: 1, updatedAt: -1, _id: -1 });

export const studySessionSchema: Schema<IStudySessionDocument> = new Schema<IStudySessionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    setId: {
      type: Schema.Types.ObjectId,
      ref: 'StudySet',
      required: true,
      index: true,
    },
    kind: {
      type: String,
      enum: ['tutor', 'quiz', 'flashcards', 'plan'],
      default: 'tutor',
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'completed'],
      default: 'active',
      required: true,
    },
    messages: {
      type: [
        new Schema(
          {
            role: { type: String, enum: ['user', 'assistant'], required: true },
            content: { type: String, required: true, maxlength: 8000 },
            at: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    state: { type: Schema.Types.Mixed, default: undefined },
    tenantId: { type: String, index: true },
  },
  { timestamps: true },
);

studySessionSchema.index({ setId: 1, userId: 1, updatedAt: -1, _id: -1 });

export default studySetSchema;
