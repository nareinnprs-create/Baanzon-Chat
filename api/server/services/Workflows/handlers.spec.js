jest.mock('~/models', () => ({
  createWorkflow: jest.fn(),
  updateWorkflow: jest.fn(),
  deleteWorkflow: jest.fn(),
  getWorkflowRun: jest.fn(),
  listWorkflows: jest.fn(),
  getWorkflow: jest.fn(),
  listWorkflowApprovalAudits: jest.fn(),
  listWorkflowRunsForUser: jest.fn(),
  listWorkflowTriggers: jest.fn(),
  getWorkflowTrigger: jest.fn(),
  createWorkflowTrigger: jest.fn(),
  updateWorkflowTrigger: jest.fn(),
  deleteWorkflowTrigger: jest.fn(),
  claimWebhookWorkflowTrigger: jest.fn(),
  recordWorkflowTriggerResult: jest.fn(),
  listPendingWorkflowApprovalsForUser: jest.fn(),
}));

jest.mock('./engine', () => ({
  startDetachedRun: jest.fn(),
  pauseDetachedRun: jest.fn(),
  resumeDetachedRun: jest.fn(),
  cancelDetachedRun: jest.fn(),
  approveDetachedRun: jest.fn(),
  rejectDetachedRun: jest.fn(),
  newRunId: jest.fn(),
}));

jest.mock('~/server/services/billing/entitlements', () => ({
  enforcer: { check: jest.fn(), record: jest.fn() },
  configForRequest: jest.fn(() => ({})),
}));

jest.mock('@librechat/api', () => {
  const crypto = require('crypto');
  const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');
  return {
    normalizeWorkflowTriggerConfig: (raw) => {
      if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Trigger config must be an object');
      }
      const type = raw.type;
      if (!['once', 'interval', 'cron', 'webhook'].includes(type)) {
        throw new Error('Unsupported trigger type');
      }
      const config = { type };
      if (raw.name !== undefined) {
        if (typeof raw.name !== 'string') {
          throw new Error('Trigger name must be a string');
        }
        const name = raw.name.trim();
        if (name !== '') {
          config.name = name;
        }
      }
      if (type === 'once') {
        const date = new Date(raw.at);
        if (Number.isNaN(date.getTime())) {
          throw new Error('A valid at date is required');
        }
        config.at = date.toISOString();
      } else if (type === 'interval') {
        if (typeof raw.everyMs !== 'number' || !(raw.everyMs > 0)) {
          throw new Error('An interval trigger requires a positive everyMs');
        }
        config.everyMs = Math.floor(raw.everyMs);
        if (raw.anchor != null) {
          const date = raw.anchor instanceof Date ? raw.anchor : new Date(raw.anchor);
          if (Number.isNaN(date.getTime())) {
            throw new Error('A valid anchor date is required');
          }
          config.anchor = date.toISOString();
        }
      } else if (type === 'cron') {
        const expression = typeof raw.expression === 'string' ? raw.expression.trim() : '';
        const parts = expression.split(/\s+/);
        if (
          !expression ||
          parts.length !== 5 ||
          new RegExp('[^0-9*,/\\s-]').test(expression) ||
          parts[0] === '99'
        ) {
          throw new Error('Invalid cron expression or timezone');
        }
        config.expression = expression;
        if (raw.timezone) {
          config.timezone = String(raw.timezone).trim();
        }
      }
      return config;
    },
    scheduleWorkflowTrigger: (config, now) => {
      if (config.type === 'webhook') {
        return { nextRunAt: null };
      }
      if (config.type === 'once') {
        return { nextRunAt: new Date(config.at) };
      }
      if (config.type === 'interval') {
        const anchor = config.anchor ?? now.toISOString();
        const base = new Date(anchor).getTime();
        const next =
          base > now.getTime()
            ? base
            : base + (Math.floor((now.getTime() - base) / config.everyMs) + 1) * config.everyMs;
        return { anchor, nextRunAt: new Date(next) };
      }
      return { nextRunAt: new Date(now.getTime() + 3_600_000) };
    },
    generateWorkflowWebhookToken: () => crypto.randomBytes(32).toString('hex'),
    hashWorkflowWebhookToken: hash,
    verifyWorkflowWebhookToken: (token, expectedHash) =>
      typeof token === 'string' &&
      token.length > 0 &&
      typeof expectedHash === 'string' &&
      hash(token) === expectedHash,
    sanitizeWorkflowTrigger: (trigger) => {
      const { webhookTokenHash: _hidden, ...rest } = trigger;
      return rest;
    },
    nextCronOccurrence: (_expression, after) => new Date(after.getTime() + 3_600_000),
  };
});

