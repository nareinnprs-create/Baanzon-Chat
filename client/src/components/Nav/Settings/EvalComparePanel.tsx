import { useMemo, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import type { EvalRunWithTrace } from './evalCompare';
import { compareEvalRunScores } from './evalCompare';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Multi-run compare + regression status for the evals settings panel. */
export default function EvalComparePanel({ runs }: { runs: EvalRunWithTrace[] }) {
  const localize = useLocalize();
  const [baselineId, setBaselineId] = useState('');
  const [candidateId, setCandidateId] = useState('');

  const baseline = useMemo(
    () => runs.find((run) => run.id === baselineId) ?? runs[1] ?? null,
    [runs, baselineId],
  );
  const candidate = useMemo(
    () => runs.find((run) => run.id === candidateId) ?? runs[0] ?? null,
    [runs, candidateId],
  );
  const comparison = useMemo(
    () => compareEvalRunScores(baseline, candidate),
    [baseline, candidate],
  );

  if (runs.length === 0) {
    return null;
  }

  const passed = comparison.status === 'passed';
  return (
    <section
      className="flex flex-col gap-2 rounded-2xl border border-border-light bg-surface-primary p-4"
      data-testid="eval-compare"
    >
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
        {localize('com_ui_eval_compare' as TranslationKeys)}
      </h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-medium text-text-secondary">
            {localize('com_ui_eval_baseline' as TranslationKeys)}
          </span>
          <select
            value={baseline?.id ?? ''}
            onChange={(event) => setBaselineId(event.target.value)}
            data-testid="eval-baseline-select"
            className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.datasetName} · {run.id.slice(-6)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-medium text-text-secondary">
            {localize('com_ui_eval_candidate' as TranslationKeys)}
          </span>
          <select
            value={candidate?.id ?? ''}
            onChange={(event) => setCandidateId(event.target.value)}
            data-testid="eval-candidate-select"
            className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.datasetName} · {run.id.slice(-6)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium',
            passed
              ? 'border-status-success-border bg-status-success-subtle text-status-success'
              : 'border-status-error-border bg-status-error-subtle text-text-destructive',
          )}
          data-testid="eval-regression-status"
        >
          {passed ? (
            <CheckCircle2 className="size-3" aria-hidden="true" />
          ) : (
            <XCircle className="size-3" aria-hidden="true" />
          )}
          {passed
            ? localize('com_ui_eval_no_regressions' as TranslationKeys)
            : localize('com_ui_eval_regressions' as TranslationKeys, {
                0: String(comparison.regressions.length),
              })}
        </span>
        <span className="text-text-secondary">
          {localize('com_ui_eval_pass_rate' as TranslationKeys, {
            0: `${Math.round(comparison.baselinePassRate * 100)}%`,
            1: `${Math.round(comparison.candidatePassRate * 100)}%`,
          })}
        </span>
      </div>
      {comparison.cases.length > 0 && (
        <ul className="space-y-1 text-xs text-text-secondary">
          {comparison.cases.map((item) => (
            <li key={item.name} className="flex items-center justify-between gap-2">
              <span className="truncate text-text-primary">{item.name}</span>
              <span className="shrink-0 font-mono text-[11px]">
                {item.baseline} → {item.candidate}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
