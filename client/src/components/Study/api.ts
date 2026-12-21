import type {
  FlashcardRating,
  PortableStudySet,
  StudyDifficulty,
  StudyFlashcard,
  StudyProgressSummary,
  StudyQuiz,
  StudyQuizAttempt,
  StudySession,
  StudySet,
} from './types';

export interface CreateStudySetInput {
  title?: string;
  topic?: string;
  sourceType?: 'topic' | 'notes' | 'chat' | 'import';
  sourceText?: string;
  difficulty?: StudyDifficulty;
}

export interface GenerateQuizOptions {
  count?: number;
  difficulty?: StudyDifficulty;
}

export interface GenerateFlashcardsOptions {
  count?: number;
}

/**
 * The single seam between the Study workspace and its backend. The view and
 * tabs are written against this interface and receive an implementation as a
 * prop, so tests can inject a deterministic executor and the feature owns no
 * transport.
 */
export interface StudyExecutor {
  listSets(): Promise<StudySet[]>;
  getSet(id: string): Promise<StudySet>;
  createSet(input: CreateStudySetInput): Promise<StudySet>;
  updateSet(id: string, patch: { title?: string; topic?: string }): Promise<StudySet>;
  deleteSet(id: string): Promise<void>;
  regeneratePlan(id: string): Promise<StudySet>;
  generateQuiz(
    id: string,
    options?: GenerateQuizOptions,
  ): Promise<{ set: StudySet; quiz: StudyQuiz }>;
  generateFlashcards(
    id: string,
    options?: GenerateFlashcardsOptions,
  ): Promise<{ set: StudySet; flashcards: StudyFlashcard[] }>;
  gradeQuiz(
    id: string,
    quizId: string,
    answers: Record<string, string>,
  ): Promise<{ attempt: StudyQuizAttempt; set: StudySet; progress: StudyProgressSummary }>;
  reviewFlashcard(
    id: string,
    cardId: string,
    rating: FlashcardRating,
  ): Promise<{ card: StudyFlashcard; set: StudySet; progress: StudyProgressSummary }>;
  setStepCompleted(
    id: string,
    stepId: string,
    completed: boolean,
  ): Promise<{ set: StudySet; progress: StudyProgressSummary }>;
  sendTutorMessage(
    id: string,
    message: string,
    sessionId?: string,
  ): Promise<{ session: StudySession; reply: string }>;
  listSessions(id: string): Promise<StudySession[]>;
  getSession(sessionId: string): Promise<StudySession>;
  deleteSession(sessionId: string): Promise<void>;
  getProgress(id: string): Promise<StudyProgressSummary>;
  exportSet(id: string): Promise<PortableStudySet>;
  importSet(payload: unknown): Promise<StudySet>;
}
