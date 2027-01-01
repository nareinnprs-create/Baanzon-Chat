const mockRunVisualTurn = jest.fn();
const mockResolveModelChain = jest.fn();
const mockResolveVisualConversation = jest.fn();
const mockBuildVisualContextInstructions = jest.fn();
const mockPersistVisualTurn = jest.fn();
const mockChargeTextTurn = jest.fn();
const mockRecordVoiceTokens = jest.fn();
const mockVoiceQuotaRemaining = jest.fn();
const mockVisualRateLimiter = {
  check: jest.fn(() => ({ allowed: true, retryAfterMs: 0 })),
  reset: jest.fn(),
};

jest.mock(
  '@librechat/api',
  () => ({
    runVisualTurn: (...args) => mockRunVisualTurn(...args),
    createVisualRateLimiter: jest.fn(() => mockVisualRateLimiter),
    createRedisVisualRateLimiter: jest.fn(() => mockVisualRateLimiter),
    chargeTextTurn: (...args) => mockChargeTextTurn(...args),
    signVoiceContextToken: jest.fn(() => ({ token: 'ctx', expiresIn: 60 })),
    mintOrbContextToken: jest.fn(() => 'ctx'),
    voiceFeaturesFromFlags: (flags) => ({
      visual: flags?.['voice.visual'] !== false,
      realtime: flags?.['voice.realtime'] !== false,
      tools: flags?.['voice.tools'] === true,
      webrtc: flags?.['voice.webrtc'] === true,
    }),
    resolveFlagMap: (config, overrides) => {
      const map = { ...(config || {}) };
      for (const row of overrides || []) {
        map[row.key] = row.value;
      }
      return map;
    },
    buildVoiceConfig: jest.fn(() => ({ enabled: true, tierMinutes: { free: 10 } })),
    normalizeTier: jest.fn(() => 'pro'),
    voiceQuotaRemaining: (...args) => mockVoiceQuotaRemaining(...args),
    resolveReplyLanguage: jest.fn((lang, text) => lang || (text ? 'en' : null)),
    resolveVisualConversation: (...args) => mockResolveVisualConversation(...args),
    buildVisualContextInstructions: (...args) => mockBuildVisualContextInstructions(...args),
    persistVisualTurn: (...args) => mockPersistVisualTurn(...args),
    visualChatRateLimitKey: jest.fn((userId, tenantId) => `${tenantId || 'global'}:${userId}`),
    ioredisClient: null,
    createVoiceRuntime: jest.fn(() => ({
      usage: { getUsed: jest.fn(async () => 0), addUsed: jest.fn(async () => {}) },
      close: jest.fn(),
    })),
  }),
  { virtual: true },
);
jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('mongoose', () => ({
  connection: {
    db: { collection: () => ({ findOne: jest.fn(async () => null), updateOne: jest.fn() }) },
  },
  Types: { ObjectId: function ObjectId() {} },
}));
jest.mock('~/models', () => ({
  getConvo: jest.fn(),
  saveConvo: jest.fn(),
  getMessages: jest.fn(),
  saveMessage: jest.fn(),
  getFormattedMemories: jest.fn(),
  listIndiaRecords: jest.fn(),
}));
jest.mock('~/server/services/Voice/turnMetering', () => ({
  recordVoiceTokens: (...args) => mockRecordVoiceTokens(...args),
}));
jest.mock('~/server/services/billing/entitlements', () => ({
  enforcer: { check: jest.fn(async () => ({ allowed: true, remaining: 600 })), record: jest.fn() },
  configForRequest: jest.fn(() => ({})),
}));

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => next());
jest.mock('~/server/middleware/limiters', () => ({
  voiceLimiter: (req, _res, next) => next(),
}));
jest.mock('~/server/services/billing/modelRouter', () => ({
  resolveModelChain: (...args) => mockResolveModelChain(...args),
}));

const express = require('express');
const request = require('supertest');

