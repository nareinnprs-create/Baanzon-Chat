import { forwardRef, useImperativeHandle, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { Alert, Button, EmptyState, Input, Label, Progress, Spinner } from '@librechat/client';
import {
  CheckCircle2,
  Circle,
  ListChecks,
  Loader2,
  MinusCircle,
  Pause,
  XCircle,
} from 'lucide-react';
import type {
  WorkflowRunState as WorkflowRunLifecycle,
  WorkflowStartInput,
  WorkflowStep,
  WorkflowStepDisplayStatus,
} from './types';
import type { WorkflowRunControls } from './run';
import type { WorkflowRunState } from './state';
import type { WorkflowExecutor } from './api';
import {
  dispatchWorkflowAtom,
  workflowActiveRunAtom,
  workflowRunHistoryAtom,
  workflowRunsAtom,
  workflowStepsAtom,
} from './atoms';
import { WORKFLOW_LABELS as L, formatLabel } from './labels';
import { useWorkflowRun } from './run';
import { cn } from '~/utils';

/**
 * Starts and controls a run through an injected {@link WorkflowExecutor},
 * reports each step's status, duration and output on a timeline, overall
 * progress and the run history, and announces lifecycle changes through an
 * `aria-live` region. The executor is a prop, so the panel never reaches for a
 * transport or a data-provider endpoint.
 */

export interface WorkflowRunPanelProps {
  executor: WorkflowExecutor;
  className?: string;
  /** Renders the panel's own start button. `false` when the editor owns it. */
  showStart?: boolean;
  /** Renders the pause/resume/cancel (and optional start) control row. */
  showControls?: boolean;
}

/** Imperative controls used by a host that renders the run buttons elsewhere. */
export interface WorkflowRunPanelHandle {
  start(workflow?: WorkflowStartInput): boolean;
  pause(): void;
  resume(): void;
  cancel(reason?: string): void;
  approve(): void;
  reject(reason?: string): void;
}

const RUN_STATE_LABELS: Record<WorkflowRunLifecycle, string> = {
  queued: L.runStatusQueued,
  running: L.runStatusRunning,
  paused: L.runStatusPaused,
  completed: L.runStatusCompleted,
  failed: L.runStatusFailed,
  cancelled: L.runStatusCancelled,
};

const RUN_STATE_CLASS: Record<WorkflowRunLifecycle, string> = {
  queued: 'text-status-info',
  running: 'text-status-info',
  paused: 'text-status-warning',
  completed: 'text-status-success',
  failed: 'text-status-error',
  cancelled: 'text-status-neutral',
};

const STEP_STATUS_LABELS: Record<WorkflowStepDisplayStatus, string> = {
  pending: L.runStatusPending,
  running: L.runStatusRunning,
  paused: L.runStatusPaused,
  completed: L.runStatusCompleted,
  failed: L.runStatusFailed,
  skipped: L.runStatusSkipped,
};

function statusClass(status: WorkflowStepDisplayStatus): string {
  if (status === 'completed') {
    return 'text-status-success';
  }
  if (status === 'failed') {
    return 'text-status-error';
  }
  if (status === 'paused') {
    return 'text-status-warning';
  }
  if (status === 'running') {
    return 'text-status-info';
  }
  return 'text-text-secondary';
}

function StepStatusIcon({ status }: { status: WorkflowStepDisplayStatus }) {
  const className = 'size-4';
  if (status === 'completed') {
    return <CheckCircle2 className={cn(className, 'text-status-success')} aria-hidden="true" />;
  }
  if (status === 'failed') {
    return <XCircle className={cn(className, 'text-status-error')} aria-hidden="true" />;
  }
  if (status === 'running') {
    return (
      <Loader2 className={cn(className, 'animate-spin text-status-info')} aria-hidden="true" />
    );
  }
  if (status === 'paused') {
    return <Pause className={cn(className, 'text-status-warning')} aria-hidden="true" />;
  }
  if (status === 'skipped') {
    return <MinusCircle className={cn(className, 'text-text-secondary')} aria-hidden="true" />;
  }
  return <Circle className={cn(className, 'text-text-secondary')} aria-hidden="true" />;
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) {
    return formatLabel(L.stepDurationMs, { ms: Math.round(durationMs) });
  }
  return formatLabel(L.stepDurationSeconds, { s: (durationMs / 1000).toFixed(1) });
}

function formatOutput(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  try {
    return JSON.stringify(output, null, 2) ?? String(output);
  } catch {
    return String(output);
  }
}

function settledCount(run: WorkflowRunState, steps: WorkflowStep[]): number {
  return steps.filter(
    (step) => run.stepStatus[step.id] === 'completed' || run.stepStatus[step.id] === 'skipped',
  ).length;
}

function currentStepIndex(run: WorkflowRunState, steps: WorkflowStep[]): number {
  return steps.findIndex((step) => step.id === run.activeStepId);
}

