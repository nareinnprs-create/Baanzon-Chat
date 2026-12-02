/**
 * Product telemetry wiring. The writer itself lives in `packages/api`; this file
 * only builds it from the environment and hands it the model methods, the way
 * `Push/handlers.js` builds its dispatcher.
 *
 * Off unless `TELEMETRY_ENABLED=true`. A misconfigured `TELEMETRY_KEY` throws
 * here at boot rather than dropping records silently for a week.
 */
const { createTelemetryWriter, parseMasterKey } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const { recordTelemetryEvents, isTelemetryOptedOut } = require('~/models');

/** Resolved once per process. */
let writer = null;

function buildWriter() {
  if (process.env.TELEMETRY_ENABLED !== 'true') {
    return createTelemetryWriter({ enabled: false, persist: async () => {} });
  }

  const key = process.env.TELEMETRY_KEY;
  parseMasterKey(key);

  return createTelemetryWriter({
    enabled: true,
    masterKey: key,
    persist: recordTelemetryEvents,
    isOptedOut: isTelemetryOptedOut,
    onError: (error) => logger.error('[telemetry]', error),
  });
}

function getWriter() {
  if (writer === null) {
    writer = buildWriter();
    if (writer.enabled) {
      logger.info('[telemetry] capture enabled');
    }
  }
  return writer;
}

/** Fire-and-forget: never awaited by a request path. */
function recordTelemetry(input) {
  getWriter().record(input);
}

async function flushTelemetry() {
  await getWriter().flush();
}

module.exports = { recordTelemetry, flushTelemetry, getWriter };
