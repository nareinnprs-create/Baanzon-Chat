/**
 * Route-level test for the image persistence wiring: a successful generation
 * must stream the bytes AND leave a File record with the file id in a header.
 * `generateImage` is stubbed - a real call costs money and needs provider
 * credentials, and this is testing the wiring, not the provider.
 */
const express = require('express');
const request = require('supertest');

const mockCreateFile = jest.fn(async (data) => ({ ...data, _id: 'f1' }));
const mockGenerateImage = jest.fn();
const mockEntitlementCheck = jest.fn();
const mockEntitlementRecord = jest.fn();

jest.mock('@librechat/api', () => ({
  normalizeImageRequest: () => ({ prompt: 'a cat', size: '1024x1024', style: 'vivid' }),
  checkImagePrompt: async () => ({ safe: true }),
  generateImage: (...args) => mockGenerateImage(...args),
  // The route mounts the usage meter beside the generate handler; the suite
  // never calls it, so the stub only has to exist at module load.
  createImageUsageHandler: () => ({
    getImageUsage: (_req, res) => res.status(200).json({ used: 0, cap: 5 }),
  }),
  createEntitlementEnforcer: () => ({
    resolveEffectiveLimit: async () => 5,
    check: (...args) => mockEntitlementCheck(...args),
    record: (...args) => mockEntitlementRecord(...args),
  }),
  resolveBillingLimitsConfig: () => ({}),
}));

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: '6b116c57a3e50f2b010cad8d' };
  next();
});

jest.mock('~/server/middleware/config/app', () => (req, _res, next) => {
  req.config = {};
  next();
});

jest.mock('~/server/middleware/limiters', () => ({
  imagesLimiter: (_req, _res, next) => next(),
}));

jest.mock('~/models', () => ({ createFile: (...args) => mockCreateFile(...args) }));

jest.mock('mongoose', () => {
  const actual = jest.requireActual('mongoose');
  return {
    ...actual,
    connection: {
      db: {
        collection: () => ({ findOne: async () => null, updateOne: async () => ({}) }),
      },
    },
  };
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/images/generate', require('~/server/routes/images-generate'));
  return instance;
}

describe('POST /api/images/generate persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEntitlementCheck.mockResolvedValue({
      allowed: true,
      limit: 5,
      used: 0,
      remaining: 5,
      window: 'day',
      resetsAt: '',
      configured: false,
    });
    process.env.CF_ACCOUNT_ID = 'acct';
    process.env.CF_API_TOKEN = 'token';
  });

  it('streams the image and records a File with a header', async () => {
    mockGenerateImage.mockResolvedValue({ buffer: PNG, model: 'flux-1-schnell', seed: 7 });

    const res = await request(app())
      .post('/api/images/generate')
      .send({ prompt: 'a cat' })
      .expect(200);

    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-baanzon-file-id']).toBeTruthy();
    expect(res.headers['x-baanzon-image-url']).toMatch(
      /^\/images\/6b116c57a3e50f2b010cad8d\/.+\.png$/,
    );

    expect(mockCreateFile).toHaveBeenCalledTimes(1);
    expect(mockCreateFile.mock.calls[0][0]).toMatchObject({
      type: 'image/png',
      context: 'image_generation',
      model: 'flux-1-schnell',
    });
    expect(mockEntitlementRecord).toHaveBeenCalledWith({
      userId: '6b116c57a3e50f2b010cad8d',
      resource: 'media',
      value: 1,
      unit: 'image',
    });
  });

  it('blocks image generation when the resolved plan limit denies it', async () => {
    mockEntitlementCheck.mockResolvedValueOnce({
      allowed: false,
      limit: 5,
      used: 5,
      remaining: 0,
      window: 'day',
      resetsAt: '',
      configured: true,
    });

    const res = await request(app())
      .post('/api/images/generate')
      .send({ prompt: 'a cat' })
      .expect(402);

    expect(res.body.message).toContain('5/day');
    expect(mockGenerateImage).not.toHaveBeenCalled();
  });

  it('still returns the image when persistence fails', async () => {
    mockGenerateImage.mockResolvedValue({ buffer: PNG, model: 'flux-1-schnell' });
    mockCreateFile.mockRejectedValueOnce(new Error('db down'));

    const res = await request(app())
      .post('/api/images/generate')
      .send({ prompt: 'a cat' })
      .expect(200);

    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-baanzon-file-id']).toBeUndefined();
  });
});
