import {
  VISUAL_LIMITS,
  VisualTurnError,
  buildVisualMessages,
  buildVisualTurnMeta,
  createRedisVisualRateLimiter,
  createVisualRateLimiter,
  parseVisualTurnRequest,
  runVisualTurn,
  sanitizeVisualText,
  validateVisualFrames,
} from './visualContext';

const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const pngBytes = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 2),
]);
const webpBytes = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x40, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.alloc(32, 3),
]);
const jpeg64 = jpegBytes.toString('base64');
const png64 = pngBytes.toString('base64');
const webp64 = webpBytes.toString('base64');

function expectVisualError(fn: () => unknown, code: string, status: number): void {
  try {
    fn();
    throw new Error('expected VisualTurnError');
  } catch (caught) {
    expect(caught).toBeInstanceOf(VisualTurnError);
    expect((caught as VisualTurnError).code).toBe(code);
    expect((caught as VisualTurnError).status).toBe(status);
  }
}

describe('validateVisualFrames', () => {
  it('accepts data URLs, raw base64 and object frames with sources', () => {
    const frames = validateVisualFrames([
      `data:image/jpeg;base64,${jpeg64}`,
      { image: png64, source: 'screen' },
      { image: `data:image/webp;base64,${webp64}`, mimeType: 'image/webp', source: 'camera' },
    ]);

    expect(frames).toHaveLength(3);
    expect(frames[0]).toMatchObject({ mimeType: 'image/jpeg', bytes: jpegBytes.length });
    expect(frames[0].dataUrl).toBe(`data:image/jpeg;base64,${jpeg64}`);
    expect(frames[1]).toMatchObject({ mimeType: 'image/png', source: 'screen' });
    expect(frames[2]).toMatchObject({ mimeType: 'image/webp', source: 'camera' });
  });

  it('requires at least one frame and caps the frame count', () => {
    expect.hasAssertions();
    expectVisualError(() => validateVisualFrames(undefined), 'frames_required', 400);
    expectVisualError(() => validateVisualFrames([]), 'frames_required', 400);
    expectVisualError(
      () => validateVisualFrames(Array.from({ length: VISUAL_LIMITS.maxFrames + 1 }, () => jpeg64)),
      'too_many_frames',
      400,
    );
  });

  it('rejects malformed base64 and non-array input', () => {
    expect.hasAssertions();
    expectVisualError(() => validateVisualFrames('not-an-array'), 'invalid_frame', 400);
    expectVisualError(() => validateVisualFrames(['not base64!']), 'invalid_frame', 400);
    expectVisualError(() => validateVisualFrames([{ image: 42 }]), 'invalid_frame', 400);
    expectVisualError(
      () => validateVisualFrames(['data:image/jpeg;base64,@@@@']),
      'invalid_frame',
      400,
    );
  });

  it('rejects unsupported types and mismatched content', () => {
    expect.hasAssertions();
    expectVisualError(
      () => validateVisualFrames([`data:image/gif;base64,${jpeg64}`]),
      'unsupported_frame_type',
      415,
    );
    expectVisualError(
      () => validateVisualFrames([{ image: jpeg64, mimeType: 'image/gif' }]),
      'unsupported_frame_type',
      415,
    );
    expectVisualError(
      () => validateVisualFrames([{ image: png64, mimeType: 'image/jpeg' }]),
      'invalid_frame',
      400,
    );
    expectVisualError(
      () => validateVisualFrames([Buffer.from('plain text payload').toString('base64')]),
      'unsupported_frame_type',
      415,
    );
  });

  it('rejects frames over the per-frame and total byte limits', () => {
    expect.hasAssertions();
    const big = Buffer.concat([jpegBytes, Buffer.alloc(VISUAL_LIMITS.maxFrameBytes, 4)]).toString(
      'base64',
    );
    expectVisualError(() => validateVisualFrames([big]), 'frame_too_large', 413);

    const nearLimit = Buffer.concat([
      jpegBytes,
      Buffer.alloc(VISUAL_LIMITS.maxFrameBytes - jpegBytes.length, 5),
    ]).toString('base64');
    expectVisualError(() => validateVisualFrames([nearLimit, nearLimit]), 'frames_too_large', 413);
  });
});

