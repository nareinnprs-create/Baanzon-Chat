const mockTranscribeBhashini = jest.fn();
const mockIsBhashiniConfigured = jest.fn();
const mockSynthesize = jest.fn();
const mockVerifyContext = jest.fn(() => null);
const mockVoiceQuota = jest.fn(async () => 600);
const mockScribeQuota = jest.fn(async () => 1800);
const mockTtsQuota = jest.fn(async () => 20000);
const mockAddUsed = jest.fn(async () => {});
const mockSignSession = jest.fn(() => ({
  token: 'session-token',
  expiresIn: 120,
  expiresAt: 123,
}));
const mockSignContext = jest.fn(() => ({ token: 'ctx-token', expiresIn: 300 }));

jest.mock(
  '@librechat/api',
  () => ({
    buildVoiceConfig: (yaml) => ({
      ...(yaml || {}),
      tierMinutes: { free: 10 },
      scribeTierMultiple: 3,
    }),
    voiceClientConfig: (config, remaining, features) => ({
      enabled: config.enabled !== false,
      voices: [],
      defaultMode: 'hands-free',
      captionsDefault: true,
      remainingSeconds: remaining,
      features: features || { visual: true, realtime: true, tools: false, webrtc: false },
    }),
    remainingSeconds: () => 600,
    normalizeTier: () => 'free',
    isLikelyHallucination: () => false,
    normalizeVoiceLang: (value) => {
      const base = String(value || '')
        .toLowerCase()
        .split(/[-_]/)[0];
      return ['en', 'hi', 'ta', 'ur'].includes(base) ? base : null;
    },
    resolveVoiceLang: (reported, text) => {
      if (/[\u0600-\u06FF]/.test(text)) return reported === 'ur' ? 'ur' : null;
      return reported || 'en';
    },
    VOICE_TIER_MINUTES: { free: 10 },
    VOICE_PROTOCOL: 'baanzon.voice.v1',
    transcribeWithBhashini: (...args) => mockTranscribeBhashini(...args),
    isBhashiniConfigured: (...args) => mockIsBhashiniConfigured(...args),
    verifyVoiceContextToken: (...args) => mockVerifyContext(...args),
    signVoiceSessionToken: (...args) => mockSignSession(...args),
    signVoiceContextToken: (...args) => mockSignContext(...args),
    mintOrbContextToken: () => 'ctx-token',
    sessionTokenTtlSeconds: (ms) => Math.max(120, Math.ceil((Number(ms) || 0) / 1000)),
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
    voiceQuotaRemaining: (...args) => mockVoiceQuota(...args),
    scribeQuotaRemaining: (...args) => mockScribeQuota(...args),
    ttsQuotaRemaining: (...args) => mockTtsQuota(...args),
    ioredisClient: null,
    createVoiceRuntime: jest.fn(() => ({
      usage: { getUsed: jest.fn(async () => 0), addUsed: (...args) => mockAddUsed(...args) },
      close: jest.fn(),
    })),
  }),
  { virtual: true },
);

jest.mock(
  '@librechat/data-schemas',
  () => ({
    logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  }),
  { virtual: true },
);
jest.mock('mongoose', () => ({
  connection: {
    db: {
      collection: () => ({
        findOne: jest.fn(async () => null),
        updateOne: jest.fn(async () => ({})),
      }),
    },
  },
  Types: { ObjectId: function ObjectId() {} },
}));
jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => next());
jest.mock('~/server/middleware/config/app', () => (req, _res, next) => next());
jest.mock('~/server/middleware/limiters', () => ({
  voiceLimiter: (req, _res, next) => next(),
  ttsLimiter: (req, _res, next) => next(),
}));
jest.mock('~/server/services/Voice/ttsLadder', () => ({
  cfRun: jest.fn(),
  synthesize: (...args) => mockSynthesize(...args),
}));
jest.mock('~/server/services/billing/entitlements', () => ({
  enforcer: {
    check: jest.fn(async () => ({ allowed: true, remaining: 600 })),
    record: jest.fn(),
  },
  configForRequest: jest.fn(() => ({})),
}));

