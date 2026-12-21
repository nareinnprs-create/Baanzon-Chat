import type { Response } from 'express';
import type { BrowserAgentService, BrowserRunRecord } from './types';
import type { ServerRequest } from '~/types/http';
import {
  BrowserPolicyError,
  BrowserRunNotFoundError,
  BrowserRunStateError,
  BrowserTimeoutError,
  BrowserUnavailableError,
} from './errors';
import { createBrowserAgentHandlers } from './handlers';

interface MockResponse {
  res: Response;
  statusCode: number;
  body: unknown;
  headers: Record<string, string>;
  sent: unknown;
  closeListener?: () => void;
}

function mockResponse(): MockResponse {
  const state: MockResponse = {
    res: undefined as unknown as Response,
    statusCode: 200,
    body: undefined,
    headers: {},
    sent: undefined,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: unknown) {
      state.body = value;
      return res;
    },
    send(value: unknown) {
      state.sent = value;
      return res;
    },
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
    on(event: string, listener: () => void) {
      if (event === 'close') {
        state.closeListener = listener;
      }
      return res;
    },
    off(event: string, listener: () => void) {
      if (event === 'close' && state.closeListener === listener) {
        state.closeListener = undefined;
      }
      return res;
    },
  };
  state.res = res as unknown as Response;
  return state;
}

function makeRun(overrides: Partial<BrowserRunRecord> = {}): BrowserRunRecord {
  return {
    id: 'run-1',
    userId: 'user-1',
    goal: 'Read https://example.com',
    status: 'pending_approval',
    steps: [
      {
        id: 'step-1',
        index: 0,
        title: 'Navigate',
        action: { type: 'navigate', url: 'https://example.com' },
        status: 'pending',
        logs: [],
      },
    ],
    approvals: [],
    ...overrides,
  };
}

function makeRequest(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'user-1' },
    body: {},
    query: {},
    params: {},
    config: { config: {} },
    ...overrides,
  } as unknown as ServerRequest;
}

function createService(overrides: Partial<BrowserAgentService> = {}): BrowserAgentService {
  return {
    createRun: jest.fn(async () => makeRun()),
    getRun: jest.fn(async () => makeRun()),
    listRuns: jest.fn(async () => [makeRun()]),
    approveRun: jest.fn(async () => makeRun({ status: 'approved' })),
    rejectRun: jest.fn(async () => makeRun({ status: 'rejected' })),
    cancelRun: jest.fn(async () => makeRun({ status: 'cancelled' })),
    executeStep: jest.fn(async () => makeRun({ status: 'completed' })),
    getScreenshot: jest.fn(async () => ({
      buffer: Buffer.from('png'),
      contentType: 'image/png',
    })),
    getStatus: jest.fn(async () => ({
      enabled: true,
      allowedOrigins: ['https://example.com'],
      allowPrivateNetwork: false,
      maxSteps: 20,
      stepTimeoutMs: 15000,
      runTimeoutMs: 120000,
      maxOutputChars: 20000,
      engineAvailable: true,
    })),
    ...overrides,
  };
}

