import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Button, Spinner, useToastContext } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EVAL_ASSERTION_TYPES, PermissionBits, dataService } from 'librechat-data-provider';
import { AlertTriangle, CheckCircle2, FlaskConical, RotateCcw, XCircle } from 'lucide-react';
import type { TEvalAssertion, TEvalCase, TEvalRun } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { TranslationKeys } from '~/hooks';
import type { EvalRunWithTrace, EvalScoreWithTrace } from './evalCompare';
import { useEvalRuns } from '~/data-provider';
import EvalComparePanel from './EvalComparePanel';
import EvalRunDetails from './EvalRunDetails';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const ASSERTION_PREFIX = /^([a-z_]+)\s*:\s*([\s\S]*)$/;
const DATASET_STORAGE_KEY = 'baanzon.evalDatasets';

type SavedEvalDataset = { name: string; casesText: string };

function loadSavedDatasets(): SavedEvalDataset[] {
  try {
    const raw = window.localStorage.getItem(DATASET_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is SavedEvalDataset =>
        item != null &&
        typeof item.name === 'string' &&
        typeof item.casesText === 'string',
    );
  } catch {
    return [];
  }
}

function persistSavedDatasets(datasets: SavedEvalDataset[]): void {
  try {
    window.localStorage.setItem(DATASET_STORAGE_KEY, JSON.stringify(datasets));
  } catch {
    // Storage is best effort; the in-memory list still works for this session.
  }
}

function parseAssertions(rawExpected: string): TEvalAssertion[] | null {
  const match = rawExpected.match(ASSERTION_PREFIX);
  if (match && (EVAL_ASSERTION_TYPES as readonly string[]).includes(match[1])) {
    const type = match[1] as TEvalAssertion['type'];
    const value = match[2].trim();
    const valueOptional = type === 'json' || type === 'numeric';
    if (!valueOptional && value === '') {
      return null;
    }
    return [{ type, value }];
  }
  if (rawExpected === '') {
    return null;
  }
  return [{ type: 'contains', value: rawExpected, caseSensitive: false }];
}

/**
 * Agent evals: pick an agent, describe cases as `input => expected` lines, and
 * run them against the agent's configured model. Each line becomes one case:
 * plain expected text uses a case-insensitive `contains` assertion, while
 * `input => type: value` (type = exact, contains, not_contains, starts_with,
 * ends_with, regex, json, numeric) uses the named assertion.
 */
export function parseCases(text: string): TEvalCase[] | null {
  const cases: TEvalCase[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') {
      continue;
    }
    const parts = line.split('=>');
    if (parts.length < 2) {
      return null;
    }
    const input = parts[0].trim();
    const expected = parts.slice(1).join('=>').trim();
    if (input === '' || expected === '') {
      return null;
    }
    const assertions = parseAssertions(expected);
    if (assertions == null) {
      return null;
    }
    cases.push({ name: `case ${cases.length + 1}`, input, expected, assertions });
  }
  return cases.length > 0 ? cases : null;
}

const STATUS_CLASS: Record<string, string> = {
  passed: 'bg-status-success-subtle text-status-success border-status-success-border',
  failed: 'bg-status-error-subtle text-text-destructive border-status-error-border',
  running: 'bg-status-info-subtle text-status-info border-status-info-border',
  queued: 'bg-status-neutral-subtle text-status-neutral border-status-neutral-border',
};

