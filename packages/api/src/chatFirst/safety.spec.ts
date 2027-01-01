import {
  APPROVAL_TOKEN_TTL_MS,
  createApprovalToken,
  createChatFirstRateLimiter,
  createRedisChatFirstRateLimiter,
  hashApprovalInput,
  recordChatFirstAudit,
  verifyApprovalToken,
} from './safety';

describe('chat-first approval tokens', () => {
  const binding = {
    userId: 'user-1',
    toolId: 'browser-agent',
    toolName: 'browser_navigate',
    input: { url: 'https://example.com', goal: 'Open example' },
  };

  it('issues a short-lived token bound to user, tool and input', () => {
    const { token, expiresAt } = createApprovalToken({ ...binding, now: 1_000 });
    expect(expiresAt).toBe(1_000 + APPROVAL_TOKEN_TTL_MS);
    expect(verifyApprovalToken(token, binding, { now: 1_000 })).toEqual({
      ok: true,
      expiresAt,
    });
  });

  it('rejects tampered input, tool or user bindings', () => {
    const { token } = createApprovalToken({ ...binding, now: 1_000 });
    expect(
      verifyApprovalToken(
        token,
        { ...binding, input: { url: 'https://evil.example', goal: 'Open example' } },
        { now: 1_000 },
      ),
    ).toMatchObject({ ok: false, code: 'APPROVAL_INVALID' });
    expect(
      verifyApprovalToken(token, { ...binding, userId: 'user-2' }, { now: 1_000 }),
    ).toMatchObject({ ok: false, code: 'APPROVAL_INVALID' });
    expect(
      verifyApprovalToken(
        token,
        { ...binding, toolId: 'messaging', toolName: 'messaging_actions' },
        { now: 1_000 },
      ),
    ).toMatchObject({ ok: false, code: 'APPROVAL_INVALID' });

    const [payload, signature] = token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
        uid: 'user-2',
      }),
      'utf8',
    ).toString('base64url');
    expect(
      verifyApprovalToken(`${tamperedPayload}.${signature}`, binding, { now: 1_000 }),
    ).toMatchObject({ ok: false, code: 'APPROVAL_INVALID' });
    expect(verifyApprovalToken('garbage', binding, { now: 1_000 })).toMatchObject({
      ok: false,
      code: 'APPROVAL_INVALID',
    });
    expect(verifyApprovalToken(undefined, binding, { now: 1_000 })).toMatchObject({
      ok: false,
      code: 'APPROVAL_INVALID',
    });
  });

  it('rejects an expired token', () => {
    const { token, expiresAt } = createApprovalToken({ ...binding, now: 1_000 });
    expect(verifyApprovalToken(token, binding, { now: expiresAt - 1 }).ok).toBe(true);
    expect(verifyApprovalToken(token, binding, { now: expiresAt })).toMatchObject({
      ok: false,
      code: 'APPROVAL_EXPIRED',
    });
  });

  it('hashes input canonically regardless of key order', () => {
    const a = hashApprovalInput({ b: { d: 3, c: 2 }, a: [1, 2] });
    const b = hashApprovalInput({ a: [1, 2], b: { c: 2, d: 3 } });
    expect(a).toBe(b);
    expect(hashApprovalInput({ a: [2, 1] })).not.toBe(hashApprovalInput({ a: [1, 2] }));
  });

  it('still verifies when no approval secret is configured outside production (process-local fallback)', () => {
    const previous = {
      NODE_ENV: process.env.NODE_ENV,
      CHAT_FIRST_APPROVAL_SECRET: process.env.CHAT_FIRST_APPROVAL_SECRET,
      JWT_SECRET: process.env.JWT_SECRET,
      CREDENTIALS_KEY: process.env.CREDENTIALS_KEY,
      CREDS_KEY: process.env.CREDS_KEY,
    };
    process.env.NODE_ENV = 'test';
    delete process.env.CHAT_FIRST_APPROVAL_SECRET;
    delete process.env.JWT_SECRET;
    delete process.env.CREDENTIALS_KEY;
    delete process.env.CREDS_KEY;
    try {
      const { token } = createApprovalToken(binding);
      expect(verifyApprovalToken(token, binding).ok).toBe(true);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it('fails closed in production when CHAT_FIRST_APPROVAL_SECRET is missing', () => {
    const previous = {
      NODE_ENV: process.env.NODE_ENV,
      CHAT_FIRST_APPROVAL_SECRET: process.env.CHAT_FIRST_APPROVAL_SECRET,
      JWT_SECRET: process.env.JWT_SECRET,
    };
    process.env.NODE_ENV = 'production';
    delete process.env.CHAT_FIRST_APPROVAL_SECRET;
    process.env.JWT_SECRET = 'known-jwt-secret';
    try {
      expect(() => createApprovalToken(binding)).toThrow(/secret is not configured/i);
      expect(verifyApprovalToken('anything', binding)).toMatchObject({
        ok: false,
        code: 'APPROVAL_UNAVAILABLE',
      });
      expect(() => createApprovalToken({ ...binding, userId: 'user-2' })).toThrow(
        /secret is not configured/i,
      );
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it('works in production when CHAT_FIRST_APPROVAL_SECRET is set', () => {
    const previous = {
      NODE_ENV: process.env.NODE_ENV,
      CHAT_FIRST_APPROVAL_SECRET: process.env.CHAT_FIRST_APPROVAL_SECRET,
    };
    process.env.NODE_ENV = 'production';
    process.env.CHAT_FIRST_APPROVAL_SECRET = 'prod-approval-secret';
    try {
      const { token } = createApprovalToken({ ...binding, now: 1_000 });
      expect(verifyApprovalToken(token, binding, { now: 1_000 })).toEqual({
        ok: true,
        expiresAt: 1_000 + APPROVAL_TOKEN_TTL_MS,
      });
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });
});

describe('chat-first audit PII redaction', () => {
  it('redacts Aadhaar, PAN, phone and email before logging and persisting', async () => {
    const info = jest.fn((..._args: unknown[]) => undefined);
    const persist = jest.fn(
      async (_userId: string, _kind: string, _data: Record<string, unknown>) => undefined,
    );
    const prompt =
      'Customer user@example.com PAN ABCDE1234F Aadhaar 1234 5678 9012 phone +91 9876543210';
    await recordChatFirstAudit(
      { logger: { info }, persist },
      { userId: 'u1', source: 'execute', toolId: 'study', ok: true, promptPreview: prompt },
    );
    const persisted = persist.mock.calls[0][2] as { promptPreview: string };
    const logged = info.mock.calls[0][1] as { promptPreview: string };
    for (const payload of [persisted, logged]) {
      expect(payload.promptPreview).toContain('[EMAIL_REDACTED]');
      expect(payload.promptPreview).toContain('[PAN_REDACTED]');
      expect(payload.promptPreview).toContain('[AADHAAR_REDACTED]');
      expect(payload.promptPreview).toContain('[PHONE_REDACTED]');
      expect(payload.promptPreview).not.toContain('user@example.com');
      expect(payload.promptPreview).not.toContain('ABCDE1234F');
      expect(payload.promptPreview).not.toContain('5678 9012');
      expect(payload.promptPreview).not.toContain('9876543210');
    }
  });

  it('redacts before slicing the 300-char preview', async () => {
    const persist = jest.fn(
      async (_userId: string, _kind: string, _data: Record<string, unknown>) => undefined,
    );
    const prompt = `${'a'.repeat(290)} user@example.com`;
    await recordChatFirstAudit(
      { persist },
      { userId: 'u1', source: 'execute', ok: true, promptPreview: prompt },
    );
    const preview = (persist.mock.calls[0][2] as { promptPreview: string }).promptPreview;
    expect(preview.length).toBeLessThanOrEqual(300);
    expect(preview).not.toContain('user@');
  });
});

describe('chat-first rate limiter single-replica behaviour', () => {
  it('keeps counters per limiter instance', () => {
    const first = createChatFirstRateLimiter({ limit: 1, windowMs: 1000 });
    const second = createChatFirstRateLimiter({ limit: 1, windowMs: 1000 });
    expect(first.check('u1', 100).allowed).toBe(true);
    expect(first.check('u1', 200).allowed).toBe(false);
    expect(second.check('u1', 200).allowed).toBe(true);
  });

  it('uses the shared Redis counter when available and falls back locally on error', async () => {
    const counts = new Map<string, number>();
    const redis = {
      incr: jest.fn(async (key: string) => {
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return next;
      }),
      pexpire: jest.fn(async () => 1),
      pttl: jest.fn(async () => 500),
    };
    const limiter = createRedisChatFirstRateLimiter({ limit: 1, windowMs: 1000, redis });

    const first = await limiter.checkAsync('u1', 100);
    expect(first.allowed).toBe(true);
    const second = await limiter.checkAsync('u1', 200);
    expect(second.allowed).toBe(false);
    expect(second.retryAfterMs).toBe(500);

    const failing = {
      incr: jest.fn(async () => {
        throw new Error('redis down');
      }),
      pexpire: jest.fn(async () => 1),
      pttl: jest.fn(async () => 500),
    };
    const fallback = createRedisChatFirstRateLimiter({ limit: 1, windowMs: 1000, redis: failing });
    expect((await fallback.checkAsync('u2', 100)).allowed).toBe(true);
    expect((await fallback.checkAsync('u2', 200)).allowed).toBe(false);
  });
});
