const {
  createWorkflow,
  getWorkflowRun,
  listWorkflows,
  getWorkflow,
  listWorkflowApprovalAudits,
} = require('~/models');
const logger = require('@librechat/data-schemas').logger;
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');
const {
  startDetachedRun,
  pauseDetachedRun,
  resumeDetachedRun,
  cancelDetachedRun,
  approveDetachedRun,
  rejectDetachedRun,
  newRunId,
} = require('./engine');

function resolveUserId(req) {
  const user = req.user;
  if (!user) {
    return null;
  }
  return user._id?.toString() ?? user.id ?? null;
}

async function list(req, res) {
  const workflows = await listWorkflows();
  return res.status(200).json({ workflows });
}

async function create(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const { name, slug, description, definition, enabled } = req.body ?? {};
  const workflow = await createWorkflow({
    name,
    slug,
    description,
    definition,
    enabled,
    createdBy: userId,
  });
  return res.status(201).json({ workflow });
}

async function getRun(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const run = await getWorkflowRun(userId, req.params.id);
  if (!run) {
    return res.status(404).json({ error: 'Workflow run not found' });
  }
  return res.status(200).json({ run });
}

/** Triggers a detached run of a persisted workflow; poll `GET /runs/:runId`. */
async function startRun(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const workflowId = req.params.id;
  const workflow = await getWorkflow(workflowId);
  if (!workflow) {
    return res.status(404).json({ error: 'Workflow not found' });
  }
  if (workflow.enabled === false) {
    return res.status(409).json({ error: 'Workflow is disabled' });
  }
  try {
    const plan = String(req.user?.subscriptionTier || 'free').toLowerCase();
    const usage = await enforcer.check({
      userId,
      plan,
      resource: 'workflowExecutions',
      window: 'month',
      config: configForRequest(req),
    });
    if (!usage.allowed) {
      return res.status(402).json({
        code: 'cap_reached',
        message: 'Monthly workflow run limit reached on your plan - upgrade for more runs.',
      });
    }
  } catch (error) {
    logger.warn('[workflows] Entitlement check failed, allowing run', error);
  }
  const runId = newRunId(workflowId);
  const variables =
    req.body != null && typeof req.body.variables === 'object' && !Array.isArray(req.body.variables)
      ? req.body.variables
      : undefined;
  try {
    await startDetachedRun({
      runId,
      workflowId,
      userId,
      variables,
      metadata: { triggeredBy: 'manual' },
    });
  } catch (error) {
    logger.error('[workflows] Failed to start run', error);
    return res.status(500).json({ error: 'Failed to start workflow run' });
  }
  try {
    await enforcer.record({
      userId,
      resource: 'workflowExecutions',
      value: 1,
      unit: 'run',
      metadata: { workflowId, runId },
    });
  } catch (error) {
    logger.warn('[workflows] Failed to record workflow usage', error);
  }
  return res.status(202).json({ runId });
}

/** Requests a cooperative pause; effective at the next step boundary. */
async function pauseRun(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const paused = await pauseDetachedRun(userId, req.params.runId);
  if (!paused) {
    return res.status(404).json({ error: 'No active run to pause' });
  }
  return res.status(200).json({ paused: true });
}

/** Resumes a paused detached run. */
async function resumeRun(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const resumed = await resumeDetachedRun(userId, req.params.runId);
  if (!resumed) {
    return res.status(404).json({ error: 'No active run to resume' });
  }
  return res.status(200).json({ resumed: true });
}

/** Cancels a detached run this user started; no-op for finished runs. */
async function cancelRun(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const cancelled = await cancelDetachedRun(userId, req.params.runId, req.body?.reason);
  if (!cancelled) {
    return res.status(404).json({ error: 'No active run to cancel' });
  }
  return res.status(200).json({ cancelled: true });
}

/** Approves a run paused at an approval gate. */
async function approveRun(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const approved = await approveDetachedRun(userId, req.params.runId);
  if (!approved) {
    return res.status(404).json({ error: 'No run awaiting approval' });
  }
  return res.status(200).json({ approved: true });
}

/** Rejects a run paused at an approval gate. */
async function rejectRun(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const rejected = await rejectDetachedRun(userId, req.params.runId, req.body?.reason);
  if (!rejected) {
    return res.status(404).json({ error: 'No run awaiting approval' });
  }
  return res.status(200).json({ rejected: true });
}

/** Lists approval request/decision audit rows for one owner-scoped run. */
async function listRunApprovals(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const rawRunId = req.params?.runId ?? req.query?.runId;
  const runId = typeof rawRunId === 'string' ? rawRunId.trim() : '';
  if (!runId) {
    return res.status(400).json({ error: 'runId is required' });
  }
  if (typeof listWorkflowApprovalAudits !== 'function') {
    return res.status(200).json({ approvals: [] });
  }
  const approvals = await listWorkflowApprovalAudits(userId, runId);
  return res.status(200).json({ approvals });
}

module.exports = {
  handlers: {
    list,
    create,
    getRun,
    startRun,
    pauseRun,
    resumeRun,
    cancelRun,
    approveRun,
    rejectRun,
    listRunApprovals,
  },
};
