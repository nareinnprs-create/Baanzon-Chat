import type { Response } from 'express';
import type { SchedulesHandlersDeps } from './handlers';
import type { ServerRequest } from '~/types';
import { createSchedulesHandlers } from './handlers';

function mockResponse() {
  const state: { statusCode: number; body: Record<string, unknown> | undefined } = {
    statusCode: 200,
    body: undefined,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(body: Record<string, unknown>) {
      state.body = body;
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

function makeDeps() {
  const methods = {
    getRecentRunsForUser: jest.fn().mockResolvedValue([
      {
        _id: 'run-1',
        scheduleId: 'sched-1',
        scheduledFor: new Date('2026-01-01T08:00:00.000Z'),
        firedAt: new Date('2026-01-01T08:00:02.000Z'),
        conversationId: 'conv-1',
        status: 'success',
        durationMs: 2000,
      },
      {
        _id: 'run-2',
        scheduleId: 'sched-1',
        scheduledFor: new Date('2026-01-02T08:00:00.000Z'),
        firedAt: new Date('2026-01-02T08:00:02.000Z'),
        status: 'error',
        error: 'Agent not accessible',
      },
    ]),
  };
  const deps = {
    methods,
    getLimits: jest.fn(),
    canViewAgent: jest.fn(),
    canUseProject: jest.fn(),
    filterOwnedFileIds: jest.fn(),
    markFilesUsed: jest.fn(),
    fireNow: jest.fn(),
    deleteSchedule: jest.fn(),
    isUserDeleting: jest.fn(),
  } as unknown as SchedulesHandlersDeps;
  return { deps, methods };
}

function request(query: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'user-1', role: 'USER' },
    params: {},
    body: {},
    query,
  } as unknown as ServerRequest;
}

describe('listScheduleRuns', () => {
  it('returns recent bounded run history for the authenticated user', async () => {
    const { deps, methods } = makeDeps();
    const handlers = createSchedulesHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.listScheduleRuns(request({ limit: '5' }), res);
    expect(methods.getRecentRunsForUser).toHaveBeenCalledWith('user-1', 5);
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({
      runs: [
        expect.objectContaining({
          id: 'run-1',
          scheduleId: 'sched-1',
          status: 'success',
          conversationId: 'conv-1',
        }),
        expect.objectContaining({ id: 'run-2', status: 'error', error: 'Agent not accessible' }),
      ],
    });
  });

  it('defaults to 20 and rejects limits outside 1..50', async () => {
    const { deps, methods } = makeDeps();
    const handlers = createSchedulesHandlers(deps);
    const ok = mockResponse();
    await handlers.listScheduleRuns(request(), ok.res);
    expect(methods.getRecentRunsForUser).toHaveBeenCalledWith('user-1', 20);

    for (const limit of ['0', '51', 'abc', '-1']) {
      const bad = mockResponse();
      await handlers.listScheduleRuns(request({ limit }), bad.res);
      expect(bad.state.statusCode).toBe(400);
    }
  });
});
