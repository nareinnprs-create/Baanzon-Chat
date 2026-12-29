const {
  createWorkflow,
  getWorkflowRun,
  listWorkflows,
  getWorkflow,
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
  getUserById,
} = require('~/models');
const {
  normalizeWorkflowTriggerConfig,
  scheduleWorkflowTrigger,
  generateWorkflowWebhookToken,
  hashWorkflowWebhookToken,
  verifyWorkflowWebhookToken,
  sanitizeWorkflowTrigger,
  nextCronOccurrence,
} = require('@librechat/api');
const { logger, runAsSystem, tenantStorage } = require('@librechat/data-schemas');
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

function resolveTenantId(req) {
  const tenant = req?.tenantId ?? req?.user?.tenantId;
  return typeof tenant === 'string' && tenant.trim() !== '' ? tenant.trim() : undefined;
}

function idString(value) {
  if (value == null) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value;
  }
  return typeof value.toString === 'function' ? value.toString() : undefined;
}

function workflowOwnedByUser(workflow, userId) {
  const owner = idString(workflow?.createdBy);
  return owner != null && owner === userId;
}

function workflowVisibleToTenant(workflow, tenantId) {
  const workflowTenant = idString(workflow?.tenantId);
  if (!workflowTenant) {
    return true;
  }
  return tenantId != null && workflowTenant === tenantId;
}

function isWorkflowAccessible(workflow, userId, req) {
  return (
    workflow != null &&
    workflowOwnedByUser(workflow, userId) &&
    workflowVisibleToTenant(workflow, resolveTenantId(req))
  );
}