export default function AgentEvals() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const queryClient = useQueryClient();
  const [agentId, setAgentId] = useState('');
  const [target, setTarget] = useState<'agent' | 'workflow'>('agent');
  const [workflowId, setWorkflowId] = useState('');
  const [datasetName, setDatasetName] = useState('Default');
  const [casesText, setCasesText] = useState('');
  const [lastRun, setLastRun] = useState<TEvalRun | null>(null);
  const [savedDatasets, setSavedDatasets] = useState<SavedEvalDataset[]>(() =>
    loadSavedDatasets(),
  );
  const [selectedDataset, setSelectedDataset] = useState('');

  const agents = useQuery({
    queryKey: ['evals-agents'],
    queryFn: () => dataService.listAgents({ requiredPermission: PermissionBits.EDIT }),
  });
  const workflows = useQuery({
    queryKey: ['eval-workflows'],
    queryFn: () => dataService.listWorkflows(),
  });
  const historyParams = (() => {
    if (target === 'agent') {
      return agentId ? { agentId } : undefined;
    }
    return workflowId ? { workflowId } : undefined;
  })();
  const runs = useEvalRuns(historyParams);

  const createRun = useMutation({
    mutationFn: () =>
      dataService.createEvalRun({
        ...(target === 'agent' ? { agentId } : { workflowId }),
        datasetName: datasetName.trim() || 'Default',
        dataset: { name: datasetName.trim() || 'Default', cases: parseCases(casesText) ?? [] },
      }),
    onSuccess: (run) => {
      setLastRun(run);
      void queryClient.invalidateQueries(['evalRuns']);
      showToast({ message: localize('com_ui_eval_run_done'), status: 'success' });
    },
    onError: () => showToast({ message: localize('com_ui_eval_run_error'), status: 'error' }),
  });

  const agentOptions = useMemo(() => agents.data?.data ?? [], [agents.data]);
  const workflowOptions = useMemo(() => workflows.data?.workflows ?? [], [workflows.data]);

  const parsedCases = useMemo(() => parseCases(casesText), [casesText]);
  const casesTouched = casesText.trim() !== '';
  const targetChosen = target === 'agent' ? agentId !== '' : workflowId !== '';

  let casesStatus: ReactNode = null;
  if (casesTouched && parsedCases == null) {
    casesStatus = (
      <p className="flex items-center gap-1.5 text-xs text-text-destructive" role="alert">
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        {localize('com_ui_eval_cases_invalid' as TranslationKeys)}
      </p>
    );
  } else if (parsedCases != null) {
    casesStatus = (
      <p className="text-xs text-text-secondary">
        {localize('com_ui_eval_cases_count' as TranslationKeys, {
          0: String(parsedCases.length),
        })}
      </p>
    );
  }

  const renderHistory = () => {
    if (runs.isLoading) {
      return (
        <div
          className="flex items-center gap-2 rounded-xl border border-border-light bg-surface-secondary/40 px-3 py-4 text-xs text-text-secondary"
          role="status"
          aria-live="polite"
        >
          <Spinner className="size-4" aria-hidden="true" />
          {localize('com_ui_loading')}
        </div>
      );
    }
    if (runs.isError) {
      return (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-light bg-surface-secondary/40 px-3 py-3 text-xs text-text-secondary"
        >
          <span className="flex items-center gap-2 text-text-destructive">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_error')}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 px-2.5 text-xs"
            onClick={() => void runs.refetch?.()}
            disabled={runs.isFetching}
          >
            <RotateCcw
              className={cn('size-3.5', runs.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            {localize('com_ui_retry')}
          </Button>
        </div>
      );
    }
    const history = runs.data?.runs ?? [];
    if (history.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-border-medium bg-surface-primary/60 px-3 py-6 text-center text-xs text-text-secondary">
          {localize('com_ui_eval_no_runs')}
        </div>
      );
    }
    return <ul className="flex flex-col gap-2">{history.slice(0, 10).map(renderRun)}</ul>;
  };

  const submit = () => {
    if (!targetChosen || parsedCases == null) {
      showToast({ message: localize('com_ui_eval_invalid_input'), status: 'warning' });
      return;
    }
    createRun.mutate();
  };

  const selectSavedDataset = (name: string) => {
    setSelectedDataset(name);
    const saved = savedDatasets.find((item) => item.name === name);
    if (!saved) {
      return;
    }
    setDatasetName(saved.name);
    setCasesText(saved.casesText);
  };

  const saveDataset = () => {
    const name = datasetName.trim();
    if (!name || parsedCases == null) {
      showToast({ message: localize('com_ui_eval_invalid_input'), status: 'warning' });
      return;
    }
    const next = [
      ...savedDatasets.filter((item) => item.name !== name),
      { name, casesText },
    ];
    setSavedDatasets(next);
    persistSavedDatasets(next);
    setSelectedDataset(name);
  };

  const renderRun = (run: TEvalRun) => {
    const scores = run.scores ?? [];
    const passed = scores.filter((score) => score.passed).length;
    const allPassed = run.status === 'passed';
    const failed = run.status === 'failed';
    const createdLabel = run.createdAt ? format(new Date(run.createdAt), 'MMM d, HH:mm') : null;
    return (
      <li
        key={run.id}
        className="rounded-xl border border-border-light bg-surface-primary p-3 text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block truncate font-medium text-text-primary">{run.datasetName}</span>
            {createdLabel && (
              <span className="text-[11px] text-text-secondary">{createdLabel}</span>
            )}
          </div>
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
              STATUS_CLASS[run.status] ?? STATUS_CLASS.queued,
            )}
          >
            {allPassed && <CheckCircle2 className="size-3" aria-hidden="true" />}
            {failed && <XCircle className="size-3" aria-hidden="true" />}
            {run.status}
            {scores.length > 0 ? ` · ${passed}/${scores.length}` : ''}
          </span>
        </div>
        {run.error != null && (
          <p className="mt-2 rounded-lg border border-status-error-border bg-status-error-subtle px-2.5 py-1.5 text-xs text-text-destructive">
            {run.error}
          </p>
        )}
        <EvalRunDetails scores={scores as EvalScoreWithTrace[]} />
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4 text-sm">
      {/* Run form */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border-light bg-surface-primary p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex rounded-lg border border-border-light bg-surface-secondary p-0.5"
            role="group"
            aria-label={localize('com_ui_eval_target')}
          >
            {(['agent', 'workflow'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={target === value}
                onClick={() => setTarget(value)}
                className={cn(
                  'rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                  target === value
                    ? 'bg-surface-primary text-text-primary shadow-sm'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {localize(value === 'agent' ? 'com_ui_eval_agent' : 'com_ui_eval_workflow')}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {target === 'agent' ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-xs font-medium text-text-secondary">
                {localize('com_ui_eval_agent')}
              </span>
              <select
                value={agentId}
                onChange={(event) => setAgentId(event.target.value)}
                data-testid="eval-agent-select"
                className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <option value="">{localize('com_ui_eval_agent_placeholder')}</option>
                {agentOptions.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-xs font-medium text-text-secondary">
                {localize('com_ui_eval_workflow')}
              </span>
              <select
                value={workflowId}
                onChange={(event) => setWorkflowId(event.target.value)}
                data-testid="eval-workflow-select"
                className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <option value="">{localize('com_ui_eval_workflow_placeholder')}</option>
                {workflowOptions.map((workflow) => (
                  <option key={workflow._id} value={workflow._id}>
                    {workflow.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-medium text-text-secondary">
              {localize('com_ui_eval_dataset_name')}
            </span>
            <input
              type="text"
              value={datasetName}
              onChange={(event) => setDatasetName(event.target.value)}
              className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs font-medium text-text-secondary">
              {localize('com_ui_eval_saved_datasets' as TranslationKeys)}
            </span>
            <select
              value={selectedDataset}
              onChange={(event) => selectSavedDataset(event.target.value)}
              data-testid="eval-saved-dataset-select"
              className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              <option value="">{localize('com_ui_eval_dataset_placeholder' as TranslationKeys)}</option>
              {savedDatasets.map((dataset) => (
                <option key={dataset.name} value={dataset.name}>
                  {dataset.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 px-3 text-xs"
            onClick={saveDataset}
            data-testid="eval-save-dataset-button"
          >
            {localize('com_ui_eval_save_dataset' as TranslationKeys)}
          </Button>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-text-secondary">
            {localize('com_ui_eval_cases')}
          </span>
          <span className="text-xs leading-relaxed text-text-secondary">
            {localize('com_ui_eval_cases_hint_assertions')}
          </span>
          <textarea
            value={casesText}
            onChange={(event) => setCasesText(event.target.value)}
            rows={5}
            data-testid="eval-cases-input"
            placeholder="What is 2+2? => exact: 4"
            aria-invalid={casesTouched && parsedCases == null ? 'true' : 'false'}
            aria-describedby="eval-cases-status"
            className={cn(
              'w-full resize-y rounded-lg border bg-surface-primary px-3 py-2 font-mono text-xs text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
              casesTouched && parsedCases == null
                ? 'border-border-destructive'
                : 'border-border-medium',
            )}
          />
          <div id="eval-cases-status" aria-live="polite">
            {casesStatus}
          </div>
        </label>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium uppercase tracking-wide text-text-tertiary">
            {localize('com_ui_eval_assertion_types' as TranslationKeys)}
          </span>
          {EVAL_ASSERTION_TYPES.map((type) => (
            <code
              key={type}
              className="rounded-md border border-border-light bg-surface-secondary px-1.5 py-0.5 font-mono text-[11px] text-text-secondary"
            >
              {type}
            </code>
          ))}
        </div>

        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant="submit"
            size="sm"
            className="w-full gap-1.5 sm:w-auto"
            onClick={submit}
            disabled={createRun.isLoading}
            data-testid="eval-run-button"
          >
            {createRun.isLoading ? (
              <Spinner className="size-3.5" aria-hidden="true" />
            ) : (
              <FlaskConical className="size-3.5" aria-hidden="true" />
            )}
            {localize('com_ui_eval_run')}
          </Button>
        </div>
      </section>

      {lastRun != null && (
        <section className="flex flex-col gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
            {localize('com_ui_eval_latest_result' as TranslationKeys)}
          </h4>
          <ul className="flex flex-col gap-2" data-testid="eval-last-run">
            {renderRun(lastRun)}
          </ul>
        </section>
      )}

      <EvalComparePanel
        runs={(runs.data?.runs ?? []) as unknown as EvalRunWithTrace[]}
      />

      <section className="flex flex-col gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
          {localize('com_ui_eval_history')}
        </h4>
        {renderHistory()}
      </section>
    </div>
  );
}