const {
  getWorkflow,
  updateWorkflow,
  deleteWorkflow,
  listWorkflows,
  getWorkflowRun,
  listWorkflowApprovalAudits,
  listWorkflowRunsForUser,
  listWorkflowTriggers,
  getWorkflowTrigger,
  createWorkflowTrigger,
  updateWorkflowTrigger,
  deleteWorkflowTrigger,
  claimWebhookWorkflowTrigger,
  recordWorkflowTriggerResult,
  listPendingWorkflowApprovalsForUser,
} = require('~/models');
const { hashWorkflowWebhookToken } = require('@librechat/api');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');
const {
  startDetachedRun,
  pauseDetachedRun,
  resumeDetachedRun,
  approveDetachedRun,
  rejectDetachedRun,
  newRunId,
} = require('./engine');
const { handlers } = require('./handlers');

function mockRes() {
  const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  res.setHeader.mockReturnValue(res);
  return res;
}

describe('workflow pause/resume handlers', () => {
  const userId = '507f1f77bcf86cd799439011';

  beforeEach(() => {
    jest.clearAllMocks();
    enforcer.check.mockResolvedValue({ allowed: true, limit: -1, used: 0, remaining: -1 });
    enforcer.record.mockResolvedValue(undefined);
    configForRequest.mockReturnValue({});
    getWorkflow.mockResolvedValue({
      _id: 'wf-1',
      enabled: true,
      createdBy: { toString: () => userId },
    });
    newRunId.mockReturnValue('run-1');
  });

  it('requires authentication', async () => {
    const res = mockRes();
    await handlers.pauseRun({ params: { runId: 'run-1' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('pauses an active run and 404s when none is active', async () => {
    pauseDetachedRun.mockReturnValueOnce(true);
    const ok = mockRes();
    await handlers.pauseRun({ user: { _id: userId }, params: { runId: 'run-1' } }, ok);
    expect(pauseDetachedRun).toHaveBeenCalledWith(userId, 'run-1');
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(ok.json).toHaveBeenCalledWith({ paused: true });

    pauseDetachedRun.mockReturnValueOnce(false);
    const missing = mockRes();
    await handlers.pauseRun({ user: { _id: userId }, params: { runId: 'run-2' } }, missing);
    expect(missing.status).toHaveBeenCalledWith(404);
  });

  it('starts a run when workflowExecutions entitlement allows it and records usage', async () => {
    const res = mockRes();
    const req = {
      user: { _id: userId, subscriptionTier: 'pro' },
      params: { id: 'wf-1' },
      body: { variables: { a: 1 } },
      config: { config: { billing: {} } },
    };
    await handlers.startRun(req, res);
    expect(enforcer.check).toHaveBeenCalledWith({
      userId,
      plan: 'pro',
      resource: 'workflowExecutions',
      window: 'month',
      config: {},
    });
    expect(startDetachedRun).toHaveBeenCalledWith({
      runId: 'run-1',
      workflowId: 'wf-1',
      userId,
      variables: { a: 1 },
      metadata: { triggeredBy: 'manual' },
    });
    expect(enforcer.record).toHaveBeenCalledWith({
      userId,
      resource: 'workflowExecutions',
      value: 1,
      unit: 'run',
      metadata: { workflowId: 'wf-1', runId: 'run-1' },
    });
    expect(res.status).toHaveBeenCalledWith(202);
    expect(res.json).toHaveBeenCalledWith({ runId: 'run-1' });
  });

  it('returns 402 and does not start or record when workflowExecutions limit is reached', async () => {
    enforcer.check.mockResolvedValueOnce({
      allowed: false,
      limit: 5,
      used: 5,
      remaining: 0,
    });
    const res = mockRes();
    await handlers.startRun(
      { user: { _id: userId, subscriptionTier: 'free' }, params: { id: 'wf-1' }, body: {} },
      res,
    );
    expect(res.status).toHaveBeenCalledWith(402);
    expect(res.json).toHaveBeenCalledWith({
      code: 'cap_reached',
      message: 'Monthly workflow run limit reached on your plan - upgrade for more runs.',
    });
    expect(startDetachedRun).not.toHaveBeenCalled();
    expect(enforcer.record).not.toHaveBeenCalled();
  });

  it('fails open when the entitlement check throws', async () => {
    enforcer.check.mockRejectedValueOnce(new Error('billing down'));
    const res = mockRes();
    await handlers.startRun({ user: { _id: userId }, params: { id: 'wf-1' }, body: {} }, res);
    expect(startDetachedRun).toHaveBeenCalledTimes(1);
    expect(enforcer.record).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(202);
  });

  it('still returns 202 when recording usage fails', async () => {
    enforcer.record.mockRejectedValueOnce(new Error('write failed'));
    const res = mockRes();
    await handlers.startRun({ user: { _id: userId }, params: { id: 'wf-1' }, body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(202);
  });

  it('resumes a paused run and 404s when none is active', async () => {
    resumeDetachedRun.mockReturnValueOnce(true);
    const ok = mockRes();
    await handlers.resumeRun({ user: { _id: userId }, params: { runId: 'run-1' } }, ok);
    expect(resumeDetachedRun).toHaveBeenCalledWith(userId, 'run-1');
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(ok.json).toHaveBeenCalledWith({ resumed: true });

    resumeDetachedRun.mockReturnValueOnce(false);
    const missing = mockRes();
    await handlers.resumeRun({ user: { _id: userId }, params: { runId: 'run-2' } }, missing);
    expect(missing.status).toHaveBeenCalledWith(404);
  });

  it('approves or rejects a run awaiting an approval gate', async () => {
    approveDetachedRun.mockResolvedValueOnce(true);
    const approved = mockRes();
    await handlers.approveRun({ user: { _id: userId }, params: { runId: 'run-1' } }, approved);
    expect(approveDetachedRun).toHaveBeenCalledWith(userId, 'run-1');
    expect(approved.status).toHaveBeenCalledWith(200);
    expect(approved.json).toHaveBeenCalledWith({ approved: true });

    approveDetachedRun.mockResolvedValueOnce(false);
    const missingApproval = mockRes();
    await handlers.approveRun(
      { user: { _id: userId }, params: { runId: 'run-2' } },
      missingApproval,
    );
    expect(missingApproval.status).toHaveBeenCalledWith(404);

    rejectDetachedRun.mockResolvedValueOnce(true);
    const rejected = mockRes();
    await handlers.rejectRun(
      { user: { _id: userId }, params: { runId: 'run-1' }, body: { reason: 'no' } },
      rejected,
    );
    expect(rejectDetachedRun).toHaveBeenCalledWith(userId, 'run-1', 'no');
    expect(rejected.status).toHaveBeenCalledWith(200);
    expect(rejected.json).toHaveBeenCalledWith({ rejected: true });
  });

  it('lists approval audit rows for a run and validates auth/runId', async () => {
    const rows = [
      { runId: 'run-1', stepId: 'gate', decision: 'requested', at: '2026-01-01T00:00:00.000Z' },
      { runId: 'run-1', stepId: 'gate', decision: 'approved', at: '2026-01-01T00:00:01.000Z' },
    ];
    listWorkflowApprovalAudits.mockResolvedValueOnce(rows);
    const ok = mockRes();
    await handlers.listRunApprovals(
      { user: { _id: userId }, params: { runId: 'run-1' }, query: {} },
      ok,
    );
    expect(listWorkflowApprovalAudits).toHaveBeenCalledWith(userId, 'run-1');
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(ok.json).toHaveBeenCalledWith({ approvals: rows });

    listWorkflowApprovalAudits.mockResolvedValueOnce(rows);
    const queryOk = mockRes();
    await handlers.listRunApprovals(
      { user: { _id: userId }, params: {}, query: { runId: ' run-1 ' } },
      queryOk,
    );
    expect(listWorkflowApprovalAudits).toHaveBeenCalledWith(userId, 'run-1');
    expect(queryOk.status).toHaveBeenCalledWith(200);

    const unauth = mockRes();
    await handlers.listRunApprovals({ params: { runId: 'run-1' } }, unauth);
    expect(unauth.status).toHaveBeenCalledWith(401);

    const missing = mockRes();
    await handlers.listRunApprovals({ user: { _id: userId }, params: {}, query: {} }, missing);
    expect(missing.status).toHaveBeenCalledWith(400);
  });

  it('lists the user persisted runs with optional status/limit filters', async () => {
    const runs = [{ runId: 'run-1', status: 'succeeded' }];
    listWorkflowRunsForUser.mockResolvedValueOnce(runs);
    const res = mockRes();
    await handlers.listRuns(
      { user: { _id: userId }, query: { status: 'succeeded', limit: '10' } },
      res,
    );
    expect(listWorkflowRunsForUser).toHaveBeenCalledWith(userId, {
      status: 'succeeded',
      limit: 10,
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ runs });

    listWorkflowRunsForUser.mockResolvedValueOnce([]);
    const invalid = mockRes();
    await handlers.listRuns({ user: { _id: userId }, query: { status: 'bogus' } }, invalid);
    expect(listWorkflowRunsForUser).toHaveBeenCalledWith(userId, {});
    expect(invalid.status).toHaveBeenCalledWith(200);

    const unauth = mockRes();
    await handlers.listRuns({ query: {} }, unauth);
    expect(unauth.status).toHaveBeenCalledWith(401);
  });

  it('lists pending approvals across runs for the inbox', async () => {
    listPendingWorkflowApprovalsForUser.mockResolvedValueOnce([
      {
        runId: 'run-1',
        state: 'awaiting_approval',
        pendingApproval: { stepId: 'gate', prompt: 'Ship?', requestedAt: '2026-01-01T00:00:00Z' },
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
    getWorkflowRun.mockResolvedValueOnce({
      runId: 'run-1',
      workflowId: { toString: () => 'wf-1' },
    });
    getWorkflow.mockResolvedValueOnce({ _id: 'wf-1', name: 'Release' });
    const res = mockRes();
    await handlers.listPendingApprovals({ user: { _id: userId }, query: { limit: '5' } }, res);
    expect(listPendingWorkflowApprovalsForUser).toHaveBeenCalledWith(userId, { limit: 5 });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      approvals: [
        {
          runId: 'run-1',
          workflowId: 'wf-1',
          workflowName: 'Release',
          stepId: 'gate',
          prompt: 'Ship?',
          requestedAt: '2026-01-01T00:00:00Z',
          state: 'awaiting_approval',
        },
      ],
    });

    const unauth = mockRes();
    await handlers.listPendingApprovals({}, unauth);
    expect(unauth.status).toHaveBeenCalledWith(401);
  });

  it('lists triggers without exposing the webhook token hash', async () => {
    listWorkflowTriggers.mockResolvedValueOnce([
      { _id: 't1', type: 'webhook', webhookTokenHash: 'secret-hash', enabled: true },
    ]);
    const res = mockRes();
    await handlers.listTriggers(
      { user: { _id: userId }, query: { workflowId: 'wf-1', limit: '5' } },
      res,
    );
    expect(listWorkflowTriggers).toHaveBeenCalledWith(userId, { workflowId: 'wf-1', limit: 5 });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      triggers: [{ _id: 't1', type: 'webhook', enabled: true }],
    });

    const unauth = mockRes();
    await handlers.listTriggers({ query: {} }, unauth);
    expect(unauth.status).toHaveBeenCalledWith(401);
  });

  it('creates schedule and webhook triggers with validation', async () => {
    createWorkflowTrigger.mockImplementation(async (input) => ({
      _id: 't1',
      ...input,
      webhookTokenHash: input.webhookTokenHash,
    }));
    const onceRes = mockRes();
    await handlers.createTrigger(
      {
        user: { _id: userId },
        params: { id: 'wf-1' },
        body: { type: 'once', at: '2026-01-01T05:00:00Z' },
      },
      onceRes,
    );
    expect(createWorkflowTrigger).toHaveBeenCalledWith(
      expect.objectContaining({
        workflowId: 'wf-1',
        createdBy: userId,
        type: 'once',
        at: '2026-01-01T05:00:00.000Z',
        nextRunAt: new Date('2026-01-01T05:00:00.000Z'),
      }),
    );
    expect(onceRes.status).toHaveBeenCalledWith(201);
    expect(onceRes.json.mock.calls[0][0].trigger.webhookTokenHash).toBeUndefined();
    expect(onceRes.json.mock.calls[0][0].token).toBeUndefined();

    const intervalRes = mockRes();
    await handlers.createTrigger(
      { user: { _id: userId }, params: { id: 'wf-1' }, body: { type: 'interval', everyMs: 60000 } },
      intervalRes,
    );
    const intervalInput = createWorkflowTrigger.mock.calls[1][0];
    expect(intervalInput.anchor).toBeDefined();
    expect(intervalInput.nextRunAt).toBeInstanceOf(Date);

    const cronRes = mockRes();
    await handlers.createTrigger(
      {
        user: { _id: userId },
        params: { id: 'wf-1' },
        body: { type: 'cron', expression: '0 9 * * *', timezone: 'UTC' },
      },
      cronRes,
    );
    expect(cronRes.status).toHaveBeenCalledWith(201);

    const webhookRes = mockRes();
    await handlers.createTrigger(
      { user: { _id: userId }, params: { id: 'wf-1' }, body: { type: 'webhook', name: 'Hook' } },
      webhookRes,
    );
    const webhookBody = webhookRes.json.mock.calls[0][0];
    expect(webhookBody.token).toMatch(/^[a-f0-9]{64}$/);
    expect(webhookBody.webhookPath).toBe('/api/workflows/hooks/t1');
    expect(webhookBody.trigger.webhookTokenHash).toBeUndefined();
    expect(createWorkflowTrigger.mock.calls[3][0].webhookTokenHash).toBe(
      hashWorkflowWebhookToken(webhookBody.token),
    );

    const invalidRes = mockRes();
    await handlers.createTrigger(
      { user: { _id: userId }, params: { id: 'wf-1' }, body: { type: 'cron', expression: 'bad' } },
      invalidRes,
    );
    expect(invalidRes.status).toHaveBeenCalledWith(400);

    getWorkflow.mockResolvedValueOnce(null);
    const missingWf = mockRes();
    await handlers.createTrigger(
      { user: { _id: userId }, params: { id: 'missing' }, body: { type: 'webhook' } },
      missingWf,
    );
    expect(missingWf.status).toHaveBeenCalledWith(404);
  });

  it('updates and deletes triggers with ownership checks', async () => {
    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't1',
      workflowId: 'wf-1',
      createdBy: { toString: () => userId },
      type: 'interval',
      everyMs: 60000,
      enabled: true,
    });
    updateWorkflowTrigger.mockResolvedValueOnce({
      _id: 't1',
      type: 'interval',
      everyMs: 120000,
      enabled: false,
      webhookTokenHash: 'hidden',
    });
    const res = mockRes();
    await handlers.updateTrigger(
      {
        user: { _id: userId },
        params: { triggerId: 't1' },
        body: { enabled: false, everyMs: 120000 },
      },
      res,
    );
    expect(updateWorkflowTrigger).toHaveBeenCalledWith(
      't1',
      userId,
      expect.objectContaining({ enabled: false, everyMs: 120000 }),
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].trigger.webhookTokenHash).toBeUndefined();

    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't2',
      workflowId: 'wf-1',
      createdBy: { toString: () => 'someone-else' },
      type: 'webhook',
      enabled: true,
    });
    const notOwner = mockRes();
    await handlers.updateTrigger(
      { user: { _id: userId }, params: { triggerId: 't2' }, body: { enabled: true } },
      notOwner,
    );
    expect(notOwner.status).toHaveBeenCalledWith(404);

    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't3',
      workflowId: 'wf-1',
      createdBy: { toString: () => userId },
      type: 'webhook',
      enabled: true,
    });
    updateWorkflowTrigger.mockResolvedValueOnce({ _id: 't3', type: 'webhook', enabled: true });
    const rotate = mockRes();
    await handlers.updateTrigger(
      { user: { _id: userId }, params: { triggerId: 't3' }, body: { rotateToken: true } },
      rotate,
    );
    expect(rotate.json.mock.calls[0][0].token).toMatch(/^[a-f0-9]{64}$/);

    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't4',
      workflowId: 'wf-1',
      createdBy: { toString: () => userId },
      type: 'once',
      at: new Date('2026-01-01T00:00:00Z'),
      enabled: false,
      nextRunAt: null,
    });
    updateWorkflowTrigger.mockResolvedValueOnce({ _id: 't4', enabled: true });
    const reenable = mockRes();
    await handlers.updateTrigger(
      { user: { _id: userId }, params: { triggerId: 't4' }, body: { enabled: true } },
      reenable,
    );
    expect(updateWorkflowTrigger).toHaveBeenLastCalledWith(
      't4',
      userId,
      expect.objectContaining({ enabled: true, nextRunAt: new Date('2026-01-01T00:00:00Z') }),
    );

    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't1',
      workflowId: 'wf-1',
      createdBy: { toString: () => userId },
      type: 'interval',
      enabled: true,
    });
    deleteWorkflowTrigger.mockResolvedValueOnce(true);
    const deleted = mockRes();
    await handlers.deleteTrigger({ user: { _id: userId }, params: { triggerId: 't1' } }, deleted);
    expect(deleted.status).toHaveBeenCalledWith(200);
    getWorkflowTrigger.mockResolvedValueOnce(null);
    const missing = mockRes();
    await handlers.deleteTrigger({ user: { _id: userId }, params: { triggerId: 'nope' } }, missing);
    expect(missing.status).toHaveBeenCalledWith(404);
  });

  it('rejects triggers whose workflow belongs to another owner or tenant', async () => {
    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't-foreign',
      workflowId: 'wf-foreign',
      createdBy: { toString: () => userId },
      type: 'webhook',
      enabled: true,
    });
    getWorkflow.mockResolvedValueOnce({
      _id: 'wf-foreign',
      enabled: true,
      createdBy: { toString: () => 'someone-else' },
    });
    const foreignUpdate = mockRes();
    await handlers.updateTrigger(
      { user: { _id: userId }, params: { triggerId: 't-foreign' }, body: { enabled: false } },
      foreignUpdate,
    );
    expect(foreignUpdate.status).toHaveBeenCalledWith(404);
    expect(updateWorkflowTrigger).not.toHaveBeenCalled();

    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't-foreign',
      workflowId: 'wf-foreign',
      createdBy: { toString: () => userId },
      type: 'webhook',
      enabled: true,
    });
    getWorkflow.mockResolvedValueOnce({
      _id: 'wf-foreign',
      enabled: true,
      createdBy: { toString: () => userId },
      tenantId: 'tenant-b',
    });
    const foreignTenant = mockRes();
    await handlers.deleteTrigger(
      { user: { _id: userId, tenantId: 'tenant-a' }, params: { triggerId: 't-foreign' } },
      foreignTenant,
    );
    expect(foreignTenant.status).toHaveBeenCalledWith(404);
    expect(deleteWorkflowTrigger).not.toHaveBeenCalled();

    getWorkflow.mockResolvedValueOnce({
      _id: 'wf-1',
      enabled: true,
      createdBy: { toString: () => 'someone-else' },
    });
    const foreignCreate = mockRes();
    await handlers.createTrigger(
      { user: { _id: userId }, params: { id: 'wf-1' }, body: { type: 'webhook' } },
      foreignCreate,
    );
    expect(foreignCreate.status).toHaveBeenCalledWith(404);
    expect(createWorkflowTrigger).not.toHaveBeenCalled();
  });

  it('verifies webhook tokens before starting a run', async () => {
    const token = 'a'.repeat(64);
    const hash = hashWorkflowWebhookToken(token);
    getWorkflowTrigger.mockResolvedValue({
      _id: 't1',
      workflowId: { toString: () => 'wf-1' },
      createdBy: { toString: () => userId },
      type: 'webhook',
      enabled: true,
      webhookTokenHash: hash,
    });
    getWorkflow.mockResolvedValue({
      _id: 'wf-1',
      enabled: true,
      createdBy: { toString: () => userId },
    });
    claimWebhookWorkflowTrigger.mockResolvedValue({ _id: 't1' });
    newRunId.mockReturnValue('run-hook');

    const missingToken = mockRes();
    await handlers.webhookTrigger({ params: { triggerId: 't1' }, headers: {} }, missingToken);
    expect(missingToken.status).toHaveBeenCalledWith(401);

    const badToken = mockRes();
    await handlers.webhookTrigger(
      { params: { triggerId: 't1' }, headers: { 'x-workflow-trigger-token': 'wrong' } },
      badToken,
    );
    expect(badToken.status).toHaveBeenCalledWith(401);
    expect(startDetachedRun).not.toHaveBeenCalled();

    const ok = mockRes();
    await handlers.webhookTrigger(
      {
        params: { triggerId: 't1' },
        headers: { authorization: `Bearer ${token}` },
        body: { variables: { x: 1 } },
      },
      ok,
    );
    expect(claimWebhookWorkflowTrigger).toHaveBeenCalledWith('t1', {
      now: expect.any(Date),
      runId: 'run-hook',
    });
    expect(startDetachedRun).toHaveBeenCalledWith({
      runId: 'run-hook',
      workflowId: 'wf-1',
      userId,
      variables: { x: 1 },
      metadata: { triggeredBy: 'webhook', triggerId: 't1' },
    });
    expect(ok.status).toHaveBeenCalledWith(202);
    expect(ok.json).toHaveBeenCalledWith({ runId: 'run-hook' });

    // Disabled workflow is rejected before claiming.
    getWorkflow.mockResolvedValueOnce({ _id: 'wf-1', enabled: false });
    const disabledWf = mockRes();
    await handlers.webhookTrigger(
      { params: { triggerId: 't1' }, headers: { 'x-workflow-trigger-token': token } },
      disabledWf,
    );
    expect(disabledWf.status).toHaveBeenCalledWith(409);

    // Missing/disabled trigger returns 404.
    getWorkflowTrigger.mockResolvedValueOnce({ _id: 't1', type: 'webhook', enabled: false });
    const disabledTrigger = mockRes();
    await handlers.webhookTrigger(
      { params: { triggerId: 't1' }, headers: { 'x-workflow-trigger-token': token } },
      disabledTrigger,
    );
    expect(disabledTrigger.status).toHaveBeenCalledWith(404);

    // Entitlement cap blocks the run.
    enforcer.check.mockResolvedValueOnce({ allowed: false });
    const capped = mockRes();
    await handlers.webhookTrigger(
      { params: { triggerId: 't1' }, headers: { 'x-workflow-trigger-token': token } },
      capped,
    );
    expect(capped.status).toHaveBeenCalledWith(402);

    // Start failure records the trigger error.
    startDetachedRun.mockRejectedValueOnce(new Error('engine down'));
    const failed = mockRes();
    await handlers.webhookTrigger(
      { params: { triggerId: 't1' }, headers: { 'x-workflow-trigger-token': token } },
      failed,
    );
    expect(failed.status).toHaveBeenCalledWith(500);
    expect(recordWorkflowTriggerResult).toHaveBeenCalledWith('t1', { error: 'engine down' });
  });

  it('rejects webhook triggers whose owner or tenant differs from the workflow', async () => {
    const token = 'b'.repeat(64);
    const hash = hashWorkflowWebhookToken(token);
    startDetachedRun.mockClear();
    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't1',
      workflowId: 'wf-1',
      createdBy: { toString: () => 'someone-else' },
      type: 'webhook',
      enabled: true,
      webhookTokenHash: hash,
    });
    getWorkflow.mockResolvedValueOnce({
      _id: 'wf-1',
      enabled: true,
      createdBy: { toString: () => userId },
    });
    const wrongOwner = mockRes();
    await handlers.webhookTrigger(
      { params: { triggerId: 't1' }, headers: { 'x-workflow-trigger-token': token } },
      wrongOwner,
    );
    expect(wrongOwner.status).toHaveBeenCalledWith(404);
    expect(startDetachedRun).not.toHaveBeenCalled();

    getWorkflowTrigger.mockResolvedValueOnce({
      _id: 't1',
      workflowId: 'wf-1',
      createdBy: { toString: () => userId },
      tenantId: 'tenant-a',
      type: 'webhook',
      enabled: true,
      webhookTokenHash: hash,
    });
    getWorkflow.mockResolvedValueOnce({
      _id: 'wf-1',
      enabled: true,
      tenantId: 'tenant-b',
      createdBy: { toString: () => userId },
    });
    const wrongTenant = mockRes();
    await handlers.webhookTrigger(
      { params: { triggerId: 't1' }, headers: { 'x-workflow-trigger-token': token } },
      wrongTenant,
    );
    expect(wrongTenant.status).toHaveBeenCalledWith(404);
    expect(startDetachedRun).not.toHaveBeenCalled();
  });
});

