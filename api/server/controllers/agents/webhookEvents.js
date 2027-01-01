const { logger } = require('@librechat/data-schemas');

function getWebhookEmitter() {
  try {
    const publicApi = require('~/server/routes/publicApi');
    return typeof publicApi.emitWebhookEvent === 'function' ? publicApi.emitWebhookEvent : null;
  } catch (error) {
    logger.warn('[agents] Webhook emitter unavailable:', error?.message);
    return null;
  }
}

/** Best-effort `agent.run.completed` delivery; never blocks or fails the run. */
function emitAgentRunCompleted({ userId, tenantId, runId, agentId, status = 'completed' } = {}) {
  if (!userId) {
    return;
  }
  const emit = getWebhookEmitter();
  if (!emit) {
    return;
  }
  const data = {
    ...(runId != null ? { runId: String(runId) } : {}),
    ...(agentId != null ? { agentId: String(agentId) } : {}),
    status,
  };
  void Promise.resolve(
    emit({
      userId: String(userId),
      ...(tenantId ? { tenantId: String(tenantId) } : {}),
      event: 'agent.run.completed',
      data,
    }),
  ).catch((error) => {
    logger.error('[agents] Failed to emit agent.run.completed webhook:', error);
  });
}

module.exports = { emitAgentRunCompleted };
