import { EventEmitter } from 'events';
import type { AdminAuditLogEntry } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createEnterpriseAuditHandlers } from './audit';

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

const entry: AdminAuditLogEntry = {
  id: '507f1f77bcf86cd799439011',
  schemaVersion: 1,
  category: 'grant',
  action: 'grant.assigned',
  outcome: 'success',
  severity: 'info',
  actor: { type: 'user', id: '507f1f77bcf86cd799439012', name: 'Ada Admin' },
  target: { type: 'role', id: 'ADMIN', name: 'ADMIN' },
  metadata: { capability: 'manage:users' },
  integrity: { seq: 1, hash: 'a'.repeat(64), prevHash: '0'.repeat(64) },
  timestamp: '2025-01-15T10:30:00.000Z',
};

function createReq(query: Record<string, unknown> = {}): ServerRequest {
  return {
    query,
    params: {},
    body: {},
    headers: {},
    user: {
      _id: { toString: () => '507f1f77bcf86cd799439099' },
      id: '507f1f77bcf86cd799439099',
      role: 'ADMIN',
      tenantId: 'tenant-a',
      name: 'Admin',
    },
    once: jest.fn(),
    removeListener: jest.fn(),
  } as unknown as ServerRequest;
}

function createJsonRes() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const res = { status, json, setHeader: jest.fn() } as unknown as Response;
  return { res, status, json };
}

function createStreamRes() {
  const emitter = new EventEmitter();
  const chunks: string[] = [];
  const headers: Record<string, string> = {};
  let ended = false;
  const res = Object.assign(emitter, {
    setHeader: jest.fn((name: string, value: string) => {
      headers[name] = value;
    }),
    write: jest.fn((chunk: string) => {
      chunks.push(chunk);
      return true;
    }),
    end: jest.fn(() => {
      ended = true;
    }),
    headersSent: false,
    status: jest.fn().mockReturnValue({ json: jest.fn() }),
    removeListener: emitter.removeListener.bind(emitter),
  }) as unknown as Response;
  return { res, chunks, headers, ended: () => ended, emitter };
}

function createDeps(overrides: Record<string, unknown> = {}) {
  return {
    listAuditLogPage: jest.fn().mockResolvedValue({
      entries: [entry],
      total: 1,
      nextCursor: null,
    }),
    streamAuditLogEntries: jest.fn().mockImplementation(async (_tenant, _filters, onEntry) => {
      await onEntry(entry);
      return { count: 1, truncated: false };
    }),
    getRetentionMetadata: jest.fn().mockResolvedValue({
      chainKey: 'tenant:tenant-a',
      totalEntries: 1,
      oldestEntryAt: entry.timestamp,
      newestEntryAt: entry.timestamp,
      defaultAuditDays: 365,
      policies: [],
    }),
    ...overrides,
  };
}

describe('enterprise audit handlers', () => {
  it('lists audit entries with parsed filters and tenant scoping', async () => {
    const deps = createDeps();
    const handlers = createEnterpriseAuditHandlers(deps);
    const { res, status, json } = createJsonRes();
    await handlers.listAuditLog(
      createReq({
        actor: 'Ada',
        action: 'grant.assigned,enterprise.domain_added',
        resourceType: 'role',
        resource: 'ADM',
        from: '2025-01-01',
        to: '2025-01-31',
        limit: '25',
        offset: '50',
      }),
      res,
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(deps.listAuditLogPage).toHaveBeenCalledWith('tenant-a', {
      search: undefined,
      category: undefined,
      action: ['grant.assigned', 'enterprise.domain_added'],
      outcome: undefined,
      severity: undefined,
      actorType: undefined,
      actorId: undefined,
      actorQuery: 'Ada',
      targetType: 'role',
      targetId: undefined,
      targetQuery: 'ADM',
      capability: undefined,
      from: new Date('2025-01-01T00:00:00.000Z'),
      to: new Date('2025-01-31T23:59:59.999Z'),
      limit: 25,
      offset: 50,
      cursor: undefined,
    });
    expect(json).toHaveBeenCalledWith({ entries: [entry], total: 1, nextCursor: null });
  });

  it('rejects invalid date ranges and bad pagination', async () => {
    const handlers = createEnterpriseAuditHandlers(createDeps());
    const badDate = createJsonRes();
    await handlers.listAuditLog(createReq({ from: '2025-02-31' }), badDate.res);
    expect(badDate.status).toHaveBeenCalledWith(400);

    const reversed = createJsonRes();
    await handlers.listAuditLog(createReq({ from: '2025-02-01', to: '2025-01-01' }), reversed.res);
    expect(reversed.status).toHaveBeenCalledWith(400);

    const badLimit = createJsonRes();
    await handlers.listAuditLog(createReq({ limit: '501' }), badLimit.res);
    expect(badLimit.status).toHaveBeenCalledWith(400);
  });

  it('exports CSV with BOM, header, escaped rows and truncation marker', async () => {
    const deps = createDeps({
      streamAuditLogEntries: jest.fn().mockImplementation(async (_t, _f, onEntry) => {
        await onEntry({ ...entry, actor: { ...entry.actor, name: '=cmd()' } });
        return { count: 1, truncated: true };
      }),
    });
    const handlers = createEnterpriseAuditHandlers(deps);
    const { res, chunks, headers, ended } = createStreamRes();
    await handlers.exportAuditLogCsv(createReq({ action: 'grant.assigned' }), res);
    const body = chunks.join('');
    expect(headers['Content-Type']).toContain('text/csv');
    expect(headers['Content-Disposition']).toContain('audit-log-');
    expect(body.startsWith('\uFEFF')).toBe(true);
    expect(body).toContain('Timestamp,Category,Action');
    expect(body).toContain("'=cmd()");
    expect(body).toContain('# TRUNCATED');
    expect(ended()).toBe(true);
  });

  it('exports valid JSON with entries and truncation flag', async () => {
    const handlers = createEnterpriseAuditHandlers(createDeps());
    const { res, chunks, headers, ended } = createStreamRes();
    await handlers.exportAuditLogJson(createReq({ action: 'grant.assigned' }), res);
    const body = chunks.join('');
    expect(headers['Content-Type']).toContain('application/json');
    expect(headers['Content-Disposition']).toContain('.json');
    const parsed = JSON.parse(body) as { entries: AdminAuditLogEntry[]; truncated: boolean };
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0].id).toBe(entry.id);
    expect(parsed.truncated).toBe(false);
    expect(ended()).toBe(true);
  });

  it('returns retention metadata for the caller tenant', async () => {
    const deps = createDeps();
    const handlers = createEnterpriseAuditHandlers(deps);
    const { res, status, json } = createJsonRes();
    const req = createReq();
    await handlers.getAuditRetention(req, res);
    expect(deps.getRetentionMetadata).toHaveBeenCalledWith('tenant-a', req);
    expect(status).toHaveBeenCalledWith(200);
    expect(json.mock.calls[0][0].retention.totalEntries).toBe(1);
  });
});
