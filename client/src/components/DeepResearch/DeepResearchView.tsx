import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { Alert, Button, Input, Label } from '@librechat/client';
import { Ban, History, MessageSquare, Microscope, Plus, Printer } from 'lucide-react';
import type { DeepResearchHistoryApi, SavedRunRecord } from './history';
import type { ReportViewHandle } from './ReportView';
import type { DeepResearchExecutor } from './api';
import type { ResearchScope } from './types';
import {
  DEEP_RESEARCH_LABELS,
  RESEARCH_SCOPE_DATE_LABEL_KEYS,
  RESEARCH_SCOPE_DEPTH_LABEL_KEYS,
  RESEARCH_SCOPE_LANGUAGE_LABEL_KEYS,
  RESEARCH_SCOPE_REGION_LABEL_KEYS,
  RESEARCH_TEMPLATE_LABEL_KEYS,
  localizeDeepResearch,
} from './labels';
import {
  RESEARCH_ERROR_NO_PLAN,
  RESEARCH_ERROR_NO_STEPS,
  RESEARCH_ERROR_UNAVAILABLE,
} from './state';
import { deepResearchStateAtom, dispatchDeepResearchAtom } from './atoms';
import { createDeepResearchHistoryApi } from './history';
import DeepResearchHistory from './DeepResearchHistory';
import { WorkspaceShell } from '~/components/Workspace';
import PlanEditor, { isPlanValid } from './PlanEditor';
import { useAuthToken } from '~/hooks/AuthContext';
import ProgressTimeline from './ProgressTimeline';
import { DEFAULT_RESEARCH_SCOPE } from './types';
import useLocalize from '~/hooks/useLocalize';
import SetupFields from './SetupFields';
import ReportView from './ReportView';

type Localize = ReturnType<typeof useLocalize>;

export type DeepResearchViewProps = {
  /**
   * The research backend. The view is written entirely against this interface
   * and never imports a transport or a query hook.
   */
  executor: DeepResearchExecutor;
  /** Initial value for the topic field. */
  initialTopic?: string;
  className?: string;
  /** Saved-run history client; defaults to the backend API when a token exists. */
  historyApi?: DeepResearchHistoryApi;
};

function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error) {
    return error;
  }
  return fallback;
}

/** Maps the machine's symbolic error codes to copy; everything else passes through. */
function resolveErrorMessage(error: string, localize: Localize): string {
  if (error === RESEARCH_ERROR_NO_STEPS) {
    return localizeDeepResearch(localize, 'noStepsError');
  }
  if (error === RESEARCH_ERROR_NO_PLAN) {
    return localizeDeepResearch(localize, 'noPlanError');
  }
  if (error === RESEARCH_ERROR_UNAVAILABLE) {
    return localizeDeepResearch(localize, 'unavailableError');
  }
  return error;
}

/**
 * The Deep Research flow: generate a plan, edit it, run it with live progress,
 * pause/resume/cancel, and read the report. All flow state lives in the
 * feature's Jotai atoms; this component drives the async executor against that
 * state and renders one explicit branch per lifecycle status inside the shared
 * WorkspaceShell.
 */
