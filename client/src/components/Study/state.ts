import type {
  StudyProgressSummary,
  StudyQuizAttempt,
  StudySession,
  StudySet,
  StudyTab,
} from './types';

export interface QuizUiState {
  quizId: string | null;
  answers: Record<string, string>;
  result: StudyQuizAttempt | null;
}

export interface FlashcardUiState {
  index: number;
  flipped: boolean;
}

export interface TutorUiState {
  sessions: StudySession[];
  session: StudySession | null;
  sending: boolean;
}

export interface StudyState {
  sets: StudySet[];
  activeSet: StudySet | null;
  tab: StudyTab;
  loading: boolean;
  busy: string | null;
  error: string | null;
  notice: string | null;
  quiz: QuizUiState;
  flashcard: FlashcardUiState;
  tutor: TutorUiState;
  progress: StudyProgressSummary | null;
}

export type StudyAction =
  | { type: 'loading' }
  | { type: 'sets_loaded'; sets: StudySet[] }
  | { type: 'set_selected'; set: StudySet }
  | { type: 'set_updated'; set: StudySet }
  | { type: 'set_created'; set: StudySet }
  | { type: 'set_removed'; id: string }
  | { type: 'new_set' }
  | { type: 'tab_changed'; tab: StudyTab }
  | { type: 'busy'; busy: string | null }
  | { type: 'error'; error: string | null }
  | { type: 'notice'; notice: string | null }
  | { type: 'progress_loaded'; progress: StudyProgressSummary }
  | { type: 'quiz_start'; quizId: string | null }
  | { type: 'quiz_answer'; questionId: string; answer: string }
  | { type: 'quiz_result'; result: StudyQuizAttempt }
  | { type: 'flashcard_flip' }
  | { type: 'flashcard_index'; index: number }
  | { type: 'tutor_sessions_loaded'; sessions: StudySession[] }
  | { type: 'tutor_session_loaded'; session: StudySession | null }
  | { type: 'tutor_sending'; sending: boolean }
  | { type: 'tutor_new' };

export const INITIAL_QUIZ_STATE: QuizUiState = { quizId: null, answers: {}, result: null };
export const INITIAL_FLASHCARD_STATE: FlashcardUiState = { index: 0, flipped: false };
export const INITIAL_TUTOR_STATE: TutorUiState = { sessions: [], session: null, sending: false };

export function createInitialState(): StudyState {
  return {
    sets: [],
    activeSet: null,
    tab: 'plan',
    loading: false,
    busy: null,
    error: null,
    notice: null,
    quiz: { ...INITIAL_QUIZ_STATE },
    flashcard: { ...INITIAL_FLASHCARD_STATE },
    tutor: { ...INITIAL_TUTOR_STATE },
    progress: null,
  };
}

function replaceSet(sets: StudySet[], set: StudySet): StudySet[] {
  const exists = sets.some((entry) => entry.id === set.id);
  if (!exists) {
    return [set, ...sets];
  }
  return sets.map((entry) => (entry.id === set.id ? set : entry));
}

function upsertSession(sessions: StudySession[], session: StudySession): StudySession[] {
  const exists = sessions.some((entry) => entry.id === session.id);
  if (!exists) {
    return [session, ...sessions];
  }
  return sessions.map((entry) => (entry.id === session.id ? session : entry));
}

export function studyReducer(state: StudyState, action: StudyAction): StudyState {
  switch (action.type) {
    case 'loading':
      return { ...state, loading: true, error: null };
    case 'sets_loaded':
      return { ...state, sets: action.sets, loading: false, error: null };
    case 'set_selected':
      return {
        ...state,
        activeSet: action.set,
        tab: 'plan',
        error: null,
        notice: null,
        busy: null,
        quiz: { ...INITIAL_QUIZ_STATE },
        flashcard: { ...INITIAL_FLASHCARD_STATE },
        tutor: { ...INITIAL_TUTOR_STATE },
        progress: null,
      };
    case 'set_updated':
      return {
        ...state,
        sets: replaceSet(state.sets, action.set),
        activeSet: state.activeSet?.id === action.set.id ? action.set : state.activeSet,
      };
    case 'set_created':
      return {
        ...state,
        sets: replaceSet(state.sets, action.set),
        activeSet: action.set,
        tab: 'plan',
        busy: null,
        error: null,
        quiz: { ...INITIAL_QUIZ_STATE },
        flashcard: { ...INITIAL_FLASHCARD_STATE },
        tutor: { ...INITIAL_TUTOR_STATE },
        progress: null,
      };
    case 'set_removed': {
      const sets = state.sets.filter((entry) => entry.id !== action.id);
      if (state.activeSet?.id !== action.id) {
        return { ...state, sets };
      }
      return {
        ...state,
        sets,
        activeSet: null,
        tab: 'plan',
        busy: null,
        error: null,
        quiz: { ...INITIAL_QUIZ_STATE },
        flashcard: { ...INITIAL_FLASHCARD_STATE },
        tutor: { ...INITIAL_TUTOR_STATE },
        progress: null,
      };
    }
    case 'new_set':
      return {
        ...state,
        activeSet: null,
        tab: 'plan',
        busy: null,
        error: null,
        notice: null,
        quiz: { ...INITIAL_QUIZ_STATE },
        flashcard: { ...INITIAL_FLASHCARD_STATE },
        tutor: { ...INITIAL_TUTOR_STATE },
        progress: null,
      };
    case 'tab_changed':
      return { ...state, tab: action.tab };
    case 'busy':
      return { ...state, busy: action.busy, ...(action.busy ? { error: null } : {}) };
    case 'error':
      return { ...state, error: action.error, busy: null };
    case 'notice':
      return { ...state, notice: action.notice };
    case 'progress_loaded':
      return { ...state, progress: action.progress };
    case 'quiz_start':
      return { ...state, quiz: { quizId: action.quizId, answers: {}, result: null } };
    case 'quiz_answer':
      return {
        ...state,
        quiz: {
          ...state.quiz,
          answers: { ...state.quiz.answers, [action.questionId]: action.answer },
        },
      };
    case 'quiz_result':
      return { ...state, quiz: { ...state.quiz, result: action.result } };
    case 'flashcard_flip':
      return { ...state, flashcard: { ...state.flashcard, flipped: !state.flashcard.flipped } };
    case 'flashcard_index':
      return { ...state, flashcard: { index: action.index, flipped: false } };
    case 'tutor_sessions_loaded':
      return { ...state, tutor: { ...state.tutor, sessions: action.sessions } };
    case 'tutor_session_loaded': {
      if (action.session == null) {
        return { ...state, tutor: { ...state.tutor, session: null } };
      }
      return {
        ...state,
        tutor: {
          ...state.tutor,
          session: action.session,
          sessions: upsertSession(state.tutor.sessions, action.session),
        },
      };
    }
    case 'tutor_sending':
      return { ...state, tutor: { ...state.tutor, sending: action.sending } };
    case 'tutor_new':
      return { ...state, tutor: { ...state.tutor, session: null } };
    default:
      return state;
  }
}

/** Picks the quiz to display: the explicit selection, else the newest quiz. */
export function selectActiveQuiz(state: StudyState) {
  const quizzes = state.activeSet?.quizzes ?? [];
  if (quizzes.length === 0) {
    return null;
  }
  if (state.quiz.quizId) {
    const chosen = quizzes.find((quiz) => quiz.id === state.quiz.quizId);
    if (chosen) {
      return chosen;
    }
  }
  return quizzes[quizzes.length - 1];
}
