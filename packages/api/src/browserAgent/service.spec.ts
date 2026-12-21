import type {
  BrowserAction,
  BrowserArtifactStore,
  BrowserEngine,
  BrowserEngineExecutionResult,
  BrowserEngineSession,
  BrowserRunRecord,
  BrowserRunStore,
  CompleteBrowserRunInput,
  UpdateBrowserRunStepInput,
} from './types';
import type { BrowserAgentSettings } from './config';
import {
  BrowserAbortError,
  BrowserPolicyError,
  BrowserRunNotFoundError,
  BrowserRunStateError,
  BrowserTimeoutError,
  BrowserUnavailableError,
} from './errors';
import { createBrowserAgentService } from './service';

function makeSettings(overrides: Partial<BrowserAgentSettings> = {}): BrowserAgentSettings {
  return {
    enabled: true,
    allowedOrigins: ['https://example.com'],
    allowPrivateNetwork: false,
    maxSteps: 10,
    stepTimeoutMs: 5000,
    runTimeoutMs: 60000,
    maxOutputChars: 20000,
    screenshotDir: '/tmp/browser-agent-test',
    headless: true,
    ...overrides,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createMemoryStore(): BrowserRunStore & { runs: Map<string, BrowserRunRecord> } {
  const runs = new Map<string, BrowserRunRecord>();
  let sequence = 0;

  return {
    runs,
    async createBrowserRun(input) {
      sequence += 1;
      const id = `run-${sequence}`;
      const now = new Date();
      const run: BrowserRunRecord = {
        _id: id,
        id,
        userId: input.userId,
        goal: input.goal,
        startUrl: input.startUrl ?? null,
        status: 'pending_approval',
        steps: input.steps.map((step) => ({
          ...step,
          status: 'pending',
          result: null,
          error: null,
          logs: [],
          startedAt: null,
          finishedAt: null,
          durationMs: null,
        })),
        approvals: [],
        results: null,
        error: null,
        startedAt: null,
        finishedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      runs.set(id, run);
      return clone(run);
    },
    async getBrowserRun(userId, runId) {
      const run = runs.get(runId);
      if (!run || run.userId !== userId) {
        return null;
      }
      return clone(run);
    },
    async listBrowserRuns(userId, params = {}) {
      const list = Array.from(runs.values())
        .filter((run) => run.userId === userId)
        .filter((run) => (params.status ? run.status === params.status : true))
        .sort((a, b) => Number(b.id!.split('-')[1]) - Number(a.id!.split('-')[1]));
      return clone(params.limit ? list.slice(0, params.limit) : list);
    },
    async markBrowserRunRunning(userId, runId) {
      const run = runs.get(runId);
      if (!run || run.userId !== userId) {
        return null;
      }
      if (run.status !== 'approved' && run.status !== 'running') {
        return null;
      }
      run.status = 'running';
      if (!run.startedAt) {
        run.startedAt = new Date();
      }
      return clone(run);
    },
    async approveBrowserRun(userId, runId, approval) {
      const run = runs.get(runId);
      if (!run || run.userId !== userId || run.status !== 'pending_approval') {
        return null;
      }
      run.status = 'approved';
      run.approvals = [...run.approvals, approval];
      return clone(run);
    },
    async rejectBrowserRun(userId, runId, approval) {
      const run = runs.get(runId);
      if (!run || run.userId !== userId || run.status !== 'pending_approval') {
        return null;
      }
      run.status = 'rejected';
      run.approvals = [...run.approvals, approval];
      run.error = approval.note ? `Rejected: ${approval.note}` : 'Rejected by user';
      run.finishedAt = new Date();
      return clone(run);
    },
    async cancelBrowserRun(userId, runId, reason) {
      const run = runs.get(runId);
      if (!run || run.userId !== userId) {
        return null;
      }
      if (!['pending_approval', 'approved', 'running'].includes(run.status)) {
        return null;
      }
      run.status = 'cancelled';
      run.error = reason ? `Cancelled: ${reason}` : 'Cancelled by user';
      run.finishedAt = new Date();
      return clone(run);
    },
    async updateBrowserRunStep(input: UpdateBrowserRunStepInput) {
      const run = runs.get(input.runId);
      if (!run || run.userId !== input.userId) {
        return null;
      }
      const step = run.steps.find((entry) => entry.id === input.stepId);
      if (!step) {
        return null;
      }
      const { patch } = input;
      if (patch.status !== undefined) {
        step.status = patch.status;
      }
      if (patch.result !== undefined) {
        step.result = patch.result;
      }
      if (patch.error !== undefined) {
        step.error = patch.error;
      }
      if (patch.logs !== undefined) {
        step.logs = patch.logs;
      }
      if (patch.startedAt !== undefined) {
        step.startedAt = patch.startedAt;
      }
      if (patch.finishedAt !== undefined) {
        step.finishedAt = patch.finishedAt;
      }
      if (patch.durationMs !== undefined) {
        step.durationMs = patch.durationMs;
      }
      return clone(run);
    },
    async completeBrowserRun(input: CompleteBrowserRunInput) {
      const run = runs.get(input.runId);
      if (!run || run.userId !== input.userId) {
        return null;
      }
      if (run.status === 'cancelled' || run.status === 'rejected') {
        return null;
      }
      run.status = input.status;
      run.error = input.error ?? null;
      run.finishedAt = input.finishedAt ?? new Date();
      if (input.results !== undefined) {
        run.results = input.results;
      }
      return clone(run);
    },
  };
}

function createMemoryArtifacts(): BrowserArtifactStore & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    async saveScreenshot({ runId, stepId, data }) {
      const path = `${runId}/${stepId}.png`;
      files.set(path, data);
      return { path };
    },
    async readScreenshot(path) {
      return files.get(path) ?? null;
    },
  };
}

interface MockEngineControls {
  engine: BrowserEngine;
  launch: jest.Mock;
  execute: jest.Mock;
  close: jest.Mock;
  isAvailable: jest.Mock;
}

function createMockEngine(
  handler?: (
    action: BrowserAction,
    options: { signal: AbortSignal; timeoutMs: number },
  ) => Promise<BrowserEngineExecutionResult>,
): MockEngineControls {
  const execute = jest.fn(
    handler ??
      (async (action: BrowserAction): Promise<BrowserEngineExecutionResult> => {
        if (action.type === 'navigate') {
          return { url: action.url, title: 'Example' };
        }
        if (action.type === 'extractText') {
          return { url: 'https://example.com', title: 'Example', text: 'Hello world' };
        }
        if (action.type === 'screenshot') {
          return {
            url: 'https://example.com',
            title: 'Example',
            screenshot: Buffer.from('png-bytes'),
          };
        }
        return { url: 'https://example.com', title: 'Example' };
      }),
  );
  const close = jest.fn(async () => {});
  const launch = jest.fn(async (): Promise<BrowserEngineSession> => ({ execute, close }));
  const isAvailable = jest.fn(async () => true);
  return {
    engine: { name: 'mock', isAvailable, launch },
    launch,
    execute,
    close,
    isAvailable,
  };
}

const USER = 'user-1';

describe('browser agent service', () => {
  it('creates a pending-approval plan and enforces the origin allowlist at plan time', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });

    const run = await service.createRun({
      userId: USER,
      settings: makeSettings(),
      goal: 'Read https://example.com page',
    });
    expect(run.status).toBe('pending_approval');
    expect(run.steps.map((step) => step.action.type)).toEqual(['navigate', 'extractText']);
    expect(run.steps.every((step) => step.status === 'pending')).toBe(true);

    await expect(
      service.createRun({
        userId: USER,
        settings: makeSettings(),
        goal: 'Read https://evil.test page',
      }),
    ).rejects.toBeInstanceOf(BrowserPolicyError);
    expect(store.runs.size).toBe(1);
  });

  it('refuses execution until the user approves the run', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    const run = await service.createRun({
      userId: USER,
      settings: makeSettings(),
      goal: 'Read https://example.com',
    });
    await expect(
      service.executeStep({
        userId: USER,
        runId: run.id!,
        stepId: 'step-1',
        settings: makeSettings(),
      }),
    ).rejects.toBeInstanceOf(BrowserRunStateError);
    expect(mock.launch).not.toHaveBeenCalled();
    expect(mock.execute).not.toHaveBeenCalled();

    const approved = await service.approveRun(USER, run.id!, { note: 'looks good' });
    expect(approved.status).toBe('approved');
    expect(approved.approvals).toHaveLength(1);
    expect(approved.approvals[0].decision).toBe('approved');
    await expect(service.approveRun(USER, run.id!)).rejects.toBeInstanceOf(BrowserRunStateError);
  });

  it('executes approved steps in order, records audit logs, aggregates results and closes the session', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    const artifacts = createMemoryArtifacts();
    const service = createBrowserAgentService({ store, engine: mock.engine, artifacts });
    const settings = makeSettings();
    const run = await service.createRun({
      userId: USER,
      settings,
      goal: 'Read https://example.com',
    });
    await service.approveRun(USER, run.id!);

    const afterFirst = await service.executeStep({
      userId: USER,
      runId: run.id!,
      stepId: 'step-1',
      settings,
    });
    expect(afterFirst.status).toBe('running');
    expect(afterFirst.steps[0].status).toBe('completed');
    expect(afterFirst.steps[0].result?.url).toBe('https://example.com');
    expect(
      afterFirst.steps[0].logs.some((entry) => entry.message.includes('Executing navigate')),
    ).toBe(true);
    expect(mock.launch).toHaveBeenCalledTimes(1);

    const afterSecond = await service.executeStep({
      userId: USER,
      runId: run.id!,
      stepId: 'step-2',
      settings,
    });
    expect(afterSecond.status).toBe('completed');
    expect(afterSecond.results?.text).toBe('Hello world');
    expect(afterSecond.results?.finalUrl).toBe('https://example.com');
    expect(afterSecond.results?.title).toBe('Example');
    expect(
      afterSecond.steps[1].logs.some((entry) => entry.message === 'extractText completed'),
    ).toBe(true);
    expect(mock.close).toHaveBeenCalledTimes(1);
    expect(mock.launch).toHaveBeenCalledTimes(1);

    await expect(
      service.executeStep({
        userId: USER,
        runId: run.id!,
        stepId: 'step-2',
        settings,
      }),
    ).rejects.toBeInstanceOf(BrowserRunStateError);
  });

  it('rejects runs and blocks execution; cancel is idempotent and blocks pending runs', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    const settings = makeSettings();
    const rejectedRun = await service.createRun({
      userId: USER,
      settings,
      goal: 'Read https://example.com',
    });
    const rejected = await service.rejectRun(USER, rejectedRun.id!, { note: 'not needed' });
    expect(rejected.status).toBe('rejected');
    expect(rejected.error).toContain('not needed');
    await expect(
      service.executeStep({
        userId: USER,
        runId: rejectedRun.id!,
        stepId: 'step-1',
        settings,
      }),
    ).rejects.toBeInstanceOf(BrowserRunStateError);

    const cancelledRun = await service.createRun({
      userId: USER,
      settings,
      goal: 'Read https://example.com',
    });
    const cancelled = await service.cancelRun(USER, cancelledRun.id!, 'stop');
    expect(cancelled.status).toBe('cancelled');
    const again = await service.cancelRun(USER, cancelledRun.id!, 'stop');
    expect(again.status).toBe('cancelled');
  });

  it('fails the run and step on timeout and closes the browser session', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine(() => new Promise(() => {}));
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    const settings = makeSettings({ stepTimeoutMs: 25 });
    const run = await service.createRun({
      userId: USER,
      settings,
      goal: 'Read https://example.com',
    });
    await service.approveRun(USER, run.id!);
    await expect(
      service.executeStep({
        userId: USER,
        runId: run.id!,
        stepId: 'step-1',
        settings,
      }),
    ).rejects.toBeInstanceOf(BrowserTimeoutError);
    const persisted = await service.getRun(USER, run.id!);
    expect(persisted?.status).toBe('failed');
    expect(persisted?.error).toContain('timed out');
    expect(persisted?.steps[0].status).toBe('failed');
    expect(mock.close).toHaveBeenCalledTimes(1);
  });

  it('reports a clear error when the browser engine or binary is unavailable', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    mock.launch.mockRejectedValue(
      new BrowserUnavailableError(
        'Browser binary unavailable. Install Chromium on the server with "npx playwright install chromium".',
      ),
    );
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    const settings = makeSettings();
    const run = await service.createRun({
      userId: USER,
      settings,
      goal: 'Read https://example.com',
    });
    await service.approveRun(USER, run.id!);
    await expect(
      service.executeStep({
        userId: USER,
        runId: run.id!,
        stepId: 'step-1',
        settings,
      }),
    ).rejects.toBeInstanceOf(BrowserUnavailableError);
    const persisted = await service.getRun(USER, run.id!);
    expect(persisted?.status).toBe('failed');
    expect(persisted?.error).toContain('playwright install chromium');
    expect(persisted?.steps[0].status).toBe('failed');
  });

  it('enforces the URL policy again at execution time and records the blocked step', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    const run = await service.createRun({
      userId: USER,
      settings: makeSettings(),
      goal: 'Read https://example.com',
    });
    await service.approveRun(USER, run.id!);
    await expect(
      service.executeStep({
        userId: USER,
        runId: run.id!,
        stepId: 'step-1',
        settings: makeSettings({ allowedOrigins: [] }),
      }),
    ).rejects.toBeInstanceOf(BrowserPolicyError);
    expect(mock.launch).not.toHaveBeenCalled();
    const persisted = await service.getRun(USER, run.id!);
    expect(persisted?.status).toBe('failed');
    expect(persisted?.steps[0].status).toBe('failed');
    expect(persisted?.steps[0].error).toContain('allowlist');
  });

  it('caps step output and aggregated results to maxOutputChars', async () => {
    const store = createMemoryStore();
    const hugeText = 'x'.repeat(5000);
    const links = Array.from({ length: 200 }, (_value, index) => ({
      text: `link-${index}`,
      href: `https://example.com/${index}`,
    }));
    const mock = createMockEngine(async (action) => {
      if (action.type === 'extractText') {
        return { url: 'https://example.com', title: 'Example', text: hugeText, links };
      }
      return { url: action.url ?? 'https://example.com', title: 'Example' };
    });
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    const settings = makeSettings({ maxOutputChars: 600 });
    const run = await service.createRun({
      userId: USER,
      settings,
      goal: 'Read https://example.com',
    });
    await service.approveRun(USER, run.id!);
    await service.executeStep({ userId: USER, runId: run.id!, stepId: 'step-1', settings });
    const finished = await service.executeStep({
      userId: USER,
      runId: run.id!,
      stepId: 'step-2',
      settings,
    });
    const stepResult = finished.steps[1].result!;
    expect(JSON.stringify(stepResult).length).toBeLessThanOrEqual(600);
    expect(stepResult.text?.length ?? 0).toBeLessThan(hugeText.length);
    expect(JSON.stringify(finished.results).length).toBeLessThanOrEqual(600);
  });

  it('stores screenshots as audit artifacts and serves them back by run/step ownership', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    const artifacts = createMemoryArtifacts();
    const service = createBrowserAgentService({ store, engine: mock.engine, artifacts });
    const settings = makeSettings();
    const run = await service.createRun({
      userId: USER,
      settings,
      goal: 'Take a screenshot of https://example.com',
    });
    expect(run.steps.map((step) => step.action.type)).toEqual(['navigate', 'screenshot']);
    await service.approveRun(USER, run.id!);
    await service.executeStep({ userId: USER, runId: run.id!, stepId: 'step-1', settings });
    const finished = await service.executeStep({
      userId: USER,
      runId: run.id!,
      stepId: 'step-2',
      settings,
    });
    const screenshotStep = finished.steps[1];
    expect(screenshotStep.result?.screenshotPath).toBe(`${run.id}/step-2.png`);
    expect(screenshotStep.result?.screenshotUrl).toBe(
      `/api/browser-agent/runs/${run.id}/steps/step-2/screenshot`,
    );
    expect(finished.results?.screenshots).toEqual([screenshotStep.result?.screenshotUrl]);
    const image = await service.getScreenshot(USER, run.id!, 'step-2', settings);
    expect(image.contentType).toBe('image/png');
    expect(image.buffer.toString()).toBe('png-bytes');
    await expect(
      service.getScreenshot('other-user', run.id!, 'step-2', settings),
    ).rejects.toBeInstanceOf(BrowserRunNotFoundError);
    await expect(service.getScreenshot(USER, run.id!, 'step-1', settings)).rejects.toBeInstanceOf(
      BrowserRunNotFoundError,
    );
  });

  it('cancels an in-flight step when the request aborts', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine(
      (_action, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    const settings = makeSettings();
    const run = await service.createRun({
      userId: USER,
      settings,
      goal: 'Read https://example.com',
    });
    await service.approveRun(USER, run.id!);
    const controller = new AbortController();
    const pending = service.executeStep({
      userId: USER,
      runId: run.id!,
      stepId: 'step-1',
      settings,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);
    await expect(pending).rejects.toBeInstanceOf(BrowserAbortError);
    const persisted = await service.getRun(USER, run.id!);
    expect(persisted?.status).toBe('cancelled');
    expect(persisted?.steps[0].status).toBe('cancelled');
  });

  it('lists runs scoped to the user and reports engine availability status', async () => {
    const store = createMemoryStore();
    const mock = createMockEngine();
    const service = createBrowserAgentService({
      store,
      engine: mock.engine,
      artifacts: createMemoryArtifacts(),
    });
    await service.createRun({
      userId: USER,
      settings: makeSettings(),
      goal: 'Read https://example.com',
    });
    await service.createRun({
      userId: 'user-2',
      settings: makeSettings(),
      goal: 'Read https://example.com',
    });
    const runs = await service.listRuns(USER);
    expect(runs).toHaveLength(1);
    expect(runs[0].userId).toBe(USER);
    const status = await service.getStatus(makeSettings());
    expect(status.engineAvailable).toBe(true);
    expect(status.allowedOrigins).toEqual(['https://example.com']);
    expect(status.allowPrivateNetwork).toBe(false);
  });
});
