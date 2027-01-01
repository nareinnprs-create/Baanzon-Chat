import type { Request, Response } from 'express';
import type {
  PasskeyCredentialRecord,
  PasskeyCredentialStore,
  PasskeyUser,
  PasskeyWebAuthn,
} from './passkeys';
import {
  createMemoryPasskeyChallengeStore,
  createMongoPasskeyCredentialStore,
  createPasskeyHandlers,
  getPasskeyStatus,
  PASSKEYS_REQUIRED_DEPENDENCY,
  PASSKEYS_UNAVAILABLE_BODY,
  resolvePasskeyConfig,
} from './passkeys';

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

function createStore(initial: PasskeyCredentialRecord[] = []): PasskeyCredentialStore & {
  rows: Map<string, PasskeyCredentialRecord>;
} {
  const rows = new Map(initial.map((row) => [row.id, { ...row }]));
  return {
    rows,
    listByUser(userId) {
      return [...rows.values()].filter((row) => row.userId === userId).map((row) => ({ ...row }));
    },
    getById(id) {
      const row = rows.get(id);
      return row ? { ...row } : null;
    },
    insert(record) {
      rows.set(record.id, { ...record });
    },
    updateCounter(id, counter, lastUsedAt) {
      const row = rows.get(id);
      if (row) {
        row.counter = counter;
        row.lastUsedAt = lastUsedAt;
      }
    },
  };
}

const CONFIG = {
  rpId: 'baanzonchat.opraiz.com',
  rpName: 'Baanzon Chat',
  origin: 'https://baanzonchat.opraiz.com',
};

function createFakeWebAuthn() {
  const calls: Record<string, Record<string, unknown>> = {};
  const webauthn: PasskeyWebAuthn = {
    async generateRegistrationOptions(options) {
      calls.registrationOptions = options;
      return { challenge: 'reg-challenge', rp: { id: CONFIG.rpId } };
    },
    async verifyRegistrationResponse(options) {
      calls.registrationVerify = options;
      return {
        verified: true,
        registrationInfo: {
          credential: {
            id: 'cred-1',
            publicKey: new Uint8Array([1, 2, 3, 4]),
            counter: 0,
            transports: ['internal'],
          },
          credentialDeviceType: 'singleDevice',
          credentialBackedUp: false,
        },
      };
    },
    async generateAuthenticationOptions(options) {
      calls.authenticationOptions = options;
      return { challenge: 'login-challenge', allowCredentials: options.allowCredentials };
    },
    async verifyAuthenticationResponse(options) {
      calls.authenticationVerify = options;
      return { verified: true, authenticationInfo: { newCounter: 5 } };
    },
  };
  return { webauthn, calls };
}

const USERS: Record<string, PasskeyUser> = {
  'user-1': { id: 'user-1', email: 'ada@example.com', username: 'ada', name: 'Ada' },
};

function fakeUsers() {
  return {
    findById: (id: string) => USERS[id] ?? null,
    findByEmail: (email: string) =>
      Object.values(USERS).find((user) => user.email === email.toLowerCase()) ?? null,
  };
}

describe('passkey fail-closed seam', () => {
  it('reports unavailable with the exact missing dependency', () => {
    const status = getPasskeyStatus({ webauthn: null, config: CONFIG });
    expect(status.available).toBe(false);
    expect(status.enabled).toBe(false);
    expect(status.reason).toBe('webauthn_dependency_missing');
    expect(status.requiredDependency).toBe(PASSKEYS_REQUIRED_DEPENDENCY);
  });

  it('reports unavailable when the dependency exists but RP config is missing', () => {
    const { webauthn } = createFakeWebAuthn();
    const status = getPasskeyStatus({ webauthn, config: null });
    expect(status).toMatchObject({
      available: false,
      enabled: false,
      reason: 'passkeys_not_configured',
    });
  });

  it('resolves RP config from PASSKEY_* or DOMAIN_CLIENT', () => {
    expect(resolvePasskeyConfig({})).toBeNull();
    expect(
      resolvePasskeyConfig({
        PASSKEY_RP_ID: 'chat.example.com',
        PASSKEY_ORIGIN: 'https://chat.example.com/',
      }),
    ).toEqual({
      rpId: 'chat.example.com',
      rpName: 'Baanzon Chat',
      origin: 'https://chat.example.com',
    });
    expect(resolvePasskeyConfig({ DOMAIN_CLIENT: 'https://chat.example.com/app' })).toMatchObject({
      rpId: 'chat.example.com',
      origin: 'https://chat.example.com',
    });
  });

  it('answers 200 with the honest status', () => {
    const handlers = createPasskeyHandlers({ webauthn: null, config: CONFIG });
    const { res, state } = mockResponse();
    handlers.getStatus({} as Request, res);
    expect(state.statusCode).toBe(200);
    expect(state.body).toMatchObject({
      available: false,
      reason: 'webauthn_dependency_missing',
      requiredDependency: '@simplewebauthn/server',
    });
  });

  it.each(['registerOptions', 'registerVerify', 'loginOptions', 'loginVerify'] as const)(
    '%s fails closed with 501 and never reports success',
    async (name) => {
      const handlers = createPasskeyHandlers({ webauthn: null, config: CONFIG });
      const { res, state } = mockResponse();
      await handlers[name]({ user: { id: 'user-1' } } as unknown as Request, res);
      expect(state.statusCode).toBe(501);
      expect(state.body).toEqual(PASSKEYS_UNAVAILABLE_BODY);
      expect(state.body).not.toHaveProperty('token');
      expect(state.body).not.toHaveProperty('verified', true);
    },
  );
});

