import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Input, Label, Textarea } from '@librechat/client';
import { Provider as JotaiProvider, createStore, useAtomValue, useSetAtom } from 'jotai';
import {
  Globe,
  History,
  ListPlus,
  Loader2,
  MousePointer2,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { BrowserAction, BrowserRunRecord } from './types';
import type { BrowserAgentClient } from './api';
import {
  ACTION_TYPE_LABEL_KEYS,
  ANNOUNCEMENT_LABEL_KEYS,
  localizeBrowserAgent,
  localizeBrowserAgentKey,
} from './labels';
import { browserAgentStateAtom, resetBrowserAgentRunAtom, updateBrowserAgentAtom } from './atoms';
import { WorkspaceShell } from '~/components/Workspace';
import ScreenshotViewer from './ScreenshotViewer';
import useLocalize from '~/hooks/useLocalize';
import ActionBuilder from './ActionBuilder';
import PlanTimeline from './PlanTimeline';
import ResultsPanel from './ResultsPanel';
import SafetyNotice from './SafetyNotice';
import RunHistory from './RunHistory';

export interface BrowserAgentViewProps {
  client: BrowserAgentClient;
  className?: string;
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error) {
    return error;
  }
  return fallback;
}

function actionTarget(action: BrowserAction): string {
  if (action.url) {
    return action.url;
  }
  if (action.selector) {
    return action.selector;
  }
  if (action.tabId) {
    return action.tabId;
  }
  if (action.fields) {
    return `${action.fields.length} field(s)`;
  }
  if (action.ms !== undefined) {
    return `${action.ms}ms`;
  }
  if (action.amount !== undefined) {
    return `${action.amount}px`;
  }
  return '';
}

