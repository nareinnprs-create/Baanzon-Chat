/* eslint-disable @typescript-eslint/no-explicit-any -- test mocks inspect captured response bodies */
import type { NextFunction, Request, Response } from 'express';
import {
  createPublicApiAuth,
  createRateLimiter,
  hasScope,
  normalizeScopes,
  requirePublicApiScope,
  validateScopesInput,
} from './auth';
import { openAIError, PublicApiError, sendOpenAIError } from './errors';
import { createCaptureRequest, createCaptureResponse } from './capture';
import { signWebhookPayload, verifyWebhookSignature } from './webhooks';
import { parseBatchInput, batchResultLines } from './batches';
import { serializeOpenAIFile } from './files';

function mockRes() {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
  };
  return res as unknown as Response & {
    statusCode: number;
    body: any;
    headers: Record<string, string>;
  };
}

describe('publicApi auth helpers', () => {
  it('normalizes and validates scopes', () => {
    expect(normalizeScopes()).toEqual(['*']);
    expect(normalizeScopes(['chat', '', 3 as unknown as string])).toEqual(['chat']);
    expect(hasScope(['*'], 'chat')).toBe(true);
    expect(hasScope(['chat'], 'chat')).toBe(true);
    expect(hasScope(['models'], 'chat')).toBe(false);
    expect(validateScopesInput(undefined)).toEqual(['*']);
    expect(validateScopesInput([])).toBeNull();
    expect(validateScopesInput(['chat', 'chat', 'models'])).toEqual(['chat', 'models']);
    expect(validateScopesInput(['nope'])).toBeNull();
    expect(validateScopesInput('chat')).toBeNull();
  });

  it('rate limits per key and resets windows', () => {
    let now = 1000;
    const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 2, now: () => now });
    expect(limiter.consume('a')).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.consume('a')).toMatchObject({ allowed: true, remaining: 0 });
    expect(limiter.consume('a')).toMatchObject({ allowed: false, remaining: 0 });
    now = 2500;
    expect(limiter.consume('a')).toMatchObject({ allowed: true, remaining: 1 });
    limiter.reset();
    expect(limiter.consume('b')).toMatchObject({ allowed: true, remaining: 1 });
  });

  it('uses the shared consume hook and falls back to the local bucket when it returns null', async () => {
    const consume = jest.fn(async () => ({
      allowed: false,
      limit: 10,
      remaining: 0,
      resetAt: Date.now() + 5000,
    }));
    const deps = {
      validateAgentApiKey: jest.fn(async () => ({ userId: 'u1', keyId: 'k1', scopes: ['chat'] })),
      findUser: jest.fn(async () => ({ _id: 'u1', role: 'USER' })),
      isPrincipalActive: jest.fn(async () => true),
      recordUsage: jest.fn(async () => undefined),
    };
    const auth = createPublicApiAuth(deps, { maxRequests: 10, consume });
    const blocked = mockRes();
    const next = jest.fn();
    await auth({ headers: { authorization: 'Bearer key' } } as Request, blocked, next);
    expect(consume).toHaveBeenCalledWith('k1', { windowMs: 60_000, maxRequests: 10 });
    expect(blocked.statusCode).toBe(429);
    expect(next).not.toHaveBeenCalled();

    const fallbackAuth = createPublicApiAuth(deps, {
      maxRequests: 10,
      consume: jest.fn(async () => null),
    });
    const allowed = mockRes();
    await fallbackAuth({ headers: { authorization: 'Bearer key' } } as Request, allowed, next);
    expect(allowed.statusCode).toBe(200);
    expect(next).toHaveBeenCalled();
  });

  it('enforces scopes with clear errors', () => {
    const res = mockRes();
    const next = jest.fn() as NextFunction;
    requirePublicApiScope('chat')({ headers: {} } as Request, res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();

    const denied = mockRes();
    requirePublicApiScope('chat')(
      { user: { id: 'u1' }, apiKeyScopes: ['models'] } as unknown as Request,
      denied,
      next,
    );
    expect(denied.statusCode).toBe(403);
    expect((denied.body as any).error.code).toBe('insufficient_scope');

    const allowed = mockRes();
    requirePublicApiScope('chat')(
      { user: { id: 'u1' }, apiKeyScopes: ['*'] } as unknown as Request,
      allowed,
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('authenticates API keys and handles failures', async () => {
    const deps = {
      validateAgentApiKey: jest.fn(),
      findUser: jest.fn(),
      isPrincipalActive: jest.fn(async () => true),
      recordUsage: jest.fn(async () => undefined),
    };
    const auth = createPublicApiAuth(deps, { maxRequests: 10 });

    const missing = mockRes();
    await auth({ headers: {} } as Request, missing, jest.fn() as NextFunction);
    expect(missing.statusCode).toBe(401);

    deps.validateAgentApiKey.mockResolvedValueOnce(null);
    const invalid = mockRes();
    await auth({ headers: { authorization: 'Bearer bad' } } as Request, invalid, jest.fn());
    expect(invalid.statusCode).toBe(401);

    deps.validateAgentApiKey.mockResolvedValueOnce({ userId: 'u1', keyId: 'k1', scopes: ['chat'] });
    deps.findUser.mockResolvedValueOnce(null);
    const noUser = mockRes();
    await auth({ headers: { authorization: 'Bearer key' } } as Request, noUser, jest.fn());
    expect(noUser.statusCode).toBe(401);

    deps.validateAgentApiKey.mockResolvedValueOnce({ userId: 'u1', keyId: 'k1' });
    deps.findUser.mockResolvedValueOnce({ _id: 'u1', role: 'USER' });
    deps.isPrincipalActive.mockResolvedValueOnce(false);
    const inactive = mockRes();
    await auth({ headers: { authorization: 'Bearer key' } } as Request, inactive, jest.fn());
    expect(inactive.statusCode).toBe(409);

    deps.validateAgentApiKey.mockResolvedValueOnce({ userId: 'u1', keyId: 'k1', scopes: ['chat'] });
    deps.findUser.mockResolvedValueOnce({ _id: 'u1', role: 'USER' });
    deps.isPrincipalActive.mockResolvedValueOnce(true);
    const ok = mockRes();
    const next = jest.fn();
    const req = {
      headers: { authorization: 'Bearer key' },
      path: '/models',
      method: 'GET',
    } as Request;
    await auth(req, ok, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(ok.headers['x-ratelimit-limit']).toBe('10');
    expect((req as any).user.id).toBe('u1');
    expect(deps.recordUsage).toHaveBeenCalled();

    deps.validateAgentApiKey.mockRejectedValueOnce(new Error('boom'));
    const errRes = mockRes();
    await auth({ headers: { authorization: 'Bearer key' } } as Request, errRes, jest.fn());
    expect(errRes.statusCode).toBe(500);
  });
});

describe('publicApi errors and capture', () => {
  it('builds OpenAI error shapes', () => {
    expect(openAIError('bad')).toMatchObject({ error: { message: 'bad', code: null } });
    expect(new PublicApiError(400, 'bad', 't', 'c')).toMatchObject({
      status: 400,
      type: 't',
      code: 'c',
    });
    const res = mockRes();
    sendOpenAIError(res, 400, 'bad', 't', 'c');
    expect(res.statusCode).toBe(400);
    expect((res.body as any).error.code).toBe('c');
  });

  it('captures JSON, text, SSE and event emitter behavior', async () => {
    const jsonCap = createCaptureResponse();
    jsonCap.res.status(201).json({ ok: true });
    await expect(jsonCap.result).resolves.toEqual({ statusCode: 201, body: { ok: true } });

    const textCap = createCaptureResponse();
    textCap.res.send('hello');
    await expect(textCap.result).resolves.toEqual({ statusCode: 200, body: { text: 'hello' } });

    const sseCap = createCaptureResponse();
    sseCap.res.write('data: {"a":1}\n\n');
    sseCap.res.end();
    await expect(sseCap.result).resolves.toEqual({
      statusCode: 200,
      body: { text: 'data: {"a":1}\n\n' },
    });

    const rawJsonCap = createCaptureResponse();
    rawJsonCap.res.end('{"raw":true}');
    await expect(rawJsonCap.result).resolves.toEqual({ statusCode: 200, body: { raw: true } });

    const cap = createCaptureResponse();
    const listener = jest.fn();
    cap.res.on('close', listener);
    expect(cap.res.emit('close', 1)).toBe(true);
    expect(listener).toHaveBeenCalledWith(1);
    expect(cap.res.emit('missing')).toBe(false);
    cap.res.off('close', listener);
    expect(cap.res.emit('close')).toBe(false);

    const req = createCaptureRequest({ body: { a: 1 }, user: { id: 'u1' }, config: { x: 1 } });
    expect(req.body).toEqual({ a: 1 });
    expect(req.on('aborted', jest.fn())).toBe(req);
    expect(req.off('aborted', jest.fn())).toBe(req);
  });

  it('serializes public files', () => {
    expect(
      serializeOpenAIFile({
        file_id: 'f1',
        filename: 'a.txt',
        bytes: 10,
        purpose: 'assistants',
        createdAt: '2026-01-01T00:00:00.000Z',
      } as any),
    ).toMatchObject({ id: 'f1', object: 'file', filename: 'a.txt', bytes: 10 });
  });
});

describe('publicApi batch parsing and webhooks', () => {
  it('parses JSONL, arrays, requests wrapper and single request', () => {
    const line =
      '{"custom_id":"a","body":{"model":"m","messages":[{"role":"user","content":"hi"}]}}';
    expect(parseBatchInput(line)).toHaveLength(1);
    expect(parseBatchInput(`\n${line}\n`)).toHaveLength(1);
    expect(parseBatchInput([JSON.parse(line)])).toHaveLength(1);
    expect(parseBatchInput({ input: line })).toHaveLength(1);
    expect(parseBatchInput({ requests: [JSON.parse(line)] })).toHaveLength(1);
    expect(
      parseBatchInput({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }),
    ).toHaveLength(1);

    expect(() => parseBatchInput('')).toThrow(PublicApiError);
    expect(() => parseBatchInput('not json')).toThrow(PublicApiError);
    expect(() => parseBatchInput([])).toThrow(PublicApiError);
    expect(() => parseBatchInput([JSON.parse(line), JSON.parse(line)])).toThrow(PublicApiError);
    expect(() => parseBatchInput('{"custom_id":"a","body":{"model":"m"}}')).toThrow(PublicApiError);
    expect(() =>
      parseBatchInput('{"custom_id":"a","method":"GET","body":{"model":"m","messages":[]}}'),
    ).toThrow(PublicApiError);
    expect(() => parseBatchInput({ nope: true })).toThrow(PublicApiError);
    expect(() => parseBatchInput(line, { maxRequests: 0 })).toThrow(PublicApiError);
  });

  it('builds batch result lines for completed and failed requests', () => {
    const lines = batchResultLines({
      id: 'b1',
      status: 'completed',
      requests: [
        { custom_id: 'ok', status: 'completed', response: { status_code: 200, body: { ok: 1 } } },
        { custom_id: 'bad', status: 'failed', error: { message: 'failed' } },
      ],
    } as any);
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toMatchObject({ custom_id: 'ok', response: { status_code: 200 } });
    expect(JSON.parse(lines[1])).toMatchObject({ custom_id: 'bad', error: { message: 'failed' } });
  });

  it('signs and verifies webhook payloads', () => {
    const payload = '{"event":"test"}';
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signWebhookPayload('whsec_test', timestamp, payload);
    expect(verifyWebhookSignature({ secret: 'whsec_test', timestamp, payload, signature })).toBe(
      true,
    );
    expect(verifyWebhookSignature({ secret: 'wrong', timestamp, payload, signature })).toBe(false);
    expect(
      verifyWebhookSignature({
        secret: 'whsec_test',
        timestamp: timestamp - 1000,
        payload,
        signature,
      }),
    ).toBe(false);
    expect(
      verifyWebhookSignature({ secret: 'whsec_test', timestamp: 'nan', payload, signature }),
    ).toBe(false);
  });
});
