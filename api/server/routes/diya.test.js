const mockResolveModelChain = jest.fn();
const mockChargeTextTurn = jest.fn();
const mockRecordVoiceTokens = jest.fn();
const mockVoiceQuotaRemaining = jest.fn();
const mockBuildSpokenLanguageHint = jest.fn();
const mockResolveReplyLanguage = jest.fn();

const LANGUAGE_NAMES = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  ur: 'Urdu',
  bn: 'Bengali',
};

jest.mock(
  '@librechat/api',
  () => ({
    normalizeVoiceLang: (value) => {
      const base = String(value ?? '')
        .toLowerCase()
        .trim()
        .split(/[-_]/)[0];
      return ['en', 'hi', 'ta', 'ur', 'bn'].includes(base) ? base : null;
    },
    buildVoiceConfig: jest.fn(() => ({ tierMinutes: { free: 10 } })),
    normalizeTier: jest.fn(() => 'pro'),
    voiceQuotaRemaining: (...args) => mockVoiceQuotaRemaining(...args),
    chargeTextTurn: (...args) => mockChargeTextTurn(...args),
    signVoiceContextToken: jest.fn(() => ({ token: 'ctx-token', expiresIn: 60 })),
    mintOrbContextToken: jest.fn(() => 'ctx-token'),
    buildSpokenLanguageHint: (...args) => mockBuildSpokenLanguageHint(...args),
    resolveReplyLanguage: (...args) => mockResolveReplyLanguage(...args),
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
jest.mock('~/server/services/Voice/voiceUsage', () => ({
  getVoiceRuntime: jest.fn(() => ({
    usage: { getUsed: jest.fn(async () => 0), addUsed: jest.fn(async () => {}) },
  })),
  userTier: jest.fn(async () => 'pro'),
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

describe('diya route wiring', () => {
  const originalEnv = { base: process.env.OPRAIZ_BASEURL, key: process.env.OPRAIZ_API_KEY };
  const originalFetch = global.fetch;

  function buildApp() {
    const router = require('./diya');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'u1', subscriptionTier: 'pro' };
      req.config = { config: { diya: { enabled: true } } };
      next();
    });
    app.use('/api/diya', router);
    return app;
  }

  beforeEach(() => {
    jest.resetModules();
    mockResolveModelChain.mockReset().mockReturnValue(['swift-primary', 'swift-fallback']);
    mockChargeTextTurn.mockReset().mockResolvedValue(2);
    mockRecordVoiceTokens.mockReset().mockResolvedValue(10);
    mockVoiceQuotaRemaining.mockReset().mockResolvedValue(600);
    mockBuildSpokenLanguageHint.mockReset().mockImplementation((lang) => {
      const code = String(lang || '').split('-')[0];
      return code && code !== 'en' ? `The user is speaking ${LANGUAGE_NAMES[code] || code}.` : '';
    });
    mockResolveReplyLanguage.mockReset().mockImplementation((lang, reply) => {
      const scriptText = String(reply || '').replace(/[।॥]/g, ' ');
      if (/[\u0980-\u09FF]/.test(scriptText)) return 'bn';
      if (/[\u0900-\u097F]/.test(scriptText)) return 'hi';
      if (/[\u0B80-\u0BFF]/.test(scriptText)) return 'ta';
      if (/[\u0600-\u06FF]/.test(scriptText)) return 'ur';
      return lang || 'en';
    });
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalEnv.base === undefined) delete process.env.OPRAIZ_BASEURL;
    else process.env.OPRAIZ_BASEURL = originalEnv.base;
    if (originalEnv.key === undefined) delete process.env.OPRAIZ_API_KEY;
    else process.env.OPRAIZ_API_KEY = originalEnv.key;
  });

  it('infers the reply language from Indic script when no language hint is sent', async () => {
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      json: () => ({
        choices: [{ message: { content: 'नमस्ते, मैं दिया हूँ।' } }],
        usage: { total_tokens: 12 },
      }),
    });
    global.fetch = fetchSpy;
    const app = buildApp();

    const res = await request(app)
      .post('/api/diya/turn')
      .send({ text: 'नमस्ते दिया, तुम कैसी हो?' });

    expect(res.status).toBe(200);
    expect(mockBuildSpokenLanguageHint).toHaveBeenCalledWith('hi');
    const sent = JSON.parse(String(fetchSpy.mock.calls[0][1].body));
    expect(sent.messages[0].content).toContain('The user is speaking Hindi.');
    expect(res.body.language).toBe('hi');
  });

  it('answers greetings from the fast path, returns language and meters the turn', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;
    const app = buildApp();

    const res = await request(app).post('/api/diya/turn').send({ text: 'hey Diya' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        reply: expect.stringContaining('Diya'),
        language: 'en',
        voiceContextToken: 'ctx-token',
      }),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockChargeTextTurn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', parts: ['hey Diya', expect.any(String)] }),
    );
    expect(mockRecordVoiceTokens).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ inputText: 'hey Diya' }),
    );
  });

  it('rejects turns when the daily voice quota is exhausted', async () => {
    mockVoiceQuotaRemaining.mockResolvedValue(0);
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;
    const app = buildApp();

    const res = await request(app).post('/api/diya/turn').send({ text: 'hello there' });

    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'voice_quota_exhausted' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockChargeTextTurn).not.toHaveBeenCalled();
  });

  it.each([
    ['hi', 'नमस्ते, मैं दिया हूँ।', 'Hindi'],
    ['ta', 'வணக்கம், நான் தியா.', 'Tamil'],
    ['ur', 'سلام، میں دیا ہوں۔', 'Urdu'],
    ['bn', 'নমস্কার, আমি দিয়া।', 'Bengali'],
  ])(
    'passes the %s language hint to the model and returns the reply language',
    async (lang, reply, name) => {
      const fetchSpy = jest.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            choices: [{ message: { content: reply } }],
            usage: { total_tokens: 77 },
          }),
      });
      global.fetch = fetchSpy;
      const app = buildApp();

      const res = await request(app)
        .post('/api/diya/turn')
        .send({ text: 'tell me about plants', language: lang });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(expect.objectContaining({ reply, language: lang }));
      const sent = JSON.parse(String(fetchSpy.mock.calls[0][1].body));
      expect(sent.messages[0].content).toContain(`The user is speaking ${name}.`);
      expect(mockBuildSpokenLanguageHint).toHaveBeenCalledWith(lang);
      expect(mockRecordVoiceTokens).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ providerTotalTokens: 77 }),
      );
    },
  );

  it('fails over to the next model and returns 502 when every model fails', async () => {
    const fetchSpy = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: false, status: 503 });
    global.fetch = fetchSpy;
    const app = buildApp();

    const res = await request(app).post('/api/diya/turn').send({ text: 'tell me a story' });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: 'diya_upstream' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(mockChargeTextTurn).not.toHaveBeenCalled();
  });
});
