/**
 * Product telemetry wiring. The writer itself lives in `packages/api`; this file
 * only builds it from the environment and hands it the model methods, the way
 * `Push/handlers.js` builds its dispatcher.
 *
 * The model methods are injected through `initTelemetry` rather than required
 * here: the models entrypoint records through this service, so a `~/models`
 * require in this file closed a build-time cycle (`api/models/index.js` ->
 * `Telemetry/index.js` -> `api/models/index.js`).
 *
 * Off unless `TELEMETRY_ENABLED=true`. A misconfigured `TELEMETRY_KEY` throws
 * here at boot rather than dropping records silently for a week.
 */
const { createTelemetryWriter, parseMasterKey } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');

/** Resolved once per process. */
let writer = null;
/** Model methods, supplied by the models entrypoint. */
let deps = null;

function initTelemetry(nextDeps) {
  deps = nextDeps;
}

function buildWriter() {
  if (process.env.TELEMETRY_ENABLED !== 'true') {
    return createTelemetryWriter({ enabled: false, persist: async () => {} });
  }

  if (typeof deps?.persist !== 'function') {
    throw new Error('[telemetry] initTelemetry() must run before capture is enabled');
  }

  const key = process.env.TELEMETRY_KEY;
  parseMasterKey(key);

  return createTelemetryWriter({
    enabled: true,
    masterKey: key,
    persist: deps.persist,
    isOptedOut: deps.isOptedOut,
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

module.exports = { initTelemetry, recordTelemetry, flushTelemetry, getWriter };
