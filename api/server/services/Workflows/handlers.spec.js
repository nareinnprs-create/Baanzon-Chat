jest.mock('~/models', () => ({
  createWorkflow: jest.fn(),
  getWorkflowRun: jest.fn(),
  listWorkflows: jest.fn(),
  getWorkflow: jest.fn(),
  listWorkflowApprovalAudits: jest.fn(),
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

const { getWorkflow, listWorkflowApprovalAudits } = require('~/models');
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
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe('workflow pause/resume handlers', () => {
  const userId = '507f1f77bcf86cd799439011';

  beforeEach(() => {
    jest.clearAllMocks();
    enforcer.check.mockResolvedValue({ allowed: true, limit: -1, used: 0, remaining: -1 });
    enforcer.record.mockResolvedValue(undefined);
    configForRequest.mockReturnValue({});
    getWorkflow.mockResolvedValue({ _id: 'wf-1', enabled: true });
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
});
