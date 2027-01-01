jest.mock('@librechat/api', () => ({
  isEnabled: (value) => value === true || value === 'true',
}));

const { collectReadinessChecks } = require('./readyz');

function makeMongoose(ok = true) {
  return {
    connection: {
      db: {
        admin: () => ({
          command: jest.fn(async () => {
            if (!ok) throw new Error('mongo down');
            return { ok: 1 };
          }),
        }),
      },
    },
  };
}

const originalEnv = { ...process.env };

describe('collectReadinessChecks', () => {
  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.MEILI_HOST;
    delete process.env.USE_REDIS;
    delete process.env.OPRAIZ_BASEURL;
    delete process.env.READYZ_LLM_PROBE_URL;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('returns 200 ok with optional checks disabled when unconfigured', async () => {
    const result = await collectReadinessChecks({
      mongoose: makeMongoose(true),
      api: {},
      fetchImpl: jest.fn(),
    });
    expect(result.httpStatus).toBe(200);
    expect(result.body).toEqual({
      status: 'ok',
      checks: {
        server: 'ok',
        mongodb: 'ok',
        meilisearch: 'disabled',
        redis: 'disabled',
        llm: 'disabled',
      },
    });
  });

  it('keeps HTTP 503 when MongoDB is down (critical dependency)', async () => {
    process.env.MEILI_HOST = 'http://meili:7700';
    const fetchImpl = jest.fn(async () => ({ ok: true, status: 200 }));
    const result = await collectReadinessChecks({
      mongoose: makeMongoose(false),
      api: {},
      fetchImpl,
    });
    expect(result.httpStatus).toBe(503);
    expect(result.body.status).toBe('degraded');
    expect(result.body.checks.mongodb).toBe('down');
    expect(result.body.checks.meilisearch).toBe('ok');
  });

  it('reports degraded with HTTP 200 when an optional dependency is down', async () => {
    process.env.MEILI_HOST = 'http://meili:7700';
    process.env.USE_REDIS = 'true';
    process.env.OPRAIZ_BASEURL = 'http://gateway:8080/v1';
    const fetchImpl = jest.fn(async (url) => {
      if (url.includes('meili')) return { ok: false, status: 503 };
      return { ok: true, status: 200 };
    });
    const api = { ioredisClient: { ping: jest.fn(async () => 'PONG') } };

    const result = await collectReadinessChecks({
      mongoose: makeMongoose(true),
      api,
      fetchImpl,
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body.status).toBe('degraded');
    expect(result.body.checks).toMatchObject({
      server: 'ok',
      mongodb: 'ok',
      meilisearch: 'down',
      redis: 'ok',
      llm: 'ok',
    });
    expect(result.body.degraded).toEqual(['meilisearch']);
  });

  it('reports redis and llm down on ping/fetch failures', async () => {
    process.env.USE_REDIS = 'true';
    process.env.READYZ_LLM_PROBE_URL = 'http://gateway:8080/v1';
    const fetchImpl = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const api = {
      ioredisClient: {
        ping: jest.fn(async () => {
          throw new Error('redis down');
        }),
      },
    };
    const result = await collectReadinessChecks({
      mongoose: makeMongoose(true),
      api,
      fetchImpl,
    });
    // Redis is critical when USE_REDIS is enabled, so a Redis failure returns 503.
    expect(result.httpStatus).toBe(503);
    expect(result.body.status).toBe('degraded');
    expect(result.body.checks.redis).toBe('down');
    expect(result.body.checks.llm).toBe('down');
    expect(result.body.degraded).toEqual(['redis', 'llm']);
  });

  it('keeps HTTP 200 when Redis is configured but healthy', async () => {
    process.env.USE_REDIS = 'true';
    const api = { ioredisClient: { ping: jest.fn(async () => 'PONG') } };
    const result = await collectReadinessChecks({
      mongoose: makeMongoose(true),
      api,
      fetchImpl: jest.fn(),
    });
    expect(result.httpStatus).toBe(200);
    expect(result.body.status).toBe('ok');
    expect(result.body.checks.redis).toBe('ok');
  });

  it('returns 503 when USE_REDIS is enabled and no Redis client is available', async () => {
    process.env.USE_REDIS = 'true';
    const result = await collectReadinessChecks({
      mongoose: makeMongoose(true),
      api: {},
      fetchImpl: jest.fn(),
    });
    expect(result.httpStatus).toBe(503);
    expect(result.body.checks.redis).toBe('down');
  });

  it('times out hanging optional checks without failing readiness', async () => {
    process.env.MEILI_HOST = 'http://meili:7700';
    const fetchImpl = jest.fn(() => new Promise(() => {}));
    const result = await collectReadinessChecks({
      mongoose: makeMongoose(true),
      api: {},
      fetchImpl,
      timeoutMs: 20,
    });
    expect(result.httpStatus).toBe(200);
    expect(result.body.checks.meilisearch).toBe('down');
  });

  it('supports skipOptional for a fast liveness-style probe', async () => {
    const result = await collectReadinessChecks({
      mongoose: makeMongoose(true),
      api: {},
      skipOptional: true,
    });
    expect(result.httpStatus).toBe(200);
    expect(result.body).toEqual({
      status: 'ok',
      checks: { server: 'ok', mongodb: 'ok' },
    });
  });
});
