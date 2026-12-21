import type { Model, UpdateQuery } from 'mongoose';
import type {
  CreateStudySessionInput,
  CreateStudySetInput,
  FlashcardRating,
  IStudySessionDocument,
  IStudySetDocument,
  RecordFlashcardReviewInput,
  RecordQuizAttemptInput,
  StudyFlashcard,
  StudyPlan,
  StudyProgress,
  StudyQuiz,
  StudySession,
  StudySessionKind,
  StudySessionMessage,
  StudySessionStatus,
  StudySet,
  StudySourceType,
  UpdateStudyProgressInput,
  UpdateStudySessionInput,
  UpdateStudySetInput,
} from '~/types/study';
import { isValidObjectIdString } from '~/utils/objectId';

function toIso(value: Date | string | undefined): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string' && value !== '') {
    return value;
  }
  return new Date(0).toISOString();
}

function toProgress(raw: Partial<StudyProgress> | undefined): StudyProgress {
  return {
    mastery: typeof raw?.mastery === 'number' ? raw.mastery : 0,
    completedStepIds: Array.isArray(raw?.completedStepIds) ? raw.completedStepIds : [],
    quizAttempts: Array.isArray(raw?.quizAttempts) ? raw.quizAttempts : [],
    cardsReviewed: typeof raw?.cardsReviewed === 'number' ? raw.cardsReviewed : 0,
    ...(raw?.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

function toStudySet(doc: IStudySetDocument): StudySet {
  const raw = doc as unknown as Record<string, unknown>;
  const plan = doc.plan as StudyPlan;
  return {
    id: String(doc._id),
    userId: String(doc.userId),
    title: doc.title,
    topic: doc.topic,
    sourceType: doc.sourceType as StudySourceType,
    ...(doc.sourceText ? { sourceText: doc.sourceText } : {}),
    plan: {
      id: plan.id,
      title: plan.title,
      overview: plan.overview ?? '',
      objectives: Array.isArray(plan.objectives) ? plan.objectives : [],
      estimatedMinutes: typeof plan.estimatedMinutes === 'number' ? plan.estimatedMinutes : 60,
      steps: Array.isArray(plan.steps)
        ? plan.steps.map((step) => ({
            id: step.id,
            title: step.title,
            summary: step.summary ?? '',
            objectives: Array.isArray(step.objectives) ? step.objectives : [],
            estimatedMinutes:
              typeof step.estimatedMinutes === 'number' ? step.estimatedMinutes : 15,
          }))
        : [],
      generatedBy: plan.generatedBy === 'llm' ? 'llm' : 'template',
    },
    quizzes: Array.isArray(doc.quizzes)
      ? (doc.quizzes as StudyQuiz[]).map((quiz) => ({
          id: quiz.id,
          title: quiz.title,
          difficulty: quiz.difficulty,
          questions: Array.isArray(quiz.questions)
            ? quiz.questions.map((question) => ({
                id: question.id,
                type: question.type,
                prompt: question.prompt,
                ...(Array.isArray(question.options) ? { options: question.options } : {}),
                answer: question.answer,
                ...(question.explanation ? { explanation: question.explanation } : {}),
              }))
            : [],
          generatedAt: quiz.generatedAt,
        }))
      : [],
    flashcards: Array.isArray(doc.flashcards)
      ? (doc.flashcards as StudyFlashcard[]).map((card) => ({
          id: card.id,
          front: card.front,
          back: card.back,
          ease: typeof card.ease === 'number' ? card.ease : 2.5,
          intervalDays: typeof card.intervalDays === 'number' ? card.intervalDays : 0,
          dueAt: card.dueAt,
          reviews: typeof card.reviews === 'number' ? card.reviews : 0,
          lapses: typeof card.lapses === 'number' ? card.lapses : 0,
          ...(card.lastRating ? { lastRating: card.lastRating as FlashcardRating } : {}),
        }))
      : [],
    progress: toProgress(doc.progress),
    createdAt: toIso(raw.createdAt as Date | string | undefined),
    updatedAt: toIso(raw.updatedAt as Date | string | undefined),
  };
}

function toStudySession(doc: IStudySessionDocument): StudySession {
  const raw = doc as unknown as Record<string, unknown>;
  return {
    id: String(doc._id),
    userId: String(doc.userId),
    setId: String(doc.setId),
    kind: doc.kind as StudySessionKind,
    status: doc.status as StudySessionStatus,
    messages: Array.isArray(doc.messages)
      ? (doc.messages as StudySessionMessage[]).map((message) => ({
          role: message.role,
          content: message.content,
          at: message.at,
        }))
      : [],
    ...(doc.state ? { state: doc.state } : {}),
    createdAt: toIso(raw.createdAt as Date | string | undefined),
    updatedAt: toIso(raw.updatedAt as Date | string | undefined),
  };
}

export interface StudyMethods {
  createStudySet(input: CreateStudySetInput): Promise<StudySet>;
  listStudySets(userId: string): Promise<StudySet[]>;
  getStudySet(userId: string, studySetId: string): Promise<StudySet | null>;
  updateStudySet(
    userId: string,
    studySetId: string,
    patch: UpdateStudySetInput,
  ): Promise<StudySet | null>;
  deleteStudySet(userId: string, studySetId: string): Promise<boolean>;
  recordQuizAttempt(input: RecordQuizAttemptInput): Promise<StudySet | null>;
  recordFlashcardReview(input: RecordFlashcardReviewInput): Promise<StudySet | null>;
  updateStudyProgress(input: UpdateStudyProgressInput): Promise<StudySet | null>;
  createStudySession(input: CreateStudySessionInput): Promise<StudySession>;
  getStudySession(userId: string, sessionId: string): Promise<StudySession | null>;
  listStudySessions(userId: string, studySetId?: string): Promise<StudySession[]>;
  updateStudySession(
    userId: string,
    sessionId: string,
    patch: UpdateStudySessionInput,
  ): Promise<StudySession | null>;
  deleteStudySession(userId: string, sessionId: string): Promise<boolean>;
}

export function createStudyMethods(mongoose: typeof import('mongoose')): StudyMethods {
  const StudySet = (): Model<IStudySetDocument> =>
    mongoose.models.StudySet as Model<IStudySetDocument>;
  const StudySession = (): Model<IStudySessionDocument> =>
    mongoose.models.StudySession as Model<IStudySessionDocument>;

  async function createStudySet(input: CreateStudySetInput): Promise<StudySet> {
    if (!isValidObjectIdString(input.userId)) {
      throw new Error('A valid userId is required');
    }
    const title = input.title?.trim();
    const topic = input.topic?.trim();
    if (!title) {
      throw new Error('Study set title is required');
    }
    if (!topic) {
      throw new Error('Study set topic is required');
    }
    const created = await StudySet().create({
      userId: input.userId,
      title,
      topic,
      sourceType: input.sourceType ?? 'topic',
      sourceText: input.sourceText,
      plan: input.plan,
      quizzes: input.quizzes ?? [],
      flashcards: input.flashcards ?? [],
      progress: toProgress(input.progress),
    });
    return toStudySet(created.toObject() as unknown as IStudySetDocument);
  }

  async function listStudySets(userId: string): Promise<StudySet[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    const docs = await StudySet()
      .find({ userId })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(100)
      .lean<IStudySetDocument[]>();
    return docs.map(toStudySet);
  }

  async function getStudySet(userId: string, studySetId: string): Promise<StudySet | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(studySetId)) {
      return null;
    }
    const doc = await StudySet().findOne({ _id: studySetId, userId }).lean<IStudySetDocument>();
    return doc ? toStudySet(doc) : null;
  }

  async function updateStudySet(
    userId: string,
    studySetId: string,
    patch: UpdateStudySetInput,
  ): Promise<StudySet | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(studySetId)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    if (typeof patch.title === 'string') {
      const title = patch.title.trim();
      if (!title) {
        throw new Error('Study set title is required');
      }
      update.title = title;
    }
    if (typeof patch.topic === 'string') {
      const topic = patch.topic.trim();
      if (!topic) {
        throw new Error('Study set topic is required');
      }
      update.topic = topic;
    }
    if (patch.sourceType !== undefined) {
      update.sourceType = patch.sourceType;
    }
    if (patch.sourceText !== undefined) {
      update.sourceText = patch.sourceText;
    }
    if (patch.plan !== undefined) {
      update.plan = patch.plan;
    }
    if (patch.quizzes !== undefined) {
      update.quizzes = patch.quizzes;
    }
    if (patch.flashcards !== undefined) {
      update.flashcards = patch.flashcards;
    }
    if (patch.progress !== undefined) {
      update.progress = toProgress(patch.progress);
    }
    if (Object.keys(update).length === 0) {
      return getStudySet(userId, studySetId);
    }
    const doc = await StudySet()
      .findOneAndUpdate(
        { _id: studySetId, userId },
        { $set: update } as UpdateQuery<IStudySetDocument>,
        { new: true, runValidators: true },
      )
      .lean<IStudySetDocument>();
    return doc ? toStudySet(doc) : null;
  }

  async function deleteStudySet(userId: string, studySetId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(studySetId)) {
      return false;
    }
    const result = await StudySet().deleteOne({ _id: studySetId, userId });
    if (result.deletedCount !== 1) {
      return false;
    }
    if (mongoose.models.StudySession) {
      await StudySession().deleteMany({ setId: studySetId, userId });
    }
    return true;
  }

  async function recordQuizAttempt(input: RecordQuizAttemptInput): Promise<StudySet | null> {
    if (!isValidObjectIdString(input.userId) || !isValidObjectIdString(input.studySetId)) {
      return null;
    }
    const now = new Date().toISOString();
    const update = {
      $push: { 'progress.quizAttempts': { $each: [input.attempt], $slice: -100 } },
      $set: {
        'progress.mastery': input.mastery,
        'progress.updatedAt': now,
      },
    } as unknown as UpdateQuery<IStudySetDocument>;
    const doc = await StudySet()
      .findOneAndUpdate({ _id: input.studySetId, userId: input.userId }, update, { new: true })
      .lean<IStudySetDocument>();
    return doc ? toStudySet(doc) : null;
  }

  async function recordFlashcardReview(
    input: RecordFlashcardReviewInput,
  ): Promise<StudySet | null> {
    if (
      !isValidObjectIdString(input.userId) ||
      !isValidObjectIdString(input.studySetId) ||
      !input.cardId
    ) {
      return null;
    }
    const now = new Date().toISOString();
    const update = {
      $set: {
        'flashcards.$.ease': input.ease,
        'flashcards.$.intervalDays': input.intervalDays,
        'flashcards.$.dueAt': input.dueAt,
        'flashcards.$.reviews': input.reviews,
        'flashcards.$.lapses': input.lapses,
        'flashcards.$.lastRating': input.lastRating,
        'progress.mastery': input.mastery,
        'progress.updatedAt': now,
      },
      $inc: { 'progress.cardsReviewed': 1 },
    } as unknown as UpdateQuery<IStudySetDocument>;
    const doc = await StudySet()
      .findOneAndUpdate(
        { _id: input.studySetId, userId: input.userId, 'flashcards.id': input.cardId },
        update,
        { new: true },
      )
      .lean<IStudySetDocument>();
    return doc ? toStudySet(doc) : null;
  }

  async function updateStudyProgress(input: UpdateStudyProgressInput): Promise<StudySet | null> {
    if (!isValidObjectIdString(input.userId) || !isValidObjectIdString(input.studySetId)) {
      return null;
    }
    const set: Record<string, unknown> = {
      'progress.updatedAt': new Date().toISOString(),
    };
    if (typeof input.mastery === 'number') {
      set['progress.mastery'] = input.mastery;
    }
    if (Array.isArray(input.completedStepIds)) {
      set['progress.completedStepIds'] = input.completedStepIds;
    }
    if (typeof input.cardsReviewed === 'number') {
      set['progress.cardsReviewed'] = input.cardsReviewed;
    }
    const doc = await StudySet()
      .findOneAndUpdate(
        { _id: input.studySetId, userId: input.userId },
        { $set: set } as UpdateQuery<IStudySetDocument>,
        { new: true },
      )
      .lean<IStudySetDocument>();
    return doc ? toStudySet(doc) : null;
  }

  async function createStudySession(input: CreateStudySessionInput): Promise<StudySession> {
    if (!isValidObjectIdString(input.userId)) {
      throw new Error('A valid userId is required');
    }
    if (!isValidObjectIdString(input.setId)) {
      throw new Error('A valid study set id is required');
    }
    const created = await StudySession().create({
      userId: input.userId,
      setId: input.setId,
      kind: input.kind ?? 'tutor',
      status: 'active',
      messages: input.messages ?? [],
      state: input.state,
    });
    return toStudySession(created.toObject() as unknown as IStudySessionDocument);
  }

  async function getStudySession(userId: string, sessionId: string): Promise<StudySession | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(sessionId)) {
      return null;
    }
    const doc = await StudySession()
      .findOne({ _id: sessionId, userId })
      .lean<IStudySessionDocument>();
    return doc ? toStudySession(doc) : null;
  }

  async function listStudySessions(userId: string, studySetId?: string): Promise<StudySession[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    if (studySetId !== undefined && !isValidObjectIdString(studySetId)) {
      return [];
    }
    const filter: Record<string, unknown> = { userId };
    if (studySetId !== undefined) {
      filter.setId = studySetId;
    }
    const docs = await StudySession()
      .find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .limit(50)
      .lean<IStudySessionDocument[]>();
    return docs.map(toStudySession);
  }

  async function updateStudySession(
    userId: string,
    sessionId: string,
    patch: UpdateStudySessionInput,
  ): Promise<StudySession | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(sessionId)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    if (patch.messages !== undefined) {
      update.messages = patch.messages;
    }
    if (patch.status !== undefined) {
      update.status = patch.status;
    }
    if (patch.state !== undefined) {
      update.state = patch.state;
    }
    if (Object.keys(update).length === 0) {
      return getStudySession(userId, sessionId);
    }
    const doc = await StudySession()
      .findOneAndUpdate(
        { _id: sessionId, userId },
        { $set: update } as UpdateQuery<IStudySessionDocument>,
        { new: true, runValidators: true },
      )
      .lean<IStudySessionDocument>();
    return doc ? toStudySession(doc) : null;
  }

  async function deleteStudySession(userId: string, sessionId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(sessionId)) {
      return false;
    }
    const result = await StudySession().deleteOne({ _id: sessionId, userId });
    return result.deletedCount === 1;
  }

  return {
    createStudySet,
    listStudySets,
    getStudySet,
    updateStudySet,
    deleteStudySet,
    recordQuizAttempt,
    recordFlashcardReview,
    updateStudyProgress,
    createStudySession,
    getStudySession,
    listStudySessions,
    updateStudySession,
    deleteStudySession,
  };
}
