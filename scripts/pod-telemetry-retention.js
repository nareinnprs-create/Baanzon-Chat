/**
 * Telemetry retention, run on the pod by a supervisor loop (hourly).
 *
 * Runs the real retention code from the deployed packages rather than a copy of
 * the logic, so the scheduled job and the admin endpoint cannot drift.
 *
 * NODE_PATH must point at the active slot's node_modules; the supervisor wrapper
 * resolves that from /workspace/data/active-port so a blue/green flip does not
 * leave the job pointed at a stopped slot.
 */
'use strict';

const HOT_DAYS = Number(process.env.TELEMETRY_HOT_DAYS || 90);
const COLD_DAYS = Number(process.env.TELEMETRY_COLD_DAYS || 365);
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/LibreChat';

async function main() {
  const mongoose = require('mongoose');
  const { createMethods } = require('@librechat/data-schemas');
  const { createTelemetryRetention } = require('@librechat/api');

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const methods = createMethods(mongoose);

  const retention = createTelemetryRetention({
    archiveHot: methods.archiveTelemetryEvents,
    purgeCold: methods.purgeColdTelemetryEvents,
    hotDays: HOT_DAYS,
    coldDays: COLD_DAYS,
    onError: (error) => console.error('[retention] error:', error && error.message),
  });

  const result = await retention.run();
  console.log(new Date().toISOString(), JSON.stringify(result));
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error('[retention] fatal:', error && error.message);
  process.exit(1);
});