describe('browser agent handlers', () => {
  it('requires authentication and gates disabled deployments with 503', async () => {
    const service = createService();
    const handlers = createBrowserAgentHandlers({ service, env: {} });

    const unauth = mockResponse();
    await handlers.listRuns(makeRequest({ user: undefined }), unauth.res);
    expect(unauth.statusCode).toBe(401);

    const disabled = mockResponse();
    await handlers.listRuns(
      makeRequest({ config: { config: { browserAgent: { enabled: false } } } }),
      disabled.res,
    );
    expect(disabled.statusCode).toBe(503);
    expect(disabled.body).toEqual({
      error: 'browser_agent_unavailable',
      code: 'browser_agent_unavailable',
    });

    const statusRes = mockResponse();
    await handlers.getStatus(
      makeRequest({ config: { config: { browserAgent: { enabled: false } } } }),
      statusRes.res,
    );
    expect(statusRes.statusCode).toBe(200);
    expect(service.getStatus).toHaveBeenCalledTimes(1);
  });

  it('validates run payloads and passes resolved settings from config/env to the service', async () => {
    const service = createService();
    const handlers = createBrowserAgentHandlers({
      service,
      env: { BROWSER_AGENT_ALLOW_PRIVATE_NETWORK: 'true', BROWSER_AGENT_MAX_STEPS: '7' },
    });

    const invalid = mockResponse();
    await handlers.createRun(makeRequest({ body: { goal: '' } }), invalid.res);
    expect(invalid.statusCode).toBe(400);
    expect(service.createRun).not.toHaveBeenCalled();

    const valid = mockResponse();
    await handlers.createRun(
      makeRequest({
        body: {
          goal: 'Read https://example.com',
          startUrl: 'https://example.com',
          actions: [{ type: 'extractText' }],
        },
      }),
      valid.res,
    );
    expect(valid.statusCode).toBe(201);
    const args = (service.createRun as jest.Mock).mock.calls[0][0];
    expect(args.userId).toBe('user-1');
    expect(args.goal).toBe('Read https://example.com');
    expect(args.actions).toEqual([{ type: 'extractText' }]);
    expect(args.settings.allowPrivateNetwork).toBe(true);
    expect(args.settings.maxSteps).toBe(7);
  });

  it('maps domain errors onto HTTP statuses', async () => {
    const cases: Array<[Error, number, string]> = [
      [new BrowserPolicyError('blocked', 'origin_not_allowed'), 403, 'origin_not_allowed'],
      [new BrowserRunNotFoundError(), 404, 'run_not_found'],
      [new BrowserRunStateError('not approved'), 409, 'invalid_run_state'],
      [new BrowserTimeoutError(), 504, 'timeout'],
      [new BrowserUnavailableError('missing chromium'), 503, 'browser_unavailable'],
    ];
    for (const [error, status, code] of cases) {
      const service = createService({
        executeStep: jest.fn(async () => {
          throw error;
        }),
      });
      const handlers = createBrowserAgentHandlers({ service, env: {} });
      const res = mockResponse();
      await handlers.executeStep(
        makeRequest({ params: { id: 'run-1', stepId: 'step-1' } }),
        res.res,
      );
      expect(res.statusCode).toBe(status);
      expect(res.body).toEqual({ error: error.message, code });
    }
  });

  it('wires approve, reject, cancel, execute, screenshot and status endpoints', async () => {
    const service = createService();
    const handlers = createBrowserAgentHandlers({ service, env: {} });

    const list = mockResponse();
    await handlers.listRuns(makeRequest({ query: { limit: '5', status: 'completed' } }), list.res);
    expect(list.statusCode).toBe(200);
    expect(list.body).toEqual({ runs: [makeRun()] });
    expect(service.listRuns).toHaveBeenCalledWith('user-1', { limit: 5, status: 'completed' });

    const notFound = mockResponse();
    const missingService = createService({ getRun: jest.fn(async () => null) });
    await createBrowserAgentHandlers({ service: missingService, env: {} }).getRun(
      makeRequest({ params: { id: 'missing' } }),
      notFound.res,
    );
    expect(notFound.statusCode).toBe(404);

    const approved = mockResponse();
    await handlers.approveRun(
      makeRequest({ params: { id: 'run-1' }, body: { note: 'ok' } }),
      approved.res,
    );
    expect(approved.statusCode).toBe(200);
    expect(service.approveRun).toHaveBeenCalledWith('user-1', 'run-1', { note: 'ok' });

    const rejected = mockResponse();
    await handlers.rejectRun(makeRequest({ params: { id: 'run-1' } }), rejected.res);
    expect(rejected.statusCode).toBe(200);
    expect(service.rejectRun).toHaveBeenCalledWith('user-1', 'run-1', {});

    const cancelled = mockResponse();
    await handlers.cancelRun(
      makeRequest({ params: { id: 'run-1' }, body: { reason: 'stop' } }),
      cancelled.res,
    );
    expect(cancelled.statusCode).toBe(200);
    expect(service.cancelRun).toHaveBeenCalledWith('user-1', 'run-1', 'stop');

    let resolveExecute: ((run: BrowserRunRecord) => void) | undefined;
    const executeService = createService({
      executeStep: jest.fn(
        () =>
          new Promise<BrowserRunRecord>((resolve) => {
            resolveExecute = resolve;
          }),
      ),
    });
    const executeHandlers = createBrowserAgentHandlers({ service: executeService, env: {} });
    const executed = mockResponse();
    const executePending = executeHandlers.executeStep(
      makeRequest({ params: { id: 'run-1', stepId: 'step-1' } }),
      executed.res,
    );
    const executeArgs = (executeService.executeStep as jest.Mock).mock.calls[0][0];
    expect(executeArgs.userId).toBe('user-1');
    expect(executeArgs.runId).toBe('run-1');
    expect(executeArgs.stepId).toBe('step-1');
    expect(executeArgs.signal).toBeInstanceOf(AbortSignal);
    executed.closeListener?.();
    expect(executeArgs.signal.aborted).toBe(true);
    resolveExecute?.(makeRun({ status: 'completed' }));
    await executePending;
    expect(executed.statusCode).toBe(200);

    const screenshot = mockResponse();
    await handlers.getScreenshot(
      makeRequest({ params: { id: 'run-1', stepId: 'step-2' } }),
      screenshot.res,
    );
    expect(screenshot.statusCode).toBe(200);
    expect(screenshot.headers['content-type']).toBe('image/png');
    expect(screenshot.sent).toEqual(Buffer.from('png'));

    const status = mockResponse();
    await handlers.getStatus(makeRequest(), status.res);
    expect(status.statusCode).toBe(200);
    expect((status.body as { engineAvailable: boolean }).engineAvailable).toBe(true);
  });
});
