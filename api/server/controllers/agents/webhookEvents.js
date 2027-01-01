const { logger } = require('@librechat/data-schemas');

/** Registered by the public API route at boot to avoid a controller<->route cycle. */
let webhookEmitter = null;

function setWebhookEmitter(emitter) {
  webhookEmitter = typeof emitter === 'function' ? emitter : null;
}

/** Best-effort `agent.run.completed` delivery; never blocks or fails the run. */
function emitAgentRunCompleted({ userId, tenantId, runId, agentId, status = 'completed' } = {}) {
  if (!userId) {
    return;
  }
  const emit = webhookEmitter;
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

module.exports = { emitAgentRunCompleted, setWebhookEmitter };