async function loadOwnedTrigger(req, userId, triggerId) {
  const existing =
    typeof getWorkflowTrigger === 'function' ? await getWorkflowTrigger(triggerId) : null;
  if (!existing || idString(existing.createdBy) !== userId) {
    return null;
  }
  const workflowId = idString(existing.workflowId);
  if (!workflowId || typeof getWorkflow !== 'function') {
    return null;
  }
  const workflow = await getWorkflow(workflowId);
  if (!isWorkflowAccessible(workflow, userId, req)) {
    return null;
  }
  return existing;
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

const RUN_STATUSES = ['pending', 'running', 'paused', 'succeeded', 'failed', 'cancelled'];

function parseLimit(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return Math.floor(parsed);
}

/** Lists the authenticated user's persisted runs, newest first. */
async function listRuns(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (typeof listWorkflowRunsForUser !== 'function') {
    return res.status(200).json({ runs: [] });
  }
  const rawStatus = req.query?.status;
  const status =
    typeof rawStatus === 'string' && RUN_STATUSES.includes(rawStatus) ? rawStatus : undefined;
  const runs = await listWorkflowRunsForUser(userId, {
    ...(status != null ? { status } : {}),
    ...(parseLimit(req.query?.limit) != null ? { limit: parseLimit(req.query.limit) } : {}),
  });
  return res.status(200).json({ runs });
}

/** Lists pending approval gates across all of the user's runs (inbox). */
async function listPendingApprovals(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (typeof listPendingWorkflowApprovalsForUser !== 'function') {
    return res.status(200).json({ approvals: [] });
  }
  const records = await listPendingWorkflowApprovalsForUser(userId, {
    ...(parseLimit(req.query?.limit) != null ? { limit: parseLimit(req.query.limit) } : {}),
  });
  const approvals = await Promise.all(
    records.map(async (record) => {
      const run =
        typeof getWorkflowRun === 'function' ? await getWorkflowRun(userId, record.runId) : null;
      const workflow =
        run?.workflowId != null && typeof getWorkflow === 'function'
          ? await getWorkflow(run.workflowId.toString())
          : null;
      return {
        runId: record.runId,
        workflowId: run?.workflowId?.toString?.() ?? null,
        workflowName: workflow?.name ?? null,
        stepId: record.pendingApproval?.stepId ?? record.checkpoint?.nextStepId ?? '',
        prompt: record.pendingApproval?.prompt,
        requestedAt: record.pendingApproval?.requestedAt ?? record.updatedAt,
        state: record.state,
      };
    }),
  );
  return res.status(200).json({ approvals });
}

/** Lists triggers owned by the authenticated user, optionally for one workflow. */
async function listTriggers(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (typeof listWorkflowTriggers !== 'function') {
    return res.status(200).json({ triggers: [] });
  }
  const workflowId =
    typeof req.query?.workflowId === 'string' && req.query.workflowId.trim() !== ''
      ? req.query.workflowId.trim()
      : undefined;
  if (workflowId != null && typeof getWorkflow === 'function') {
    const workflow = await getWorkflow(workflowId);
    if (!isWorkflowAccessible(workflow, userId, req)) {
      return res.status(200).json({ triggers: [] });
    }
  }
  const triggers = await listWorkflowTriggers(userId, {
    ...(workflowId != null ? { workflowId } : {}),
    ...(parseLimit(req.query?.limit) != null ? { limit: parseLimit(req.query.limit) } : {}),
  });
  return res
    .status(200)
    .json({ triggers: triggers.map((trigger) => sanitizeWorkflowTrigger(trigger)) });
}

/** Creates a schedule or webhook trigger for a workflow. */
async function createTrigger(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const workflowId = req.params.id;
  const workflow = await getWorkflow(workflowId);
  if (!isWorkflowAccessible(workflow, userId, req)) {
    return res.status(404).json({ error: 'Workflow not found' });
  }
  let config;
  try {
    config = normalizeWorkflowTriggerConfig(req.body);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  const now = new Date();
  const schedule = scheduleWorkflowTrigger(config, now, { nextCronRun: nextCronOccurrence });
  let token;
  let webhookTokenHash;
  if (config.type === 'webhook') {
    token = generateWorkflowWebhookToken();
    webhookTokenHash = hashWorkflowWebhookToken(token);
  }
  try {
    const created = await createWorkflowTrigger({
      workflowId,
      createdBy: userId,
      ...(config.name != null ? { name: config.name } : {}),
      type: config.type,
      enabled: req.body?.enabled !== false,
      ...(config.at != null ? { at: config.at } : {}),
      ...(config.everyMs != null ? { everyMs: config.everyMs } : {}),
      ...(schedule.anchor != null ? { anchor: schedule.anchor } : {}),
      ...(config.expression != null ? { expression: config.expression } : {}),
      ...(config.timezone != null ? { timezone: config.timezone } : {}),
      ...(webhookTokenHash != null ? { webhookTokenHash } : {}),
      ...(config.type !== 'webhook' && schedule.nextRunAt != null
        ? { nextRunAt: schedule.nextRunAt }
        : {}),
    });
    return res.status(201).json({
      trigger: sanitizeWorkflowTrigger(created),
      ...(token != null
        ? { token, webhookPath: `/api/workflows/hooks/${created._id ?? created.id}` }
        : {}),
    });
  } catch (error) {
    logger.warn('[workflows] Failed to create trigger', error);
    return res.status(400).json({ error: error.message });
  }
}

/** Updates trigger enablement, name or schedule fields (and can rotate webhook tokens). */
async function updateTrigger(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const triggerId = req.params.triggerId;
  const existing = await loadOwnedTrigger(req, userId, triggerId);
  if (!existing) {
    return res.status(404).json({ error: 'Workflow trigger not found' });
  }
  const body = req.body ?? {};
  const patch = {};
  let token;
  const hasScheduleChange = ['type', 'at', 'everyMs', 'anchor', 'expression', 'timezone'].some(
    (key) => body[key] !== undefined,
  );
  if (hasScheduleChange) {
    let config;
    try {
      config = normalizeWorkflowTriggerConfig({
        type: body.type ?? existing.type,
        name: body.name ?? existing.name,
        at: body.at ?? existing.at,
        everyMs: body.everyMs ?? existing.everyMs,
        anchor: body.anchor ?? existing.anchor,
        expression: body.expression ?? existing.expression,
        timezone: body.timezone ?? existing.timezone,
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    const schedule = scheduleWorkflowTrigger(config, new Date(), {
      nextCronRun: nextCronOccurrence,
    });
    patch.type = config.type;
    patch.at = config.at ?? null;
    patch.everyMs = config.everyMs ?? null;
    patch.anchor = schedule.anchor ?? null;
    patch.expression = config.expression ?? null;
    patch.timezone = config.timezone ?? null;
    patch.nextRunAt = config.type === 'webhook' ? null : schedule.nextRunAt;
    if (config.name !== undefined) {
      patch.name = config.name;
    }
    if (config.type === 'webhook') {
      token = generateWorkflowWebhookToken();
      patch.webhookTokenHash = hashWorkflowWebhookToken(token);
    }
  } else if (body.rotateToken === true && existing.type === 'webhook') {
    token = generateWorkflowWebhookToken();
    patch.webhookTokenHash = hashWorkflowWebhookToken(token);
  }
  if (typeof body.enabled === 'boolean') {
    patch.enabled = body.enabled;
    if (body.enabled && existing.type !== 'webhook' && !hasScheduleChange) {
      try {
        const config = normalizeWorkflowTriggerConfig({
          type: existing.type,
          at: existing.at,
          everyMs: existing.everyMs,
          anchor: existing.anchor,
          expression: existing.expression,
          timezone: existing.timezone,
        });
        const schedule = scheduleWorkflowTrigger(config, new Date(), {
          nextCronRun: nextCronOccurrence,
        });
        patch.nextRunAt = schedule.nextRunAt;
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
    }
  }
  if (typeof body.name === 'string' && !hasScheduleChange) {
    patch.name = body.name.trim();
  }
  const updated = await updateWorkflowTrigger(triggerId, userId, patch);
  if (!updated) {
    return res.status(404).json({ error: 'Workflow trigger not found' });
  }
  return res.status(200).json({
    trigger: sanitizeWorkflowTrigger(updated),
    ...(token != null ? { token, webhookPath: `/api/workflows/hooks/${triggerId}` } : {}),
  });
}

async function deleteTrigger(req, res) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const existing = await loadOwnedTrigger(req, userId, req.params.triggerId);
  if (!existing) {
    return res.status(404).json({ error: 'Workflow trigger not found' });
  }
  const deleted = await deleteWorkflowTrigger(req.params.triggerId, userId);
  if (!deleted) {
    return res.status(404).json({ error: 'Workflow trigger not found' });
  }
  return res.status(200).json({ deleted: true });
}

/** Extracts the webhook bearer token from the trigger header or Authorization header. */
function extractWebhookToken(req) {
  const headerToken = req.headers?.['x-workflow-trigger-token'];
  if (typeof headerToken === 'string' && headerToken.trim() !== '') {
    return headerToken.trim();
  }
  const auth = req.headers?.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

async function loadWorkflowForWebhook(workflowId, tenantId) {
  if (typeof getWorkflow !== 'function') {
    return null;
  }
  if (tenantId) {
    return await tenantStorage.run({ tenantId }, () => getWorkflow(workflowId));
  }
  return await runAsSystem(() => getWorkflow(workflowId));
}

/** Public webhook endpoint: verifies the trigger token, then starts a detached run. */
async function webhookTrigger(req, res) {
  const triggerId = req.params.triggerId;
  const token = extractWebhookToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Webhook token required' });
  }
  // The public webhook route has no authenticated tenant context; look up the
  // trigger by its unguessable id under a system context, then run every scoped
  // operation in the trigger/workflow's tenant context.
  let trigger = null;
  try {
    trigger =
      typeof getWorkflowTrigger === 'function'
        ? await runAsSystem(async () => await getWorkflowTrigger(triggerId))
        : null;
  } catch (error) {
    logger.warn('[workflows] Failed to load webhook trigger', error);
    trigger = null;
  }
  if (!trigger || trigger.type !== 'webhook' || trigger.enabled === false) {
    return res.status(404).json({ error: 'Workflow webhook not found' });
  }
  if (!verifyWorkflowWebhookToken(token, trigger.webhookTokenHash)) {
    return res.status(401).json({ error: 'Invalid webhook token' });
  }
  const workflowId = idString(trigger.workflowId);
  if (!workflowId) {
    return res.status(404).json({ error: 'Workflow not found' });
  }
  const triggerTenant = idString(trigger.tenantId) || undefined;
  let workflow = null;
  try {
    workflow = await loadWorkflowForWebhook(workflowId, triggerTenant);
  } catch (error) {
    logger.warn('[workflows] Failed to load webhook workflow', error);
    workflow = null;
  }
  if (!workflow) {
    return res.status(404).json({ error: 'Workflow not found' });
  }
  const workflowTenant = idString(workflow.tenantId) || undefined;
  if (triggerTenant && workflowTenant && triggerTenant !== workflowTenant) {
    return res.status(404).json({ error: 'Workflow webhook not found' });
  }
  if (workflow.enabled === false) {
    return res.status(409).json({ error: 'Workflow is disabled' });
  }
  const triggerOwner = idString(trigger.createdBy);
  const userId = idString(workflow.createdBy);
  if (!userId || !triggerOwner || triggerOwner !== userId) {
    return res.status(404).json({ error: 'Workflow webhook not found' });
  }
  const tenantId = triggerTenant ?? workflowTenant;
  const runScoped = (fn) =>
    tenantId ? tenantStorage.run({ tenantId }, fn) : Promise.resolve().then(fn);

  return runScoped(async () => {
    let plan = 'free';
    if (typeof getUserById === 'function') {
      try {
        const owner = await getUserById(userId, 'subscriptionTier');
        plan = String(owner?.subscriptionTier || 'free').toLowerCase();
      } catch (error) {
        logger.warn('[workflows] Failed to resolve webhook owner plan, defaulting to free', error);
      }
    }
    try {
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
      logger.warn('[workflows] Entitlement check failed, allowing webhook run', error);
    }
    const runId = newRunId(workflowId);
    const claimed = await claimWebhookWorkflowTrigger(triggerId, { now: new Date(), runId });
    if (!claimed) {
      return res.status(404).json({ error: 'Workflow webhook not found' });
    }
    const variables =
      req.body != null &&
      typeof req.body.variables === 'object' &&
      !Array.isArray(req.body.variables)
        ? req.body.variables
        : undefined;
    try {
      await startDetachedRun({
        runId,
        workflowId,
        userId,
        variables,
        metadata: { triggeredBy: 'webhook', triggerId },
      });
    } catch (error) {
      logger.error('[workflows] Failed to start webhook run', error);
      if (typeof recordWorkflowTriggerResult === 'function') {
        try {
          await recordWorkflowTriggerResult(triggerId, {
            error: error?.message ?? String(error),
          });
        } catch {
          // Recording the trigger error must not mask the start failure response.
        }
      }
      return res.status(500).json({ error: 'Failed to start workflow run' });
    }
    try {
      await enforcer.record({
        userId,
        resource: 'workflowExecutions',
        value: 1,
        unit: 'run',
        metadata: { workflowId, runId, triggerId },
      });
    } catch (error) {
      logger.warn('[workflows] Failed to record workflow usage', error);
    }
    return res.status(202).json({ runId });
  });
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
    listRuns,
    listPendingApprovals,
    listTriggers,
    createTrigger,
    updateTrigger,
    deleteTrigger,
    webhookTrigger,
  },
};
