import { compareEvalRunScores, extractTraceSteps } from '../evalCompare';
import type { EvalRunWithTrace } from '../evalCompare';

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

describe('compareEvalRunScores', () => {
  it('reports pass rates, regressions and improvements case-by-case', () => {
    const baseline = run('base', [
      { name: 'greeting', passed: true, failures: [] },
      { name: 'math', passed: true, failures: [] },
      { name: 'old', passed: false, failures: ['x'] },
    ]);
    const candidate = run('cand', [
      { name: 'greeting', passed: true, failures: [] },
      { name: 'math', passed: false, failures: ['wrong'] },
      { name: 'old', passed: true, failures: [] },
    ]);
    const result = compareEvalRunScores(baseline, candidate);
    expect(result.status).toBe('failed');
    expect(result.regressions).toEqual([
      { name: 'math', baseline: 'passed', candidate: 'failed' },
    ]);
    expect(result.improvements).toEqual([
      { name: 'old', baseline: 'failed', candidate: 'passed' },
    ]);
    expect(result.baselinePassRate).toBeCloseTo(2 / 3);
    expect(result.candidatePassRate).toBeCloseTo(2 / 3);
  });

  it('passes with no regressions and treats dropped cases as regressions', () => {
    const baseline = run('base', [
      { name: 'a', passed: true, failures: [] },
      { name: 'b', passed: true, failures: [] },
    ]);
    expect(compareEvalRunScores(baseline, baseline).status).toBe('passed');
    const shrunk = run('cand', [{ name: 'a', passed: true, failures: [] }]);
    const result = compareEvalRunScores(baseline, shrunk);
    expect(result.status).toBe('failed');
    expect(result.regressions[0]).toEqual({ name: 'b', baseline: 'passed', candidate: 'missing' });
  });

  it('extracts persisted trace steps from scores', () => {
    const withTrace = run('t', [
      {
        name: 'a',
        passed: true,
        failures: [],
        steps: [{ type: 'tool', name: 'calculator', result: '42', durationMs: 3 }],
      },
    ]);
    expect(extractTraceSteps(withTrace)).toEqual([
      { type: 'tool', name: 'calculator', result: '42', durationMs: 3 },
    ]);
  });
});
