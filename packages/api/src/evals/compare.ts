/** Pure comparison / regression-gate logic for eval runs (datasets and CI). */

export type EvalScoreLike = {
  name: string;
  passed: boolean;
  failures?: string[];
  steps?: unknown[];
  durationMs?: number;
  output?: string;
};

export type EvalRunLike = {
  id?: string;
  datasetName?: string;
  status?: string;
  scores?: EvalScoreLike[] | null;
};

export type EvalCaseDiff = {
  name: string;
  baseline: 'passed' | 'failed' | 'missing';
  candidate: 'passed' | 'failed' | 'missing';
};

export type EvalComparison = {
  caseCount: number;
  passRate: {
    baseline: number;
    candidate: number;
    delta: number;
  };
  cases: EvalCaseDiff[];
  regressions: EvalCaseDiff[];
  improvements: EvalCaseDiff[];
  unchanged: EvalCaseDiff[];
  status: 'passed' | 'failed';
  reasons: string[];
};

export type EvalGateThresholds = {
  /** Minimum candidate pass rate (0..1). Default 0. */
  minPassRate?: number;
  /** Maximum allowed case regressions. Default 0. */
  maxRegressions?: number;
  /** Maximum allowed pass-rate drop vs baseline (0..1). Default 0. */
  maxPassRateDrop?: number;
};

function caseState(score: EvalScoreLike | undefined): 'passed' | 'failed' | 'missing' {
  if (!score) {
    return 'missing';
  }
  return score.passed ? 'passed' : 'failed';
}

function passRate(scores: EvalScoreLike[]): number {
  if (scores.length === 0) {
    return 0;
  }
  return scores.filter((score) => score.passed).length / scores.length;
}

/** Compares a candidate run against a baseline case-by-case. Missing cases count
 *  as failures on the candidate side (a dataset shrinking cannot hide a drop). */
export function compareEvalRuns(
  baseline: EvalRunLike | null | undefined,
  candidate: EvalRunLike | null | undefined,
): EvalComparison {
  const baseScores = baseline?.scores ?? [];
  const candScores = candidate?.scores ?? [];
  const names: string[] = [];
  for (const score of [...baseScores, ...candScores]) {
    if (score && typeof score.name === 'string' && !names.includes(score.name)) {
      names.push(score.name);
    }
  }
  const baseByName = new Map(baseScores.map((score) => [score.name, score] as const));
  const candByName = new Map(candScores.map((score) => [score.name, score] as const));

  const cases: EvalCaseDiff[] = names.map((name) => ({
    name,
    baseline: caseState(baseByName.get(name)),
    candidate: caseState(candByName.get(name)),
  }));
  const regressions = cases.filter(
    (item) =>
      (item.baseline === 'passed' && item.candidate !== 'passed') ||
      (item.baseline === 'missing' && item.candidate === 'failed') ||
      (item.baseline === 'failed' && item.candidate === 'missing'),
  );
  const improvements = cases.filter(
    (item) =>
      (item.baseline === 'failed' && item.candidate === 'passed') ||
      (item.baseline === 'missing' && item.candidate === 'passed'),
  );
  const unchanged = cases.filter(
    (item) => !regressions.includes(item) && !improvements.includes(item),
  );

  const baselineRate = passRate(baseScores);
  const candidateRate = passRate(candScores);
  const reasons: string[] = [];
  if (regressions.length > 0) {
    reasons.push(`${regressions.length} case(s) regressed`);
  }
  if (names.length === 0) {
    reasons.push('no cases to compare');
  }
  return {
    caseCount: names.length,
    passRate: {
      baseline: baselineRate,
      candidate: candidateRate,
      delta: candidateRate - baselineRate,
    },
    cases,
    regressions,
    improvements,
    unchanged,
    status: regressions.length === 0 && names.length > 0 ? 'passed' : 'failed',
    reasons,
  };
}

/** Applies configurable baseline thresholds to a comparison. */
export function evaluateRegressionGate(
  comparison: EvalComparison,
  thresholds: EvalGateThresholds = {},
): { passed: boolean; reasons: string[] } {
  const minPassRate = thresholds.minPassRate ?? 0;
  const maxRegressions = thresholds.maxRegressions ?? 0;
  const maxPassRateDrop = thresholds.maxPassRateDrop ?? 0;
  const reasons: string[] = [];
  if (comparison.caseCount === 0) {
    reasons.push('no cases to compare');
  }
  if (comparison.regressions.length > maxRegressions) {
    reasons.push(
      `${comparison.regressions.length} regression(s) exceed max ${maxRegressions}`,
    );
  }
  if (comparison.passRate.candidate < minPassRate) {
    reasons.push(
      `candidate pass rate ${comparison.passRate.candidate.toFixed(3)} below minimum ${minPassRate}`,
    );
  }
  if (comparison.passRate.delta < -maxPassRateDrop) {
    reasons.push(
      `pass rate dropped by ${(-comparison.passRate.delta).toFixed(3)} (max ${maxPassRateDrop})`,
    );
  }
  return { passed: reasons.length === 0, reasons };
}

/** Latest run from a list for a dataset name (or any dataset when omitted). */
export function findBaselineRun(
  runs: EvalRunLike[],
  datasetName?: string,
): EvalRunLike | null {
  for (const run of runs) {
    if (!datasetName || run.datasetName === datasetName) {
      return run;
    }
  }
  return null;
}
