/**
 * Study Mode — a self-contained study workspace: generated plan, Socratic
 * tutor, quizzes with grading, spaced-repetition flashcards and progress.
 *
 * State lives in feature-owned Jotai atoms (`./atoms`) and all I/O goes through
 * the injected `StudyExecutor` (`./api`). `createBackendStudyExecutor` talks to
 * `/api/study`; mount the view under a Jotai `<Provider>` for isolated state.
 */
export { default as StudyView } from './StudyView';
export { default as PlanTab } from './PlanTab';
export { default as TutorTab } from './TutorTab';
export { default as QuizTab } from './QuizTab';
export { default as FlashcardsTab } from './FlashcardsTab';
export { default as ProgressTab } from './ProgressTab';
export { createBackendStudyExecutor } from './backend';
export { STUDY_LABELS, localizeStudy } from './labels';
export {
  createInitialState,
  studyReducer,
  selectActiveQuiz,
  INITIAL_QUIZ_STATE,
  INITIAL_FLASHCARD_STATE,
  INITIAL_TUTOR_STATE,
} from './state';
export {
  studyStateAtom,
  studySetsAtom,
  studyActiveSetAtom,
  studyTabAtom,
  dispatchStudyAtom,
} from './atoms';
export type { StudyViewProps } from './StudyView';
export type { PlanTabProps } from './PlanTab';
export type { TutorTabProps } from './TutorTab';
export type { QuizTabProps } from './QuizTab';
export type { FlashcardsTabProps } from './FlashcardsTab';
export type { ProgressTabProps } from './ProgressTab';
export type {
  CreateStudySetInput,
  GenerateFlashcardsOptions,
  GenerateQuizOptions,
  StudyExecutor,
} from './api';
export type { StudyAction, StudyState, QuizUiState, FlashcardUiState, TutorUiState } from './state';
export type { StudyLabelKey } from './labels';
export type {
  FlashcardRating,
  PortableStudySet,
  StudyDifficulty,
  StudyFlashcard,
  StudyGeneratedBy,
  StudyPlan,
  StudyPlanStep,
  StudyProgress,
  StudyProgressSummary,
  StudyQuestionType,
  StudyQuiz,
  StudyQuizAnswerResult,
  StudyQuizAttempt,
  StudyQuizQuestion,
  StudySession,
  StudySessionKind,
  StudySessionMessage,
  StudySessionStatus,
  StudySet,
  StudySourceType,
  StudyTab,
} from './types';
