import type { RetentionPolicy, RetentionPurgeReport } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createRetentionHandlers, createRetentionPurgeJob } from './retention';

const policy: RetentionPolicy = {
  id: '507f1f77bcf86cd799439011',
  scope: 'workspace',
  targetId: '507f1f77bcf86cd799439012',
  conversationDays: 30,
  uploadDays: 60,
  auditDays: 365,
  enabled: true,
};

const report: RetentionPurgeReport = {
  dryRun: true,
  scope: 'workspace',
  targetId: policy.targetId,
  cutoffs: {
    conversations: '2025-01-01T00:00:00.000Z',
    uploads: '2024-12-01T00:00:00.000Z',
    audit: '2024-01-01T00:00:00.000Z',
  },
  counts: {
    conversations: 2,
    messages: 5,
    files: 1,
    auditEntries: 3,
    memories: 0,
    artifacts: 0,
    workflows: 0,
    indiaRecords: 0,
    meiliDocuments: 0,
  },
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
  const status = jest.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  return { res, status, json };
}

function createDeps(overrides: Record<string, unknown> = {}) {
  return {
    listPolicies: jest.fn().mockResolvedValue([policy]),
    getPolicy: jest.fn().mockResolvedValue(policy),
    createPolicy: jest.fn().mockResolvedValue(policy),
    updatePolicy: jest.fn().mockResolvedValue(policy),
    deletePolicy: jest.fn().mockResolvedValue(policy),
    runPurge: jest.fn().mockResolvedValue(report),
    defaults: { conversationDays: 30, uploadDays: 60, auditDays: 365 },
    audit: jest.fn(),
    ...overrides,
  };
}

describe('retention purge job helper', () => {
  it('forces dryRun true/false through runPurge', async () => {
    const runPurge = jest.fn().mockResolvedValue(report);
    const job = createRetentionPurgeJob({ runPurge });
    const input = { scope: 'user' as const, targetId: 'u1', conversationDays: 7 };
    await job.dryRun('tenant-a', input);
    expect(runPurge).toHaveBeenCalledWith('tenant-a', { ...input, dryRun: true });
    await job.run('tenant-a', input);
    expect(runPurge).toHaveBeenLastCalledWith('tenant-a', { ...input, dryRun: false });
  });
});

