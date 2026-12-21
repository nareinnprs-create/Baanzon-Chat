import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  FlashcardRating,
  PortableStudySet,
  StudyFlashcard,
  StudyProgressSummary,
  StudyQuiz,
  StudyQuizAttempt,
  StudySession,
  StudySet,
} from './types';
import type {
  CreateStudySetInput,
  GenerateFlashcardsOptions,
  GenerateQuizOptions,
  StudyExecutor,
} from './api';

function base(): string {
  return `${apiBaseUrl()}/api/study`;
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

function toError(error: unknown): Error {
  if (error instanceof Error && error.message) {
    return error;
  }
  const message = (error as { message?: unknown } | null)?.message;
  return new Error(typeof message === 'string' && message ? message : 'Study request failed');
}

async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toError(error);
  }
}

/** Backend-backed executor for `/api/study`; auth headers come from `request`. */
export function createBackendStudyExecutor(): StudyExecutor {
  return {
    async listSets() {
      const result = await call(() => request.get(`${base()}/sets`));
      return (result as { sets?: StudySet[] }).sets ?? [];
    },
    async getSet(id) {
      const result = await call(() => request.get(`${base()}/sets/${encode(id)}`));
      return (result as { set: StudySet }).set;
    },
    async createSet(input: CreateStudySetInput) {
      const result = await call(() => request.post(`${base()}/sets`, input));
      return (result as { set: StudySet }).set;
    },
    async updateSet(id, patch) {
      const result = await call(() => request.patch(`${base()}/sets/${encode(id)}`, patch));
      return (result as { set: StudySet }).set;
    },
    async deleteSet(id) {
      await call(() => request.delete(`${base()}/sets/${encode(id)}`));
    },
    async regeneratePlan(id) {
      const result = await call(() =>
        request.post(`${base()}/sets/${encode(id)}/plan/generate`, {}),
      );
      return (result as { set: StudySet }).set;
    },
    async generateQuiz(id, options: GenerateQuizOptions = {}) {
      const result = await call(() =>
        request.post(`${base()}/sets/${encode(id)}/quiz/generate`, options),
      );
      return result as { set: StudySet; quiz: StudyQuiz };
    },
    async generateFlashcards(id, options: GenerateFlashcardsOptions = {}) {
      const result = await call(() =>
        request.post(`${base()}/sets/${encode(id)}/flashcards/generate`, options),
      );
      return result as { set: StudySet; flashcards: StudyFlashcard[] };
    },
    async gradeQuiz(id, quizId, answers) {
      const result = await call(() =>
        request.post(`${base()}/sets/${encode(id)}/quiz/grade`, { quizId, answers }),
      );
      return result as {
        attempt: StudyQuizAttempt;
        set: StudySet;
        progress: StudyProgressSummary;
      };
    },
    async reviewFlashcard(id, cardId, rating: FlashcardRating) {
      const result = await call(() =>
        request.post(`${base()}/sets/${encode(id)}/flashcards/${encode(cardId)}/review`, {
          rating,
        }),
      );
      return result as {
        card: StudyFlashcard;
        set: StudySet;
        progress: StudyProgressSummary;
      };
    },
    async setStepCompleted(id, stepId, completed) {
      const result = await call(() =>
        request.patch(`${base()}/sets/${encode(id)}/progress`, { stepId, completed }),
      );
      return result as { set: StudySet; progress: StudyProgressSummary };
    },
    async sendTutorMessage(id, message, sessionId) {
      const body = sessionId ? { message, sessionId } : { message };
      const result = await call(() => request.post(`${base()}/sets/${encode(id)}/tutor`, body));
      return result as { session: StudySession; reply: string };
    },
    async listSessions(id) {
      const result = await call(() => request.get(`${base()}/sets/${encode(id)}/sessions`));
      return (result as { sessions?: StudySession[] }).sessions ?? [];
    },
    async getSession(sessionId) {
      const result = await call(() => request.get(`${base()}/sessions/${encode(sessionId)}`));
      return (result as { session: StudySession }).session;
    },
    async deleteSession(sessionId) {
      await call(() => request.delete(`${base()}/sessions/${encode(sessionId)}`));
    },
    async getProgress(id) {
      const result = await call(() => request.get(`${base()}/sets/${encode(id)}/progress`));
      return (result as { progress: StudyProgressSummary }).progress;
    },
    async exportSet(id) {
      const result = await call(() => request.get(`${base()}/sets/${encode(id)}/export`));
      return result as PortableStudySet;
    },
    async importSet(payload: unknown) {
      const result = await call(() => request.post(`${base()}/sets/import`, payload));
      return (result as { set: StudySet }).set;
    },
  };
}
