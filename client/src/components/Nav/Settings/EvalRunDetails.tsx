import { CheckCircle2, XCircle } from 'lucide-react';
import type { EvalScoreWithTrace } from './evalCompare';

/** Per-case score detail with persisted execution trace (tool/model/HITL steps). */
export default function EvalRunDetails({ scores }: { scores: EvalScoreWithTrace[] }) {
  if (scores.length === 0) {
    return null;
  }
  return (
    <ul
      className="mt-2 space-y-2 rounded-lg border border-border-light bg-surface-secondary/40 p-2 text-xs text-text-secondary"
      data-testid="eval-run-details"
    >
      {scores.map((score, index) => {
        const steps = score.steps ?? [];
        return (
          <li key={`${score.name}-${index}`} className="flex flex-col gap-1">
            <div className="flex items-start gap-1.5">
              {score.passed ? (
                <CheckCircle2
                  className="mt-0.5 size-3 shrink-0 text-status-success"
                  aria-hidden="true"
                />
              ) : (
                <XCircle
                  className="mt-0.5 size-3 shrink-0 text-text-destructive"
                  aria-hidden="true"
                />
              )}
              <span>
                <span className="font-medium text-text-primary">{score.name}</span>
                {!score.passed && score.failures.length > 0 && (
                  <>: {score.failures.join('; ')}</>
                )}
                {score.durationMs != null && (
                  <span className="ml-1 text-text-tertiary">· {score.durationMs}ms</span>
                )}
              </span>
            </div>
            {steps.length > 0 && (
              <details className="ml-4 rounded-md border border-border-light bg-surface-primary/70 px-2 py-1">
                <summary className="cursor-pointer select-none text-[11px] font-medium text-text-secondary">
                  {steps.length} step{steps.length === 1 ? '' : 's'}
                </summary>
                <ol className="mt-1 space-y-1">
                  {steps.map((step, stepIndex) => (
                    <li
                      key={`${score.name}-step-${stepIndex}`}
                      className="rounded border border-border-light/70 px-1.5 py-1 font-mono text-[11px]"
                      data-testid="eval-trace-step"
                    >
                      <span className="font-semibold text-text-primary">{step.type}</span>
                      {step.name ? ` ${step.name}` : ''}
                      {step.durationMs != null ? ` (${step.durationMs}ms)` : ''}
                      {step.result ? (
                        <span className="mt-0.5 block whitespace-pre-wrap break-words text-text-secondary">
                          {step.result}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
