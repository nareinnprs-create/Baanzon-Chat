const express = require('express');
const { createEvalHandlers, createEvalService } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { evalsLimiter } = require('~/server/middleware/limiters/evalsLimiter');
const { startDetachedRun, newRunId } = require('~/server/services/Workflows/engine');
const db = require('~/models');

const router = express.Router();

/** The text model evals run against; override per deploy with EVAL_MODEL. */
const EVAL_MODEL = process.env.EVAL_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const WORKFLOW_EVAL_TIMEOUT_MS = 60000;

/** The most recent step output, or the run's `output` variable, as text. */
function extractWorkflowOutput(run) {
  const variables = run?.variables ?? {};
  if (typeof variables.output === 'string' && variables.output.trim() !== '') {
    return variables.output;
  }
  if (variables.output !== undefined) {
    return JSON.stringify(variables.output);
  }
  const steps = run?.steps && typeof run.steps === 'object' ? Object.values(run.steps) : [];
  const ordered = steps
    .filter((step) => step && typeof step === 'object')
    .sort((a, b) => String(a.finishedAt ?? '').localeCompare(String(b.finishedAt ?? '')));
  const last = ordered[ordered.length - 1];
  if (last?.output !== undefined) {
    return typeof last.output === 'string' ? last.output : JSON.stringify(last.output);
  }
  return JSON.stringify(variables);
}

async function callModel(system, input) {
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!account || !token) {
    throw new Error('eval model is not configured (CF_ACCOUNT_ID / CF_API_TOKEN missing)');
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        model: EVAL_MODEL,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          { role: 'user', content: input },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`eval model answered ${response.status}`);
  }
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

/**
 * Agent evals run the agent's instructions through the deployment's text model.
 * Workflow evals still have no clean transport and fail honestly.
 */
const invokers = {
  async invokeAgent({ agentId, input }) {
    const agent = await db.getAgent({ id: agentId });
    if (!agent) {
      throw new Error(`agent not found: ${agentId}`);
    }
    return { output: await callModel(agent.instructions || '', input) };
  },
  async invokeWorkflow({ workflowId, input }) {
    const workflow = await db.getWorkflow(workflowId);
    if (!workflow) {
      throw new Error(`workflow not found: ${workflowId}`);
    }
    if (workflow.enabled === false) {
      throw new Error(`workflow is disabled: ${workflowId}`);
    }
    const userId = workflow.createdBy != null ? String(workflow.createdBy) : '';
    if (!userId) {
      throw new Error('workflow has no owner to run as');
    }
    const runId = newRunId(workflowId);
    startDetachedRun({
      runId,
      workflowId,
      userId,
      variables: { input },
      metadata: { triggeredBy: 'eval' },
    });
    const deadline = Date.now() + WORKFLOW_EVAL_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const run = await db.getWorkflowRun(userId, runId);
      if (!run) {
        continue;
      }
      if (run.status === 'succeeded') {
        return { output: extractWorkflowOutput(run) };
      }
      if (run.status === 'failed' || run.status === 'cancelled') {
        throw new Error(run.error || `workflow run ${run.status}`);
      }
    }
    throw new Error('workflow run timed out');
  },
};

const handlers = createEvalHandlers({
  service: createEvalService({
    store: {
      createEvalRun: db.createEvalRun,
      updateEvalRunResult: db.updateEvalRunResult,
      getEvalRunById: db.getEvalRunById,
      listEvalRuns: db.listEvalRuns,
    },
    invokers,
  }),
});

router.use(requireJwtAuth);
router.use(evalsLimiter);

router.post('/runs', handlers.createRun);
router.get('/runs', handlers.listRuns);
router.get('/runs/:id', handlers.getRun);

module.exports = router;
