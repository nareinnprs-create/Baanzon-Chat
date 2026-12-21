const mockRunVisualTurn = jest.fn();
const mockResolveModelChain = jest.fn();

jest.mock('@librechat/api', () => ({
  runVisualTurn: (...args) => mockRunVisualTurn(...args),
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

  function buildApp() {
    const router = require('./voice-live');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'u1', subscriptionTier: 'pro' };
      next();
    });
    app.use('/api/voice/live', router);
    return app;
  }

  beforeEach(() => {
    jest.resetModules();
    mockRunVisualTurn.mockReset();
    mockResolveModelChain.mockReset().mockReturnValue(['vision-primary', 'vision-fallback']);
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';
  });

  afterEach(() => {
    if (originalEnv.base === undefined) delete process.env.OPRAIZ_BASEURL;
    else process.env.OPRAIZ_BASEURL = originalEnv.base;
    if (originalEnv.key === undefined) delete process.env.OPRAIZ_API_KEY;
    else process.env.OPRAIZ_API_KEY = originalEnv.key;
  });

  it('resolves the vision chain and returns the model reply', async () => {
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
    expect(res.body).toEqual({ reply: 'It says hello.' });
    expect(mockResolveModelChain).toHaveBeenCalledWith('pro', 'baanzon-vision', 'read the screen');
    expect(mockRunVisualTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: 'https://gateway.example/v1',
        apiKey: 'key',
        models: ['vision-primary', 'vision-fallback'],
      }),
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
