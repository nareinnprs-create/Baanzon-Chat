const express = require('express');
const { createEvalHandlers, createEvalService } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { evalsLimiter } = require('~/server/middleware/limiters/evalsLimiter');
const db = require('~/models');

const router = express.Router();

/** The text model evals run against; override per deploy with EVAL_MODEL. */
const EVAL_MODEL = process.env.EVAL_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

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
  async invokeWorkflow() {
    throw new Error('no transport: workflow evals are not wired');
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