describe('voice-live route wiring', () => {
  const originalEnv = { base: process.env.OPRAIZ_BASEURL, key: process.env.OPRAIZ_API_KEY };

  function buildApp(user = { id: 'u1', subscriptionTier: 'pro' }) {
    const router = require('./voice-live');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
    app.use('/api/voice/live', router);
    return app;
  }

  beforeEach(() => {
    jest.resetModules();
    mockRunVisualTurn.mockReset();
    mockResolveModelChain.mockReset().mockReturnValue(['vision-primary', 'vision-fallback']);
    mockResolveVisualConversation.mockReset().mockResolvedValue({
      ok: true,
      conversationId: '11111111-1111-4111-8111-111111111111',
      isTemporary: false,
      parentMessageId: null,
      history: [],
    });
    mockBuildVisualContextInstructions.mockReset().mockResolvedValue('');
    mockPersistVisualTurn.mockReset().mockResolvedValue({ persisted: true });
    mockChargeTextTurn.mockReset().mockResolvedValue(1);
    mockRecordVoiceTokens.mockReset().mockResolvedValue(1);
    mockVoiceQuotaRemaining.mockReset().mockResolvedValue(600);
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';
  });

  afterEach(() => {
    if (originalEnv.base === undefined) delete process.env.OPRAIZ_BASEURL;
    else process.env.OPRAIZ_BASEURL = originalEnv.base;
    if (originalEnv.key === undefined) delete process.env.OPRAIZ_API_KEY;
    else process.env.OPRAIZ_API_KEY = originalEnv.key;
  });

  it('resolves the vision chain and returns the model reply with conversation metadata', async () => {
    mockRunVisualTurn.mockResolvedValue({
      ok: true,
      status: 200,
      reply: 'It says hello.',
      frames: 1,
    });
    const app = buildApp();

    const res = await request(app)
      .post('/api/voice/live/turn')
      .send({ text: 'read the screen', frames: ['data:image/jpeg;base64,AAAA'] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        reply: 'It says hello.',
        conversationId: '11111111-1111-4111-8111-111111111111',
        language: 'en',
      }),
    );
    expect(mockResolveModelChain).toHaveBeenCalledWith('pro', 'baanzon-vision', 'read the screen');
    expect(mockRunVisualTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: 'https://gateway.example/v1',
        apiKey: 'key',
        models: ['vision-primary', 'vision-fallback'],
        userId: 'u1',
        rateLimitKey: 'global:u1',
      }),
    );
  });

  it('persists the conversation-backed turn and meters voice seconds and tokens', async () => {
    mockRunVisualTurn.mockResolvedValue({
      ok: true,
      status: 200,
      reply: 'A settings page.',
      frames: 1,
      usage: { totalTokens: 321 },
    });
    const app = buildApp({ id: 'u1', subscriptionTier: 'pro', tenantId: 'tenant-a' });

    const res = await request(app)
      .post('/api/voice/live/turn')
      .send({
        text: 'what is this?',
        conversationId: '22222222-2222-4222-8222-222222222222',
        frames: ['data:image/jpeg;base64,AAAA'],
      });

    expect(res.status).toBe(200);
    expect(mockResolveVisualConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: '22222222-2222-4222-8222-222222222222',
        userId: 'u1',
        tenantId: 'tenant-a',
      }),
    );
    expect(mockRunVisualTurn).toHaveBeenCalledWith(
      expect.objectContaining({ rateLimitKey: 'tenant-a:u1' }),
    );
    expect(mockPersistVisualTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        conversationId: '11111111-1111-4111-8111-111111111111',
        userText: 'what is this?',
        reply: 'A settings page.',
      }),
    );
    expect(mockChargeTextTurn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', parts: ['what is this?', 'A settings page.'] }),
    );
    expect(mockRecordVoiceTokens).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ providerTotalTokens: 321 }),
    );
  });

  it('passes validation errors and their status through to the client', async () => {
    mockRunVisualTurn.mockResolvedValue({
      ok: false,
      status: 413,
      error: 'frame_too_large',
      message: 'Frame 1 exceeds the limit.',
    });
    const app = buildApp();

    const res = await request(app).post('/api/voice/live/turn').send({ text: 'read', frames: [] });

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: 'frame_too_large',
      message: 'Frame 1 exceeds the limit.',
    });
  });

  it('rejects an exhausted voice quota before calling the vision model', async () => {
    mockVoiceQuotaRemaining.mockResolvedValue(0);
    const app = buildApp();

    const res = await request(app)
      .post('/api/voice/live/turn')
      .send({ text: 'read', frames: ['data:image/jpeg;base64,AAAA'] });

    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'voice_quota_exhausted' });
    expect(mockRunVisualTurn).not.toHaveBeenCalled();
  });

  it('returns conversation ownership errors without calling the vision model', async () => {
    mockResolveVisualConversation.mockResolvedValue({
      ok: false,
      status: 404,
      error: 'conversation_not_found',
      message: 'Conversation not found.',
    });
    const app = buildApp();

    const res = await request(app)
      .post('/api/voice/live/turn')
      .send({
        text: 'read',
        conversationId: '33333333-3333-4333-8333-333333333333',
        frames: ['data:image/jpeg;base64,AAAA'],
      });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: 'conversation_not_found',
      message: 'Conversation not found.',
    });
    expect(mockRunVisualTurn).not.toHaveBeenCalled();
  });

  it('rejects visual turns when voice.visual is disabled', async () => {
    const app = express();
    const router = require('./voice-live');
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'u1', subscriptionTier: 'pro' };
      req.config = { config: { featureFlags: { 'voice.visual': false } } };
      next();
    });
    app.use('/api/voice/live', router);
    const res = await request(app)
      .post('/api/voice/live/turn')
      .send({ text: 'read', frames: ['data:image/jpeg;base64,AAAA'] });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'voice_visual_disabled' });
    expect(mockRunVisualTurn).not.toHaveBeenCalled();
  });

  it('rejects visual turns when voice is disabled', async () => {
    const { buildVoiceConfig } = require('@librechat/api');
    buildVoiceConfig.mockReturnValueOnce({ enabled: false, tierMinutes: { free: 10 } });
    const app = buildApp();
    const res = await request(app)
      .post('/api/voice/live/turn')
      .send({ text: 'read', frames: ['data:image/jpeg;base64,AAAA'] });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'voice_disabled' });
    expect(mockRunVisualTurn).not.toHaveBeenCalled();
  });

  it('falls back to the configured vision model when the chain is empty', async () => {
    mockResolveModelChain.mockReturnValue([]);
    mockRunVisualTurn.mockResolvedValue({ ok: true, status: 200, reply: 'ok', frames: 1 });
    const app = buildApp();

    await request(app)
      .post('/api/voice/live/turn')
      .send({ text: 'hi', frames: ['x'] });

    expect(mockRunVisualTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        models: ['@cf/meta/llama-4-scout-17b-16e-instruct'],
      }),
    );
  });
});
