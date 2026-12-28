import test from 'node:test';
import assert from 'node:assert/strict';
import { runGate, selectRuns, parseArgs } from './eval-gate.mjs';

const baseline = {
  id: 'base',
  datasetName: 'Default',
  scores: [
    { name: 'greeting', passed: true, failures: [] },
    { name: 'math', passed: true, failures: [] },
  ],
};

const regression = {
  id: 'cand',
  datasetName: 'Default',
  scores: [
    { name: 'greeting', passed: true, failures: [] },
    { name: 'math', passed: false, failures: ['wrong'] },
  ],
};

test('parseArgs reads flags and boolean switches', () => {
  assert.deepEqual(parseArgs(['--runs', 'evals.json', '--json', '--min-pass-rate', '0.9']), {
    runs: 'evals.json',
    json: true,
    'min-pass-rate': '0.9',
  });
});

test('selectRuns picks newest candidate and previous run as baseline', () => {
  const { baseline: base, candidate } = selectRuns([regression, baseline]);
  assert.equal(candidate.id, 'cand');
  assert.equal(base.id, 'base');
});

test('runGate fails on a regression and passes a clean candidate', () => {
  const failed = runGate([regression, baseline], {}, {});
  assert.equal(failed.gate.passed, false);
  assert.equal(failed.comparison.regressions[0].name, 'math');

  const clean = runGate([baseline, baseline], {}, {});
  assert.equal(clean.gate.passed, true);
});

test('runGate honors min pass rate threshold', () => {
  const result = runGate([baseline, baseline], { 'min-pass-rate': '1.1' }, {});
  assert.equal(result.gate.passed, false);
  assert.match(result.gate.reasons.join(' '), /pass rate/);
});

test('runGate supports a single run against absolute thresholds', () => {
  const result = runGate([regression], {}, {});
  assert.equal(result.comparison.caseCount, 2);
  assert.equal(result.gate.passed, false);
});