const express = require('express');
const request = require('supertest');

const WAV_BASE64 = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WAVE'),
]).toString('base64');

describe('voice route Bhashini wiring', () => {
  function buildApp(config) {
    const router = require('../voice');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'u1', subscriptionTier: 'free' };
      if (config !== undefined) {
        req.config = config;
      }
      next();
    });
    app.use('/api/voice', router);
    return app;
  }

  beforeEach(() => {
    jest.resetModules();
    mockTranscribeBhashini.mockReset();
    mockIsBhashiniConfigured.mockReset();
    mockSynthesize.mockReset();
    mockVerifyContext.mockReset().mockReturnValue(null);
    mockVoiceQuota.mockReset().mockResolvedValue(600);
    mockScribeQuota.mockReset().mockResolvedValue(1800);
    mockTtsQuota.mockReset().mockResolvedValue(20000);
    mockAddUsed.mockReset().mockResolvedValue(undefined);
    mockSignSession.mockClear();
    mockSignContext.mockClear();
  });

  it('fails closed with 503 unconfigured on the dedicated Urdu route without Bhashini env', async () => {
    mockIsBhashiniConfigured.mockReturnValue(false);
    const app = buildApp();
    const res = await request(app).post('/api/voice/stt/urdu').send({ audio: WAV_BASE64 });
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ code: 'unconfigured' });
    expect(mockTranscribeBhashini).not.toHaveBeenCalled();
  });

  it('transcribes Urdu through Bhashini on the dedicated route', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockTranscribeBhashini.mockResolvedValue({
      ok: true,
      text: 'السلام علیکم',
      language: 'ur',
    });
    const app = buildApp();
    const res = await request(app)
      .post('/api/voice/stt/urdu')
      .send({ audio: WAV_BASE64, purpose: 'scribe' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      text: 'السلام علیکم',
      language: 'ur',
      voiceContextToken: 'ctx-token',
    });
    expect(mockTranscribeBhashini).toHaveBeenCalledWith(
      expect.objectContaining({ language: 'ur', audioFormat: 'wav' }),
    );
  });

  it('returns 502 when Bhashini fails on the dedicated Urdu route', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockTranscribeBhashini.mockResolvedValue({
      ok: false,
      code: 'provider_failed',
      message: 'down',
    });
    const app = buildApp();
    const res = await request(app).post('/api/voice/stt/urdu').send({ audio: WAV_BASE64 });
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ code: 'provider_failed' });
  });

  it('prefers Bhashini for pinned Indic hints on /stt', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockTranscribeBhashini.mockResolvedValue({ ok: true, text: 'வணக்கம்', language: 'ta' });
    const app = buildApp();
    const res = await request(app)
      .post('/api/voice/stt')
      .send({ audio: WAV_BASE64, language: 'ta' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      text: 'வணக்கம்',
      language: 'ta',
      voiceContextToken: 'ctx-token',
    });
    expect(mockTranscribeBhashini).toHaveBeenCalledWith(
      expect.objectContaining({ language: 'ta' }),
    );
  });

  it('maps unconfigured TTS ladder errors to 503 with a clear code', async () => {
    const error = new Error('No TTS provider is configured on this server');
    error.code = 'unconfigured';
    mockSynthesize.mockRejectedValue(error);
    const app = buildApp();
    const res = await request(app).post('/api/voice/tts').send({ text: 'Hello', lang: 'en' });
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ code: 'unconfigured' });
  });

  it('returns synthesized audio headers on success', async () => {
    mockSynthesize.mockResolvedValue({
      buffer: Buffer.from('RIFF'),
      mime: 'audio/wav',
      engine: 'bhashini',
    });
    const app = buildApp();
    const res = await request(app).post('/api/voice/tts').send({ text: 'வணக்கம்', lang: 'ta' });
    expect(res.status).toBe(200);
    expect(res.headers['x-voice-engine']).toBe('bhashini');
    expect(res.headers['content-type']).toContain('audio/wav');
  });

  it('mints a short-lived session token and non-secret protocol', async () => {
    const app = buildApp();
    const res = await request(app).post('/api/voice/session-token').send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      token: 'session-token',
      expiresIn: 120,
      protocol: 'baanzon.voice.v1',
    });
    expect(res.body.contextToken).toBeUndefined();

    const scribe = await request(app).post('/api/voice/session-token').send({ purpose: 'scribe' });
    expect(scribe.body.contextToken).toBe('ctx-token');
    expect(mockSignContext).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'scribe' }));
  });

  it('extends the session token TTL to cover maxSessionMs', async () => {
    const app = buildApp({ config: { voice: { maxSessionMs: 1_800_000 } } });
    const res = await request(app).post('/api/voice/session-token').send({});
    expect(res.status).toBe(200);
    expect(mockSignSession).toHaveBeenCalledWith(expect.objectContaining({ ttlSeconds: 1800 }));
  });

  it('returns resolved voice features and fails open with null remaining quota', async () => {
    mockVoiceQuota.mockRejectedValue(new Error('redis down'));
    const app = buildApp({
      config: { voice: {}, featureFlags: { 'voice.visual': false } },
    });
    const res = await request(app).get('/api/voice/config');
    expect(res.status).toBe(200);
    expect(res.body.remainingSeconds).toBeNull();
    expect(res.body.features.visual).toBe(false);
    expect(res.body.features.realtime).toBe(true);
  });

  it('does not trust body purpose=orb without a signed orb context token', async () => {
    mockTtsQuota.mockResolvedValue(0);
    const app = buildApp();
    const res = await request(app)
      .post('/api/voice/tts')
      .send({ text: 'Hello', lang: 'en', purpose: 'orb' });
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'read_aloud_limit' });
    expect(mockSynthesize).not.toHaveBeenCalled();

    mockTtsQuota.mockResolvedValue(100);
    mockVerifyContext.mockImplementation((_token, _secret, purpose) =>
      purpose === 'orb' ? { userId: 'u1', purpose: 'orb' } : null,
    );
    mockSynthesize.mockResolvedValue({
      buffer: Buffer.from('RIFF'),
      mime: 'audio/wav',
      engine: 'aura',
    });
    const allowed = await request(app)
      .post('/api/voice/tts')
      .send({ text: 'Hello', lang: 'en', purpose: 'orb', voiceContextToken: 'orb-token' });
    expect(allowed.status).toBe(200);
    expect(mockAddUsed).not.toHaveBeenCalledWith('tts', 'u1', expect.any(Number));
  });

  it('does not trust body purpose=scribe without a signed scribe token', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockTranscribeBhashini.mockResolvedValue({ ok: true, text: 'السلام', language: 'ur' });
    mockVoiceQuota.mockResolvedValue(0);
    const app = buildApp();
    const denied = await request(app)
      .post('/api/voice/stt/urdu')
      .send({ audio: WAV_BASE64, purpose: 'scribe' });
    expect(denied.status).toBe(429);
    expect(denied.body).toEqual({ error: 'voice_quota_exhausted' });

    mockVoiceQuota.mockResolvedValue(600);
    mockScribeQuota.mockResolvedValue(1800);
    mockVerifyContext.mockImplementation((_token, _secret, purpose) =>
      purpose === 'scribe' ? { userId: 'u1', purpose: 'scribe' } : null,
    );
    const allowed = await request(app)
      .post('/api/voice/stt/urdu')
      .send({ audio: WAV_BASE64, purpose: 'scribe', voiceContextToken: 'scribe-token' });
    expect(allowed.status).toBe(200);
    expect(mockAddUsed).toHaveBeenCalledWith('stt', 'u1', expect.any(Number));
  });
});
