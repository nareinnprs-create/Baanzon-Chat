#!/usr/bin/env node
/**
 * Eval regression gate for CI.
 *
 * Compares the newest eval run for a dataset against the previous run (or an
 * explicit --baseline/--candidate pair) and exits non-zero when the candidate
 * regresses past the configured thresholds.
 *
 * Usage:
 *   node scripts/eval-gate.mjs --runs evals.json --dataset "Default"
 *   node scripts/eval-gate.mjs --api https://chat.example.com --token "$EVAL_TOKEN"
 *   node scripts/eval-gate.mjs --runs - < evals.json
 *
 * Thresholds (flags or env):
 *   --min-pass-rate 0.8          EVAL_GATE_MIN_PASS_RATE
 *   --max-regressions 0          EVAL_GATE_MAX_REGRESSIONS
 *   --max-pass-rate-drop 0       EVAL_GATE_MAX_PASS_RATE_DROP
 *
 * See scripts/eval-gate.README.md for the GitHub Actions hook.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function parseArgs(argv = process.argv.slice(2)) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next == null || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function numberOrUndefined(raw) {
  if (raw == null || raw === '') {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function normalizeRuns(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (payload && Array.isArray(payload.runs)) {
    return payload.runs;
  }
  throw new Error('eval runs payload must be an array or { runs: [...] }');
}

function caseState(score) {
  if (!score) {
    return 'missing';
  }
  return score.passed ? 'passed' : 'failed';
}

function passRate(scores) {
  return scores.length === 0 ? 0 : scores.filter((score) => score.passed).length / scores.length;
}

export function compareEvalRuns(baseline, candidate) {
  const baseScores = baseline?.scores ?? [];
  const candScores = candidate?.scores ?? [];
  const names = [];
  for (const score of [...baseScores, ...candScores]) {
    if (score && typeof score.name === 'string' && !names.includes(score.name)) {
      names.push(score.name);
    }
  }
  const baseByName = new Map(baseScores.map((score) => [score.name, score]));
  const candByName = new Map(candScores.map((score) => [score.name, score]));
  const cases = names.map((name) => ({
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
  const reasons = [];
  if (regressions.length > 0) {
    reasons.push(`${regressions.length} case(s) regressed`);
  }
  if (names.length === 0) {
    reasons.push('no cases to compare');
  }
  return {
    caseCount: names.length,
    passRate: {
      baseline: passRate(baseScores),
      candidate: passRate(candScores),
      delta: passRate(candScores) - passRate(baseScores),
    },
    cases,
    regressions,
    improvements,
    unchanged: cases.filter(
      (item) => !regressions.includes(item) && !improvements.includes(item),
    ),
    status: regressions.length === 0 && names.length > 0 ? 'passed' : 'failed',
    reasons,
  };
}

export function evaluateRegressionGate(comparison, thresholds = {}) {
  const minPassRate = thresholds.minPassRate ?? 0;
  const maxRegressions = thresholds.maxRegressions ?? 0;
  const maxPassRateDrop = thresholds.maxPassRateDrop ?? 0;
  const reasons = [];
  if (comparison.caseCount === 0) {
    reasons.push('no cases to compare');
  }
  if (comparison.regressions.length > maxRegressions) {
    reasons.push(`${comparison.regressions.length} regression(s) exceed max ${maxRegressions}`);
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

export function findBaselineRun(runs, datasetName) {
  for (const run of runs) {
    if (!datasetName || run.datasetName === datasetName) {
      return run;
    }
  }
  return null;
}

export async function loadRuns(args, env = process.env) {
  if (args.api) {
    const base = String(args.api).replace(/\/$/, '');
    const token = args.token || env.EVAL_API_TOKEN || env.EVAL_TOKEN;
    const response = await fetch(`${base}/api/evals/runs?limit=100`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      throw new Error(`GET ${base}/api/evals/runs answered ${response.status}`);
    }
    return normalizeRuns(await response.json());
  }
  const source = args.runs && args.runs !== true ? String(args.runs) : null;
  const raw = !source || source === '-' ? readStdin() : fs.readFileSync(source, 'utf8');
  return normalizeRuns(JSON.parse(raw));
}

export function selectRuns(runs, args = {}) {
  const byId = (id) => runs.find((run) => String(run.id) === String(id));
  let candidate;
  let baseline;
  if (args.candidate) {
    candidate = byId(args.candidate);
    if (!candidate) {
      throw new Error(`candidate run not found: ${args.candidate}`);
    }
  }
  if (args.baseline) {
    baseline = byId(args.baseline);
    if (!baseline) {
      throw new Error(`baseline run not found: ${args.baseline}`);
    }
  }
  if (!candidate) {
    const dataset = args.dataset ? String(args.dataset) : undefined;
    const matching = dataset ? runs.filter((run) => run.datasetName === dataset) : runs;
    candidate = matching[0] ?? null;
    if (!candidate) {
      throw new Error(dataset ? `no eval runs for dataset "${dataset}"` : 'no eval runs found');
    }
    if (!baseline) {
      baseline = findBaselineRun(matching.slice(1), dataset) ?? { scores: [] };
    }
  } else if (!baseline) {
    const others = runs.filter((run) => run !== candidate);
    baseline =
      findBaselineRun(others, args.dataset ? String(args.dataset) : candidate.datasetName) ?? {
        scores: [],
      };
  }
  return { baseline, candidate };
}

export function runGate(runs, args = {}, env = process.env) {
  const { baseline, candidate } = selectRuns(runs, args);
  const comparison = compareEvalRuns(baseline, candidate);
  const thresholds = {
    minPassRate: numberOrUndefined(args['min-pass-rate'] ?? env.EVAL_GATE_MIN_PASS_RATE),
    maxRegressions: numberOrUndefined(args['max-regressions'] ?? env.EVAL_GATE_MAX_REGRESSIONS),
    maxPassRateDrop: numberOrUndefined(
      args['max-pass-rate-drop'] ?? env.EVAL_GATE_MAX_PASS_RATE_DROP,
    ),
  };
  const gate = evaluateRegressionGate(comparison, thresholds);
  return {
    baselineId: baseline.id ?? null,
    candidateId: candidate.id ?? null,
    comparison,
    thresholds,
    gate,
  };
}

function formatReport(result) {
  const lines = [];
  lines.push(
    `[eval-gate] baseline=${result.baselineId ?? 'none'} candidate=${result.candidateId ?? 'none'}`,
  );
  lines.push(
    `[eval-gate] passRate baseline=${result.comparison.passRate.baseline.toFixed(3)} candidate=${result.comparison.passRate.candidate.toFixed(3)} delta=${result.comparison.passRate.delta.toFixed(3)}`,
  );
  for (const regression of result.comparison.regressions) {
    lines.push(
      `[eval-gate] REGRESSION ${regression.name}: ${regression.baseline} -> ${regression.candidate}`,
    );
  }
  for (const improvement of result.comparison.improvements) {
    lines.push(
      `[eval-gate] improvement ${improvement.name}: ${improvement.baseline} -> ${improvement.candidate}`,
    );
  }
  if (result.gate.passed) {
    lines.push(`[eval-gate] PASS (${result.comparison.caseCount} case(s))`);
  } else {
    lines.push(`[eval-gate] FAIL: ${result.gate.reasons.join('; ')}`);
  }
  return lines.join('\n');
}

async function main() {
  const args = parseArgs();
  if (args.help) {
    console.log(
      'Usage: node scripts/eval-gate.mjs [--runs file|-] [--api url --token jwt] [--dataset name] [--baseline id] [--candidate id] [--min-pass-rate n] [--max-regressions n] [--max-pass-rate-drop n]',
    );
    return;
  }
  try {
    const runs = await loadRuns(args);
    const result = runGate(runs, args);
    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatReport(result));
    }
    process.exitCode = result.gate.passed ? 0 : 1;
  } catch (error) {
    console.error(`[eval-gate] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] != null && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  void main();
}
