const mockTranscribeBhashini = jest.fn();
const mockIsBhashiniConfigured = jest.fn();
const mockSynthesize = jest.fn();

jest.mock(
  '@librechat/api',
  () => ({
    buildVoiceConfig: (yaml) => ({ ...(yaml || {}), tierMinutes: { free: 10 } }),
    voiceClientConfig: (config, remaining) => ({
      enabled: true,
      voices: [],
      defaultMode: 'hands-free',
      captionsDefault: true,
      remainingSeconds: remaining,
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
    transcribeWithBhashini: (...args) => mockTranscribeBhashini(...args),
    isBhashiniConfigured: (...args) => mockIsBhashiniConfigured(...args),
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
  function buildApp() {
    const router = require('../voice');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'u1', subscriptionTier: 'free' };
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
    expect(res.body).toEqual({ text: 'السلام علیکم', language: 'ur' });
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
    expect(res.body).toEqual({ text: 'வணக்கம்', language: 'ta' });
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
});