describe('workflow ownership, listing and editing (SEC-01/WF-02/WF-03/WF-04/WF-07)', () => {
  const userId = '507f1f77bcf86cd799439011';
  const otherId = '507f1f77bcf86cd799439012';

  beforeEach(() => {
    jest.clearAllMocks();
    enforcer.check.mockResolvedValue({ allowed: true });
    enforcer.record.mockResolvedValue(undefined);
    configForRequest.mockReturnValue({});
    newRunId.mockReturnValue('run-1');
  });

  it('refuses startRun for a workflow owned by another user or tenant', async () => {
    getWorkflow.mockResolvedValueOnce({
      _id: 'wf-1',
      enabled: true,
      createdBy: otherId,
    });
    const foreign = mockRes();
    await handlers.startRun({ user: { _id: userId }, params: { id: 'wf-1' }, body: {} }, foreign);
    expect(foreign.status).toHaveBeenCalledWith(404);
    expect(startDetachedRun).not.toHaveBeenCalled();

    getWorkflow.mockResolvedValueOnce({
      _id: 'wf-1',
      enabled: true,
      tenantId: 'tenant-b',
      createdBy: userId,
    });
    const tenant = mockRes();
    await handlers.startRun(
      { user: { _id: userId, tenantId: 'tenant-a' }, params: { id: 'wf-1' }, body: {} },
      tenant,
    );
    expect(tenant.status).toHaveBeenCalledWith(404);
    expect(startDetachedRun).not.toHaveBeenCalled();
  });

  it('lists only workflows visible to the caller (owner + tenant)', async () => {
    listWorkflows.mockResolvedValueOnce([
      { _id: 'wf-1', createdBy: userId },
      { _id: 'wf-2', createdBy: otherId },
      { _id: 'wf-3', createdBy: userId, tenantId: 'tenant-b' },
    ]);
    const res = mockRes();
    await handlers.list({ user: { _id: userId, tenantId: 'tenant-a' } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ workflows: [{ _id: 'wf-1', createdBy: userId }] });

    const unauth = mockRes();
    await handlers.list({}, unauth);
    expect(unauth.status).toHaveBeenCalledWith(401);
  });

  it('updates and deletes an owned workflow and rejects foreign ones', async () => {
    getWorkflow.mockResolvedValue({
      _id: 'wf-1',
      createdBy: userId,
      definition: { steps: [] },
    });
    updateWorkflow.mockResolvedValueOnce({ _id: 'wf-1', name: 'Renamed', enabled: false });
    const updated = mockRes();
    await handlers.update(
      {
        user: { _id: userId },
        params: { id: 'wf-1' },
        body: { name: ' Renamed ', enabled: false, definition: { steps: [] } },
      },
      updated,
    );
    expect(updateWorkflow).toHaveBeenCalledWith('wf-1', {
      name: 'Renamed',
      enabled: false,
      definition: { steps: [] },
    });
    expect(updated.status).toHaveBeenCalledWith(200);

    const invalid = mockRes();
    await handlers.update(
      { user: { _id: userId }, params: { id: 'wf-1' }, body: { enabled: 'yes' } },
      invalid,
    );
    expect(invalid.status).toHaveBeenCalledWith(400);

    getWorkflow.mockResolvedValueOnce({ _id: 'wf-2', createdBy: otherId });
    const foreign = mockRes();
    await handlers.update(
      { user: { _id: userId }, params: { id: 'wf-2' }, body: { name: 'x' } },
      foreign,
    );
    expect(foreign.status).toHaveBeenCalledWith(404);
    expect(updateWorkflow).toHaveBeenCalledTimes(1);

    deleteWorkflow.mockResolvedValueOnce(true);
    const removed = mockRes();
    await handlers.remove({ user: { _id: userId }, params: { id: 'wf-1' } }, removed);
    expect(deleteWorkflow).toHaveBeenCalledWith('wf-1');
    expect(removed.status).toHaveBeenCalledWith(200);
    expect(removed.json).toHaveBeenCalledWith({ deleted: true });

    getWorkflow.mockResolvedValueOnce({ _id: 'wf-2', createdBy: otherId });
    const foreignDelete = mockRes();
    await handlers.remove({ user: { _id: userId }, params: { id: 'wf-2' } }, foreignDelete);
    expect(foreignDelete.status).toHaveBeenCalledWith(404);
    expect(deleteWorkflow).toHaveBeenCalledTimes(1);
  });

  it('returns run steps and trigger linkage on getRun', async () => {
    getWorkflowRun.mockResolvedValueOnce({
      runId: 'run-1',
      workflowId: 'wf-1',
      status: 'succeeded',
      steps: { s1: { status: 'succeeded' } },
      metadata: { triggeredBy: 'webhook', triggerId: 'trg-1' },
    });
    const res = mockRes();
    await handlers.getRun({ user: { _id: userId }, params: { id: 'run-1' } }, res);
    expect(res.json).toHaveBeenCalledWith({
      run: expect.objectContaining({
        runId: 'run-1',
        steps: { s1: { status: 'succeeded' } },
        workflowId: 'wf-1',
        triggeredBy: 'webhook',
        triggerId: 'trg-1',
      }),
    });
  });

  it('filters listRuns by workflowId only for accessible workflows', async () => {
    listWorkflowRunsForUser.mockResolvedValueOnce([
      { runId: 'run-1', workflowId: 'wf-1' },
      { runId: 'run-2', workflowId: 'wf-2' },
    ]);
    getWorkflow.mockResolvedValueOnce({ _id: 'wf-1', createdBy: userId });
    const res = mockRes();
    await handlers.listRuns({ user: { _id: userId }, query: { workflowId: 'wf-1' } }, res);
    expect(res.json).toHaveBeenCalledWith({ runs: [{ runId: 'run-1', workflowId: 'wf-1' }] });

    getWorkflow.mockResolvedValueOnce({ _id: 'wf-2', createdBy: otherId });
    const foreign = mockRes();
    await handlers.listRuns({ user: { _id: userId }, query: { workflowId: 'wf-2' } }, foreign);
    expect(foreign.json).toHaveBeenCalledWith({ runs: [] });
  });

  it('validates and limits approval reject reasons', async () => {
    const bad = mockRes();
    await handlers.rejectRun(
      { user: { _id: userId }, params: { runId: 'run-1' }, body: { reason: 'x'.repeat(1001) } },
      bad,
    );
    expect(bad.status).toHaveBeenCalledWith(400);
    expect(rejectDetachedRun).not.toHaveBeenCalled();

    const nonString = mockRes();
    await handlers.rejectRun(
      { user: { _id: userId }, params: { runId: 'run-1' }, body: { reason: 42 } },
      nonString,
    );
    expect(nonString.status).toHaveBeenCalledWith(400);

    rejectDetachedRun.mockResolvedValue(true);
    let last;
    for (let i = 0; i < 25; i++) {
      last = mockRes();
      await handlers.rejectRun(
        { user: { _id: 'rate-user' }, params: { runId: `run-${i}` }, body: { reason: 'no' } },
        last,
      );
    }
    expect(last.status).toHaveBeenCalledWith(429);
    expect(last.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
  });
});
