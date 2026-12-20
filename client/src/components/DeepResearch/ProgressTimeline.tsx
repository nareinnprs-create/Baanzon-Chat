import { Button, Chip, Progress } from '@librechat/client';
import {
  AlertTriangle,
  Check,
  Circle,
  FileText,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { ResearchPlan, ResearchStatus, StepStatus } from './types';
import type { DeepResearchLabelKey } from './labels';
import { localizeDeepResearch } from './labels';
import useLocalize from '~/hooks/useLocalize';

type Localize = ReturnType<typeof useLocalize>;

export type ProgressTimelineProps = {
  plan: ResearchPlan;
  status: ResearchStatus;
  activeStepId?: string | null;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  /** Re-run a single failed step without restarting the whole plan. */
  onRetryStep?: (stepId: string) => void;
};

type ChipTone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

const STEP_TONE: Record<StepStatus, ChipTone> = {
  pending: 'neutral',
  running: 'info',
  paused: 'warning',
  completed: 'success',
  failed: 'error',
  skipped: 'neutral',
};

const STEP_LABEL: Record<StepStatus, DeepResearchLabelKey> = {
  pending: 'stepStatusPending',
  running: 'stepStatusRunning',
  paused: 'stepStatusPaused',
  completed: 'stepStatusCompleted',
  failed: 'stepStatusFailed',
  skipped: 'stepStatusSkipped',
};

type SearchPhaseState = 'complete' | 'failed' | 'active';
type SynthesisPhaseState = 'active' | 'failed' | 'pending';

const SEARCH_PHASE_CHIP: Record<SearchPhaseState, { tone: ChipTone; label: DeepResearchLabelKey }> =
  {
    complete: { tone: 'success', label: 'stepStatusCompleted' },
    failed: { tone: 'error', label: 'stepStatusFailed' },
    active: { tone: 'info', label: 'stepStatusRunning' },
  };

const SYNTHESIS_PHASE_CHIP: Record<
  SynthesisPhaseState,
  { tone: ChipTone; label: DeepResearchLabelKey }
> = {
  active: { tone: 'info', label: 'stepStatusRunning' },
  failed: { tone: 'error', label: 'stepStatusFailed' },
  pending: { tone: 'neutral', label: 'stepStatusPending' },
};

const SYNTHESIS_PHASE_DESCRIPTION: Record<SynthesisPhaseState, DeepResearchLabelKey> = {
  active: 'synthesisAnnouncement',
  failed: 'stepStatusFailed',
  pending: 'stepStatusPending',
};

function StepIcon({ status }: { status: StepStatus }) {
  if (status === 'completed') {
    return <Check className="size-4 text-status-success" aria-hidden="true" />;
  }
  if (status === 'failed') {
    return <AlertTriangle className="size-4 text-status-error" aria-hidden="true" />;
  }
  if (status === 'paused') {
    return <Pause className="size-4 text-status-warning" aria-hidden="true" />;
  }
  if (status === 'running') {
    return <Loader2 className="size-4 animate-spin text-status-info" aria-hidden="true" />;
  }
  return <Circle className="size-4 text-text-tertiary" aria-hidden="true" />;
}

/**
 * Builds the sentence the polite live region announces. It is derived from the
 * same state the timeline renders, so a screen reader hears the step and its
 * progress at the moment sighted users see them change.
 */
function buildAnnouncement(
  plan: ResearchPlan,
  status: ResearchStatus,
  activeStepId: string | null,
  isSynthesizing: boolean,
  localize: Localize,
): string {
  const total = plan.steps.length;
  const completed = plan.steps.filter((step) => step.status === 'completed').length;
  if (status === 'completed') {
    return localizeDeepResearch(localize, 'completedAnnouncement', { completed, total });
  }
  if (status === 'cancelled') {
    return localizeDeepResearch(localize, 'cancelledAnnouncement');
  }
  if (status === 'failed') {
    const failedStep = plan.steps.find((step) => step.status === 'failed');
    return localizeDeepResearch(localize, 'failedAnnouncement', {
      reason: failedStep?.error ?? '',
    });
  }
  if (isSynthesizing) {
    return localizeDeepResearch(localize, 'synthesisAnnouncement');
  }
  const index = plan.steps.findIndex((step) => step.id === activeStepId);
  const step = index >= 0 ? plan.steps[index] : undefined;
  if (status === 'paused' && step) {
    return localizeDeepResearch(localize, 'pausedAnnouncement', {
      current: index + 1,
      total,
      title: step.title,
    });
  }
  if (status === 'running' && step) {
    return localizeDeepResearch(localize, 'runningAnnouncement', {
      current: index + 1,
      total,
      title: step.title,
      progress: Math.round(step.progress * 100),
    });
  }
  return localizeDeepResearch(localize, 'progressSummary', { completed, total });
}

/**
 * Two-phase research timeline: Search runs the plan steps, Synthesis compiles
 * the report once every step has landed. Each step shows its status, progress,
 * detail and failure retry; the only `aria-live` region is the status sentence,
 * while progress bars carry their own value text so a screen reader can read
 * one step on demand without being interrupted on every tick.
 */
export default function ProgressTimeline({
  plan,
  status,
  activeStepId = null,
  onPause,
  onResume,
  onCancel,
  onRetryStep,
}: ProgressTimelineProps) {
  const localize = useLocalize();
  const completed = plan.steps.filter((step) => step.status === 'completed').length;
  const total = plan.steps.length;
  const isSynthesizing =
    status === 'running' &&
    activeStepId == null &&
    total > 0 &&
    plan.steps.every((step) => step.status === 'completed' || step.status === 'skipped');
  const announcement = buildAnnouncement(plan, status, activeStepId, isSynthesizing, localize);
  const activeStep = plan.steps.find((step) => step.id === activeStepId);

  const hasFailedStep = plan.steps.some((step) => step.status === 'failed');
  const synthesisFailed = status === 'failed' && !hasFailedStep;
  let phaseSearchState: SearchPhaseState = 'active';
  if (isSynthesizing || synthesisFailed) {
    phaseSearchState = 'complete';
  } else if (hasFailedStep) {
    phaseSearchState = 'failed';
  }
  let phaseSynthesisState: SynthesisPhaseState = 'pending';
  if (isSynthesizing) {
    phaseSynthesisState = 'active';
  } else if (synthesisFailed) {
    phaseSynthesisState = 'failed';
  }
  const searchChip = SEARCH_PHASE_CHIP[phaseSearchState];
  const synthesisChip = SYNTHESIS_PHASE_CHIP[phaseSynthesisState];
  const statusDetail = isSynthesizing
    ? localizeDeepResearch(localize, 'phaseSynthesis')
    : (activeStep?.title ?? null);

  return (
    <div className="flex flex-col gap-4" data-testid="deep-research-progress">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-semibold text-text-primary">
            {localizeDeepResearch(localize, 'progressHeading')}
          </h3>
          {statusDetail ? <p className="text-xs text-text-secondary">{statusDetail}</p> : null}
        </div>
        <p className="text-xs tabular-nums text-text-secondary">
          {localizeDeepResearch(localize, 'progressSummary', { completed, total })}
        </p>
      </div>

      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      <div
        role="group"
        aria-label={localizeDeepResearch(localize, 'progressHeading')}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
      >
        <div
          data-testid="deep-research-phase-search"
          aria-current={phaseSearchState === 'active' ? 'step' : undefined}
          className="flex items-center gap-3 rounded-xl border border-border-light bg-surface-primary p-3"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border-light bg-surface-secondary">
            <Search className="size-4 text-text-secondary" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-medium text-text-primary">
              {localizeDeepResearch(localize, 'phaseSearch')}
            </span>
            <span className="truncate text-xs text-text-secondary">
              {activeStep && phaseSearchState === 'active'
                ? activeStep.title
                : localizeDeepResearch(localize, 'progressSummary', { completed, total })}
            </span>
          </div>
          <Chip tone={searchChip.tone} size="sm">
            {localizeDeepResearch(localize, searchChip.label)}
          </Chip>
        </div>
        <div
          data-testid="deep-research-phase-synthesis"
          aria-current={phaseSynthesisState === 'active' ? 'step' : undefined}
          className="flex items-center gap-3 rounded-xl border border-border-light bg-surface-primary p-3"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border-light bg-surface-secondary">
            <FileText className="size-4 text-text-secondary" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-medium text-text-primary">
              {localizeDeepResearch(localize, 'phaseSynthesis')}
            </span>
            <span className="truncate text-xs text-text-secondary">
              {localizeDeepResearch(localize, SYNTHESIS_PHASE_DESCRIPTION[phaseSynthesisState])}
            </span>
          </div>
          <Chip tone={synthesisChip.tone} size="sm">
            {localizeDeepResearch(localize, synthesisChip.label)}
          </Chip>
        </div>
      </div>

      <ol
        aria-label={localizeDeepResearch(localize, 'progressHeading')}
        className="flex list-none flex-col gap-2 p-0"
      >
        {plan.steps.map((step, index) => {
          const isActive = step.id === activeStepId;
          const showProgress = isActive || step.status === 'running' || step.status === 'paused';
          return (
            <li
              key={step.id}
              data-testid={`deep-research-step-${step.id}`}
              aria-current={isActive ? 'step' : undefined}
              className="flex gap-3"
            >
              <div className="flex flex-col items-center">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border-light bg-surface-secondary">
                  <StepIcon status={step.status} />
                </span>
                {index < plan.steps.length - 1 ? (
                  <span className="mt-1 w-px flex-1 bg-border-light" aria-hidden="true" />
                ) : null}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">
                    {step.title}
                  </span>
                  <Chip tone={STEP_TONE[step.status]} size="sm">
                    {localizeDeepResearch(localize, STEP_LABEL[step.status])}
                  </Chip>
                </div>
                {step.query && step.query !== step.title ? (
                  <p className="text-xs text-text-secondary">{step.query}</p>
                ) : null}
                {showProgress ? (
                  <Progress
                    value={Math.round(step.progress * 100)}
                    aria-label={`${localizeDeepResearch(localize, 'stepTitleLabel')} ${index + 1}`}
                  />
                ) : null}
                {step.detail ? <p className="text-xs text-text-secondary">{step.detail}</p> : null}
                {step.status === 'failed' && step.error ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-status-error">{step.error}</p>
                    {onRetryStep ? (
                      <div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onRetryStep(step.id)}
                          data-testid={`deep-research-retry-step-${step.id}`}
                        >
                          <RotateCcw className="size-4" aria-hidden="true" />
                          {localizeDeepResearch(localize, 'retryStep')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        {status === 'running' ? (
          <Button type="button" variant="outline" size="sm" onClick={onPause}>
            <Pause className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'pause')}
          </Button>
        ) : null}
        {status === 'paused' ? (
          <Button type="button" variant="default" size="sm" onClick={onResume}>
            <Play className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'resume')}
          </Button>
        ) : null}
        {status === 'running' || status === 'paused' ? (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            <X className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'cancel')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
