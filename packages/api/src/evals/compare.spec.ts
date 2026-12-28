import { compareEvalRuns, evaluateRegressionGate, findBaselineRun } from './compare';

const baseline = {
  id: 'base',
  datasetName: 'greeting',
  scores: [
    { name: 'greeting', passed: true, failures: [] },
    { name: 'math', passed: true, failures: [] },
    { name: 'old-fail', passed: false, failures: ['nope'] },
  ],
};

describe('compareEvalRuns', () => {
  it('passes when every baseline case still passes and flags improvements', () => {
    const candidate = {
      id: 'cand',
      datasetName: 'greeting',
      scores: [
        { name: 'greeting', passed: true, failures: [] },
        { name: 'math', passed: true, failures: [] },
        { name: 'old-fail', passed: true, failures: [] },
      ],
    };
    const comparison = compareEvalRuns(baseline, candidate);
    expect(comparison.status).toBe('passed');
    expect(comparison.regressions).toEqual([]);
    expect(comparison.improvements).toEqual([
      { name: 'old-fail', baseline: 'failed', candidate: 'passed' },
    ]);
    expect(comparison.passRate.baseline).toBeCloseTo(2 / 3);
    expect(comparison.passRate.candidate).toBe(1);
    expect(comparison.passRate.delta).toBeCloseTo(1 / 3);
  });

  it('flags a passed -> failed case as a regression', () => {
    const candidate = {
      id: 'cand',
      scores: [
        { name: 'greeting', passed: true, failures: [] },
        { name: 'math', passed: false, failures: ['wrong'] },
        { name: 'old-fail', passed: false, failures: ['nope'] },
      ],
    };
    const comparison = compareEvalRuns(baseline, candidate);
    expect(comparison.status).toBe('failed');
    expect(comparison.regressions).toEqual([
      { name: 'math', baseline: 'passed', candidate: 'failed' },
    ]);
  });

  it('treats a dropped baseline case as a regression and a new failing case as a regression', () => {
    const candidate = {
      id: 'cand',
      scores: [
        { name: 'greeting', passed: true, failures: [] },
        { name: 'new-case', passed: false, failures: ['new'] },
      ],
    };
    const comparison = compareEvalRuns(baseline, candidate);
    expect(comparison.regressions.map((item) => item.name)).toEqual([
      'math',
      'old-fail',
      'new-case',
    ]);
  });

  it('handles empty runs without claiming success', () => {
    const comparison = compareEvalRuns({ scores: [] }, { scores: [] });
    expect(comparison.status).toBe('failed');
    expect(comparison.reasons).toContain('no cases to compare');
  });
});

describe('evaluateRegressionGate', () => {
  it('fails on any regression by default and passes a clean comparison', () => {
    const clean = compareEvalRuns(baseline, baseline);
    expect(evaluateRegressionGate(clean)).toEqual({ passed: true, reasons: [] });

    const candidate = {
      scores: [
        { name: 'greeting', passed: false, failures: ['x'] },
        { name: 'math', passed: true, failures: [] },
        { name: 'old-fail', passed: false, failures: ['nope'] },
      ],
    };
    const gate = evaluateRegressionGate(compareEvalRuns(baseline, candidate));
    expect(gate.passed).toBe(false);
    expect(gate.reasons.join(' ')).toContain('regression');
  });

  it('honors min pass rate, max regressions and pass-rate drop thresholds', () => {
    const candidate = {
      scores: [
        { name: 'greeting', passed: false, failures: ['x'] },
        { name: 'math', passed: true, failures: [] },
        { name: 'old-fail', passed: true, failures: [] },
      ],
    };
    const comparison = compareEvalRuns(baseline, candidate);
    expect(
      evaluateRegressionGate(comparison, {
        minPassRate: 0.5,
        maxRegressions: 1,
        maxPassRateDrop: 0.4,
      }).passed,
    ).toBe(true);
    expect(
      evaluateRegressionGate(comparison, {
        minPassRate: 0.9,
        maxRegressions: 0,
        maxPassRateDrop: 0.1,
      }).passed,
    ).toBe(false);
  });
});

describe('findBaselineRun', () => {
  it('returns the first matching run or null', () => {
    expect(findBaselineRun([{ id: 'a', datasetName: 'x' }], 'x')?.id).toBe('a');
    expect(findBaselineRun([{ id: 'a', datasetName: 'y' }], 'x')).toBeNull();
    expect(findBaselineRun([{ id: 'a', datasetName: 'y' }])?.id).toBe('a');
  });
});
