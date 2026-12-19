import { useMemo, useState } from 'react';
import { Button, useToastContext } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EVAL_ASSERTION_TYPES, PermissionBits, dataService } from 'librechat-data-provider';
import type { TEvalAssertion, TEvalCase, TEvalRun } from 'librechat-data-provider';
import { useEvalRuns } from '~/data-provider';
import { useLocalize } from '~/hooks';

const ASSERTION_PREFIX = /^([a-z_]+)\s*:\s*([\s\S]*)$/;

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

  const renderHistory = () => {
    if (runs.isLoading) {
      return <p className="text-xs text-text-secondary">{localize('com_ui_loading')}</p>;
    }
    const history = runs.data?.runs ?? [];
    if (history.length === 0) {
      return <p className="text-xs text-text-secondary">{localize('com_ui_eval_no_runs')}</p>;
    }
    return <ul className="flex flex-col gap-2">{history.slice(0, 10).map(renderRun)}</ul>;
  };

  const submit = () => {
    const targetChosen = target === 'agent' ? agentId !== '' : workflowId !== '';
    if (!targetChosen || parseCases(casesText) == null) {
      showToast({ message: localize('com_ui_eval_invalid_input'), status: 'warning' });
      return;
    }
    createRun.mutate();
  };

  const renderRun = (run: TEvalRun) => {
    const scores = run.scores ?? [];
    const passed = scores.filter((score) => score.passed).length;
    return (
      <li key={run.id} className="rounded-md border border-border-light p-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-text-primary">{run.datasetName}</span>
          <span className={run.status === 'passed' ? 'text-text-primary' : 'text-text-destructive'}>
            {run.status}
            {scores.length > 0 ? ` · ${passed}/${scores.length}` : ''}
          </span>
        </div>
        {run.error != null && <p className="mt-1 text-xs text-text-destructive">{run.error}</p>}
        {scores.some((score) => !score.passed) && (
          <ul className="mt-1 space-y-1 text-xs text-text-secondary">
            {scores
              .filter((score) => !score.passed)
              .map((score, index) => (
                <li key={`${run.id}-${index}`}>
                  {score.name}: {score.failures.join('; ')}
                </li>
              ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div
        className="flex items-center gap-2"
        role="group"
        aria-label={localize('com_ui_eval_target')}
      >
        {(['agent', 'workflow'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={target === value}
            onClick={() => setTarget(value)}
            className={
              target === value
                ? 'rounded-md border border-border-heavy bg-surface-hover px-3 py-1 text-text-primary'
                : 'rounded-md border border-border-light px-3 py-1 text-text-secondary'
            }
          >
            {localize(value === 'agent' ? 'com_ui_eval_agent' : 'com_ui_eval_workflow')}
          </button>
        ))}
      </div>

      {target === 'agent' ? (
        <label className="flex flex-col gap-1">
          <span className="font-medium text-text-primary">{localize('com_ui_eval_agent')}</span>
          <select
            value={agentId}
            onChange={(event) => setAgentId(event.target.value)}
            data-testid="eval-agent-select"
            className="w-fit rounded-md border border-border-light bg-surface-primary px-2 py-1 text-text-primary"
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
        <label className="flex flex-col gap-1">
          <span className="font-medium text-text-primary">{localize('com_ui_eval_workflow')}</span>
          <select
            value={workflowId}
            onChange={(event) => setWorkflowId(event.target.value)}
            data-testid="eval-workflow-select"
            className="w-fit rounded-md border border-border-light bg-surface-primary px-2 py-1 text-text-primary"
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

      <label className="flex flex-col gap-1">
        <span className="font-medium text-text-primary">
          {localize('com_ui_eval_dataset_name')}
        </span>
        <input
          type="text"
          value={datasetName}
          onChange={(event) => setDatasetName(event.target.value)}
          className="w-full max-w-sm rounded-md border border-border-light bg-surface-primary px-2 py-1 text-text-primary"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="font-medium text-text-primary">{localize('com_ui_eval_cases')}</span>
        <span className="text-xs text-text-secondary">
          {localize('com_ui_eval_cases_hint_assertions')}
        </span>
        <textarea
          value={casesText}
          onChange={(event) => setCasesText(event.target.value)}
          rows={4}
          data-testid="eval-cases-input"
          placeholder="What is 2+2? => exact: 4"
          className="w-full rounded-md border border-border-light bg-surface-primary px-2 py-1 font-mono text-xs text-text-primary"
        />
      </label>

      <Button
        type="button"
        variant="submit"
        size="sm"
        className="w-fit"
        onClick={submit}
        disabled={createRun.isLoading}
        data-testid="eval-run-button"
      >
        {localize('com_ui_eval_run')}
      </Button>

      {lastRun != null && (
        <ul className="flex flex-col gap-2" data-testid="eval-last-run">
          {renderRun(lastRun)}
        </ul>
      )}

      <div>
        <h4 className="mb-1 font-medium text-text-primary">{localize('com_ui_eval_history')}</h4>
        {renderHistory()}
      </div>
    </div>
  );
}
