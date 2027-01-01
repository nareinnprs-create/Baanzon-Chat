import type { Response } from 'express';
import type { SessionDataSource } from './types';
import type { ServerRequest } from '~/types';
import { createSessionHandlers } from './handlers';

const SESSION_ID = '507f1f77bcf86cd799439011';

function mockResponse() {
  const state = { statusCode: 200, body: undefined as Record<string, unknown> | undefined };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

function request(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'user-1', tenantId: 'tenant-a' },
    params: {},
    query: {},
    body: {},
    ...overrides,
  } as unknown as ServerRequest;
}

function dataSource(): jest.Mocked<SessionDataSource> {
  return {
    listActiveSessions: jest.fn(),
    deleteSessionForUser: jest.fn(),
    deleteAllUserSessions: jest.fn(),
  };
}

describe('createSessionHandlers', () => {
  it('requires authentication for list/revoke/revokeAll', async () => {
    const handlers = createSessionHandlers(dataSource());
    const unauthenticated = request({ user: undefined });
    for (const action of ['list', 'revoke', 'revokeAll'] as const) {
      const { res, state } = mockResponse();
      await handlers[action](unauthenticated, res);
      expect(state.statusCode).toBe(401);
    }
  });

  it('lists only the authenticated user active sessions in a safe shape', async () => {
    const deps = dataSource();
    deps.listActiveSessions.mockResolvedValue([
      {
        _id: SESSION_ID,
        expiration: new Date('2026-12-31T00:00:00.000Z'),
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        lastSeenAt: new Date('2026-12-27T00:00:00.000Z'),
        tenantId: 'tenant-a',
      },
    ]);
    const handlers = createSessionHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.list(request(), res);
    expect(deps.listActiveSessions).toHaveBeenCalledWith('user-1');
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({
      sessions: [
        {
          id: SESSION_ID,
          createdAt: '2026-12-01T00:00:00.000Z',
          lastSeenAt: '2026-12-27T00:00:00.000Z',
          expiresAt: '2026-12-31T00:00:00.000Z',
          tenantId: 'tenant-a',
          current: false,
        },
      ],
    });
    expect(JSON.stringify(state.body)).not.toContain('refreshTokenHash');
  });

  it('revokes an owned session and returns 404 for unknown/foreign ones', async () => {
    const deps = dataSource();
    deps.deleteSessionForUser.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const handlers = createSessionHandlers(deps);

    const ok = mockResponse();
    await handlers.revoke(request({ params: { id: SESSION_ID } }), ok.res);
    expect(deps.deleteSessionForUser).toHaveBeenCalledWith('user-1', SESSION_ID);
    expect(ok.state.statusCode).toBe(200);
    expect(ok.state.body).toEqual({ revoked: true });

    const missing = mockResponse();
    await handlers.revoke(request({ params: { id: SESSION_ID } }), missing.res);
    expect(missing.state.statusCode).toBe(404);

    const invalid = mockResponse();
    await handlers.revoke(request({ params: { id: 'not-an-id' } }), invalid.res);
    expect(invalid.state.statusCode).toBe(400);
  });

  it('revokes all sessions for the authenticated user and bumps passwordVersion', async () => {
    const deps = dataSource();
    deps.bumpPasswordVersion = jest.fn(async () => true);
    deps.deleteAllUserSessions.mockResolvedValue({ deletedCount: 3 });
    const handlers = createSessionHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.revokeAll(request(), res);
    expect(deps.deleteAllUserSessions).toHaveBeenCalledWith('user-1');
    expect(deps.bumpPasswordVersion).toHaveBeenCalledWith('user-1');
    expect(state.body).toEqual({ revoked: 3 });
  });

  it('exposes device metadata and marks the current session (AUTH-04)', async () => {
    const deps = dataSource();
    deps.listActiveSessions.mockResolvedValue([
      {
        _id: SESSION_ID,
        expiration: new Date('2026-12-31T00:00:00.000Z'),
        deviceName: 'Chrome on Windows',
        userAgent: 'Mozilla/5.0',
        ipAddress: '203.0.113.5',
      },
    ]);
    const handlers = createSessionHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.list(request({ sessionId: SESSION_ID }), res);
    expect(state.body).toMatchObject({
      sessions: [
        expect.objectContaining({
          id: SESSION_ID,
          deviceName: 'Chrome on Windows',
          userAgent: 'Mozilla/5.0',
          ipAddress: '203.0.113.5',
          current: true,
        }),
      ],
    });
  });

  it('surfaces storage failures as 500', async () => {
    const deps = dataSource();
    deps.listActiveSessions.mockRejectedValue(new Error('boom'));
    const handlers = createSessionHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.list(request(), res);
    expect(state.statusCode).toBe(500);
  });
});
