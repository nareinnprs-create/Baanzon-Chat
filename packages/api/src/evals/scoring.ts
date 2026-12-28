import type { TEvalAssertion, TEvalCase, TEvalCaseScore } from 'librechat-data-provider';
import type { EvalTraceStep } from './types';

/** Per-case score plus optional trace/output persisted in the run's scores JSON. */
export type EvalCaseScoreWithTrace = TEvalCaseScore & {
  output?: string;
  durationMs?: number;
  steps?: EvalTraceStep[];
};

/** One dataset case paired with what the invoker returned for it. */
export interface EvalCaseResult {
  evalCase: TEvalCase;
  output?: string;
  /** Set when the invoker itself threw; the case fails on this alone. */
  error?: string;
  steps?: EvalTraceStep[];
  durationMs?: number;
}

export interface EvalDatasetVerdict {
  status: 'passed' | 'failed';
  scores: EvalCaseScoreWithTrace[];
}

function jsonDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => jsonDeepEqual(item, b[index]));
  }
  if (a != null && b != null && typeof a === 'object' && typeof b === 'object') {
    const aKeys = Object.keys(a as Record<string, unknown>);
    const bKeys = Object.keys(b as Record<string, unknown>);
    if (aKeys.length !== bKeys.length) {
      return false;
    }
    return aKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        jsonDeepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    );
  }
  return false;
}

/**
 * Pure per-assertion evaluation. `exact` and `contains` compare literally
 * (case-insensitively when `caseSensitive` is false); `regex` compiles the
 * value with the `i` flag when case-insensitivity is asked for, and an invalid
 * source fails the assertion instead of throwing. `json` validates (and
 * optionally deep-equals) parsed JSON; `numeric` validates a finite number and
 * treats a non-empty value as a minimum threshold.
 */
export function evaluateAssertion(
  assertion: TEvalAssertion,
  output: string,
): { passed: boolean; message?: string } {
  const optionalValue = assertion.type === 'json' || assertion.type === 'numeric';
  if (typeof assertion?.value !== 'string' && !(optionalValue && assertion?.value == null)) {
    return { passed: false, message: 'assertion is missing a string value' };
  }
  const value = typeof assertion.value === 'string' ? assertion.value : '';
  const insensitive = assertion.caseSensitive === false;

  if (assertion.type === 'exact') {
    const actual = insensitive ? output.toLowerCase() : output;
    const expected = insensitive ? value.toLowerCase() : value;
    if (actual === expected) {
      return { passed: true };
    }
    return {
      passed: false,
      message: `expected exact ${JSON.stringify(value)} but got ${JSON.stringify(output)}`,
    };
  }

  if (assertion.type === 'contains') {
    const actual = insensitive ? output.toLowerCase() : output;
    const expected = insensitive ? value.toLowerCase() : value;
    if (actual.includes(expected)) {
      return { passed: true };
    }
    return {
      passed: false,
      message: `expected output to contain ${JSON.stringify(value)} but got ${JSON.stringify(output)}`,
    };
  }

  if (assertion.type === 'not_contains') {
    const actual = insensitive ? output.toLowerCase() : output;
    const expected = insensitive ? value.toLowerCase() : value;
    if (!actual.includes(expected)) {
      return { passed: true };
    }
    return {
      passed: false,
      message: `expected output not to contain ${JSON.stringify(value)} but got ${JSON.stringify(output)}`,
    };
  }

  if (assertion.type === 'starts_with' || assertion.type === 'ends_with') {
    const actual = insensitive ? output.toLowerCase() : output;
    const expected = insensitive ? value.toLowerCase() : value;
    const passed =
      assertion.type === 'starts_with' ? actual.startsWith(expected) : actual.endsWith(expected);
    if (passed) {
      return { passed: true };
    }
    const relation = assertion.type === 'starts_with' ? 'start with' : 'end with';
    return {
      passed: false,
      message: `expected output to ${relation} ${JSON.stringify(value)} but got ${JSON.stringify(output)}`,
    };
  }

  if (assertion.type === 'regex') {
    let matcher: RegExp;
    try {
      matcher = new RegExp(value, insensitive ? 'i' : '');
    } catch (error) {
      return {
        passed: false,
        message: `invalid regex ${JSON.stringify(value)}: ${(error as Error).message}`,
      };
    }
    if (matcher.test(output)) {
      return { passed: true };
    }
    return {
      passed: false,
      message: `expected output to match /${value}/${insensitive ? 'i' : ''} but got ${JSON.stringify(output)}`,
    };
  }

  if (assertion.type === 'json') {
    let actual: unknown;
    try {
      actual = JSON.parse(output);
    } catch (error) {
      return {
        passed: false,
        message: `expected output to be valid JSON: ${(error as Error).message}`,
      };
    }
    if (value.trim() === '') {
      return { passed: true };
    }
    let expected: unknown;
    try {
      expected = JSON.parse(value);
    } catch (error) {
      return {
        passed: false,
        message: `invalid expected JSON ${JSON.stringify(value)}: ${(error as Error).message}`,
      };
    }
    if (jsonDeepEqual(actual, expected)) {
      return { passed: true };
    }
    return {
      passed: false,
      message: `expected JSON ${JSON.stringify(value)} but got ${JSON.stringify(output)}`,
    };
  }

  if (assertion.type === 'numeric') {
    const trimmed = output.trim();
    const actual = trimmed === '' ? NaN : Number(trimmed);
    if (!Number.isFinite(actual)) {
      return {
        passed: false,
        message: `expected numeric output but got ${JSON.stringify(output)}`,
      };
    }
    if (value.trim() === '') {
      return { passed: true };
    }
    const threshold = Number(value.trim());
    if (!Number.isFinite(threshold)) {
      return {
        passed: false,
        message: `invalid numeric threshold ${JSON.stringify(value)}`,
      };
    }
    if (actual >= threshold) {
      return { passed: true };
    }
    return {
      passed: false,
      message: `expected numeric output >= ${threshold} but got ${actual}`,
    };
  }

  return { passed: false, message: `unknown assertion type: ${String(assertion.type)}` };
}