describe('retention handlers', () => {
  it('lists policies with defaults and tenant scope', async () => {
    const deps = createDeps();
    const handlers = createRetentionHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.listPolicies(createReq(), res);
    expect(deps.listPolicies).toHaveBeenCalledWith('tenant-a');
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({
      policies: [policy],
      defaults: deps.defaults,
    });
  });

  it('creates a policy with defaults and validation', async () => {
    const deps = createDeps();
    const handlers = createRetentionHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.createPolicy(createReq({ body: { scope: 'user', targetId: '  u1  ' } }), res);
    expect(deps.createPolicy).toHaveBeenCalledWith('tenant-a', {
      scope: 'user',
      targetId: 'u1',
      conversationDays: 30,
      uploadDays: 60,
      auditDays: 365,
      enabled: true,
      updatedBy: '507f1f77bcf86cd799439099',
    });
    expect(status).toHaveBeenCalledWith(201);
    expect(json.mock.calls[0][0]).toEqual({ policy });
    expect(deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enterprise.retention_created',
        actorId: '507f1f77bcf86cd799439099',
        tenantId: 'tenant-a',
      }),
    );
  });

  it('rejects invalid scope, target and day ranges', async () => {
    const handlers = createRetentionHandlers(createDeps());
    for (const body of [
      { scope: 'tenant', targetId: 'x' },
      { scope: 'user', targetId: '' },
      { scope: 'user', targetId: 'x', conversationDays: 0 },
      { scope: 'user', targetId: 'x', uploadDays: 4000 },
      { scope: 'user', targetId: 'x', auditDays: 1.5 },
    ]) {
      const { res, status } = createRes();
      await handlers.createPolicy(createReq({ body }), res);
      expect(status).toHaveBeenCalledWith(400);
    }
  });

  it('maps duplicate policy creation to 409', async () => {
    const deps = createDeps({
      createPolicy: jest.fn().mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 })),
    });
    const handlers = createRetentionHandlers(deps);
    const { res, status } = createRes();
    await handlers.createPolicy(
      createReq({ body: { scope: 'user', targetId: 'u1', conversationDays: 7 } }),
      res,
    );
    expect(status).toHaveBeenCalledWith(409);
  });

  it('updates and deletes policies, returning 404 when missing', async () => {
    const deps = createDeps();
    const handlers = createRetentionHandlers(deps);
    const updated = createRes();
    await handlers.updatePolicy(
      createReq({
        params: { id: policy.id },
        body: { conversationDays: null, enabled: false },
      }),
      updated.res,
    );
    expect(deps.updatePolicy).toHaveBeenCalledWith('tenant-a', policy.id, {
      conversationDays: null,
      enabled: false,
      updatedBy: '507f1f77bcf86cd799439099',
    });
    expect(updated.status).toHaveBeenCalledWith(200);

    const deleted = createRes();
    await handlers.deletePolicy(createReq({ params: { id: policy.id } }), deleted.res);
    expect(deps.deletePolicy).toHaveBeenCalledWith('tenant-a', policy.id);
    expect(deleted.status).toHaveBeenCalledWith(200);

    deps.updatePolicy.mockResolvedValueOnce(null);
    const missing = createRes();
    await handlers.updatePolicy(createReq({ params: { id: 'missing' }, body: {} }), missing.res);
    expect(missing.status).toHaveBeenCalledWith(404);
  });

  it('applies extended retention defaults on create and forwards meiliDelete on purge', async () => {
    const meiliDelete = jest.fn(async () => 3);
    const deps = createDeps({
      defaults: {
        conversationDays: 30,
        uploadDays: 60,
        auditDays: 365,
        memoryDays: 90,
        artifactDays: 45,
        workflowDays: 120,
        indiaRecordDays: 180,
      },
      meiliDelete,
    });
    const handlers = createRetentionHandlers(deps);
    const created = createRes();
    await handlers.createPolicy(
      createReq({ body: { scope: 'user', targetId: 'u1' } }),
      created.res,
    );
    expect(deps.createPolicy).toHaveBeenCalledWith(
      'tenant-a',
      expect.objectContaining({
        memoryDays: 90,
        artifactDays: 45,
        workflowDays: 120,
        indiaRecordDays: 180,
      }),
    );

    const run = createRes();
    await handlers.runPolicyById(
      createReq({ params: { id: policy.id }, body: { dryRun: false } }),
      run.res,
    );
    expect(deps.runPurge).toHaveBeenCalledWith(
      'tenant-a',
      expect.objectContaining({ meiliDelete: expect.any(Function) }),
    );
    const input = deps.runPurge.mock.calls[deps.runPurge.mock.calls.length - 1][1];
    await input.meiliDelete(['c1']);
    expect(meiliDelete).toHaveBeenCalledWith(['c1']);
  });

  it('runs a policy in dry-run and live mode and audits the result', async () => {
    const deps = createDeps();
    const handlers = createRetentionHandlers(deps);
    const dry = createRes();
    await handlers.runPolicyById(
      createReq({ params: { id: policy.id }, body: { dryRun: true } }),
      dry.res,
    );
    expect(deps.runPurge).toHaveBeenCalledWith('tenant-a', {
      scope: policy.scope,
      targetId: policy.targetId,
      conversationDays: policy.conversationDays,
      uploadDays: policy.uploadDays,
      auditDays: policy.auditDays,
      dryRun: true,
    });
    expect(dry.json.mock.calls[0][0]).toEqual({ report });

    const live = createRes();
    await handlers.runAdHoc(
      createReq({
        body: {
          scope: 'user',
          targetId: 'u1',
          conversationDays: 7,
          dryRun: false,
        },
      }),
      live.res,
    );
    expect(deps.runPurge).toHaveBeenLastCalledWith('tenant-a', {
      scope: 'user',
      targetId: 'u1',
      conversationDays: 7,
      uploadDays: null,
      auditDays: null,
      dryRun: false,
    });
    expect(deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enterprise.retention_run',
        metadata: expect.objectContaining({ dryRun: false, conversations: 2 }),
      }),
    );
  });

  it('refuses to run a disabled policy or missing ad-hoc target', async () => {
    const disabled = { ...policy, enabled: false };
    const deps = createDeps({ getPolicy: jest.fn().mockResolvedValue(disabled) });
    const handlers = createRetentionHandlers(deps);
    const disabledRes = createRes();
    await handlers.runPolicyById(createReq({ params: { id: policy.id } }), disabledRes.res);
    expect(disabledRes.status).toHaveBeenCalledWith(400);
    expect(deps.runPurge).not.toHaveBeenCalled();

    const missing = createRes();
    await handlers.runAdHoc(createReq({ body: { scope: 'user' } }), missing.res);
    expect(missing.status).toHaveBeenCalledWith(400);
  });

  it('persists per-policy cadence, lastRun and nextRun metadata', async () => {
    const meta: Record<string, Record<string, unknown>> = {};
    const scheduleStore = {
      list: jest.fn(async () => meta),
      get: jest.fn(async (_tenant: string | undefined, id: string) => meta[id] ?? null),
      set: jest.fn(async (_tenant: string | undefined, id: string, patch: object) => {
        meta[id] = { ...(meta[id] ?? {}), ...patch };
      }),
      delete: jest.fn(async (_tenant: string | undefined, id: string) => {
        delete meta[id];
      }),
    };
    const deps = createDeps({ scheduleStore });
    const handlers = createRetentionHandlers(deps);
    const created = createRes();
    await handlers.createPolicy(
      createReq({ body: { scope: 'user', targetId: 'u1', cadenceDays: 7 } }),
      created.res,
    );
    expect(created.json.mock.calls[0][0].policy).toMatchObject({
      cadenceDays: 7,
      nextRunAt: expect.any(String),
    });

    const run = createRes();
    await handlers.runPolicyById(
      createReq({ params: { id: policy.id }, body: { dryRun: false } }),
      run.res,
    );
    expect(run.json.mock.calls[0][0].schedule).toMatchObject({
      cadenceDays: 7,
      lastRunAt: expect.any(String),
      nextRunAt: expect.any(String),
    });
    const listed = createRes();
    await handlers.listPolicies(createReq(), listed.res);
    expect(listed.json.mock.calls[0][0].policies[0]).toMatchObject({
      cadenceDays: 7,
      lastRunAt: expect.any(String),
      nextRunAt: expect.any(String),
    });
  });
});
