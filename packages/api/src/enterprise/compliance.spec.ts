import JSZip from 'jszip';
import type { ComplianceExport, ComplianceExportCollectedData } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ComplianceHandlerDeps } from './compliance';
import type { ServerRequest } from '~/types/http';
import { buildComplianceArchive, createComplianceHandlers } from './compliance';

const collected: ComplianceExportCollectedData = {
  generatedAt: '2025-01-15T10:30:00.000Z',
  scope: 'user',
  targetId: '507f1f77bcf86cd799439011',
  users: [{ id: '507f1f77bcf86cd799439011', email: 'ada@example.com' }],
  conversations: [
    {
      conversationId: 'conv-1',
      title: 'Retention plan',
      user: '507f1f77bcf86cd799439011',
      createdAt: '2025-01-01T00:00:00.000Z',
    },
  ],
  messages: [
    {
      messageId: 'msg-1',
      conversationId: 'conv-1',
      sender: 'User',
      text: 'hello',
    },
  ],
  files: [
    {
      file_id: 'file-1',
      filename: 'notes.txt',
      bytes: 12,
      type: 'text/plain',
      conversationId: 'conv-1',
    },
  ],
  audit: [
    {
      id: 'audit-1',
      category: 'enterprise',
      action: 'enterprise.domain_added',
      outcome: 'success',
      severity: 'info',
      actor: { type: 'user', id: 'u1', name: 'Ada' },
      target: { type: 'domain', id: 'd1', name: 'example.com' },
      metadata: { a: 1 },
      context: { ip: '10.0.0.1', requestId: 'req-1' },
      timestamp: '2025-01-15T10:30:00.000Z',
    },
  ],
  settings: { user: { id: '507f1f77bcf86cd799439011', role: 'USER' } },
};

function createReq(overrides: Partial<ServerRequest> = {}): ServerRequest {
  return {
    query: {},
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
    ...overrides,
  } as unknown as ServerRequest;
}

function createRes() {
  const json = jest.fn();
  const send = jest.fn();
  const status = jest.fn().mockReturnValue({ json, send });
  const headers: Record<string, string> = {};
  const res = {
    status,
    json,
    send,
    setHeader: jest.fn((name: string, value: string) => {
      headers[name] = value;
    }),
    headersSent: false,
    end: jest.fn(),
  } as unknown as Response;
  return { res, status, json, send, headers };
}

function createHarness(overrides: Partial<ComplianceHandlerDeps> = {}) {
  let record: ComplianceExport = {
    id: '507f1f77bcf86cd799439011',
    status: 'pending',
    scope: 'user',
    targetId: collected.targetId,
    include: ['conversations', 'files', 'audit', 'settings'],
    createdAt: new Date('2025-01-15T10:00:00.000Z'),
  };
  let data: Buffer | undefined;
  const tasks: Array<() => Promise<void>> = [];
  const deps: ComplianceHandlerDeps = {
    createExport: jest.fn().mockImplementation(async (_t, input) => {
      record = {
        ...record,
        scope: input.scope,
        targetId: input.targetId,
        include: input.include ?? record.include,
        requestedBy: input.requestedBy,
      };
      return record;
    }),
    listExports: jest.fn().mockImplementation(async () => [record]),
    getExport: jest.fn().mockImplementation(async () => record),
    getExportWithData: jest
      .fn()
      .mockImplementation(async () => (data ? { ...record, data } : record)),
    updateExport: jest.fn().mockImplementation(async (_t, _id, patch) => {
      record = { ...record, ...patch } as ComplianceExport;
      if (patch.data) data = patch.data;
      return record;
    }),
    collectData: jest.fn().mockResolvedValue(collected),
    schedule: jest.fn((task: () => Promise<void>) => {
      tasks.push(task);
    }),
    audit: jest.fn(),
    ...overrides,
  };
  const handlers = createComplianceHandlers(deps);
  return { deps, handlers, tasks, getRecord: () => record };
}

describe('compliance archive builder', () => {
  it('packs JSON and CSV files for each included section', async () => {
    const { buffer, counts } = await buildComplianceArchive(collected, [
      'conversations',
      'files',
      'audit',
      'settings',
    ]);
    expect(counts).toEqual({
      users: 1,
      conversations: 1,
      messages: 1,
      files: 1,
      audit: 1,
      settings: 1,
    });
    const zip = await JSZip.loadAsync(buffer);
    const names = Object.keys(zip.files).sort();
    expect(names).toEqual(
      expect.arrayContaining([
        'manifest.json',
        'conversations.json',
        'conversations.csv',
        'messages.csv',
        'files.json',
        'files.csv',
        'audit.json',
        'audit.csv',
        'settings.json',
        'settings.csv',
      ]),
    );
    const conversationsCsv = await zip.file('conversations.csv')!.async('string');
    expect(conversationsCsv).toContain('conv-1');
    expect(conversationsCsv).toContain('Retention plan');
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    expect(manifest.scope).toBe('user');
  });

  it('omits excluded sections', async () => {
    const { buffer, counts } = await buildComplianceArchive(collected, ['files']);
    expect(counts.conversations).toBe(0);
    const zip = await JSZip.loadAsync(buffer);
    expect(zip.file('files.csv')).not.toBeNull();
    expect(zip.file('audit.csv')).toBeNull();
    expect(zip.file('conversations.csv')).toBeNull();
  });
});