describe('passkey registration and login', () => {
  it('registers a passkey and stores the credential with counter zero', async () => {
    const { webauthn, calls } = createFakeWebAuthn();
    const store = createStore();
    const challenges = createMemoryPasskeyChallengeStore();
    const handlers = createPasskeyHandlers({
      webauthn,
      config: CONFIG,
      store,
      challenges,
      users: fakeUsers(),
    });

    const optionsRes = mockResponse();
    await handlers.registerOptions(
      { user: { id: 'user-1', email: 'ada@example.com' } } as unknown as Request,
      optionsRes.res,
    );
    expect(optionsRes.state.statusCode).toBe(200);
    expect(optionsRes.state.body).toMatchObject({ challenge: 'reg-challenge' });
    expect(calls.registrationOptions).toMatchObject({
      rpID: CONFIG.rpId,
      userName: 'ada@example.com',
    });

    const verifyRes = mockResponse();
    await handlers.registerVerify(
      {
        user: { id: 'user-1' },
        body: { credential: { id: 'cred-1', response: {} } },
      } as unknown as Request,
      verifyRes.res,
    );
    expect(verifyRes.state.statusCode).toBe(200);
    expect(verifyRes.state.body).toEqual({ verified: true, credentialId: 'cred-1' });
    expect(store.rows.get('cred-1')).toMatchObject({
      id: 'cred-1',
      userId: 'user-1',
      publicKey: Buffer.from([1, 2, 3, 4]).toString('base64url'),
      counter: 0,
      transports: ['internal'],
      deviceType: 'singleDevice',
      backedUp: false,
    });

    // Challenge is single-use.
    const replay = mockResponse();
    await handlers.registerVerify(
      {
        user: { id: 'user-1' },
        body: { credential: { id: 'cred-2' } },
      } as unknown as Request,
      replay.res,
    );
    expect(replay.state.statusCode).toBe(400);
    expect(replay.state.body).toMatchObject({ code: 'PASSKEY_CHALLENGE_MISSING' });
  });

  it('logs in, advances the counter and rejects counter regression', async () => {
    const { webauthn, calls } = createFakeWebAuthn();
    const store = createStore([
      {
        id: 'cred-1',
        userId: 'user-1',
        publicKey: Buffer.from([1, 2, 3, 4]).toString('base64url'),
        counter: 2,
        createdAt: '2027-01-01T00:00:00.000Z',
      },
    ]);
    const challenges = createMemoryPasskeyChallengeStore();
    const onLoginVerified = jest.fn((_req, user, res: Response) =>
      res.status(200).json({ token: 'session-token', user: { id: user.id } }),
    );
    const handlers = createPasskeyHandlers({
      webauthn,
      config: CONFIG,
      store,
      challenges,
      users: fakeUsers(),
      onLoginVerified,
      now: () => new Date('2027-01-02T00:00:00.000Z'),
    });

    const optionsRes = mockResponse();
    await handlers.loginOptions(
      { body: { email: 'ADA@example.com' } } as unknown as Request,
      optionsRes.res,
    );
    expect(optionsRes.state.statusCode).toBe(200);
    expect(optionsRes.state.body).toMatchObject({ challenge: 'login-challenge' });
    expect(calls.authenticationOptions?.allowCredentials).toEqual([{ id: 'cred-1' }]);

    const verifyRes = mockResponse();
    await handlers.loginVerify(
      {
        body: { credential: { id: 'cred-1', response: {} } },
      } as unknown as Request,
      verifyRes.res,
    );
    expect(verifyRes.state.statusCode).toBe(200);
    expect(verifyRes.state.body).toMatchObject({ token: 'session-token', user: { id: 'user-1' } });
    expect(onLoginVerified).toHaveBeenCalledTimes(1);
    expect(store.rows.get('cred-1')).toMatchObject({
      counter: 5,
      lastUsedAt: '2027-01-02T00:00:00.000Z',
    });

    // Replay of the same counter (non-zero, did not advance) is rejected.
    await challenges.save('login:user-1', 'login-challenge', 60_000);
    const regression = mockResponse();
    webauthn.verifyAuthenticationResponse = async (options) => {
      calls.authenticationVerify = options;
      return { verified: true, authenticationInfo: { newCounter: 5 } };
    };
    await handlers.loginVerify(
      { body: { credential: { id: 'cred-1', response: {} } } } as unknown as Request,
      regression.res,
    );
    expect(regression.state.statusCode).toBe(401);
    expect(regression.state.body).toMatchObject({ code: 'PASSKEY_COUNTER_REGRESSION' });
  });

  it('returns the verified user without a token when no session issuer is wired', async () => {
    const { webauthn } = createFakeWebAuthn();
    const store = createStore([
      {
        id: 'cred-1',
        userId: 'user-1',
        publicKey: Buffer.from([1]).toString('base64url'),
        counter: 0,
        createdAt: '2027-01-01T00:00:00.000Z',
      },
    ]);
    const handlers = createPasskeyHandlers({
      webauthn,
      config: CONFIG,
      store,
      challenges: createMemoryPasskeyChallengeStore(),
      users: fakeUsers(),
    });
    const optionsRes = mockResponse();
    await handlers.loginOptions({ body: {} } as unknown as Request, optionsRes.res);
    const verifyRes = mockResponse();
    await handlers.loginVerify(
      { body: { credential: { id: 'cred-1', response: {} } } } as unknown as Request,
      verifyRes.res,
    );
    expect(verifyRes.state.statusCode).toBe(200);
    expect(verifyRes.state.body).toEqual({
      verified: true,
      user: { id: 'user-1', email: 'ada@example.com', username: 'ada', name: 'Ada' },
    });
    expect(verifyRes.state.body).not.toHaveProperty('token');
  });

  it('rejects unknown credentials and suspended accounts', async () => {
    const { webauthn } = createFakeWebAuthn();
    const store = createStore([
      {
        id: 'cred-suspended',
        userId: 'user-2',
        publicKey: Buffer.from([1]).toString('base64url'),
        counter: 0,
        createdAt: '2027-01-01T00:00:00.000Z',
      },
    ]);
    const handlers = createPasskeyHandlers({
      webauthn,
      config: CONFIG,
      store,
      challenges: createMemoryPasskeyChallengeStore(),
      users: {
        findById: (id) => (id === 'user-2' ? { id: 'user-2', suspended: true } : null),
        findByEmail: () => null,
      },
    });
    const unknown = mockResponse();
    await handlers.loginVerify(
      { body: { credential: { id: 'missing' } } } as unknown as Request,
      unknown.res,
    );
    expect(unknown.state.statusCode).toBe(401);
    expect(unknown.state.body).toMatchObject({ code: 'PASSKEY_NOT_FOUND' });

    await handlers.loginOptions({ body: {} } as unknown as Request, mockResponse().res);
    const suspended = mockResponse();
    await handlers.loginVerify(
      { body: { credential: { id: 'cred-suspended' } } } as unknown as Request,
      suspended.res,
    );
    expect(suspended.state.statusCode).toBe(403);
  });

  it('maps Mongo credential documents and updates counters', async () => {
    const docs = new Map<string, Record<string, unknown>>();
    const db = {
      collection: () => ({
        find: (filter: Record<string, unknown>) => ({
          toArray: async () => [...docs.values()].filter((doc) => doc.userId === filter.userId),
        }),
        findOne: async (filter: Record<string, unknown>) => docs.get(String(filter._id)) ?? null,
        insertOne: async (doc: Record<string, unknown>) => {
          docs.set(String(doc._id), doc);
          return { acknowledged: true };
        },
        updateOne: async (filter: Record<string, unknown>, update: Record<string, unknown>) => {
          const doc = docs.get(String(filter._id));
          if (doc) Object.assign(doc, update.$set as Record<string, unknown>);
          return { modifiedCount: 1 };
        },
      }),
    };
    const store = createMongoPasskeyCredentialStore(db);
    await store.insert({
      id: 'cred-mongo',
      userId: 'user-1',
      publicKey: 'AQID',
      counter: 0,
      createdAt: '2027-01-01T00:00:00.000Z',
    });
    expect(await store.listByUser('user-1')).toEqual([
      expect.objectContaining({
        id: 'cred-mongo',
        userId: 'user-1',
        publicKey: 'AQID',
        counter: 0,
      }),
    ]);
    await store.updateCounter('cred-mongo', 3, '2027-01-02T00:00:00.000Z');
    expect(await store.getById('cred-mongo')).toMatchObject({ counter: 3 });
  });
});
