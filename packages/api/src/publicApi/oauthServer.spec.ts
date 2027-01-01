import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import {
  createMemoryOAuthTokenStore,
  createOAuthServer,
  createRedisOAuthTokenStore,
  type OAuthClientRecord,
  type OAuthRedisClient,
} from './oauthServer';

function mockResponse() {
  const state = {
    statusCode: 200,
    body: undefined as Record<string, unknown> | undefined,
    headers: {} as Record<string, string>,
    redirectTo: undefined as string | undefined,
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
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
    redirect(statusOrUrl: number | string, maybeUrl?: string) {
      if (typeof statusOrUrl === 'number') {
        state.statusCode = statusOrUrl;
        state.redirectTo = maybeUrl;
      } else {
        state.statusCode = 302;
        state.redirectTo = statusOrUrl;
      }
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

const CLIENT: OAuthClientRecord = {
  clientId: 'bz_oauth_client',
  userId: 'user-1',
  name: 'Docs app',
  scopes: ['chat', 'models'],
  redirectUris: ['https://client.example.com/callback'],
  tenantId: 'tenant-a',
};

function server(overrides: Partial<Parameters<typeof createOAuthServer>[0]> = {}) {
  const verifyClient = jest.fn(async (clientId: string, secret?: string) =>
    clientId === CLIENT.clientId && (secret === undefined || secret === 'top-secret')
      ? CLIENT
      : null,
  );
  const instance = createOAuthServer({
    verifyClient,
    store: createMemoryOAuthTokenStore(),
    now: () => Date.now(),
    ...overrides,
  });
  return { instance, verifyClient };
}

function authorizeRequest(body: Record<string, unknown>) {
  return {
    method: 'POST',
    user: { id: 'user-1', tenantId: 'tenant-a' },
    body,
    query: {},
    headers: {},
  } as unknown as Request;
}

describe('publicApi OAuth authorization-code + PKCE server', () => {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  it('requires consent and issues a single-use code bound to client, redirect and PKCE', async () => {
    const { instance } = server();
    const consent = mockResponse();
    await instance.authorize(
      authorizeRequest({
        client_id: CLIENT.clientId,
        redirect_uri: CLIENT.redirectUris![0],
        response_type: 'code',
        scope: 'chat',
        state: 's1',
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }),
      consent.res,
    );
    expect(consent.state.statusCode).toBe(200);
    expect(consent.state.body).toMatchObject({
      consent_required: true,
      client: { client_id: CLIENT.clientId },
      scopes: ['chat'],
      state: 's1',
    });

    const approved = mockResponse();
    await instance.authorize(
      authorizeRequest({
        client_id: CLIENT.clientId,
        redirect_uri: CLIENT.redirectUris![0],
        response_type: 'code',
        scope: 'chat',
        state: 's1',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        approve: true,
      }),
      approved.res,
    );
    expect(approved.state.statusCode).toBe(302);
    const url = new URL(approved.state.redirectTo!);
    expect(url.origin + url.pathname).toBe(CLIENT.redirectUris![0]);
    expect(url.searchParams.get('state')).toBe('s1');
    const code = url.searchParams.get('code')!;
    expect(code.startsWith('bz_oc_')).toBe(true);

    const exchange = mockResponse();
    await instance.token(
      {
        body: {
          grant_type: 'authorization_code',
          client_id: CLIENT.clientId,
          client_secret: 'top-secret',
          code,
          redirect_uri: CLIENT.redirectUris![0],
          code_verifier: verifier,
        },
        headers: {},
      } as unknown as Request,
      exchange.res,
    );
    expect(exchange.state.statusCode).toBe(200);
    const tokens = exchange.state.body as Record<string, string>;
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.access_token.startsWith('bz_oa_')).toBe(true);
    expect(tokens.refresh_token.startsWith('bz_or_')).toBe(true);
    expect(tokens.scope).toBe('chat');

    const validation = await instance.verifyAccessToken(tokens.access_token);
    expect(validation).toEqual({
      userId: 'user-1',
      keyId: `oauth:${CLIENT.clientId}`,
      scopes: ['chat'],
    });
    await expect(instance.verifyAccessToken('bz_oa_bogus')).resolves.toBeNull();

    // Code is single-use.
    const replay = mockResponse();
    await instance.token(
      {
        body: {
          grant_type: 'authorization_code',
          client_id: CLIENT.clientId,
          client_secret: 'top-secret',
          code,
          redirect_uri: CLIENT.redirectUris![0],
          code_verifier: verifier,
        },
        headers: {},
      } as unknown as Request,
      replay.res,
    );
    expect(replay.state.statusCode).toBe(400);
    expect(replay.state.body?.error).toBe('invalid_grant');
  });

  it('rejects bad PKCE verifiers, bad secrets, unregistered redirects and foreign clients', async () => {
    const { instance } = server();
    const approved = mockResponse();
    await instance.authorize(
      authorizeRequest({
        client_id: CLIENT.clientId,
        redirect_uri: CLIENT.redirectUris![0],
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        approve: true,
      }),
      approved.res,
    );
    const code = new URL(approved.state.redirectTo!).searchParams.get('code')!;

    const wrongVerifier = mockResponse();
    await instance.token(
      {
        body: {
          grant_type: 'authorization_code',
          client_id: CLIENT.clientId,
          client_secret: 'top-secret',
          code,
          redirect_uri: CLIENT.redirectUris![0],
          code_verifier: 'wrong-verifier',
        },
        headers: {},
      } as unknown as Request,
      wrongVerifier.res,
    );
    expect(wrongVerifier.state.statusCode).toBe(400);
    expect(wrongVerifier.state.body?.error).toBe('invalid_grant');

    const badSecret = mockResponse();
    await instance.token(
      {
        body: { grant_type: 'refresh_token', refresh_token: 'x' },
        headers: {
          authorization: `Basic ${Buffer.from('bz_oauth_client:wrong').toString('base64')}`,
        },
      } as unknown as Request,
      badSecret.res,
    );
    expect(badSecret.state.statusCode).toBe(401);

    const badRedirect = mockResponse();
    await instance.authorize(
      authorizeRequest({
        client_id: CLIENT.clientId,
        redirect_uri: 'https://evil.example.com/callback',
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        approve: true,
      }),
      badRedirect.res,
    );
    expect(badRedirect.state.statusCode).toBe(400);

    const foreignUser = mockResponse();
    await instance.authorize(
      {
        method: 'POST',
        user: { id: 'other-user' },
        body: {
          client_id: CLIENT.clientId,
          redirect_uri: CLIENT.redirectUris![0],
          response_type: 'code',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          approve: true,
        },
        query: {},
        headers: {},
      } as unknown as Request,
      foreignUser.res,
    );
    expect(foreignUser.state.statusCode).toBe(403);

    const noPkce = mockResponse();
    await instance.authorize(
      authorizeRequest({
        client_id: CLIENT.clientId,
        redirect_uri: CLIENT.redirectUris![0],
        response_type: 'code',
        approve: true,
      }),
      noPkce.res,
    );
    expect(noPkce.state.statusCode).toBe(400);
  });

  it('rotates refresh tokens and rejects reuse', async () => {
    const { instance } = server();
    const approved = mockResponse();
    await instance.authorize(
      authorizeRequest({
        client_id: CLIENT.clientId,
        redirect_uri: CLIENT.redirectUris![0],
        response_type: 'code',
        scope: 'models',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        approve: true,
      }),
      approved.res,
    );
    const code = new URL(approved.state.redirectTo!).searchParams.get('code')!;
    const exchange = mockResponse();
    await instance.token(
      {
        body: {
          grant_type: 'authorization_code',
          client_id: CLIENT.clientId,
          client_secret: 'top-secret',
          code,
          redirect_uri: CLIENT.redirectUris![0],
          code_verifier: verifier,
        },
        headers: {},
      } as unknown as Request,
      exchange.res,
    );
    const refreshToken = (exchange.state.body as Record<string, string>).refresh_token;

    const refreshed = mockResponse();
    await instance.token(
      {
        body: {
          grant_type: 'refresh_token',
          client_id: CLIENT.clientId,
          client_secret: 'top-secret',
          refresh_token: refreshToken,
        },
        headers: {},
      } as unknown as Request,
      refreshed.res,
    );
    expect(refreshed.state.statusCode).toBe(200);
    expect((refreshed.state.body as Record<string, string>).refresh_token).not.toBe(refreshToken);

    const reused = mockResponse();
    await instance.token(
      {
        body: {
          grant_type: 'refresh_token',
          client_id: CLIENT.clientId,
          client_secret: 'top-secret',
          refresh_token: refreshToken,
        },
        headers: {},
      } as unknown as Request,
      reused.res,
    );
    expect(reused.state.statusCode).toBe(400);
  });

  describe('shared Redis token store', () => {
    function fakeRedis(): OAuthRedisClient & { data: Map<string, string> } {
      const data = new Map<string, string>();
      return {
        data,
        async get(key) {
          return data.get(key) ?? null;
        },
        async set(key, value) {
          data.set(key, value);
          return 'OK';
        },
        async del(key) {
          return data.delete(key) ? 1 : 0;
        },
        async eval(_script, _numKeys, key) {
          const value = data.get(String(key)) ?? null;
          if (value != null) {
            data.delete(String(key));
          }
          return value;
        },
      };
    }

    it('shares codes and tokens across server instances and consumes single-use', async () => {
      const redis = fakeRedis();
      const storeA = createRedisOAuthTokenStore(redis);
      const storeB = createRedisOAuthTokenStore(redis);
      const serverA = createOAuthServer({
        verifyClient: async (id, s) =>
          id === CLIENT.clientId && (s === undefined || s === 'top-secret') ? CLIENT : null,
        store: storeA,
      });
      const serverB = createOAuthServer({
        verifyClient: async (id, s) =>
          id === CLIENT.clientId && (s === undefined || s === 'top-secret') ? CLIENT : null,
        store: storeB,
      });

      const approved = mockResponse();
      await serverA.authorize(
        authorizeRequest({
          client_id: CLIENT.clientId,
          redirect_uri: CLIENT.redirectUris![0],
          response_type: 'code',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          approve: true,
        }),
        approved.res,
      );
      const code = new URL(approved.state.redirectTo!).searchParams.get('code')!;
      expect([...redis.data.keys()].some((key) => key.includes(':code:'))).toBe(true);

      const exchange = mockResponse();
      await serverB.token(
        {
          body: {
            grant_type: 'authorization_code',
            client_id: CLIENT.clientId,
            client_secret: 'top-secret',
            code,
            redirect_uri: CLIENT.redirectUris![0],
            code_verifier: verifier,
          },
          headers: {},
        } as unknown as Request,
        exchange.res,
      );
      expect(exchange.state.statusCode).toBe(200);
      const tokens = exchange.state.body as Record<string, string>;
      await expect(serverA.verifyAccessToken(tokens.access_token)).resolves.toEqual({
        userId: 'user-1',
        keyId: `oauth:${CLIENT.clientId}`,
        scopes: ['chat', 'models'],
      });

      const replay = mockResponse();
      await serverB.token(
        {
          body: {
            grant_type: 'authorization_code',
            client_id: CLIENT.clientId,
            client_secret: 'top-secret',
            code,
            redirect_uri: CLIENT.redirectUris![0],
            code_verifier: verifier,
          },
          headers: {},
        } as unknown as Request,
        replay.res,
      );
      expect(replay.state.statusCode).toBe(400);
      expect([...redis.data.keys()].some((key) => key.includes(':access:'))).toBe(true);
    });

    it('falls back to the in-memory store when Redis operations fail', async () => {
      const failing: OAuthRedisClient = {
        async get() {
          throw new Error('down');
        },
        async set() {
          throw new Error('down');
        },
        async del() {
          throw new Error('down');
        },
        async eval() {
          throw new Error('down');
        },
      };
      const store = createRedisOAuthTokenStore(failing);
      const now = Date.now();
      const record = {
        clientId: CLIENT.clientId,
        userId: 'user-1',
        scopes: ['chat'],
        expiresAt: now + 60_000,
      };
      await store.saveCode(
        'code-1',
        {
          ...record,
          code: 'code-1',
          redirectUri: CLIENT.redirectUris![0],
          codeChallenge: challenge,
        },
        60_000,
      );
      await expect(store.consumeCode('code-1')).resolves.toMatchObject({ code: 'code-1' });
      await expect(store.consumeCode('code-1')).resolves.toBeNull();
    });

    it('returns the memory store when no Redis client is supplied', async () => {
      const store = createRedisOAuthTokenStore(null);
      const record = {
        code: 'c1',
        clientId: CLIENT.clientId,
        userId: 'user-1',
        scopes: ['chat'],
        redirectUri: CLIENT.redirectUris![0],
        codeChallenge: challenge,
        expiresAt: Date.now() + 60_000,
      };
      await store.saveCode('c1', record, 60_000);
      await expect(store.consumeCode('c1')).resolves.toEqual(record);
    });
  });
});