describe('compliance handlers', () => {
  it('creates an export, processes it asynchronously and downloads the zip', async () => {
    const harness = createHarness();
    const created = createRes();
    await harness.handlers.createComplianceExport(
      createReq({
        body: {
          scope: 'user',
          targetId: collected.targetId,
          include: ['conversations', 'audit'],
        },
      }),
      created.res,
    );
    expect(created.status).toHaveBeenCalledWith(202);
    expect(harness.deps.schedule).toHaveBeenCalledTimes(1);
    expect(harness.tasks).toHaveLength(1);
    expect(harness.deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'enterprise.compliance_export_created' }),
    );

    await harness.tasks[0]();
    expect(harness.deps.collectData).toHaveBeenCalledWith(
      'tenant-a',
      expect.objectContaining({
        scope: 'user',
        targetId: collected.targetId,
        include: ['conversations', 'audit'],
      }),
    );
    const record = harness.getRecord();
    expect(record.status).toBe('completed');
    expect(record.filename).toBe(`compliance-export-${record.id}.zip`);
    expect(record.expiresAt).toBeInstanceOf(Date);
    expect(record.counts?.conversations).toBe(1);

    const statusRes = createRes();
    await harness.handlers.getComplianceExport(
      createReq({ params: { id: record.id } }),
      statusRes.res,
    );
    expect(statusRes.status).toHaveBeenCalledWith(200);
    expect(statusRes.json.mock.calls[0][0].export.status).toBe('completed');

    const download = createRes();
    await harness.handlers.downloadComplianceExport(
      createReq({ params: { id: record.id } }),
      download.res,
    );
    expect(download.status).toHaveBeenCalledWith(200);
    expect(download.headers['Content-Type']).toBe('application/zip');
    expect(download.headers['Content-Disposition']).toContain(record.filename ?? '');
    const buffer = download.send.mock.calls[0][0] as Buffer;
    const zip = await JSZip.loadAsync(buffer);
    expect(zip.file('conversations.json')).not.toBeNull();
    expect(zip.file('audit.csv')).not.toBeNull();
    expect(harness.deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'enterprise.compliance_export_downloaded' }),
    );
  });

  it('rejects invalid export requests', async () => {
    const { handlers } = createHarness();
    for (const body of [
      { scope: 'tenant', targetId: 'x' },
      { scope: 'user', targetId: '' },
      { scope: 'user', targetId: 'x', include: [] },
      { scope: 'user', targetId: 'x', include: ['bogus'] },
    ]) {
      const { res, status } = createRes();
      await handlers.createComplianceExport(createReq({ body }), res);
      expect(status).toHaveBeenCalledWith(400);
    }
  });

  it('returns 409 before completion and 410 after expiry', async () => {
    const pendingHarness = createHarness({
      getExportWithData: jest.fn().mockResolvedValue({
        id: 'exp-1',
        status: 'processing',
        scope: 'user',
        targetId: 'u1',
        include: ['audit'],
      }),
    });
    const pending = createRes();
    await pendingHarness.handlers.downloadComplianceExport(
      createReq({ params: { id: 'exp-1' } }),
      pending.res,
    );
    expect(pending.status).toHaveBeenCalledWith(409);

    const expiredHarness = createHarness({
      getExportWithData: jest.fn().mockResolvedValue({
        id: 'exp-1',
        status: 'completed',
        scope: 'user',
        targetId: 'u1',
        include: ['audit'],
        expiresAt: new Date(Date.now() - 1000),
        data: Buffer.from('zip'),
      }),
    });
    const expired = createRes();
    await expiredHarness.handlers.downloadComplianceExport(
      createReq({ params: { id: 'exp-1' } }),
      expired.res,
    );
    expect(expired.status).toHaveBeenCalledWith(410);
  });

  it('marks the export failed when collection or archiving throws', async () => {
    const harness = createHarness({
      collectData: jest.fn().mockRejectedValue(new Error('collection failed')),
    });
    const created = createRes();
    await harness.handlers.createComplianceExport(
      createReq({ body: { scope: 'user', targetId: collected.targetId } }),
      created.res,
    );
    await harness.tasks[0]();
    expect(harness.getRecord().status).toBe('failed');
    expect(harness.getRecord().error).toBe('collection failed');
  });

  it('lists exports for the caller tenant', async () => {
    const harness = createHarness();
    const { res, status, json } = createRes();
    await harness.handlers.listComplianceExports(createReq(), res);
    expect(harness.deps.listExports).toHaveBeenCalledWith('tenant-a');
    expect(status).toHaveBeenCalledWith(200);
    expect(json.mock.calls[0][0].exports).toHaveLength(1);
  });
});
