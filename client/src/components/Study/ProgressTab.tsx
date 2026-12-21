import { useCallback, useEffect, useRef } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { Alert, Button, Progress, Spinner } from '@librechat/client';
import { BarChart3, Layers, RefreshCw, Target, TrendingUp } from 'lucide-react';
import type { StudyExecutor } from './api';
import type { StudySet } from './types';
import { dispatchStudyAtom, studyStateAtom } from './atoms';
import useLocalize from '~/hooks/useLocalize';
import { localizeStudy } from './labels';

export interface ProgressTabProps {
  set: StudySet;
  executor: StudyExecutor;
}

function formatDate(value: string | null): string {
  if (!value) {
    return '';
  }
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

export default function ProgressTab({ set, executor }: ProgressTabProps) {
  const localize = useLocalize();
  const state = useAtomValue(studyStateAtom);
  const dispatch = useSetAtom(dispatchStudyAtom);
  const summary = state.progress;
  const loading = state.busy === 'progress';
  const localizeRef = useRef(localize);
  localizeRef.current = localize;

  const loadProgress = useCallback(async () => {
    dispatch({ type: 'busy', busy: 'progress' });
    try {
      const progress = await executor.getProgress(set.id);
      dispatch({ type: 'progress_loaded', progress });
      dispatch({ type: 'busy', busy: null });
    } catch (error) {
      dispatch({
        type: 'error',
        error:
          error instanceof Error && error.message
            ? error.message
            : localizeStudy(localizeRef.current, 'errorGeneric'),
      });
    }
  }, [dispatch, executor, set.id]);

  useEffect(() => {
    void loadProgress();
  }, [loadProgress]);

  const hasActivity =
    summary != null &&
    (summary.planSteps.completed > 0 ||
      summary.quizzes.attempts > 0 ||
      summary.flashcards.reviewed > 0 ||
      summary.mastery > 0);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
            <BarChart3 className="size-4" aria-hidden="true" />
            {localizeStudy(localize, 'progressHeading')}
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            {localizeStudy(localize, 'progressDescription')}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => void loadProgress()}
          data-testid="study-progress-refresh"
        >
          {loading ? (
            <Spinner className="size-3.5" aria-hidden="true" />
          ) : (
            <RefreshCw className="size-4" aria-hidden="true" />
          )}
          {localizeStudy(localize, 'progressRefresh')}
        </Button>
      </div>

      {state.error != null && state.error !== '' ? (
        <Alert variant="error">
          <span className="text-sm">{state.error}</span>
        </Alert>
      ) : null}

      {summary == null ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-border-light bg-surface-secondary p-4 text-sm text-text-secondary"
        >
          <Spinner className="size-4" aria-hidden="true" />
          {localizeStudy(localize, 'loading')}
        </div>
      ) : (
        <>
          <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-medium text-text-primary">
                <Target className="size-4" aria-hidden="true" />
                {localizeStudy(localize, 'progressMastery')}
              </h3>
              <span
                className="text-2xl font-semibold text-text-primary"
                data-testid="study-mastery"
              >
                {summary.mastery}%
              </span>
            </div>
            <Progress
              className="mt-3"
              value={summary.mastery}
              aria-label={localizeStudy(localize, 'progressMastery')}
            />
            {!hasActivity ? (
              <p className="mt-2 text-xs text-text-secondary">
                {localizeStudy(localize, 'progressEmpty')}
              </p>
            ) : null}
          </section>

          <div className="grid gap-4 sm:grid-cols-2">
            <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
              <h3 className="flex items-center gap-2 text-sm font-medium text-text-primary">
                <TrendingUp className="size-4" aria-hidden="true" />
                {localizeStudy(localize, 'progressPlan')}
              </h3>
              <p className="mt-1 text-xs text-text-secondary">
                {localizeStudy(localize, 'progressPlanValue', {
                  completed: summary.planSteps.completed,
                  total: summary.planSteps.total,
                })}
              </p>
              <Progress
                className="mt-3"
                value={summary.planSteps.percent}
                aria-label={localizeStudy(localize, 'progressPlan')}
              />
            </section>

            <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
              <h3 className="flex items-center gap-2 text-sm font-medium text-text-primary">
                <BarChart3 className="size-4" aria-hidden="true" />
                {localizeStudy(localize, 'progressQuiz')}
              </h3>
              {summary.quizzes.attempts === 0 ? (
                <p className="mt-1 text-xs text-text-secondary">
                  {localizeStudy(localize, 'progressNoAttempts')}
                </p>
              ) : (
                <ul className="mt-1 space-y-1 text-xs text-text-secondary">
                  <li>
                    {localizeStudy(localize, 'progressQuizAverage', {
                      percent: summary.quizzes.averagePercent,
                    })}
                  </li>
                  <li>
                    {localizeStudy(localize, 'progressQuizBest', {
                      percent: summary.quizzes.bestPercent,
                    })}
                  </li>
                  <li>
                    {localizeStudy(localize, 'progressQuizAttempts', {
                      count: summary.quizzes.attempts,
                    })}
                  </li>
                </ul>
              )}
              <Progress
                className="mt-3"
                value={summary.quizzes.averagePercent}
                aria-label={localizeStudy(localize, 'progressQuiz')}
              />
            </section>

            <section className="rounded-xl border border-border-light bg-surface-secondary p-4 sm:col-span-2">
              <h3 className="flex items-center gap-2 text-sm font-medium text-text-primary">
                <Layers className="size-4" aria-hidden="true" />
                {localizeStudy(localize, 'progressCards')}
              </h3>
              <p className="mt-1 text-xs text-text-secondary">
                {localizeStudy(localize, 'progressCardsValue', {
                  reviewed: summary.flashcards.reviewed,
                  due: summary.flashcards.due,
                  mastered: summary.flashcards.mastered,
                })}
              </p>
            </section>
          </div>

          {set.progress.quizAttempts.length > 0 ? (
            <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
              <h3 className="text-sm font-medium text-text-primary">
                {localizeStudy(localize, 'quizAttempts')}
              </h3>
              <ul className="mt-2 flex flex-col gap-1 text-xs text-text-secondary">
                {[...set.progress.quizAttempts].reverse().map((attempt) => (
                  <li
                    key={attempt.id}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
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

          {summary.lastActivityAt ? (
            <p className="text-xs text-text-secondary">
              {localizeStudy(localize, 'progressLastActivity', {
                date: formatDate(summary.lastActivityAt),
              })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
