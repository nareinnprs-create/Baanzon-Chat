const mockHandleConnection = jest.fn();
let mockWssOptions = null;
let mockWss = null;

jest.mock('ws', () => ({
  WebSocketServer: class FakeWebSocketServer {
    constructor(options) {
      mockWssOptions = options;
      mockWss = this;
      this.handleUpgrade = jest.fn((req, socket, head, cb) => {
        cb({ fake: true });
      });
    }
  },
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const mockConnectHit = jest.fn(async () => false);

jest.mock(
  '@librechat/api',
  () => ({
    VOICE_PROTOCOL: 'baanzon.voice.v1',
    createVoiceGateway: jest.fn(() => ({ handleConnection: mockHandleConnection })),
    buildVoiceConfig: (yaml) => ({
      enabled: true,
      providerSpendCeilingUsd: 50,
      anomalyThresholdUsd: 5,
      ...(yaml || {}),
    }),
    transcribeWithBhashini: jest.fn(),
    isBhashiniConfigured: jest.fn(() => false),
    ioredisClient: null,
    createVoiceRuntime: jest.fn(() => ({
      usage: { getUsed: jest.fn(async () => 0), addUsed: jest.fn(async () => {}) },
      createLease: jest.fn(() => ({ renew: jest.fn(), release: jest.fn() })),
      sessionRegistry: { claim: jest.fn(), release: jest.fn() },
      connectLimiter: { hit: (...args) => mockConnectHit(...args) },
      close: jest.fn(),
    })),
    createVoiceResumeStore: jest.fn(() => ({
      save: jest.fn(),
      take: jest.fn(),
      delete: jest.fn(),
    })),
    createVoiceCostLedger: jest.fn(() => ({ record: jest.fn() })),
    getChatFirstToolDefinitions: jest.fn(() => []),
    createVoiceToolBridge: jest.fn(({ definitions, execute }) => ({
      definitions: definitions ?? [],
      execute,
    })),
    verifyVoiceToken: jest.fn((token, secret) =>
      token === 'good.jwt.token' && secret === 'secret'
        ? { userId: 'u1', exp: Math.floor(Date.now() / 1000) + 60 }
        : null,
    ),
    resolveFlagMap: jest.fn((config, overrides) => {
      const flags = {
        'voice.realtime': true,
        'voice.provider.flux': true,
        'voice.provider.nova': true,
        'voice.provider.aura': true,
        'voice.provider.bhashini': true,
        'voice.provider.opraiz': true,
        'voice.provider.whisper': true,
      };
      for (const row of overrides ?? []) {
        flags[row.key] = row.value;
      }
      return flags;
    }),
  }),
  { virtual: true },
);

jest.mock('~/server/services/Voice/ttsLadder', () => ({ synthesize: jest.fn() }));
jest.mock('~/server/services/Config/loadCustomConfig', () => jest.fn(async () => ({})));
jest.mock('~/models', () => ({
  saveMessage: jest.fn(),
  getMessages: jest.fn(async () => []),
  saveConvo: jest.fn(),
  getConvo: jest.fn(),
  listFlagOverrides: jest.fn(async () => []),
}));
jest.mock('~/server/services/billing/entitlements', () => ({
  enforcer: { check: jest.fn(), record: jest.fn() },
}));
jest.mock('mongoose', () => ({
  connection: {
    db: {
      collection: () => ({
        findOne: jest.fn(async () => null),
        updateOne: jest.fn(async () => ({})),
        insertOne: jest.fn(async () => ({})),
      }),
    },
  },
  Types: { ObjectId: function ObjectId() {} },
}));

const {
  attachVoiceGateway,
  isAllowedOrigin,
  parseSubprotocolHeader,
  selectVoiceProtocol,
  extractVoiceToken,
  trustedClientIp,
} = require('./voiceGateway');

function fakeSocket() {
  const chunks = [];
  return {
    chunks,
    write: (value) => chunks.push(String(value)),
    destroy: jest.fn(),
  };
}

describe('voiceGateway auth hardening helpers (V-19/V-22)', () => {
  const env = { DOMAIN_CLIENT: 'https://app.baanzon.com' };

  it('validates origins against the allowlist and same host', () => {
    expect(isAllowedOrigin('https://app.baanzon.com', env)).toBe(true);
    expect(isAllowedOrigin('https://evil.example', env)).toBe(false);
    expect(isAllowedOrigin('https://other.baanzon.com', env, 'other.baanzon.com')).toBe(true);
    expect(isAllowedOrigin('', env)).toBe(false);
    expect(isAllowedOrigin('', { VOICE_ALLOW_NO_ORIGIN: 'true' })).toBe(true);
    expect(isAllowedOrigin('https://x.test', { VOICE_ALLOWED_ORIGINS: '*' })).toBe(true);
  });

  it('echoes only the public protocol and extracts the token separately', () => {
    const protocols = new Set(['good.jwt.token', 'baanzon.voice.v1']);
    expect(selectVoiceProtocol(protocols)).toBe('baanzon.voice.v1');
    expect(selectVoiceProtocol(new Set(['good.jwt.token']))).toBe(false);
    expect(extractVoiceToken(['good.jwt.token', 'baanzon.voice.v1'])).toBe('good.jwt.token');
    expect(parseSubprotocolHeader('good.jwt.token, baanzon.voice.v1')).toEqual([
      'good.jwt.token',
      'baanzon.voice.v1',
    ]);
  });

  it('uses trusted client IP only from trusted peers', () => {
    const req = {
      socket: { remoteAddress: '203.0.113.9' },
      headers: { 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' },
    };
    expect(trustedClientIp(req)).toBe('203.0.113.9');
    const localReq = {
      socket: { remoteAddress: '::ffff:127.0.0.1' },
      headers: { 'cf-connecting-ip': '1.1.1.1' },
    };
    expect(trustedClientIp(localReq)).toBe('1.1.1.1');
  });

  it('rejects unlisted origins, missing protocol and never echoes JWT on upgrade', async () => {
    const prev = {
      CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID,
      CF_API_TOKEN: process.env.CF_API_TOKEN,
      OPRAIZ_BASEURL: process.env.OPRAIZ_BASEURL,
      OPRAIZ_API_KEY: process.env.OPRAIZ_API_KEY,
      JWT_SECRET: process.env.JWT_SECRET,
    };
    process.env.CF_ACCOUNT_ID = 'acc';
    process.env.CF_API_TOKEN = 'cf';
    process.env.OPRAIZ_BASEURL = 'https://llm.example';
    process.env.OPRAIZ_API_KEY = 'key';
    process.env.JWT_SECRET = 'secret';

    const listeners = {};
    const server = {
      on: (event, cb) => {
        listeners[event] = cb;
      },
    };
    await attachVoiceGateway(server);
    const api = jest.requireMock('@librechat/api');
    expect(api.createVoiceGateway).toHaveBeenCalledWith(
      expect.objectContaining({ getFlags: expect.any(Function) }),
    );
    const flags = await api.createVoiceGateway.mock.calls.at(-1)[0].getFlags();
    expect(flags).toMatchObject({ 'voice.realtime': true, 'voice.provider.aura': true });
    expect(mockWssOptions.handleProtocols(new Set(['good.jwt.token', 'baanzon.voice.v1']))).toBe(
      'baanzon.voice.v1',
    );
    expect(mockWssOptions.handleProtocols(new Set(['good.jwt.token']))).toBe(false);

    // Unlisted origin -> 403.
    let socket = fakeSocket();
    listeners.upgrade(
      {
        url: '/api/voice/realtime',
        headers: {
          origin: 'https://evil.example',
          host: 'app.baanzon.com',
          'sec-websocket-protocol': 'good.jwt.token, baanzon.voice.v1',
        },
        socket: { remoteAddress: '203.0.113.9' },
      },
      socket,
      Buffer.alloc(0),
    );
    expect(socket.chunks.join('')).toContain('403');
    expect(mockWss.handleUpgrade).not.toHaveBeenCalled();

    // Legacy token-only protocol -> 400 (no token echo).
    socket = fakeSocket();
    listeners.upgrade(
      {
        url: '/api/voice/realtime',
        headers: {
          origin: 'https://app.baanzon.com',
          host: 'app.baanzon.com',
          'sec-websocket-protocol': 'good.jwt.token',
        },
        socket: { remoteAddress: '203.0.113.9' },
      },
      socket,
      Buffer.alloc(0),
    );
    expect(socket.chunks.join('')).toContain('400');

    // Valid origin + [token, protocol] -> upgrade passes token and session id.
    mockConnectHit.mockResolvedValueOnce(false);
    socket = fakeSocket();
    listeners.upgrade(
      {
        url: '/api/voice/realtime?cid=11111111-1111-4111-8111-111111111111&sid=sess-1',
        headers: {
          origin: 'https://app.baanzon.com',
          host: 'app.baanzon.com',
          'sec-websocket-protocol': 'good.jwt.token, baanzon.voice.v1',
        },
        socket: { remoteAddress: '203.0.113.9' },
      },
      socket,
      Buffer.alloc(0),
    );
    await new Promise((r) => setTimeout(r, 5));
    expect(mockConnectHit).toHaveBeenCalledWith('203.0.113.9', 10);
    expect(mockWss.handleUpgrade).toHaveBeenCalled();
    expect(mockHandleConnection).toHaveBeenCalledWith(
      { fake: true },
      {
        token: 'good.jwt.token',
        cid: '11111111-1111-4111-8111-111111111111',
        sessionId: 'sess-1',
      },
    );

    // Rate-limited -> 429.
    mockConnectHit.mockResolvedValueOnce(true);
    socket = fakeSocket();
    listeners.upgrade(
      {
        url: '/api/voice/realtime',
        headers: {
          origin: 'https://app.baanzon.com',
          host: 'app.baanzon.com',
          'sec-websocket-protocol': 'good.jwt.token, baanzon.voice.v1',
        },
        socket: { remoteAddress: '203.0.113.9' },
      },
      socket,
      Buffer.alloc(0),
    );
    await new Promise((r) => setTimeout(r, 5));
    expect(socket.chunks.join('')).toContain('429');

    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
});
