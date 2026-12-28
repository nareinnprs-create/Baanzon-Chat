import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { EvalRunWithTrace } from '../evalCompare';
import EvalComparePanel from '../EvalComparePanel';
import EvalRunDetails from '../EvalRunDetails';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

const run = (id: string, scores: EvalRunWithTrace['scores']): EvalRunWithTrace => ({
  id,
  agentId: 'agent-1',
  workflowId: null,
  datasetName: 'Default',
  status: 'passed',
  dataset: null,
  scores,
  error: null,
  startedAt: null,
  finishedAt: null,
  createdAt: '',
  updatedAt: '',
});

describe('EvalRunDetails', () => {
  it('renders persisted trace steps with type, name, timing and result', () => {
    render(
      <EvalRunDetails
        scores={[
          {
            name: 'calculator',
            passed: true,
            failures: [],
            durationMs: 25,
            steps: [
              { type: 'model', iteration: 0, durationMs: 5 },
              { type: 'tool', name: 'calc', result: '42', durationMs: 10 },
            ],
          },
        ]}
      />,
    );
    expect(screen.getByTestId('eval-run-details')).toBeInTheDocument();
    const steps = screen.getAllByTestId('eval-trace-step');
    expect(steps).toHaveLength(2);
    expect(steps[1]).toHaveTextContent('tool calc');
    expect(steps[1]).toHaveTextContent('42');
  });
});

describe('EvalComparePanel', () => {
  it('shows regression status and case-by-case diffs between runs', () => {
    const baseline = run('run-baseline', [
      { name: 'math', passed: true, failures: [] },
      { name: 'greeting', passed: true, failures: [] },
    ]);
    const candidate = run('run-candidate', [
      { name: 'math', passed: false, failures: ['wrong'] },
      { name: 'greeting', passed: true, failures: [] },
    ]);
    render(<EvalComparePanel runs={[candidate, baseline]} />);
    expect(screen.getByTestId('eval-compare')).toBeInTheDocument();
    expect(screen.getByTestId('eval-regression-status')).toHaveTextContent(
      'com_ui_eval_regressions',
    );
    expect(screen.getByTestId('eval-compare')).toHaveTextContent('passed → failed');
  });

  it('shows no-regression status when the candidate matches the baseline', () => {
    const baseline = run('run-baseline', [{ name: 'math', passed: true, failures: [] }]);
    const candidate = run('run-candidate', [{ name: 'math', passed: true, failures: [] }]);
    render(<EvalComparePanel runs={[candidate, baseline]} />);
    expect(screen.getByTestId('eval-regression-status')).toHaveTextContent(
      'com_ui_eval_no_regressions',
    );
  });
});