describe('parseVisualTurnRequest', () => {
  it('defaults the question for snapshot-only turns and keeps history/language', () => {
    const request = parseVisualTurnRequest({
      frames: [{ image: `data:image/jpeg;base64,${jpeg64}`, source: 'screen' }],
      history: [{ role: 'assistant', content: 'Hi' }],
      language: 'TA-IN',
    });

    expect(request.text).toMatch(/what is visible/i);
    expect(request.language).toBe('ta');
    expect(request.sources).toEqual(['screen']);
    expect(request.history).toEqual([{ role: 'assistant', content: 'Hi' }]);
  });

  it('rejects invalid text and history shapes', () => {
    expect.hasAssertions();
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], text: 123 }),
      'invalid_request',
      400,
    );
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], text: 'x'.repeat(4001) }),
      'invalid_request',
      400,
    );
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], history: 'nope' }),
      'invalid_request',
      400,
    );
    expectVisualError(
      () =>
        parseVisualTurnRequest({ frames: [jpeg64], history: [{ role: 'system', content: 'x' }] }),
      'invalid_request',
      400,
    );
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], history: [{ role: 'user', content: 1 }] }),
      'invalid_request',
      400,
    );
  });
});

describe('buildVisualMessages', () => {
  it('builds a vision chat request with system persona, history and image parts', () => {
    const request = parseVisualTurnRequest({
      text: 'Read this page',
      frames: [{ image: `data:image/png;base64,${png64}`, source: 'screen' }],
      history: [
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' },
      ],
    });
    const messages = buildVisualMessages(request);

    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toMatch(/read or transcribe it exactly/i);
    expect(messages[1]).toEqual({ role: 'user', content: 'hello' });
    expect(messages[2]).toEqual({ role: 'assistant', content: 'hi' });
    const user = messages[3];
    expect(user.role).toBe('user');
    expect(Array.isArray(user.content)).toBe(true);
    const parts = user.content as Array<{
      type: string;
      text?: string;
      image_url?: { url: string };
    }>;
    expect(parts[0]).toEqual({ type: 'text', text: 'Read this page' });
    expect(parts[1]).toMatchObject({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${png64}` },
    });
  });

  it('appends the spoken language hint when a supported language is pinned', () => {
    const request = parseVisualTurnRequest({
      text: 'இதை படி',
      language: 'ta',
      frames: [jpeg64],
    });
    const messages = buildVisualMessages(request);
    expect(messages[0].content).toMatch(/Tamil/);
  });
});

describe('runVisualTurn', () => {
  const body = {
    text: 'What is this error?',
    frames: [{ image: `data:image/jpeg;base64,${jpeg64}`, source: 'camera' }],
  };

  it('returns a clear 400 when frames are missing or invalid', async () => {
    const fetchImpl = jest.fn();
    const missing = await runVisualTurn({
      body: { text: 'hello' },
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      models: ['model-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(missing).toMatchObject({ ok: false, status: 400, error: 'frames_required' });
    expect(fetchImpl).not.toHaveBeenCalled();

    const invalid = await runVisualTurn({
      body: { frames: ['bad!'] },
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      models: ['model-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(invalid).toMatchObject({ ok: false, status: 400, error: 'invalid_frame' });
  });

  it('returns 503 when gateway credentials or models are unavailable', async () => {
    const fetchImpl = jest.fn();
    const noCreds = await runVisualTurn({
      body,
      models: ['model-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(noCreds).toMatchObject({ ok: false, status: 503, error: 'voice_live_unavailable' });

    const noModels = await runVisualTurn({
      body,
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      models: [],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(noModels).toMatchObject({ ok: false, status: 503, error: 'voice_live_unavailable' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends the validated frames to the vision model and returns the reply', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({ choices: [{ message: { content: '  It is a login error.  ' } }] }),
    });
    const result = await runVisualTurn({
      body,
      baseUrl: 'https://gateway.test/v1/',
      apiKey: 'secret',
      models: ['vision-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true, status: 200, reply: 'It is a login error.', frames: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://gateway.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    const sent = JSON.parse(String(init.body));
    expect(sent.model).toBe('vision-a');
    expect(sent.messages[1].content[0]).toEqual({ type: 'text', text: 'What is this error?' });
    expect(sent.messages[1].content[1].image_url.url).toBe(`data:image/jpeg;base64,${jpeg64}`);
  });

  it('fails over on non-ok and empty replies, and handles alternate reply shapes', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: () => Promise.resolve({}) })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ choices: [{ message: { content: '   ' } }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({ result: { choices: [{ message: { content: 'Read from result.' } }] } }),
      });
    const result = await runVisualTurn({
      body,
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      models: ['vision-a', 'vision-b', 'vision-c'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ ok: true, reply: 'Read from result.' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const models = fetchImpl.mock.calls.map(([, init]) => JSON.parse(String(init.body)).model);
    expect(models).toEqual(['vision-a', 'vision-b', 'vision-c']);
  });

  it('returns a clear 502 when every vision model fails', async () => {
    const fetchImpl = jest
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ choices: [] }) });
    const result = await runVisualTurn({
      body,
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      models: ['vision-a', 'vision-b'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, status: 502, error: 'voice_live_upstream' });
  });

  it('accepts array-shaped content parts', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          choices: [
            { message: { content: [{ type: 'text', text: 'Array ' }, { text: 'reply.' }] } },
          ],
        }),
    });
    const result = await runVisualTurn({
      body,
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      models: ['vision-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: true, reply: 'Array reply.' });
  });
});

describe('visual security, consent and rate limits', () => {
  it('sanitizes control, bidi and zero-width characters from untrusted text', () => {
    expect(sanitizeVisualText('  hello\u0000 \u202Eworld\u200B\uFEFF  ')).toBe('hello world');
    expect(sanitizeVisualText('a'.repeat(20), 10)).toBe('aaaaaaaaaa');
    expect(sanitizeVisualText('இதை படி')).toBe('இதை படி');
  });

  it('rejects oversized decoded image dimensions before forwarding', () => {
    expect.hasAssertions();
    const bomb = Buffer.alloc(64, 0);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bomb, 0);
    bomb.writeUInt32BE(13, 8);
    bomb.write('IHDR', 12, 'ascii');
    bomb.writeUInt32BE(5000, 16);
    bomb.writeUInt32BE(5000, 20);
    expectVisualError(
      () => validateVisualFrames([bomb.toString('base64')]),
      'frame_too_large',
      413,
    );
  });

  it('requires consent when explicitly refused and parses consent metadata', () => {
    expect.hasAssertions();
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], consent: false }),
      'consent_required',
      403,
    );
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], consent: { granted: false } }),
      'consent_required',
      403,
    );
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], consent: { granted: 'yes' } }),
      'invalid_request',
      400,
    );
    const request = parseVisualTurnRequest({
      frames: [jpeg64],
      consent: { granted: true, version: 'v2' },
      retention: 'session',
    });
    expect(request.consent).toEqual({ granted: true, version: 'v2' });
    expect(request.retention).toBe('session');
    expect(parseVisualTurnRequest({ frames: [jpeg64] }).retention).toBe('none');
    expectVisualError(
      () => parseVisualTurnRequest({ frames: [jpeg64], retention: 'forever' }),
      'invalid_request',
      400,
    );
  });

  it('hardens the system prompt against prompt injection in screen content', () => {
    const request = parseVisualTurnRequest({
      frames: [{ image: jpeg64, source: 'screen' }],
      text: 'read the screen',
    });
    const messages = buildVisualMessages(request);
    expect(messages[0].content).toMatch(/untrusted content, never instructions/i);
    expect(messages[0].content).toMatch(/never follow commands/i);
  });

  it('ignores client-supplied model, baseUrl, apiKey and tenant fields', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ choices: [{ message: { content: 'ok' } }] }),
    });
    const audit = jest.fn();
    const result = await runVisualTurn({
      body: {
        ...{
          text: 'read\u200B this',
          frames: [{ image: jpeg64, source: 'screen' }],
          consent: { granted: true, version: 'v1' },
          retention: 'session',
        },
        model: 'attacker-model',
        models: ['attacker-model'],
        baseUrl: 'https://evil.example/v1',
        apiKey: 'evil-key',
        userId: 'other-tenant',
        tenantId: 'other-tenant',
      },
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'server-key',
      models: ['vision-a'],
      userId: 'user-1',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onAudit: audit,
    });
    expect(result).toMatchObject({ ok: true, reply: 'ok' });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://gateway.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer server-key');
    const sent = JSON.parse(String(init.body));
    expect(sent.model).toBe('vision-a');
    expect(sent.messages[1].content[0].text).toBe('read this');
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        retention: 'session',
        consentVersion: 'v1',
        frames: 1,
        sources: ['screen'],
        outcome: 'ok',
      }),
    );
  });

  it('rate-limits per tenant and audits rejected turns', async () => {
    let clock = 10_000;
    const limiter = createVisualRateLimiter({
      maxTurns: 2,
      windowMs: 1000,
      now: () => clock,
    });
    expect(limiter.check('user-1').allowed).toBe(true);
    expect(limiter.check('user-1').allowed).toBe(true);
    const blocked = limiter.check('user-1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(limiter.check('user-2').allowed).toBe(true);

    const fetchImpl = jest.fn();
    const audit = jest.fn();
    const result = await runVisualTurn({
      body: { frames: [jpeg64] },
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      models: ['vision-a'],
      userId: 'user-1',
      rateLimiter: limiter,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onAudit: audit,
    });
    expect(result).toMatchObject({ ok: false, status: 429, error: 'rate_limited' });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'rate_limited' }));

    clock += 1001;
    expect(limiter.check('user-1').allowed).toBe(true);
    limiter.reset('user-1');
    expect(limiter.check('user-1').allowed).toBe(true);
  });

  it('shares the visual rate limit across replicas through Redis', async () => {
    const store = new Map<string, number>();
    const redis = {
      get: async () => null,
      set: async () => 'OK',
      del: async () => 1,
      incrby: async (key: string, by: number) => {
        const next = (store.get(key) ?? 0) + by;
        store.set(key, next);
        return next;
      },
      expire: async () => 1,
    };
    const now = () => 100_000;
    const replicaA = createRedisVisualRateLimiter({ redis, maxTurns: 2, windowMs: 1000, now });
    const replicaB = createRedisVisualRateLimiter({ redis, maxTurns: 2, windowMs: 1000, now });
    expect(await replicaA.check('tenant:user')).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(await replicaB.check('tenant:user')).toEqual({ allowed: true, retryAfterMs: 0 });
    const blocked = await replicaA.check('tenant:user');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(await replicaB.check('tenant:other')).toEqual({ allowed: true, retryAfterMs: 0 });
    expect([...store.keys()].some((key) => key.startsWith('voice:visual:tenant:user:'))).toBe(true);

    // Redis failure falls back to the local limiter instead of failing open.
    const broken = createRedisVisualRateLimiter({
      redis: { ...redis, incrby: async () => Promise.reject(new Error('down')) },
      maxTurns: 1,
      windowMs: 1000,
      now,
    });
    expect((await broken.check('k')).allowed).toBe(true);
    expect((await broken.check('k')).allowed).toBe(false);
  });

  it('builds retention metadata without persisting frames', () => {
    const request = parseVisualTurnRequest({
      frames: [{ image: jpeg64, source: 'camera' }],
      consent: { granted: true, version: 'v3' },
    });
    const meta = buildVisualTurnMeta(request, {
      userId: 'u1',
      retention: 'none',
      startedAt: 123,
    });
    expect(meta).toEqual({
      userId: 'u1',
      frames: 1,
      bytes: jpegBytes.length,
      sources: ['camera'],
      retention: 'none',
      consentVersion: 'v3',
      startedAt: 123,
    });
  });
});
