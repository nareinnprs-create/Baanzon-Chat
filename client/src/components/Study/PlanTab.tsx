import { useAtomValue, useSetAtom } from 'jotai';
import { BookOpen, Clock, ListChecks, RefreshCw } from 'lucide-react';
import { Alert, Button, Checkbox, Progress } from '@librechat/client';
import type { StudyExecutor } from './api';
import type { StudySet } from './types';
import { dispatchStudyAtom, studyStateAtom } from './atoms';
import useLocalize from '~/hooks/useLocalize';
import { localizeStudy } from './labels';

export interface PlanTabProps {
  set: StudySet;
  executor: StudyExecutor;
}

export default function PlanTab({ set, executor }: PlanTabProps) {
  const localize = useLocalize();
  const state = useAtomValue(studyStateAtom);
  const dispatch = useSetAtom(dispatchStudyAtom);
  const busy = state.busy === 'plan';
  const completed = new Set(set.progress.completedStepIds);
  const completedCount = set.plan.steps.filter((step) => completed.has(step.id)).length;
  const percent =
    set.plan.steps.length > 0 ? Math.round((completedCount / set.plan.steps.length) * 100) : 0;

  const handleRegenerate = async () => {
    dispatch({ type: 'busy', busy: 'plan' });
    dispatch({ type: 'notice', notice: null });
    try {
      const updated = await executor.regeneratePlan(set.id);
      dispatch({ type: 'set_updated', set: updated });
      dispatch({ type: 'notice', notice: null });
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

  const handleToggle = async (stepId: string, next: boolean) => {
    dispatch({ type: 'busy', busy: 'step' });
    try {
      const result = await executor.setStepCompleted(set.id, stepId, next);
      dispatch({ type: 'set_updated', set: result.set });
      dispatch({ type: 'progress_loaded', progress: result.progress });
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

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
            <BookOpen className="size-4" aria-hidden="true" />
            {localizeStudy(localize, 'planHeading')}
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            {localizeStudy(
              localize,
              set.plan.generatedBy === 'llm' ? 'planGeneratedLlm' : 'planGeneratedTemplate',
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void handleRegenerate()}
          data-testid="study-plan-regenerate"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          {localizeStudy(localize, busy ? 'planRegenerating' : 'planRegenerate')}
        </Button>
      </div>

      {state.error != null && state.error !== '' ? (
        <Alert variant="error">
          <span className="text-sm">{state.error}</span>
        </Alert>
      ) : null}

      {set.plan.steps.length === 0 ? (
        <p className="rounded-xl border border-border-light bg-surface-secondary p-4 text-sm text-text-secondary">
          {localizeStudy(localize, 'planEmpty')}
        </p>
      ) : (
        <>
          <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
            <h3 className="text-sm font-medium text-text-primary">
              {localizeStudy(localize, 'planOverview')}
            </h3>
            <p className="mt-1.5 text-sm leading-6 text-text-secondary">{set.plan.overview}</p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-text-secondary">
              <span className="flex items-center gap-1">
                <Clock className="size-3.5" aria-hidden="true" />
                {localizeStudy(localize, 'planEstimated', {
                  minutes: set.plan.estimatedMinutes,
                })}
              </span>
              <span className="flex items-center gap-1">
                <ListChecks className="size-3.5" aria-hidden="true" />
                {localizeStudy(localize, 'progressPlanValue', {
                  completed: completedCount,
                  total: set.plan.steps.length,
                })}
              </span>
            </div>
            <Progress
              className="mt-3"
              value={percent}
              aria-label={localizeStudy(localize, 'progressPlan')}
            />
          </section>

          <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
            <h3 className="text-sm font-medium text-text-primary">
              {localizeStudy(localize, 'planObjectives')}
            </h3>
            {set.plan.objectives.length === 0 ? (
              <p className="mt-1.5 text-sm text-text-secondary">
                {localizeStudy(localize, 'planNoObjectives')}
              </p>
            ) : (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-text-secondary">
                {set.plan.objectives.map((objective, index) => (
                  <li key={`${index}-${objective}`}>{objective}</li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-text-primary">
              {localizeStudy(localize, 'planSteps')}
            </h3>
            <ol className="flex flex-col gap-3">
              {set.plan.steps.map((step, index) => {
                const isDone = completed.has(step.id);
                return (
                  <li
                    key={step.id}
                    className="rounded-xl border border-border-light bg-surface-secondary p-4"
                    data-testid={`study-plan-step-${step.id}`}
                  >
                    <div className="flex items-start gap-3">
                      <Checkbox
                        checked={isDone}
                        aria-label={`${localizeStudy(
                          localize,
                          isDone ? 'planStepUnmark' : 'planStepMark',
                        )}: ${step.title}`}
                        onCheckedChange={(checked) => void handleToggle(step.id, checked === true)}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium text-text-secondary">
                            {index + 1}.
                          </span>
                          <h4
                            className={
                              isDone
                                ? 'text-sm font-medium text-text-secondary line-through'
                                : 'text-sm font-medium text-text-primary'
                            }
                          >
                            {step.title}
                          </h4>
                          {isDone ? (
                            <span className="rounded-full border border-status-success-border bg-status-success-subtle px-2 py-0.5 text-xs font-medium text-status-success">
                              {localizeStudy(localize, 'planStepDone')}
                            </span>
                          ) : null}
                        </div>
                        {step.summary !== '' ? (
                          <p className="mt-1 text-sm leading-6 text-text-secondary">
                            {step.summary}
                          </p>
                        ) : null}
                        {step.objectives.length > 0 ? (
                          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-text-secondary">
                            {step.objectives.map((objective, objectiveIndex) => (
                              <li key={`${objectiveIndex}-${objective}`}>{objective}</li>
                            ))}
                          </ul>
                        ) : null}
                        <p className="mt-2 text-xs text-text-secondary">
                          {localizeStudy(localize, 'planEstimated', {
                            minutes: step.estimatedMinutes,
                          })}
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}
