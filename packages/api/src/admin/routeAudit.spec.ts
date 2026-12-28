import type { Request, Response } from 'express';
import { createRouteAudit } from './routeAudit';

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    send(body?: unknown) {
      res.body = body;
      return res;
    },
    end() {
      return res;
    },
  };
  return res;
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('createRouteAudit', () => {
  it('records a successful entry with actor, target, context and metadata', async () => {
    const recordAuditEntry = jest.fn(async () => null);
    const middleware = createRouteAudit({
      recordAuditEntry,
      action: 'admin.group_created',
      target: (req) => ({ type: 'group', id: (req.params as { id?: string }).id }),
      metadata: (req) => ({ userId: req.body.userId }),
    });
    const req = {
      params: { id: 'g1' },
      body: { userId: 'u2' },
      headers: { 'user-agent': 'jest', 'x-forwarded-for': '203.0.113.9' },
      ip: '10.0.0.1',
      user: { id: 'admin-1', name: 'Admin', tenantId: 'tenant-a' },
    } as unknown as Request;
    const res = mockRes();
    const next = jest.fn();
    middleware(req, res as unknown as Response, next);
    expect(next).toHaveBeenCalledTimes(1);

    res.status(201).json({ ok: true });
    await flush();

    expect(recordAuditEntry).toHaveBeenCalledTimes(1);
    expect(recordAuditEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin.group_created',
        outcome: 'success',
        severity: 'info',
        actor: { type: 'user', id: 'admin-1', name: 'Admin' },
        target: { type: 'group', id: 'g1' },
        metadata: { userId: 'u2' },
        tenantId: 'tenant-a',
        context: expect.objectContaining({ ip: '10.0.0.1', userAgent: 'jest' }),
      }),
    );
  });

  it('maps 401/403 to denied and other errors to failure with warning severity', async () => {
    const recordAuditEntry = jest.fn(async () => null);
    const middleware = createRouteAudit({
      recordAuditEntry,
      action: 'auth.login',
      target: { type: 'user' },
    });

    const deniedRes = mockRes();
    middleware(
      { headers: {}, body: { email: 'user@example.com' } } as unknown as Request,
      deniedRes as unknown as Response,
      jest.fn(),
    );
    deniedRes.status(403).json({ error: 'nope' });
    await flush();
    expect(recordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'auth.login',
        outcome: 'denied',
        severity: 'warning',
        actor: expect.objectContaining({ type: 'user', name: 'user@example.com' }),
      }),
    );

    const failedRes = mockRes();
    middleware(
      { headers: {}, body: {}, user: { id: 'u1', email: 'a@b.c' } } as unknown as Request,
      failedRes as unknown as Response,
      jest.fn(),
    );
    failedRes.status(400).json({ error: 'bad' });
    await flush();
    expect(recordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ outcome: 'failure', severity: 'warning' }),
    );
  });

  it('logs and still flushes the response when audit persistence fails', async () => {
    const recordAuditEntry = jest.fn(async () => {
      throw new Error('db down');
    });
    const logger = { error: jest.fn(), warn: jest.fn() };
    const middleware = createRouteAudit({
      recordAuditEntry,
      action: 'auth.logout',
      target: { type: 'user' },
      logger,
    });
    const res = mockRes();
    middleware(
      { headers: {}, user: { id: 'u1' } } as unknown as Request,
      res as unknown as Response,
      jest.fn(),
    );
    res.status(204).send();
    await flush();
    await flush();
    expect(recordAuditEntry).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalled();
    expect(res.statusCode).toBe(204);
  });

  it('records only once when res.json delegates to res.send', async () => {
    const recordAuditEntry = jest.fn(async () => null);
    const middleware = createRouteAudit({
      recordAuditEntry,
      action: 'auth.logout',
      target: { type: 'user' },
    });
    const res = mockRes();
    middleware(
      { headers: {}, user: { id: 'u1' } } as unknown as Request,
      res as unknown as Response,
      jest.fn(),
    );
    res.json({ ok: true });
    res.send({ ok: true });
    res.end();
    await flush();
    expect(recordAuditEntry).toHaveBeenCalledTimes(1);
  });
});
