import { randomUUID } from 'node:crypto';
import type {
  BrowserAction,
  BrowserAgentService,
  BrowserApproval,
  BrowserArtifactStore,
  BrowserEngine,
  BrowserEngineSession,
  BrowserLink,
  BrowserRunListParams,
  BrowserRunRecord,
  BrowserRunResults,
  BrowserRunStep,
  BrowserStepLog,
  BrowserStepResult,
  BrowserTable,
} from './types';
import type { BrowserAgentSettings } from './config';
import type { PolicyDeps } from './policy';
import {
  BrowserAbortError,
  BrowserAgentError,
  BrowserRunNotFoundError,
  BrowserRunStateError,
  BrowserStepNotFoundError,
  BrowserTimeoutError,
  BrowserUnavailableError,
  isBrowserAbortError,
} from './errors';
import { assertActionAllowed, checkUrlPolicy } from './policy';
import { createBrowserPlan } from './planner';

export interface BrowserAgentServiceDeps {
  store: import('./types').BrowserRunStore;
  engine: BrowserEngine;
  artifacts: BrowserArtifactStore;
  now?: () => Date;
  lookup?: PolicyDeps['lookup'];
}

const MAX_STEP_LOGS = 100;

function withId(run: BrowserRunRecord): BrowserRunRecord {
  const id = run.id ?? (run._id != null ? String(run._id) : undefined);
  return id !== undefined && id !== run.id ? { ...run, id } : run;
}

function appendLog(logs: BrowserStepLog[], entry: BrowserStepLog): BrowserStepLog[] {
  const next = [...logs, entry];
  return next.length > MAX_STEP_LOGS ? next.slice(next.length - MAX_STEP_LOGS) : next;
}

function truncateResult(result: BrowserStepResult, maxChars: number): BrowserStepResult {
  const out: BrowserStepResult = {};
  if (result.url !== undefined) {
    out.url = result.url;
  }
  if (result.title !== undefined) {
    out.title = result.title;
  }
  if (result.screenshotPath !== undefined) {
    out.screenshotPath = result.screenshotPath;
  }
  if (result.screenshotUrl !== undefined) {
    out.screenshotUrl = result.screenshotUrl;
  }
  if (result.text !== undefined) {
    out.text = result.text;
  }
  if (result.links !== undefined) {
    out.links = [...result.links];
  }
  if (result.tables !== undefined) {
    out.tables = [...result.tables];
  }
  if (result.tabs !== undefined) {
    out.tabs = [...result.tabs].slice(0, 50);
  }
  const size = () => JSON.stringify(out).length;
  if (out.text !== undefined && size() > maxChars) {
    const overflow = size() - maxChars;
    out.text = out.text.slice(0, Math.max(0, out.text.length - overflow - 16));
    if (out.text.length === 0) {
      delete out.text;
    }
  }
  while (size() > maxChars && out.links && out.links.length > 0) {
    out.links.pop();
  }
  if (out.links && out.links.length === 0) {
    delete out.links;
  }
  while (size() > maxChars && out.tables && out.tables.length > 0) {
    out.tables.pop();
  }
  if (out.tables && out.tables.length === 0) {
    delete out.tables;
  }
  while (size() > maxChars && out.tabs && out.tabs.length > 0) {
    out.tabs.pop();
  }
  if (out.tabs && out.tabs.length === 0) {
    delete out.tabs;
  }
  if (out.text !== undefined && size() > maxChars) {
    const overflow = size() - maxChars;
    out.text = out.text.slice(0, Math.max(0, out.text.length - overflow - 16));
    if (out.text.length === 0) {
      delete out.text;
    }
  }
  if (size() > maxChars) {
    delete out.text;
    delete out.links;
    delete out.tables;
    delete out.tabs;
  }
  return out;
}

