const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const {
  createUserExportQueue,
  createMongoUserExportStore,
  createFileUserExportStorage,
  createMongoUserExportCollector,
  createUserExportHandlers,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');

let wired = null;

function readPositiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Lazily wires the account-export queue to the current Mongo connection. The
 * queue stores job metadata in `user_exports` and export files on disk with a
 * bounded TTL + periodic expiry sweep; files are 0600 and deleted on expiry.
 */
function getUserExportHandlers() {
  const db = mongoose.connection?.db;
  if (!db) {
    return null;
  }
  if (wired != null && wired.db === db) {
    return wired.handlers;
  }
  const dir = process.env.USER_EXPORT_DIR || path.join(os.tmpdir(), 'baanzon-user-exports');
  const ttlHours = readPositiveNumber(process.env.USER_EXPORT_TTL_HOURS, 24);
  const sweepMs = readPositiveNumber(process.env.USER_EXPORT_SWEEP_INTERVAL_MS, 15 * 60 * 1000);
  const queue = createUserExportQueue({
    store: createMongoUserExportStore(db),
    storage: createFileUserExportStorage(dir),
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
  return handlers;
}

function resetUserExportWiring() {
  wired?.sweeper?.stop?.();
  wired = null;
}

module.exports = { getUserExportHandlers, resetUserExportWiring };
