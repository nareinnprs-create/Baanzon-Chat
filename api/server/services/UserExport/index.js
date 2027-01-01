const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const {
  createUserExportQueue,
  createMongoUserExportStore,
  createFileUserExportStorage,
  createS3UserExportStorage,
  createMongoUserExportCollector,
  createUserExportHandlers,
  registerShutdownTask,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');

let wired = null;
let bootResumedForDb = null;
let shutdownTaskRegistered = false;

function readPositiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function buildExportStorage() {
  const bucket = process.env.USER_EXPORT_S3_BUCKET?.trim();
  if (bucket) {
    return createS3UserExportStorage({
      bucket,
      prefix: process.env.USER_EXPORT_S3_PREFIX || 'user-exports',
      region: process.env.AWS_REGION,
      endpoint: process.env.AWS_ENDPOINT_URL || process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.USER_EXPORT_S3_FORCE_PATH_STYLE === 'true',
    });
  }
  const dir = process.env.USER_EXPORT_DIR || path.join(os.tmpdir(), 'baanzon-user-exports');
  return createFileUserExportStorage(dir);
}

/**
 * Wires the account-export queue to the current Mongo connection. The queue
 * stores job metadata in `user_exports` and export files on disk (or S3/R2 when
 * USER_EXPORT_S3_BUCKET is set) with a bounded TTL + periodic expiry sweep;
 * files are 0600 and deleted on expiry.
 */
function ensureUserExportWiring() {
  const db = mongoose.connection?.db;
  if (!db) {
    return null;
  }
  if (wired != null && wired.db === db) {
    return wired;
  }
  wired?.sweeper?.stop?.();
  const ttlHours = readPositiveNumber(process.env.USER_EXPORT_TTL_HOURS, 24);
  const sweepMs = readPositiveNumber(process.env.USER_EXPORT_SWEEP_INTERVAL_MS, 15 * 60 * 1000);
  const queue = createUserExportQueue({
    store: createMongoUserExportStore(db),
    storage: buildExportStorage(),
    collect: createMongoUserExportCollector({
      db,
      toObjectId: (value) => new mongoose.Types.ObjectId(String(value)),
    }),
    ttlMs: ttlHours * 60 * 60 * 1000,
    logger,
  });
  const sweeper = queue.startSweeper(sweepMs);
  const handlers = createUserExportHandlers({ queue });
  wired = { db, queue, sweeper, handlers };
  if (!shutdownTaskRegistered) {
    shutdownTaskRegistered = true;
    registerShutdownTask(
      'user export sweeper',
      () => {
        resetUserExportWiring();
      },
      { priority: 40 },
    );
  }
  return wired;
}

function getUserExportHandlers() {
  return ensureUserExportWiring()?.handlers ?? null;
}

/** Resumes pending export jobs after a restart (called on Mongo connect). */
function resumeUserExports() {
  const current = ensureUserExportWiring();
  if (!current || bootResumedForDb === current.db) {
    return Promise.resolve(0);
  }
  bootResumedForDb = current.db;
  return current.queue
    .resumePending()
    .then((count) => {
      if (count > 0) {
        logger.info(`[user-export] resumed ${count} pending export job(s) after restart`);
      }
      return count;
    })
    .catch((error) => {
      logger.error('[user-export] resumePending failed:', error);
      return 0;
    });
}

function resetUserExportWiring() {
  wired?.sweeper?.stop?.();
  wired = null;
  bootResumedForDb = null;
}

// Resume pending jobs and start the sweeper as soon as MongoDB is connected.
mongoose.connection.on('connected', () => {
  void resumeUserExports();
});
if (mongoose.connection.readyState === 1) {
  void resumeUserExports();
}

module.exports = { getUserExportHandlers, resumeUserExports, resetUserExportWiring };