function aggregateResults(steps: BrowserRunStep[], maxChars: number): BrowserRunResults {
  const texts: string[] = [];
  const links: BrowserLink[] = [];
  const tables: BrowserTable[] = [];
  const screenshots: string[] = [];
  let finalUrl: string | undefined;
  let title: string | undefined;
  for (const step of steps) {
    const result = step.result;
    if (!result) {
      continue;
    }
    if (result.url) {
      finalUrl = result.url;
    }
    if (result.title) {
      title = result.title;
    }
    if (result.text) {
      texts.push(result.text);
    }
    if (result.links) {
      links.push(...result.links);
    }
    if (result.tables) {
      tables.push(...result.tables);
    }
    if (result.screenshotUrl) {
      screenshots.push(result.screenshotUrl);
    }
  }
  const seen = new Set<string>();
  const uniqueLinks = links.filter((link) => {
    const key = `${link.href}\n${link.text}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  const aggregated: BrowserRunResults = {};
  const combinedText = texts.join('\n\n');
  if (combinedText) {
    aggregated.text = combinedText;
  }
  if (uniqueLinks.length > 0) {
    aggregated.links = uniqueLinks;
  }
  if (tables.length > 0) {
    aggregated.tables = tables;
  }
  if (screenshots.length > 0) {
    aggregated.screenshots = screenshots;
  }
  if (finalUrl) {
    aggregated.finalUrl = finalUrl;
  }
  if (title) {
    aggregated.title = title;
  }
  if (aggregated.text && aggregated.text.length > maxChars) {
    aggregated.text = aggregated.text.slice(0, maxChars);
  }
  while (
    aggregated.links &&
    aggregated.links.length > 0 &&
    JSON.stringify(aggregated).length > maxChars
  ) {
    aggregated.links.pop();
  }
  if (aggregated.links && aggregated.links.length === 0) {
    delete aggregated.links;
  }
  while (
    aggregated.tables &&
    aggregated.tables.length > 0 &&
    JSON.stringify(aggregated).length > maxChars
  ) {
    aggregated.tables.pop();
  }
  if (aggregated.tables && aggregated.tables.length === 0) {
    delete aggregated.tables;
  }
  return aggregated;
}

function executeWithLimits<T>(
  executor: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  externalSignal: AbortSignal | undefined,
  label: string,
): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let onExternalAbort: (() => void) | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new BrowserTimeoutError(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  const abortPromise = new Promise<never>((_, reject) => {
    if (!externalSignal) {
      return;
    }
    onExternalAbort = () => {
      controller.abort();
      reject(new BrowserAbortError());
    };
    if (externalSignal.aborted) {
      onExternalAbort();
      return;
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  });
  return Promise.race([
    Promise.resolve().then(() => executor(controller.signal)),
    timeoutPromise,
    abortPromise,
  ]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  });
}

export function createBrowserAgentService(deps: BrowserAgentServiceDeps): BrowserAgentService {
  const { store, engine, artifacts } = deps;
  const now = deps.now ?? (() => new Date());
  const policyDeps: PolicyDeps = deps.lookup ? { lookup: deps.lookup } : {};
  const sessions = new Map<string, BrowserEngineSession>();

  const keyOf = (userId: string, runId: string): string => `${userId}:${runId}`;

  async function closeSession(key: string): Promise<void> {
    const session = sessions.get(key);
    if (!session) {
      return;
    }
    sessions.delete(key);
    try {
      await session.close();
    } catch {
      /* closing an already-closed browser is best-effort */
    }
  }

  async function createRun(
    params: import('./types').BrowserCreateRunParams,
  ): Promise<BrowserRunRecord> {
    const { userId, settings } = params;
    const steps = createBrowserPlan(params, settings);
    for (const step of steps) {
      await assertActionAllowed(step.action, settings, policyDeps);
    }
    const run = await store.createBrowserRun({
      userId,
      goal: params.goal.trim(),
      startUrl: params.startUrl ? params.startUrl.trim() : null,
      steps,
    });
    return withId(run);
  }

  async function getRun(userId: string, runId: string): Promise<BrowserRunRecord | null> {
    const run = await store.getBrowserRun(userId, runId);
    return run ? withId(run) : null;
  }

  async function listRuns(
    userId: string,
    params?: BrowserRunListParams,
  ): Promise<BrowserRunRecord[]> {
    const runs = await store.listBrowserRuns(userId, params);
    return runs.map(withId);
  }

  async function approveRun(
    userId: string,
    runId: string,
    input?: { note?: string },
  ): Promise<BrowserRunRecord> {
    const approval: BrowserApproval = {
      id: randomUUID(),
      decision: 'approved',
      userId,
      at: now().toISOString(),
      note: input?.note ?? null,
    };
    const updated = await store.approveBrowserRun(userId, runId, approval);
    if (updated) {
      return withId(updated);
    }
    const existing = await store.getBrowserRun(userId, runId);
    if (!existing) {
      throw new BrowserRunNotFoundError();
    }
    throw new BrowserRunStateError(`Run is ${existing.status} and cannot be approved`);
  }

  async function rejectRun(
    userId: string,
    runId: string,
    input?: { note?: string },
  ): Promise<BrowserRunRecord> {
    const approval: BrowserApproval = {
      id: randomUUID(),
      decision: 'rejected',
      userId,
      at: now().toISOString(),
      note: input?.note ?? null,
    };
    const updated = await store.rejectBrowserRun(userId, runId, approval);
    if (updated) {
      return withId(updated);
    }
    const existing = await store.getBrowserRun(userId, runId);
    if (!existing) {
      throw new BrowserRunNotFoundError();
    }
    throw new BrowserRunStateError(`Run is ${existing.status} and cannot be rejected`);
  }

  async function cancelRun(
    userId: string,
    runId: string,
    reason?: string,
  ): Promise<BrowserRunRecord> {
    const cancelled = await store.cancelBrowserRun(userId, runId, reason);
    await closeSession(keyOf(userId, runId));
    if (cancelled) {
      return withId(cancelled);
    }
    const existing = await store.getBrowserRun(userId, runId);
    if (!existing) {
      throw new BrowserRunNotFoundError();
    }
    if (existing.status === 'cancelled') {
      return withId(existing);
    }
    throw new BrowserRunStateError(`Run is ${existing.status} and cannot be cancelled`);
  }

  async function failStepAndRun(input: {
    userId: string;
    runId: string;
    stepId: string;
    logs: BrowserStepLog[];
    error: string;
    startedAt: Date;
    status: 'failed' | 'cancelled';
  }): Promise<BrowserRunRecord | null> {
    const finishedAt = now();
    await store.updateBrowserRunStep({
      userId: input.userId,
      runId: input.runId,
      stepId: input.stepId,
      patch: {
        status: input.status,
        error: input.error,
        logs: input.logs,
        finishedAt,
        durationMs: Math.max(0, finishedAt.getTime() - input.startedAt.getTime()),
      },
    });
    const completed = await store.completeBrowserRun({
      userId: input.userId,
      runId: input.runId,
      status: input.status === 'cancelled' ? 'cancelled' : 'failed',
      error: input.error,
      finishedAt,
    });
    await closeSession(keyOf(input.userId, input.runId));
    return completed;
  }

  async function executeStep(
    params: import('./types').BrowserExecuteStepParams,
  ): Promise<BrowserRunRecord> {
    const { userId, runId, stepId, settings, signal } = params;
    const key = keyOf(userId, runId);
    let run = await store.getBrowserRun(userId, runId);
    if (!run) {
      throw new BrowserRunNotFoundError();
    }
    if (run.status === 'pending_approval') {
      throw new BrowserRunStateError('Run must be approved before executing steps');
    }
    if (run.status !== 'approved' && run.status !== 'running') {
      throw new BrowserRunStateError(`Run is ${run.status} and cannot execute steps`);
    }
    if (run.steps.length > settings.maxSteps) {
      throw new BrowserRunStateError(`Run exceeds the maximum of ${settings.maxSteps} steps`);
    }
    const step = run.steps.find((entry) => entry.id === stepId);
    if (!step) {
      throw new BrowserStepNotFoundError();
    }
    if (step.status === 'completed') {
      throw new BrowserRunStateError('Step is already completed');
    }
    if (step.status === 'running') {
      throw new BrowserRunStateError('Step is already running');
    }
    if (step.status === 'cancelled') {
      throw new BrowserRunStateError('Step was cancelled');
    }

    let logs: BrowserStepLog[] = Array.isArray(step.logs) ? [...step.logs] : [];
    const addLog = (level: BrowserStepLog['level'], message: string): void => {
      logs = appendLog(logs, { at: now().toISOString(), level, message });
    };

    const policyStartedAt = now();
    try {
      await assertActionAllowed(step.action, settings, policyDeps);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Action blocked by policy';
      addLog('error', message);
      await failStepAndRun({
        userId,
        runId,
        stepId,
        logs,
        error: message,
        startedAt: policyStartedAt,
        status: 'failed',
      });
      throw error;
    }

    const marked = await store.markBrowserRunRunning(userId, runId);
    if (!marked) {
      const latest = await store.getBrowserRun(userId, runId);
      if (!latest) {
        throw new BrowserRunNotFoundError();
      }
      throw new BrowserRunStateError(`Run is ${latest.status} and cannot execute steps`);
    }
    run = marked;
    const runStartedAt = run.startedAt ? new Date(run.startedAt) : now();
    const elapsedBefore = Math.max(0, now().getTime() - runStartedAt.getTime());
    if (elapsedBefore >= settings.runTimeoutMs) {
      const error = new BrowserTimeoutError(`Run timed out after ${settings.runTimeoutMs}ms`);
      addLog('error', error.message);
      const finishedAt = now();
      await store.updateBrowserRunStep({
        userId,
        runId,
        stepId,
        patch: { status: 'failed', error: error.message, logs, finishedAt },
      });
      await store.completeBrowserRun({
        userId,
        runId,
        status: 'failed',
        error: error.message,
        finishedAt,
      });
      await closeSession(key);
      throw error;
    }

    const stepStartedAt = now();
    addLog('info', `Executing ${step.action.type}`);
    const started = await store.updateBrowserRunStep({
      userId,
      runId,
      stepId,
      patch: {
        status: 'running',
        startedAt: stepStartedAt,
        finishedAt: null,
        durationMs: null,
        error: null,
        logs,
      },
    });
    if (!started) {
      throw new BrowserRunStateError('Run state changed before the step started');
    }

    let session = sessions.get(key);
    if (!session) {
      try {
        session = await engine.launch({
          settings,
          checkUrl: async (url: string) => {
            const result = await checkUrlPolicy(url, settings, policyDeps);
            return result.allowed ? { allowed: true } : { allowed: false, reason: result.error };
          },
        });
        sessions.set(key, session);
      } catch (error) {
        const unavailable =
          error instanceof BrowserUnavailableError
            ? error
            : new BrowserUnavailableError(
                error instanceof Error ? error.message : 'Browser engine unavailable',
              );
        addLog('error', unavailable.message);
        await failStepAndRun({
          userId,
          runId,
          stepId,
          logs,
          error: unavailable.message,
          startedAt: stepStartedAt,
          status: 'failed',
        });
        throw unavailable;
      }
    }

    const remainingTimeoutMs = Math.max(
      100,
      Math.min(settings.stepTimeoutMs, settings.runTimeoutMs - elapsedBefore),
    );
    let executionResult: import('./types').BrowserEngineExecutionResult;
    try {
      const activeSession = session;
      executionResult = await executeWithLimits(
        (actionSignal) =>
          activeSession.execute(step.action as BrowserAction, {
            signal: actionSignal,
            timeoutMs: remainingTimeoutMs,
          }),
        remainingTimeoutMs,
        signal,
        step.action.type,
      );
    } catch (error) {
      const aborted = isBrowserAbortError(error) || signal?.aborted === true;
      const message = error instanceof Error ? error.message : 'Browser action failed';
      addLog('error', message);
      await failStepAndRun({
        userId,
        runId,
        stepId,
        logs,
        error: message,
        startedAt: stepStartedAt,
        status: aborted ? 'cancelled' : 'failed',
      });
      if (aborted && !(error instanceof BrowserAbortError)) {
        throw new BrowserAbortError(message);
      }
      throw error;
    }

    const finishedAt = now();
    const stepResult: BrowserStepResult = {};
    if (executionResult.url !== undefined) {
      stepResult.url = executionResult.url;
    }
    if (executionResult.title !== undefined) {
      stepResult.title = executionResult.title;
    }
    if (executionResult.text !== undefined) {
      stepResult.text = executionResult.text;
    }
    if (executionResult.links !== undefined) {
      stepResult.links = executionResult.links;
    }
    if (executionResult.tables !== undefined) {
      stepResult.tables = executionResult.tables;
    }
    if (executionResult.tabs !== undefined) {
      stepResult.tabs = executionResult.tabs;
    }
    if (executionResult.screenshot) {
      try {
        const saved = await artifacts.saveScreenshot({
          runId,
          stepId,
          data: executionResult.screenshot,
          dir: settings.screenshotDir,
        });
        stepResult.screenshotPath = saved.path;
        stepResult.screenshotUrl = `/api/browser-agent/runs/${encodeURIComponent(
          runId,
        )}/steps/${encodeURIComponent(stepId)}/screenshot`;
        addLog('info', `Screenshot saved: ${saved.path}`);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to store screenshot artifact';
        addLog('error', message);
        const failure = new BrowserAgentError(
          `Failed to store screenshot: ${message}`,
          'artifact_write_failed',
          500,
        );
        await failStepAndRun({
          userId,
          runId,
          stepId,
          logs,
          error: failure.message,
          startedAt: stepStartedAt,
          status: 'failed',
        });
        throw failure;
      }
    }

    const capped = truncateResult(stepResult, settings.maxOutputChars);
    addLog('info', `${step.action.type} completed`);
    const updatedStepRun = await store.updateBrowserRunStep({
      userId,
      runId,
      stepId,
      patch: {
        status: 'completed',
        result: capped,
        error: null,
        logs,
        finishedAt,
        durationMs: Math.max(0, finishedAt.getTime() - stepStartedAt.getTime()),
      },
    });
    const latest = updatedStepRun ?? (await store.getBrowserRun(userId, runId));
    if (!latest) {
      await closeSession(key);
      throw new BrowserRunNotFoundError();
    }
    const hasPending = latest.steps.some(
      (entry) => entry.status === 'pending' || entry.status === 'running',
    );
    if (hasPending) {
      return withId(latest);
    }
    const results = aggregateResults(latest.steps, settings.maxOutputChars);
    const completed = await store.completeBrowserRun({
      userId,
      runId,
      status: 'completed',
      results,
      error: null,
      finishedAt,
    });
    await closeSession(key);
    return withId(completed ?? latest);
  }

  async function getScreenshot(
    userId: string,
    runId: string,
    stepId: string,
    settings: BrowserAgentSettings,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const run = await store.getBrowserRun(userId, runId);
    if (!run) {
      throw new BrowserRunNotFoundError();
    }
    const step = run.steps.find((entry) => entry.id === stepId);
    if (!step) {
      throw new BrowserStepNotFoundError();
    }
    const screenshotPath = step.result?.screenshotPath;
    if (!screenshotPath) {
      throw new BrowserRunNotFoundError('Screenshot not found', 'screenshot_not_found');
    }
    const buffer = await artifacts.readScreenshot(screenshotPath, { dir: settings.screenshotDir });
    if (!buffer) {
      throw new BrowserRunNotFoundError('Screenshot file not found', 'screenshot_not_found');
    }
    return { buffer, contentType: 'image/png' };
  }

  async function getStatus(settings: BrowserAgentSettings) {
    let engineAvailable = false;
    try {
      engineAvailable = await engine.isAvailable();
    } catch {
      engineAvailable = false;
    }
    return {
      enabled: settings.enabled,
      allowedOrigins: settings.allowedOrigins,
      allowPrivateNetwork: settings.allowPrivateNetwork,
      maxSteps: settings.maxSteps,
      stepTimeoutMs: settings.stepTimeoutMs,
      runTimeoutMs: settings.runTimeoutMs,
      maxOutputChars: settings.maxOutputChars,
      engineAvailable,
    };
  }

  return {
    createRun,
    getRun,
    listRuns,
    approveRun,
    rejectRun,
    cancelRun,
    executeStep,
    getScreenshot,
    getStatus,
  };
}

export { aggregateResults, truncateResult };
