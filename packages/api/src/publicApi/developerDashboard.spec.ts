import type { Request, Response } from 'express';
import { createOAuthClientHandlers } from './oauthClients';
import { createRequestLogHandlers } from './requestLogs';

function mockResponse() {
  const state: { statusCode: number; body: Record<string, unknown> | undefined } = {
    statusCode: 200,
    body: undefined,
  };
  const res = {
    status(statusCode: number) {
      state.statusCode = statusCode;
      return res;
    },
    json(body: Record<string, unknown>) {
      state.body = body;
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

function req(overrides: Record<string, unknown> = {}): Request {
  return {
    user: { id: 'user-1', tenantId: 'tenant-a' },
    body: {},
    params: {},
    query: {},
    ...overrides,
  } as unknown as Request;
}

describe('developer OAuth client handlers', () => {
  function deps() {
    return {
      createOAuthClient: jest.fn().mockResolvedValue({
        id: 'oc-1',
        name: 'Docs app',
        clientId: 'bz_oauth_abc',
        clientSecret: 'bz_oauth_secret_full',
        secretPrefix: 'bz_oauth_secret_123456',
        scopes: ['chat', 'models'],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
      listOAuthClients: jest.fn().mockResolvedValue([
        {
          id: 'oc-1',
          name: 'Docs app',
          clientId: 'bz_oauth_abc',
          secretPrefix: 'bz_oauth_secret_123456',
          scopes: ['chat'],
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      ]),
      revokeOAuthClient: jest.fn().mockResolvedValue({
        id: 'oc-1',
        name: 'Docs app',
        clientId: 'bz_oauth_abc',
        secretPrefix: 'bz_oauth_secret_123456',
        scopes: ['chat'],
        revokedAt: new Date('2026-01-02T00:00:00.000Z'),
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    };
  }

  it('lists the caller OAuth clients without secrets', async () => {
    const handlers = createOAuthClientHandlers(deps());
    const { res, state } = mockResponse();
    await handlers.list(req(), res);
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({
      clients: [expect.objectContaining({ clientId: 'bz_oauth_abc' })],
    });
    expect(JSON.stringify(state.body)).not.toContain('secretHash');
  });

  it('creates an OAuth client with validated scopes and returns the secret once', async () => {
    const d = deps();
    const handlers = createOAuthClientHandlers(d);
    const { res, state } = mockResponse();
    await handlers.create(req({ body: { name: ' Docs app ', scopes: ['chat', 'models'] } }), res);
    expect(d.createOAuthClient).toHaveBeenCalledWith({
      userId: 'user-1',
      name: 'Docs app',
      scopes: ['chat', 'models'],
      tenantId: 'tenant-a',
    });
    expect(state.statusCode).toBe(201);
    expect((state.body as { client: { clientSecret: string } }).client.clientSecret).toBe(
      'bz_oauth_secret_full',
    );
  });

  it.each([
    [{ name: '', scopes: ['chat'] }],
    [{ name: 'App', scopes: [] }],
    [{ name: 'App', scopes: ['not-a-scope'] }],
  ])('rejects invalid create payload %p', async (body) => {
    const d = deps();
    const handlers = createOAuthClientHandlers(d);
    const { res, state } = mockResponse();
    await handlers.create(req({ body }), res);
    expect(d.createOAuthClient).not.toHaveBeenCalled();
    expect(state.statusCode).toBe(400);
  });

  it('revokes an owned client and returns 404 for an unknown id', async () => {
    const d = deps();
    const handlers = createOAuthClientHandlers(d);
    const ok = mockResponse();
    await handlers.revoke(req({ params: { id: 'oc-1' } }), ok.res);
    expect(d.revokeOAuthClient).toHaveBeenCalledWith('oc-1', 'user-1');
    expect(ok.state.statusCode).toBe(200);
    expect(ok.state.body).toMatchObject({ client: { revokedAt: expect.anything() } });

    d.revokeOAuthClient.mockResolvedValueOnce(null);
    const missing = mockResponse();
    await handlers.revoke(req({ params: { id: 'missing' } }), missing.res);
    expect(missing.state.statusCode).toBe(404);
  });

  it('requires authentication', async () => {
    const handlers = createOAuthClientHandlers(deps());
    const { res, state } = mockResponse();
    await handlers.list(req({ user: undefined }), res);
    expect(state.statusCode).toBe(401);
  });
});

describe('developer request-log handlers', () => {
  const records = Array.from({ length: 60 }, (_, index) => ({
    _id: `id-${index}`,
    key: 'public_api.requests',
    value: 1,
    unit: 'requests',
    recordedAt: new Date('2026-01-01T00:00:00.000Z'),
    metadata: { index },
  }));

  it('returns a bounded newest-first slice from usage records', async () => {
    const listUsageRecords = jest.fn().mockResolvedValue(records);
    const handlers = createRequestLogHandlers({ listUsageRecords });
    const { res, state } = mockResponse();
    await handlers.list(req({ query: { limit: '10' } }), res);
    expect(listUsageRecords).toHaveBeenCalledWith({
      scope: 'user',
      userId: 'user-1',
      key: 'public_api.request_log',
      from: undefined,
      to: undefined,
      tenantId: 'tenant-a',
    });
    expect(state.statusCode).toBe(200);
    expect((state.body as { data: unknown[] }).data).toHaveLength(10);
    expect(state.body).toMatchObject({ limit: 10 });
  });

  it('defaults to 50 and rejects out-of-range limits and bad dates', async () => {
    const listUsageRecords = jest.fn().mockResolvedValue(records);
    const handlers = createRequestLogHandlers({ listUsageRecords });
    const defaults = mockResponse();
    await handlers.list(req(), defaults.res);
    expect(defaults.state.body).toMatchObject({ limit: 50 });
    expect((defaults.state.body as { data: unknown[] }).data).toHaveLength(50);

    for (const query of [{ limit: '0' }, { limit: '101' }, { limit: 'abc' }, { from: 'nope' }]) {
      const bad = mockResponse();
      await handlers.list(req({ query }), bad.res);
      expect(bad.state.statusCode).toBe(400);
    }
  });

  it('requires authentication', async () => {
    const handlers = createRequestLogHandlers({ listUsageRecords: jest.fn() });
    const { res, state } = mockResponse();
    await handlers.list(req({ user: undefined }), res);
    expect(state.statusCode).toBe(401);
  });

  it('pages with an opaque cursor and rejects malformed cursors (API-06)', async () => {
    const listUsageRecords = jest.fn().mockResolvedValue(records);
    const handlers = createRequestLogHandlers({ listUsageRecords });
    const first = mockResponse();
    await handlers.list(req({ query: { limit: '10' } }), first.res);
    const nextCursor = (first.state.body as { next_cursor: string | null }).next_cursor;
    expect(typeof nextCursor).toBe('string');
    expect(first.state.body).toMatchObject({ has_more: true });

    const second = mockResponse();
    await handlers.list(req({ query: { limit: '10', cursor: nextCursor } }), second.res);
    expect(second.state.statusCode).toBe(200);
    expect((second.state.body as { data: Array<{ id: string }> }).data[0].id).toBe('id-10');

    const bad = mockResponse();
    await handlers.list(req({ query: { cursor: 'not-a-cursor' } }), bad.res);
    expect(bad.state.statusCode).toBe(400);
  });
});
