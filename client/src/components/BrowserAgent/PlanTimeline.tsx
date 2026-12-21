import { Alert, Button } from '@librechat/client';
import {
  Check,
  CheckCircle2,
  Circle,
  Image as ImageIcon,
  Loader2,
  MinusCircle,
  Play,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import type { BrowserAction, BrowserRunRecord, BrowserRunStep } from './types';
import type { BrowserAgentBusy } from './atoms';
import {
  ACTION_TYPE_LABEL_KEYS,
  ANNOUNCEMENT_LABEL_KEYS,
  RUN_STATUS_LABEL_KEYS,
  STEP_STATUS_LABEL_KEYS,
  localizeBrowserAgent,
  localizeBrowserAgentKey,
} from './labels';
import useLocalize from '~/hooks/useLocalize';
import { cn } from '~/utils';

export interface PlanTimelineProps {
  run: BrowserRunRecord;
  busy: BrowserAgentBusy;
  onApprove: () => void;
  onReject: () => void;
  onRunAll: () => void;
  onRunStep: (stepId: string) => void;
  onCancel: () => void;
  onOpenScreenshot: (url: string) => void;
}

const RUN_STATUS_CLASSES: Record<string, string> = {
  pending_approval: 'border-status-warning-border bg-status-warning-subtle text-status-warning',
  approved: 'border-status-info-border bg-status-info-subtle text-status-info',
  running: 'border-status-info-border bg-status-info-subtle text-status-info',
  completed: 'border-status-success-border bg-status-success-subtle text-status-success',
  failed: 'border-status-error-border bg-status-error-subtle text-status-error',
  cancelled: 'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
  rejected: 'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
};

const STEP_STATUS_CLASSES: Record<string, string> = {
  pending: 'text-text-secondary',
  running: 'text-status-info',
  completed: 'text-status-success',
  failed: 'text-status-error',
  cancelled: 'text-text-secondary',
};

function actionSummary(action: BrowserAction): string {
  switch (action.type) {
    case 'navigate':
    case 'openTab':
      return action.url ?? '';
    case 'click':
    case 'extractText':
    case 'extractLinks':
    case 'extractTables':
      return action.selector ?? '';
    case 'type':
      return `${action.selector ?? ''} ${action.text ?? action.value ?? ''}`.trim();
    case 'select':
      return `${action.selector ?? ''} ${action.option ?? action.value ?? ''}`.trim();
    case 'scroll':
      return `${action.direction ?? 'down'} ${action.amount ?? 500}`;
    case 'wait':
      return action.selector ?? `${action.ms ?? 1000}ms`;
    case 'switchTab':
    case 'closeTab':
      return action.tabId ?? '';
    case 'screenshot':
      return action.fullPage ? 'full page' : '';
    case 'fillForm':
      return `${action.fields?.length ?? 0} field(s)`;
    default:
      return '';
  }
}

function logLevelClass(level: 'info' | 'warn' | 'error'): string {
  if (level === 'error') {
    return 'text-status-error';
  }
  if (level === 'warn') {
    return 'text-status-warning';
  }
  return 'text-text-secondary';
}

function StepStatusIcon({ status }: { status: BrowserRunStep['status'] }) {
  const className = cn('size-4', STEP_STATUS_CLASSES[status]);
  if (status === 'running') {
    return <Loader2 className={cn(className, 'animate-spin')} aria-hidden="true" />;
  }
  if (status === 'completed') {
    return <CheckCircle2 className={className} aria-hidden="true" />;
  }
  if (status === 'failed') {
    return <XCircle className={className} aria-hidden="true" />;
  }
  if (status === 'cancelled') {
    return <MinusCircle className={className} aria-hidden="true" />;
  }
  return <Circle className={className} aria-hidden="true" />;
}

export default function PlanTimeline({
  run,
  busy,
  onApprove,
  onReject,
  onRunAll,
  onRunStep,
  onCancel,
  onOpenScreenshot,
}: PlanTimelineProps) {
  const localize = useLocalize();
  const pendingSteps = run.steps.filter((step) => step.status === 'pending');
  const canExecute = run.status === 'approved' || run.status === 'running';
  const canCancel = ['pending_approval', 'approved', 'running'].includes(run.status);
  const announcementKey = ANNOUNCEMENT_LABEL_KEYS[run.status];
  const announcement = announcementKey ? localizeBrowserAgentKey(localize, announcementKey) : '';

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4"
      data-testid="browser-agent-timeline"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-text-primary">
            {localizeBrowserAgent(localize, 'timelineHeading')}
          </h2>
          <span
            data-testid="browser-agent-run-status"
            className={cn(
              'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
              RUN_STATUS_CLASSES[run.status] ??
                'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
            )}
          >
            {localizeBrowserAgentKey(localize, RUN_STATUS_LABEL_KEYS[run.status])}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {run.status === 'pending_approval' ? (
            <>
              <Button type="button" size="sm" disabled={busy !== 'idle'} onClick={onApprove}>
                <Check className="size-4" aria-hidden="true" />
                {localizeBrowserAgent(localize, 'approve')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== 'idle'}
                onClick={onReject}
              >
                <X className="size-4" aria-hidden="true" />
                {localizeBrowserAgent(localize, 'reject')}
              </Button>
            </>
          ) : null}
          {canExecute ? (
            <Button
              type="button"
              size="sm"
              disabled={busy !== 'idle' || pendingSteps.length === 0}
              onClick={onRunAll}
            >
              {busy === 'executing' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="size-4" aria-hidden="true" />
              )}
              {busy === 'executing'
                ? localizeBrowserAgent(localize, 'runningPlan')
                : localizeBrowserAgent(localize, 'runPlan')}
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy === 'cancelling'}
              onClick={onCancel}
            >
              {busy === 'cancelling' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Square className="size-4" aria-hidden="true" />
              )}
              {busy === 'cancelling'
                ? localizeBrowserAgent(localize, 'stopping')
                : localizeBrowserAgent(localize, 'stop')}
            </Button>
          ) : null}
        </div>
      </div>

      {run.status === 'pending_approval' ? (
        <Alert variant="warning" data-testid="browser-agent-approval-notice">
          {localizeBrowserAgent(localize, 'planRequiresApproval')}
        </Alert>
      ) : null}

      {run.error ? (
        <Alert variant="error" data-testid="browser-agent-run-error">
          {run.error}
        </Alert>
      ) : null}

      <p
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="browser-agent-announcement"
      >
        {announcement}
      </p>

      <ol className="flex flex-col gap-2" data-testid="browser-agent-steps">
        {run.steps.map((step, index) => {
          const logs = step.logs ?? [];
          const summary = actionSummary(step.action);
          const canRunStep = step.status === 'pending' && canExecute && busy === 'idle';
          return (
            <li
              key={step.id}
              data-testid={`browser-agent-step-${step.id}`}
              className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-primary p-2.5 sm:p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center">
                    <StepStatusIcon status={step.status} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-text-primary">
                        {`${index + 1}. ${step.title}`}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 text-[11px] text-text-secondary">
                        {localizeBrowserAgentKey(
                          localize,
                          ACTION_TYPE_LABEL_KEYS[step.action.type],
                        )}
                      </span>
                      <span className="text-[11px] text-text-secondary">
                        {localizeBrowserAgentKey(localize, STEP_STATUS_LABEL_KEYS[step.status])}
                      </span>
                    </div>
                    {summary ? (
                      <p className="mt-1 break-all font-mono text-xs text-text-secondary">
                        {summary}
                      </p>
                    ) : null}
                  </div>
                </div>
                {canRunStep ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onRunStep(step.id)}
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                    {localizeBrowserAgent(localize, 'runStep')}
                  </Button>
                ) : null}
              </div>

              {step.error ? (
                <p
                  className="text-xs text-status-error"
                  data-testid={`browser-agent-step-error-${step.id}`}
                >
                  {step.error}
                </p>
              ) : null}

              {step.result ? (
                <div className="flex flex-col gap-2 text-xs text-text-secondary">
                  {step.result.url || step.result.title ? (
                    <p className="break-all">
                      {step.result.title ? (
                        <span className="font-medium">{step.result.title}</span>
                      ) : null}
                      {step.result.title && step.result.url ? ' — ' : null}
                      {step.result.url ?? ''}
                    </p>
                  ) : null}

                  {step.result.text ? (
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-secondary p-2 font-sans text-xs text-text-secondary">
                      {step.result.text.slice(0, 800)}
                    </pre>
                  ) : null}
                  {step.result.links && step.result.links.length > 0 ? (
                    <p>
                      {`${localizeBrowserAgent(localize, 'extractedLinks')}: ${step.result.links.length}`}
                    </p>
                  ) : null}
                  {step.result.tables && step.result.tables.length > 0 ? (
                    <p>
                      {`${localizeBrowserAgent(localize, 'extractedTables')}: ${step.result.tables.length}`}
                    </p>
                  ) : null}
                  {step.result.screenshotUrl ? (
                    <div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenScreenshot(step.result!.screenshotUrl!)}
                      >
                        <ImageIcon className="size-3.5" aria-hidden="true" />
                        {localizeBrowserAgent(localize, 'openScreenshot')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {logs.length > 0 ? (
                <details className="text-xs text-text-secondary">
                  <summary className="cursor-pointer select-none font-medium">
                    {`${localizeBrowserAgent(localize, 'logsHeading')} (${logs.length})`}
                  </summary>
                  <ul className="mt-2 flex flex-col gap-1">
                    {logs.map((entry, logIndex) => (
                      <li
                        key={`${entry.at}-${logIndex}`}
                        className={cn(
                          'break-words font-mono text-[11px]',
                          logLevelClass(entry.level),
                        )}
                      >
                        {`${entry.at} [${entry.level}] ${entry.message}`}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
