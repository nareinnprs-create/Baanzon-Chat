import type { TEvalCaseScore, TEvalRun } from 'librechat-data-provider';

export type EvalTraceStep = {
  type: string;
  name?: string;
  args?: Record<string, unknown>;
  result?: string;
  durationMs?: number;
  iteration?: number;
};

export type EvalScoreWithTrace = TEvalCaseScore & {
  output?: string;
  durationMs?: number;
  steps?: EvalTraceStep[];
};

export type EvalRunWithTrace = Omit<TEvalRun, 'scores'> & {
  scores: EvalScoreWithTrace[] | null;
};

export type EvalCaseDiff = {
  name: string;
  baseline: 'passed' | 'failed' | 'missing';
  candidate: 'passed' | 'failed' | 'missing';
};

export type EvalRunComparison = {
  caseCount: number;
  baselinePassRate: number;
  candidatePassRate: number;
  cases: EvalCaseDiff[];
  regressions: EvalCaseDiff[];
  improvements: EvalCaseDiff[];
  status: 'passed' | 'failed';
};

function stateOf(score: EvalScoreWithTrace | undefined): 'passed' | 'failed' | 'missing' {
  if (!score) {
    return 'missing';
  }
  return score.passed ? 'passed' : 'failed';
}

function rate(scores: EvalScoreWithTrace[]): number {
  return scores.length === 0
    ? 0
    : scores.filter((score) => score.passed).length / scores.length;
}

/** Case-by-case comparison of a candidate eval run against a baseline run. */
export function compareEvalRunScores(
  baseline: EvalRunWithTrace | null | undefined,
  candidate: EvalRunWithTrace | null | undefined,
): EvalRunComparison {
  const baseScores = baseline?.scores ?? [];
  const candScores = candidate?.scores ?? [];
  const names: string[] = [];
  for (const score of [...baseScores, ...candScores]) {
    if (score?.name && !names.includes(score.name)) {
      names.push(score.name);
    }
  }
  const baseByName = new Map(baseScores.map((score) => [score.name, score] as const));
  const candByName = new Map(candScores.map((score) => [score.name, score] as const));
  const cases: EvalCaseDiff[] = names.map((name) => ({
    name,
    baseline: stateOf(baseByName.get(name)),
    candidate: stateOf(candByName.get(name)),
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
  return {
    caseCount: names.length,
    baselinePassRate: rate(baseScores),
    candidatePassRate: rate(candScores),
    cases,
    regressions,
    improvements,
    status: regressions.length === 0 && names.length > 0 ? 'passed' : 'failed',
  };
}

export function extractTraceSteps(run: EvalRunWithTrace | null | undefined): EvalTraceStep[] {
  const scores = run?.scores ?? [];
  return scores.flatMap((score) => score.steps ?? []);
}
