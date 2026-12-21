/* eslint-disable no-nested-ternary, i18next/no-literal-string -- compact quiz-state branches and percent glyph */
import { useEffect, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { Alert, Button, Label, Spinner, Textarea } from '@librechat/client';
import { CheckCircle2, ClipboardList, RefreshCw, XCircle } from 'lucide-react';
import type { StudyDifficulty, StudySet } from './types';
import type { StudyExecutor } from './api';
import { dispatchStudyAtom, studyStateAtom } from './atoms';
import useLocalize from '~/hooks/useLocalize';
import { selectActiveQuiz } from './state';
import { localizeStudy } from './labels';
import { cn } from '~/utils';

export interface QuizTabProps {
  set: StudySet;
  executor: StudyExecutor;
}

const DIFFICULTIES: StudyDifficulty[] = ['easy', 'medium', 'hard'];
const COUNTS = [5, 8, 10];

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function QuizTab({ set, executor }: QuizTabProps) {
  const localize = useLocalize();
  const state = useAtomValue(studyStateAtom);
  const dispatch = useSetAtom(dispatchStudyAtom);
  const quiz = selectActiveQuiz(state);
  const { answers, result } = state.quiz;
  const [questionIndex, setQuestionIndex] = useState(0);
  const [difficulty, setDifficulty] = useState<StudyDifficulty>('medium');
  const [count, setCount] = useState(8);

  const generating = state.busy === 'quiz';
  const grading = state.busy === 'grade';

  useEffect(() => {
    if (quiz && state.quiz.quizId !== quiz.id) {
      dispatch({ type: 'quiz_start', quizId: quiz.id });
    }
  }, [dispatch, quiz, state.quiz.quizId]);

  useEffect(() => {
    if (result != null) {
      setQuestionIndex(0);
    }
  }, [result]);

  const handleGenerate = async () => {
    dispatch({ type: 'busy', busy: 'quiz' });
    dispatch({ type: 'notice', notice: null });
    try {
      const generated = await executor.generateQuiz(set.id, { count, difficulty });
      dispatch({ type: 'set_updated', set: generated.set });
      dispatch({ type: 'quiz_start', quizId: generated.quiz.id });
      setQuestionIndex(0);
      dispatch({ type: 'busy', busy: null });
    } catch (error) {
      dispatch({
        type: 'error',
        error:
          error instanceof Error && error.message
            ? error.message
            : localizeStudy(localize, 'errorGeneric'),
      });
    }
  };

  const handleSubmit = async () => {
    if (!quiz) {
      return;
    }
    const missing = quiz.questions.some((question) => (answers[question.id] ?? '').trim() === '');
    if (missing) {
      dispatch({ type: 'error', error: localizeStudy(localize, 'quizAnswerRequired') });
      return;
    }
    dispatch({ type: 'busy', busy: 'grade' });
    try {
      const graded = await executor.gradeQuiz(set.id, quiz.id, answers);
      dispatch({ type: 'set_updated', set: graded.set });
      dispatch({ type: 'progress_loaded', progress: graded.progress });
      dispatch({ type: 'quiz_result', result: graded.attempt });
      dispatch({ type: 'busy', busy: null });
    } catch (error) {
      dispatch({
        type: 'error',
        error:
          error instanceof Error && error.message
            ? error.message
            : localizeStudy(localize, 'errorGeneric'),
      });
    }
  };

  const handleRetake = () => {
    if (!quiz) {
      return;
    }
    dispatch({ type: 'error', error: null });
    dispatch({ type: 'quiz_start', quizId: quiz.id });
    setQuestionIndex(0);
  };

  const question = quiz && !result ? quiz.questions[questionIndex] : null;
  const answer = question ? (answers[question.id] ?? '') : '';
  const isLast = quiz != null && questionIndex >= quiz.questions.length - 1;
  const answeredCount = quiz
    ? quiz.questions.filter((entry) => (answers[entry.id] ?? '').trim() !== '').length
    : 0;
  const difficultyLabels: Record<StudyDifficulty, string> = {
    easy: localizeStudy(localize, 'difficultyEasy'),
    medium: localizeStudy(localize, 'difficultyMedium'),
    hard: localizeStudy(localize, 'difficultyHard'),
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
            <ClipboardList className="size-4" aria-hidden="true" />
            {localizeStudy(localize, 'quizHeading')}
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            {localizeStudy(localize, 'quizDescription')}
          </p>
        </div>
      </div>

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-border-light bg-surface-secondary p-4">
        {set.quizzes.length > 1 ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="study-quiz-select">{localizeStudy(localize, 'quizSelect')}</Label>
            <select
              id="study-quiz-select"
              value={quiz?.id ?? ''}
              onChange={(event) => {
                dispatch({ type: 'quiz_start', quizId: event.target.value });
                setQuestionIndex(0);
              }}
              className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {set.quizzes.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.title}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="flex flex-col gap-1">
          <Label htmlFor="study-quiz-difficulty">{localizeStudy(localize, 'quizDifficulty')}</Label>
          <select
            id="study-quiz-difficulty"
            value={difficulty}
            onChange={(event) => setDifficulty(event.target.value as StudyDifficulty)}
            className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {DIFFICULTIES.map((entry) => (
              <option key={entry} value={entry}>
                {difficultyLabels[entry]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="study-quiz-count">{localizeStudy(localize, 'quizCount')}</Label>
          <select
            id="study-quiz-count"
            value={count}
            onChange={(event) => setCount(Number(event.target.value))}
            className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {COUNTS.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={generating}
          onClick={() => void handleGenerate()}
          data-testid="study-quiz-generate"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          {localizeStudy(localize, generating ? 'quizGenerating' : 'quizGenerate')}
        </Button>
      </section>

      {state.error != null && state.error !== '' ? (
        <Alert variant="error">
          <span className="text-sm">{state.error}</span>
        </Alert>
      ) : null}

      {!quiz ? (
        <p className="rounded-xl border border-border-light bg-surface-secondary p-4 text-sm text-text-secondary">
          {localizeStudy(localize, 'quizEmpty')}
        </p>
      ) : result ? (
        <section className="flex flex-col gap-4" aria-live="polite">
          <div className="rounded-xl border border-border-light bg-surface-secondary p-4">
            <h3 className="text-sm font-semibold text-text-primary">
              {localizeStudy(localize, 'quizResultTitle')}
            </h3>
            <p
              className="mt-1 text-2xl font-semibold text-text-primary"
              data-testid="study-quiz-percent"
            >
              `n {result.percent}%`n{' '}
            </p>
            <p className="mt-1 text-sm text-text-secondary">
              {localizeStudy(localize, 'quizScore', {
                percent: result.percent,
                score: result.score,
                total: result.total,
              })}
            </p>
            <div className="mt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRetake}
                data-testid="study-quiz-retake"
              >
                {localizeStudy(localize, 'quizRetake')}
              </Button>
            </div>
          </div>

          <ol className="flex flex-col gap-3">
            {quiz.questions.map((entry, index) => {
              const outcome = result.answers.find((item) => item.questionId === entry.id);
              const correct = outcome?.correct === true;
              return (
                <li
                  key={entry.id}
                  className="rounded-xl border border-border-light bg-surface-secondary p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-text-primary">
                      {index + 1}. {entry.prompt}
                    </p>
                    <span
                      className={cn(
                        'flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                        correct
                          ? 'border-status-success-border bg-status-success-subtle text-status-success'
                          : 'border-status-error-border bg-status-error-subtle text-status-error',
                      )}
                    >
                      {correct ? (
                        <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      ) : (
                        <XCircle className="size-3.5" aria-hidden="true" />
                      )}
                      {localizeStudy(localize, correct ? 'quizCorrect' : 'quizIncorrect')}
                    </span>
                  </div>
                  {entry.type === 'mcq' && entry.options ? (
                    <p className="mt-2 text-xs text-text-secondary">{entry.options.join(' · ')}</p>
                  ) : null}
                  <dl className="mt-3 space-y-1 text-xs">
                    <div>
                      <dt className="inline font-medium text-text-secondary">
                        {localizeStudy(localize, 'quizYourAnswer')}:{' '}
                      </dt>
                      <dd className="inline text-text-primary">
                        {outcome?.answer?.trim()
                          ? outcome.answer
                          : localizeStudy(localize, 'quizUnanswered')}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-medium text-text-secondary">
                        {localizeStudy(localize, 'quizExpectedAnswer')}:{' '}
                      </dt>
                      <dd className="inline text-text-primary">
                        {outcome?.expectedAnswer ?? entry.answer}
                      </dd>
                    </div>
                  </dl>
                  {outcome?.feedback ? (
                    <p className="mt-2 text-xs text-text-secondary">{outcome.feedback}</p>
                  ) : null}
                  {entry.explanation ? (
                    <p className="mt-2 text-xs text-text-secondary">{entry.explanation}</p>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : question ? (
        <section className="flex flex-col gap-4 rounded-xl border border-border-light bg-surface-secondary p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text-primary">{quiz.title}</h3>
            <span className="text-xs text-text-secondary">
              {localizeStudy(localize, 'quizProgress', {
                current: questionIndex + 1,
                total: quiz.questions.length,
              })}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-text-secondary">
            <span>
              {localizeStudy(localize, 'quizQuestionCount', { count: quiz.questions.length })}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {localizeStudy(localize, 'quizDifficulty')}: {difficultyLabels[quiz.difficulty]}
            </span>
          </div>

          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-medium leading-6 text-text-primary">
              {questionIndex + 1}. {question.prompt}
            </legend>
            {question.type === 'mcq' ? (
              <>
                <p className="text-xs text-text-secondary">
                  {localizeStudy(localize, 'quizMcqLabel')}
                </p>
                <div className="flex flex-col gap-2">
                  {(question.options ?? []).map((option) => (
                    <label
                      key={option}
                      className={cn(
                        'flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm transition-colors',
                        answer === option
                          ? 'border-border-heavy bg-surface-tertiary text-text-primary'
                          : 'border-border-light bg-surface-primary text-text-primary hover:bg-surface-hover',
                      )}
                    >
                      <input
                        type="radio"
                        name={`study-quiz-${question.id}`}
                        value={option}
                        checked={answer === option}
                        onChange={() =>
                          dispatch({
                            type: 'quiz_answer',
                            questionId: question.id,
                            answer: option,
                          })
                        }
                        className="mt-0.5 size-4"
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`study-quiz-answer-${question.id}`}>
                  {localizeStudy(localize, 'quizShortLabel')}
                </Label>
                <Textarea
                  id={`study-quiz-answer-${question.id}`}
                  value={answer}
                  placeholder={localizeStudy(localize, 'quizShortPlaceholder')}
                  onChange={(event) =>
                    dispatch({
                      type: 'quiz_answer',
                      questionId: question.id,
                      answer: event.target.value,
                    })
                  }
                />
              </div>
            )}
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={questionIndex === 0}
              onClick={() => setQuestionIndex((index) => Math.max(0, index - 1))}
            >
              {localizeStudy(localize, 'quizPrevious')}
            </Button>
            <span className="text-xs text-text-secondary">
              {answeredCount}/{quiz.questions.length}
            </span>
            {isLast ? (
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={grading}
                onClick={() => void handleSubmit()}
                data-testid="study-quiz-submit"
              >
                {grading ? <Spinner className="size-3.5" aria-hidden="true" /> : null}
                {localizeStudy(localize, grading ? 'quizSubmitting' : 'quizSubmit')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() =>
                  setQuestionIndex((index) => Math.min(quiz.questions.length - 1, index + 1))
                }
                data-testid="study-quiz-next"
              >
                {localizeStudy(localize, 'quizNext')}
              </Button>
            )}
          </div>
        </section>
      ) : null}

      {set.progress.quizAttempts.length > 0 ? (
        <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
          <h3 className="text-sm font-medium text-text-primary">
            {localizeStudy(localize, 'quizAttempts')}
          </h3>
          <ul className="mt-2 flex flex-col gap-1 text-xs text-text-secondary">
            {[...set.progress.quizAttempts].reverse().map((attempt) => (
              <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{attempt.quizTitle}</span>
                <span>
                  {localizeStudy(localize, 'quizAttemptScore', {
                    percent: attempt.percent,
                    date: formatDate(attempt.completedAt),
                  })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