/**
 * Scores one case: every assertion must pass. A case with no assertions fails
 * honestly - it cannot demonstrate the target's behavior.
 */
export function scoreCase(evalCase: TEvalCase, output: string): TEvalCaseScore {
  const failures: string[] = [];
  if (!Array.isArray(evalCase.assertions) || evalCase.assertions.length === 0) {
    failures.push('case has no assertions to evaluate');
  } else {
    for (const assertion of evalCase.assertions) {
      const verdict = evaluateAssertion(assertion, output);
      if (!verdict.passed && verdict.message) {
        failures.push(verdict.message);
      }
    }
  }
  return { name: evalCase.name, passed: failures.length === 0, failures };
}

/**
 * Pure scoring over collected case results. An invocation error fails its case
 * with the transport message; the dataset passes only when every case passes.
 * Empty results (an empty dataset) fail the whole run - an eval with no cases
 * proves nothing.
 */
export function scoreCaseResults(results: EvalCaseResult[]): EvalDatasetVerdict {
  if (results.length === 0) {
    return {
      status: 'failed',
      scores: [],
    };
  }
  const scores = results.map((result) => {
    const trace =
      result.steps && result.steps.length > 0
        ? { steps: result.steps }
        : {};
    const timing = result.durationMs != null ? { durationMs: result.durationMs } : {};
    if (result.error !== undefined) {
      return {
        name: result.evalCase.name,
        passed: false,
        failures: [result.error],
        ...trace,
        ...timing,
      };
    }
    const hasTrace = Boolean(result.steps && result.steps.length > 0);
    return {
      ...scoreCase(result.evalCase, result.output ?? ''),
      ...(hasTrace && result.output !== undefined ? { output: result.output } : {}),
      ...trace,
      ...timing,
    };
  });
  return {
    status: scores.every((score) => score.passed) ? 'passed' : 'failed',
    scores,
  };
}