function BrowserAgentWorkspace({ client, className }: BrowserAgentViewProps) {
  const localize = useLocalize();
  const state = useAtomValue(browserAgentStateAtom);
  const update = useSetAtom(updateBrowserAgentAtom);
  const resetRun = useSetAtom(resetBrowserAgentRunAtom);
  const runAbortRef = useRef<AbortController | null>(null);

  const refreshStatus = useCallback(async () => {
    update({ statusLoading: true, statusError: null });
    try {
      const status = await client.getStatus();
      update({ status, statusLoading: false });
    } catch (error) {
      update({
        statusLoading: false,
        statusError: describeError(error, localizeBrowserAgent(localize, 'errorGeneric')),
      });
    }
  }, [client, localize, update]);

  const refreshRuns = useCallback(async () => {
    update({ runsLoading: true });
    try {
      const runs = await client.listRuns();
      update({ runs, runsLoading: false });
    } catch {
      update({ runsLoading: false });
    }
  }, [client, update]);

  useEffect(() => {
    void refreshStatus();
    void refreshRuns();
    return () => {
      runAbortRef.current?.abort();
    };
  }, [refreshRuns, refreshStatus]);

  const announce = (status: string) => {
    const key = ANNOUNCEMENT_LABEL_KEYS[status];
    return key ? localizeBrowserAgentKey(localize, key) : '';
  };

  const handleCreatePlan = async () => {
    const goal = state.goal.trim();
    if (!goal) {
      update({ error: localizeBrowserAgent(localize, 'goalRequired') });
      return;
    }
    update({ busy: 'creating', error: null, selectedScreenshotUrl: null });
    try {
      const run = await client.createRun({
        goal,
        ...(state.startUrl.trim() ? { startUrl: state.startUrl.trim() } : {}),
        ...(state.actions.length > 0 ? { actions: state.actions } : {}),
      });
      update({
        run,
        actions: [],
        busy: 'idle',
        activeTab: 'workspace',
        selectedScreenshotUrl: null,
        announcement: announce(run.status),
      });
      void refreshRuns();
    } catch (error) {
      update({
        busy: 'idle',
        error: describeError(error, localizeBrowserAgent(localize, 'errorGeneric')),
      });
    }
  };

  const handleApprove = async () => {
    const run = state.run;
    if (!run?.id) {
      return;
    }
    update({ busy: 'approving', error: null });
    try {
      const updated = await client.approveRun(run.id);
      update({ run: updated, busy: 'idle', announcement: announce(updated.status) });
      void refreshRuns();
    } catch (error) {
      update({
        busy: 'idle',
        error: describeError(error, localizeBrowserAgent(localize, 'errorGeneric')),
      });
    }
  };

  const handleReject = async () => {
    const run = state.run;
    if (!run?.id) {
      return;
    }
    update({ busy: 'rejecting', error: null });
    try {
      const updated = await client.rejectRun(run.id);
      update({ run: updated, busy: 'idle', announcement: announce(updated.status) });
      void refreshRuns();
    } catch (error) {
      update({
        busy: 'idle',
        error: describeError(error, localizeBrowserAgent(localize, 'errorGeneric')),
      });
    }
  };

  const handleCancel = async () => {
    const run = state.run;
    if (!run?.id) {
      return;
    }
    runAbortRef.current?.abort();
    update({ busy: 'cancelling', error: null });
    try {
      const updated = await client.cancelRun(run.id);
      update({ run: updated, busy: 'idle', announcement: announce(updated.status) });
      void refreshRuns();
    } catch (error) {
      update({
        busy: 'idle',
        error: describeError(error, localizeBrowserAgent(localize, 'errorGeneric')),
      });
    }
  };

  const executeSteps = async (baseRun: BrowserRunRecord, stepIds: string[]) => {
    if (!baseRun.id || stepIds.length === 0) {
      return;
    }
    const controller = new AbortController();
    runAbortRef.current = controller;
    update({ busy: 'executing', error: null, announcement: announce('running') });
    let current = baseRun;
    try {
      for (const stepId of stepIds) {
        if (controller.signal.aborted) {
          break;
        }
        const updated = await client.executeStep(baseRun.id, stepId, controller.signal);
        current = updated;
        update({ run: updated });
        if (updated.status !== 'approved' && updated.status !== 'running') {
          break;
        }
      }
      if (!controller.signal.aborted) {
        update({
          announcement: announce(current.status),
          error:
            current.status === 'failed'
              ? (current.error ?? localizeBrowserAgent(localize, 'errorGeneric'))
              : null,
        });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        update({
          error: describeError(error, localizeBrowserAgent(localize, 'errorGeneric')),
        });
        try {
          const latest = await client.getRun(baseRun.id);
          update({ run: latest });
        } catch {
          /* keep the last known run snapshot */
        }
      }
    } finally {
      if (runAbortRef.current === controller) {
        runAbortRef.current = null;
      }
      update({ busy: 'idle' });
      void refreshRuns();
    }
  };

  const handleRunAll = () => {
    const run = state.run;
    if (!run) {
      return;
    }
    const pending = run.steps.filter((step) => step.status === 'pending').map((step) => step.id);
    void executeSteps(run, pending);
  };

  const handleRunStep = (stepId: string) => {
    const run = state.run;
    if (!run) {
      return;
    }
    void executeSteps(run, [stepId]);
  };

  const handleNewRun = () => {
    runAbortRef.current?.abort();
    resetRun();
  };

  const handleSelectRun = (run: BrowserRunRecord) => {
    runAbortRef.current?.abort();
    update({
      run,
      activeTab: 'workspace',
      selectedScreenshotUrl: null,
      error: null,
      busy: 'idle',
      announcement: '',
    });
  };

  const selectedStep = useMemo(() => {
    if (!state.run || !state.selectedScreenshotUrl) {
      return undefined;
    }
    return state.run.steps.find(
      (step) => step.result?.screenshotUrl === state.selectedScreenshotUrl,
    );
  }, [state.run, state.selectedScreenshotUrl]);

  const tabs = useMemo(
    () => [
      {
        id: 'workspace',
        label: localizeBrowserAgent(localize, 'workspaceTab'),
        icon: <MousePointer2 className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'history',
        label: localizeBrowserAgent(localize, 'historyTab'),
        icon: <History className="size-3.5" aria-hidden="true" />,
      },
    ],
    [localize],
  );

  return (
    <WorkspaceShell
      title={localizeBrowserAgent(localize, 'title')}
      description={localizeBrowserAgent(localize, 'description')}
      icon={<Globe className="size-4" aria-hidden="true" />}
      className={className}
      contentClassName="p-4 sm:p-6"
      tabs={tabs}
      activeTab={state.activeTab}
      onTabChange={(id) => update({ activeTab: id === 'history' ? 'history' : 'workspace' })}
      actions={
        state.run ? (
          <Button type="button" size="sm" variant="outline" onClick={handleNewRun}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {localizeBrowserAgent(localize, 'newRun')}
          </Button>
        ) : null
      }
    >
      {state.activeTab === 'history' ? (
        <RunHistory
          runs={state.runs}
          loading={state.runsLoading}
          activeRunId={state.run?.id ?? null}
          onSelect={handleSelectRun}
          onRefresh={() => {
            void refreshRuns();
          }}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {state.error ? (
            <Alert variant="error" data-testid="browser-agent-error">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{state.error}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => update({ error: null })}
                >
                  {localizeBrowserAgent(localize, 'errorDismiss')}
                </Button>
              </div>
            </Alert>
          ) : null}

          <SafetyNotice
            status={state.status}
            error={state.statusError}
            loading={state.statusLoading}
            onRetry={() => {
              void refreshStatus();
            }}
          />

          <section
            className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4"
            data-testid="browser-agent-planner"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="browser-agent-goal">
                {localizeBrowserAgent(localize, 'goalLabel')}
              </Label>
              <Textarea
                id="browser-agent-goal"
                value={state.goal}
                rows={3}
                onChange={(event) => update({ goal: event.target.value })}
                placeholder={localizeBrowserAgent(localize, 'goalPlaceholder')}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="browser-agent-start-url">
                {localizeBrowserAgent(localize, 'startUrlLabel')}
              </Label>
              <Input
                id="browser-agent-start-url"
                value={state.startUrl}
                onChange={(event) => update({ startUrl: event.target.value })}
                placeholder={localizeBrowserAgent(localize, 'startUrlPlaceholder')}
              />
            </div>

            <ActionBuilder
              onAdd={(action) => update((current) => ({ actions: [...current.actions, action] }))}
            />

            {state.actions.length > 0 ? (
              <ul className="flex flex-col gap-1.5" data-testid="browser-agent-draft-actions">
                {state.actions.map((action, index) => (
                  <li
                    key={`${action.type}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-secondary px-2.5 py-1.5 text-xs text-text-secondary"
                  >
                    <span className="min-w-0 break-all">
                      <span className="font-medium text-text-primary">
                        {localizeBrowserAgentKey(localize, ACTION_TYPE_LABEL_KEYS[action.type])}
                      </span>
                      {actionTarget(action) ? ` — ${actionTarget(action)}` : ''}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={localizeBrowserAgent(localize, 'removeStep')}
                      onClick={() =>
                        update((current) => ({
                          actions: current.actions.filter((_, itemIndex) => itemIndex !== index),
                        }))
                      }
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}

            <div>
              <Button
                type="button"
                disabled={state.busy === 'creating'}
                onClick={() => {
                  void handleCreatePlan();
                }}
              >
                {state.busy === 'creating' ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ListPlus className="size-4" aria-hidden="true" />
                )}
                {state.busy === 'creating'
                  ? localizeBrowserAgent(localize, 'creatingPlan')
                  : localizeBrowserAgent(localize, 'createPlan')}
              </Button>
            </div>
          </section>

          {state.run ? (
            <>
              <PlanTimeline
                run={state.run}
                busy={state.busy}
                onApprove={() => {
                  void handleApprove();
                }}
                onReject={() => {
                  void handleReject();
                }}
                onRunAll={handleRunAll}
                onRunStep={handleRunStep}
                onCancel={() => {
                  void handleCancel();
                }}
                onOpenScreenshot={(url) => update({ selectedScreenshotUrl: url })}
              />
              {state.selectedScreenshotUrl ? (
                <ScreenshotViewer
                  client={client}
                  path={state.selectedScreenshotUrl}
                  stepLabel={selectedStep?.title ?? selectedStep?.id}
                  onClose={() => update({ selectedScreenshotUrl: null })}
                />
              ) : null}
              <ResultsPanel
                run={state.run}
                onOpenScreenshot={(url) => update({ selectedScreenshotUrl: url })}
              />
            </>
          ) : (
            <div
              className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border-light p-6 text-center"
              data-testid="browser-agent-empty"
            >
              <Plus className="size-5 text-text-secondary" aria-hidden="true" />
              <p className="text-sm text-text-secondary">
                {localizeBrowserAgent(localize, 'planEmpty')}
              </p>
            </div>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}

/**
 * Browser Agent workspace: goal + optional action plan builder, approval gate,
 * live step timeline with audit logs, screenshot viewer, extracted results and
 * run history. State lives in a per-mount Jotai store; transport is injected.
 */
export default function BrowserAgentView({ client, className }: BrowserAgentViewProps) {
  const [store] = useState(() => createStore());
  return (
    <JotaiProvider store={store}>
      <BrowserAgentWorkspace client={client} className={className} />
    </JotaiProvider>
  );
}