function announcementFor(run: WorkflowRunState, steps: WorkflowStep[]): string {
  const total = steps.length;
  const settled = settledCount(run, steps);
  if (run.state === 'queued') {
    return L.announceQueued;
  }
  if (run.state === 'running') {
    const index = currentStepIndex(run, steps);
    const current = index >= 0 ? index + 1 : settled;
    const name = index >= 0 ? steps[index].name || steps[index].id : '';
    return formatLabel(L.announceRunning, { current, total, name });
  }
  if (run.state === 'paused') {
    const index = currentStepIndex(run, steps);
    const current = index >= 0 ? index + 1 : settled;
    return formatLabel(L.announcePaused, { current, total });
  }
  if (run.state === 'completed') {
    return formatLabel(L.announceCompleted, { completed: settled, total });
  }
  if (run.state === 'failed') {
    return formatLabel(L.announceFailed, { error: run.error ?? '' });
  }
  return L.announceCancelled;
}

const WorkflowRunPanel = forwardRef<WorkflowRunPanelHandle, WorkflowRunPanelProps>(
  function WorkflowRunPanel({ executor, className, showStart = true, showControls = true }, ref) {
    const controls: WorkflowRunControls = useWorkflowRun(executor);
    const steps = useAtomValue(workflowStepsAtom);
    const runs = useAtomValue(workflowRunsAtom);
    const history = useAtomValue(workflowRunHistoryAtom);
    const activeRun = useAtomValue(workflowActiveRunAtom);
    const dispatch = useSetAtom(dispatchWorkflowAtom);
    const [rejectReason, setRejectReason] = useState('');

    useImperativeHandle(
      ref,
      () => ({
        start: controls.start,
        pause: controls.pause,
        resume: controls.resume,
        cancel: controls.cancel,
        approve: controls.approve,
        reject: controls.reject,
      }),
      [
        controls.start,
        controls.pause,
        controls.resume,
        controls.cancel,
        controls.approve,
        controls.reject,
      ],
    );

    const isRunning = activeRun?.state === 'running' || activeRun?.state === 'queued';
    const isPaused = activeRun?.state === 'paused';
    const canCancel = isRunning || isPaused;
    const settled = activeRun == null ? 0 : settledCount(activeRun, steps);
    const announcement = activeRun == null ? '' : announcementFor(activeRun, steps);

    return (
      <section
        aria-label={L.runPanelHeading}
        data-testid="workflow-run-panel"
        className={cn('flex min-w-0 flex-col gap-4', className)}
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-text-primary">{L.runPanelHeading}</h2>
          {activeRun != null ? (
            <span
              data-testid="workflow-run-status"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border border-border-light bg-surface-secondary px-2.5 py-0.5 text-xs font-medium',
                RUN_STATE_CLASS[activeRun.state],
              )}
            >
              {RUN_STATE_LABELS[activeRun.state]}
            </span>
          ) : null}
        </header>

        <p role="status" aria-live="polite" className="sr-only" data-testid="workflow-announcement">
          {announcement}
        </p>

        {showControls ? (
          <div className="flex flex-wrap items-center gap-2">
            {showStart ? (
              <Button
                type="button"
                disabled={!controls.canStart || isRunning || isPaused}
                onClick={() => {
                  controls.start();
                }}
              >
                {L.runStart}
              </Button>
            ) : null}
            {isRunning ? (
              <Button type="button" variant="outline" onClick={controls.pause}>
                {L.runPause}
              </Button>
            ) : null}
            {isPaused ? (
              <Button type="button" variant="outline" onClick={controls.resume}>
                {L.runResume}
              </Button>
            ) : null}
            {canCancel ? (
              <Button type="button" variant="outline" onClick={() => controls.cancel()}>
                {L.runCancel}
              </Button>
            ) : null}
          </div>
        ) : null}

        {controls.blocker != null ? <Alert variant="warning">{L.runInvalid}</Alert> : null}

        {activeRun == null ? (
          <EmptyState
            icon={ListChecks}
            title={L.historyEmpty}
            description={L.runEmptyDescription}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span data-testid="workflow-progress" className="text-sm text-text-secondary">
                {formatLabel(L.progressSummary, { completed: settled, total: steps.length })}
              </span>
            </div>
            <Progress value={activeRun.progress * 100} aria-label={L.progressLabel} />

            {activeRun.state === 'queued' ? (
              <div
                role="status"
                data-testid="workflow-run-loading"
                className="flex items-center gap-2 text-sm text-text-secondary"
              >
                <Spinner className="size-4" aria-hidden="true" />
                {L.runQueuedHint}
              </div>
            ) : null}

            {activeRun.state === 'paused' ? (
              <p role="status" className="text-xs text-status-warning">
                {L.runPausedHint}
              </p>
            ) : null}

            {activeRun.pendingApproval != null ? (
              <section
                aria-label={L.approvalHeading}
                data-testid="workflow-approval-pending"
                className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-secondary p-3"
              >
                <h3 className="text-sm font-semibold text-text-primary">{L.approvalHeading}</h3>
                <p className="text-sm text-text-secondary">
                  {activeRun.pendingApproval.prompt || L.approvalPending}
                </p>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="workflow-approval-reject-reason">
                    {L.approvalRejectReasonLabel}
                  </Label>
                  <Input
                    id="workflow-approval-reject-reason"
                    value={rejectReason}
                    placeholder={L.approvalRejectReasonPlaceholder}
                    onChange={(event) => setRejectReason(event.target.value)}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" onClick={controls.approve}>
                    {L.approvalApprove}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const reason = rejectReason.trim();
                      controls.reject(reason || undefined);
                      setRejectReason('');
                    }}
                  >
                    {L.approvalReject}
                  </Button>
                </div>
              </section>
            ) : null}

            <ol
              aria-label={L.runStepsHeading}
              data-testid="workflow-run-timeline"
              className="flex flex-col"
            >
              {steps.map((step, index) => {
                const status = activeRun.stepStatus[step.id] ?? 'pending';
                const result = activeRun.steps[step.id];
                const isLast = index === steps.length - 1;
                return (
                  <li
                    key={index}
                    className="relative flex gap-3 pb-3 last:pb-0"
                    data-testid={`workflow-step-${index}`}
                  >
                    {!isLast ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-[9px] top-5 h-[calc(100%-1rem)] w-px bg-border-light"
                      />
                    ) : null}
                    <span className="relative z-10 mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-primary">
                      <StepStatusIcon status={status} />
                    </span>
                    <div className="min-w-0 flex-1 rounded-lg border border-border-light bg-surface-primary p-2.5 sm:p-3">
                      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-medium text-text-primary">
                            {step.name || step.id}
                          </span>
                          <span className="block truncate font-mono text-xs text-text-secondary">
                            {step.id}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-xs">
                          {result != null ? (
                            <span
                              data-testid={`step-duration-${step.id}`}
                              className="text-text-secondary"
                            >
                              {formatDuration(result.durationMs)}
                            </span>
                          ) : null}
                          <span
                            data-testid={`step-status-${step.id}`}
                            className={cn('font-medium', statusClass(status))}
                          >
                            {STEP_STATUS_LABELS[status]}
                          </span>
                        </div>
                      </div>

                      {result?.error != null ? (
                        <p className="mt-1.5 break-words text-xs text-status-error">
                          {formatLabel(L.stepErrorLabel, { error: result.error })}
                        </p>
                      ) : null}

                      {result != null ? (
                        <details className="mt-2 text-xs">
                          <summary className="cursor-pointer rounded text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary">
                            {L.stepOutputLabel}
                          </summary>
                          <div className="mt-2 flex flex-col gap-1 rounded-md bg-surface-code p-2 font-mono text-text-primary">
                            {result.attempts > 1 ? (
                              <span className="text-text-secondary">
                                {formatLabel(L.stepAttemptsLabel, { attempts: result.attempts })}
                              </span>
                            ) : null}
                            {result.branch != null ? (
                              <span className="text-text-secondary">
                                {formatLabel(L.stepBranchLabel, { branch: result.branch })}
                              </span>
                            ) : null}
                            {result.output !== undefined ? (
                              <pre
                                data-testid={`step-output-${step.id}`}
                                className="max-h-40 overflow-auto whitespace-pre-wrap break-words"
                              >
                                {formatOutput(result.output)}
                              </pre>
                            ) : (
                              <span className="text-text-secondary">{L.stepNoOutput}</span>
                            )}
                          </div>
                        </details>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>

            {activeRun.error != null ? <Alert variant="error">{activeRun.error}</Alert> : null}
          </div>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-text-primary">{L.runHistoryHeading}</h3>
          {history.length === 0 ? (
            <p className="text-sm text-text-secondary">{L.historyEmpty}</p>
          ) : (
            <ul data-testid="workflow-run-history" className="flex flex-col gap-1">
              {history
                .slice()
                .reverse()
                .map((runId) => {
                  const run = runs[runId];
                  return (
                    <li key={runId}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="w-full justify-between"
                        aria-label={formatLabel(L.selectRun, { run: runId })}
                        aria-current={activeRun?.runId === runId ? 'true' : undefined}
                        onClick={() => dispatch({ type: 'select_run', runId })}
                      >
                        <span className="truncate font-mono text-text-primary">{runId}</span>
                        {run != null ? (
                          <span className={cn('text-xs', RUN_STATE_CLASS[run.state])}>
                            {RUN_STATE_LABELS[run.state]}
                          </span>
                        ) : null}
                      </Button>
                    </li>
                  );
                })}
            </ul>
          )}
        </section>
      </section>
    );
  },
);

export default WorkflowRunPanel;