export default function DeepResearchView({
  executor,
  initialTopic = '',
  className,
  historyApi: historyApiProp,
}: DeepResearchViewProps) {
  const localize = useLocalize();
  const token = useAuthToken();
  const state = useAtomValue(deepResearchStateAtom);
  const dispatch = useSetAtom(dispatchDeepResearchAtom);
  const store = useStore();
  const initialRunId = useMemo(() => {
    if (typeof window === 'undefined') {
      return null;
    }
    return new URLSearchParams(window.location.search).get('runId');
  }, []);
  const historyApi = useMemo(
    () => historyApiProp ?? (token ? createDeepResearchHistoryApi({ token }) : null),
    [historyApiProp, token],
  );
  const [showHistory, setShowHistory] = useState(Boolean(initialRunId && historyApi));
  const [topic, setTopic] = useState(initialTopic);
  const [templateId, setTemplateId] = useState<string>('market');
  const [scope, setScope] = useState<ResearchScope>(DEFAULT_RESEARCH_SCOPE);
  const planControllerRef = useRef<AbortController | null>(null);
  const reportRef = useRef<ReportViewHandle>(null);
  const savedRunIdRef = useRef<string | null>(null);
  const savePendingRef = useRef(false);

  /** Latest executor without making the run effect restart when its identity changes. */
  const executorRef = useRef(executor);
  executorRef.current = executor;
  const localizeRef = useRef(localize);
  localizeRef.current = localize;

  const { status, plan, report, error, activeStepId } = state;
  const planRef = useRef(plan);
  planRef.current = plan;
  const stepSignature = plan ? plan.steps.map((step) => `${step.id}:${step.status}`).join('|') : '';

  useEffect(() => {
    return () => {
      planControllerRef.current?.abort();
    };
  }, []);

  const requestPlan = useCallback(
    (rawTopic: string) => {
      const trimmed = rawTopic.trim();
      if (!trimmed) {
        return;
      }
      dispatch({ type: 'start_planning', topic: trimmed });
      planControllerRef.current?.abort();
      const controller = new AbortController();
      planControllerRef.current = controller;
      executorRef.current
        .createPlan(trimmed, controller.signal, templateId, scope)
        .then((nextPlan) => {
          if (controller.signal.aborted) {
            return;
          }
          dispatch({ type: 'plan_ready', plan: nextPlan });
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted) {
            return;
          }
          dispatch({
            type: 'fail',
            error: toErrorMessage(caught, localizeDeepResearch(localize, 'failureDescription')),
          });
        });
    },
    [dispatch, localize, templateId, scope],
  );

  const handleGeneratePlan = useCallback(() => {
    requestPlan(topic);
  }, [requestPlan, topic]);

  const handleRegeneratePlan = useCallback(() => {
    requestPlan(plan?.topic ?? state.topic ?? topic);
  }, [plan, requestPlan, state.topic, topic]);

  const handleNewResearch = useCallback(() => {
    planControllerRef.current?.abort();
    savedRunIdRef.current = null;
    dispatch({ type: 'reset' });
    setTopic('');
  }, [dispatch]);

  /** Persists plan/step cursor so a reload or another device can resume. */
  useEffect(() => {
    if (!historyApi || !plan) {
      return;
    }
    if (status === 'idle' || status === 'planning' || status === 'completed') {
      return;
    }
    const latestPlan = planRef.current;
    if (!latestPlan) {
      return;
    }
    const stepCursor = {
      activeStepId: activeStepId ?? null,
      completedStepIds: latestPlan.steps
        .filter((step) => step.status === 'completed')
        .map((step) => step.id),
      updatedAt: new Date().toISOString(),
    };
    const runId = savedRunIdRef.current;
    if (runId) {
      void historyApi
        .update(runId, { status, plan: latestPlan, stepCursor })
        .catch(() => undefined);
      return;
    }
    if (savePendingRef.current) {
      return;
    }
    savePendingRef.current = true;
    void historyApi
      .save({
        topic: latestPlan.topic,
        templateId,
        status,
        plan: latestPlan,
        stepCursor,
      })
      .then((saved) => {
        savedRunIdRef.current = saved.id;
      })
      .catch(() => undefined)
      .finally(() => {
        savePendingRef.current = false;
      });
    // planRef holds the latest plan so step_progress updates do not spam saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStepId, historyApi, status, stepSignature, templateId]);

  const handleResumeRun = useCallback(
    (run: SavedRunRecord) => {
      if (!run.plan) {
        return;
      }
      const restoredPlan = {
        ...run.plan,
        steps: run.plan.steps.map((step) => ({
          ...step,
          status: step.status ?? 'pending',
          progress: typeof step.progress === 'number' ? step.progress : 0,
        })),
      };
      savedRunIdRef.current = run.id;
      dispatch({
        type: 'restore_run',
        plan: restoredPlan,
        report: run.report ?? null,
        stepCursor: run.stepCursor ?? null,
      });
      setShowHistory(false);
    },
    [dispatch],
  );

  /**
   * The run engine. It re-runs whenever the flow is `running` and the active
   * step changes: it runs that step, and once no step is active it compiles the
   * report. Pausing, cancelling and unmounting abort the in-flight step through
   * the effect's cleanup.
   */
  useEffect(() => {
    if (status !== 'running') {
      return undefined;
    }
    const current = store.get(deepResearchStateAtom);
    const currentPlan = current.plan;
    if (!currentPlan) {
      return undefined;
    }
    const controller = new AbortController();
    let live = true;
    const activeStep = currentPlan.steps.find((step) => step.id === current.activeStepId);

    if (!activeStep) {
      executorRef.current
        .buildReport(currentPlan, controller.signal, { runId: savedRunIdRef.current })
        .then((nextReport) => {
          if (live) {
            dispatch({ type: 'complete', report: nextReport });
          }
        })
        .catch((caught: unknown) => {
          if (live) {
            dispatch({
              type: 'fail',
              error: toErrorMessage(
                caught,
                localizeDeepResearch(localizeRef.current, 'failureDescription'),
              ),
            });
          }
        });
      return () => {
        live = false;
        controller.abort();
      };
    }

    const step = activeStep;
    executorRef.current
      .runStep(step, controller.signal, (progress, detail) => {
        if (live) {
          dispatch({ type: 'step_progress', stepId: step.id, progress, detail });
        }
      })
      .then((result) => {
        if (live) {
          dispatch({ type: 'step_completed', stepId: step.id, detail: result.detail });
        }
      })
      .catch((caught: unknown) => {
        if (!live || controller.signal.aborted) {
          return;
        }
        dispatch({
          type: 'step_failed',
          stepId: step.id,
          error: toErrorMessage(
            caught,
            localizeDeepResearch(localizeRef.current, 'failureDescription'),
          ),
        });
      });

    return () => {
      live = false;
      controller.abort();
    };
  }, [activeStepId, dispatch, status, store]);

  const topicFieldId = 'deep-research-topic';
  const planIsValid = plan ? isPlanValid(plan) : false;
  const failedWithPlan = status === 'failed' && plan != null;
  const shellError =
    status === 'failed' && !failedWithPlan
      ? resolveErrorMessage(error ?? localizeDeepResearch(localize, 'failureDescription'), localize)
      : null;

  const templateLabel = localize(
    RESEARCH_TEMPLATE_LABEL_KEYS[templateId] ?? RESEARCH_TEMPLATE_LABEL_KEYS.market,
  );
  const scopeSummary = [
    localize(
      RESEARCH_SCOPE_REGION_LABEL_KEYS[scope.region] ?? RESEARCH_SCOPE_REGION_LABEL_KEYS.global,
    ),
    localize(RESEARCH_SCOPE_DATE_LABEL_KEYS[scope.dateRange] ?? RESEARCH_SCOPE_DATE_LABEL_KEYS.any),
    localize(
      RESEARCH_SCOPE_DEPTH_LABEL_KEYS[scope.depth] ?? RESEARCH_SCOPE_DEPTH_LABEL_KEYS.standard,
    ),
    localize(
      RESEARCH_SCOPE_LANGUAGE_LABEL_KEYS[scope.language] ?? RESEARCH_SCOPE_LANGUAGE_LABEL_KEYS.en,
    ),
  ].join(' · ');
  const activeTopic = (status === 'idle' ? topic : (plan?.topic ?? state.topic ?? topic)).trim();
  const headerDescription = activeTopic
    ? `${localize(DEEP_RESEARCH_LABELS.topicLabel)}: ${activeTopic} · ${localize('com_ui_deep_research_template')}: ${templateLabel} · ${localize('com_ui_deep_research_scope')}: ${scopeSummary}`
    : localizeDeepResearch(localize, 'featureDescription');

  const headerActions = (
    <>
      {historyApi ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowHistory((open) => !open)}
          aria-pressed={showHistory}
          data-testid="deep-research-history-toggle"
        >
          <History className="size-4" aria-hidden="true" />
          {(() => {
            const value = localize('com_ui_deep_research_history');
            return value === 'com_ui_deep_research_history' ? 'History' : value;
          })()}
        </Button>
      ) : null}
      {status !== 'idle' ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleNewResearch}
          data-testid="deep-research-new"
        >
          <Plus className="size-4" aria-hidden="true" />
          {localizeDeepResearch(localize, 'newResearch')}
        </Button>
      ) : null}
      {status === 'completed' && report ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => reportRef.current?.exportPdf()}
            data-testid="deep-research-header-export"
          >
            <Printer className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'exportPdf')}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => reportRef.current?.focusAsk()}
            data-testid="deep-research-header-ask"
          >
            <MessageSquare className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'askFollowUp')}
          </Button>
        </>
      ) : null}
    </>
  );

  return (
    <WorkspaceShell
      title={localizeDeepResearch(localize, 'featureTitle')}
      description={headerDescription}
      icon={<Microscope className="size-4" aria-hidden="true" />}
      actions={headerActions}
      className={className}
      loading={status === 'planning'}
      loadingLabel={localizeDeepResearch(localize, 'planning')}
      error={shellError}
      onRetry={
        status === 'failed' && !failedWithPlan ? () => dispatch({ type: 'retry' }) : undefined
      }
      empty={status === 'cancelled'}
      emptyTitle={localizeDeepResearch(localize, 'cancelledTitle')}
      emptyDescription={localizeDeepResearch(localize, 'cancelledDescription')}
      emptyIcon={Ban}
      emptyAction={
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => dispatch({ type: 'retry' })}
          >
            {localizeDeepResearch(localize, 'retry')}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleNewResearch}>
            {localizeDeepResearch(localize, 'startOver')}
          </Button>
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
        {historyApi && showHistory ? (
          <DeepResearchHistory
            api={historyApi}
            initialRunId={initialRunId}
            onClose={() => setShowHistory(false)}
            onResume={handleResumeRun}
          />
        ) : null}
        {status === 'idle' ? (
          <form
            className="flex w-full max-w-3xl flex-col gap-4 rounded-xl border border-border-light bg-surface-secondary p-4 sm:p-6"
            onSubmit={(event) => {
              event.preventDefault();
              handleGeneratePlan();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={topicFieldId}>{localizeDeepResearch(localize, 'topicLabel')}</Label>
              <Input
                id={topicFieldId}
                value={topic}
                placeholder={localizeDeepResearch(localize, 'topicPlaceholder')}
                onChange={(event) => setTopic(event.target.value)}
              />
            </div>
            <SetupFields
              templateId={templateId}
              scope={scope}
              onTemplateChange={setTemplateId}
              onScopeChange={setScope}
            />
            <div>
              <Button
                type="submit"
                variant="default"
                size="sm"
                disabled={topic.trim().length === 0}
              >
                {localizeDeepResearch(localize, 'generatePlan')}
              </Button>
            </div>
          </form>
        ) : null}

        {status === 'plan_ready' && plan ? (
          <div className="flex flex-col gap-4">
            <PlanEditor
              plan={plan}
              templateId={templateId}
              scope={scope}
              onTemplateChange={setTemplateId}
              onScopeChange={setScope}
              onTopicChange={(next) => dispatch({ type: 'update_topic', topic: next })}
              onAddStep={() => dispatch({ type: 'add_step' })}
              onRemoveStep={(stepId) => dispatch({ type: 'remove_step', stepId })}
              onRenameStep={(stepId, title) => dispatch({ type: 'rename_step', stepId, title })}
              onQueryChange={(stepId, query) =>
                dispatch({ type: 'update_step_query', stepId, query })
              }
              onMoveStep={(stepId, direction) => dispatch({ type: 'move_step', stepId, direction })}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={!planIsValid}
                onClick={() => dispatch({ type: 'run' })}
              >
                {localizeDeepResearch(localize, 'runPlan')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={plan.topic.trim().length === 0}
                onClick={handleRegeneratePlan}
                data-testid="deep-research-regenerate"
              >
                {localizeDeepResearch(localize, 'regeneratePlan')}
              </Button>
            </div>
          </div>
        ) : null}

        {(status === 'running' || status === 'paused') && plan ? (
          <ProgressTimeline
            plan={plan}
            status={status}
            activeStepId={activeStepId}
            onPause={() => dispatch({ type: 'pause' })}
            onResume={() => dispatch({ type: 'resume' })}
            onCancel={() => dispatch({ type: 'cancel' })}
            onRetryStep={(stepId) => dispatch({ type: 'retry_step', stepId })}
          />
        ) : null}

        {failedWithPlan && plan ? (
          <div className="flex flex-col gap-4">
            <Alert variant="error">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {localizeDeepResearch(localize, 'failureTitle')}
                  </p>
                  <p className="text-xs">
                    {resolveErrorMessage(
                      error ?? localizeDeepResearch(localize, 'failureDescription'),
                      localize,
                    )}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => dispatch({ type: 'retry' })}
                >
                  {localizeDeepResearch(localize, 'retry')}
                </Button>
              </div>
            </Alert>
            <ProgressTimeline
              plan={plan}
              status={status}
              activeStepId={activeStepId}
              onPause={() => dispatch({ type: 'pause' })}
              onResume={() => dispatch({ type: 'resume' })}
              onCancel={() => dispatch({ type: 'cancel' })}
              onRetryStep={(stepId) => dispatch({ type: 'retry_step', stepId })}
            />
          </div>
        ) : null}

        {status === 'completed' && report ? (
          <ReportView
            ref={reportRef}
            report={report}
            onRetry={() => dispatch({ type: 'retry' })}
            onCopy={() => undefined}
            onAsk={(question) =>
              executorRef.current.askReport(report, question, new AbortController().signal)
            }
          />
        ) : null}
      </div>
    </WorkspaceShell>
  );
}
