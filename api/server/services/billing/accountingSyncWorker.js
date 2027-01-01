/**
 * Background drain for the durable India accounting-sync queue
 * (`indiarecords` kind `india_accounting_sync_job`). Jobs are claimed with a
 * MongoDB atomic findOneAndUpdate lease by the shared drain logic in
 * `@librechat/api`, so leader failover or a crashed worker is safe: expired
 * leases are reclaimed on the next tick. Disabled unless Tally/Zoho sync is
 * configured and ACCOUNTING_SYNC_WORKER_ENABLED is not false.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { startLeaderTimer } = require('~/server/services/leader');

const DEFAULT_INTERVAL_MS = 60 * 1000;
const DEFAULT_LEASE_MS = 60 * 1000;
const DEFAULT_MAX_JOBS = 10;
const OWNER_ID = `${process.env.HOSTNAME || 'local'}:${process.pid}:${crypto
  .randomBytes(4)
  .toString('hex')}`;

function parseBooleanFlag(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

function getAccountingSyncWorkerIntervalMs(env = process.env) {
  const raw = env.ACCOUNTING_SYNC_WORKER_INTERVAL_MS;
  if (raw === undefined || raw === '') return DEFAULT_INTERVAL_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return DEFAULT_INTERVAL_MS;
  return value === 0 ? 0 : Math.floor(value);
}

function isAccountingSyncConfigured(env = process.env) {
  const provider = String(env.ACCOUNTING_SYNC_PROVIDER || '')
    .trim()
    .toLowerCase();
  if (provider === 'tally') return Boolean(String(env.TALLY_SYNC_URL || '').trim());
  if (provider === 'zoho') {
    return Boolean(
      String(env.ZOHO_BOOKS_API_URL || '').trim() &&
        String(env.ZOHO_BOOKS_ACCESS_TOKEN || '').trim() &&
        String(env.ZOHO_BOOKS_ORGANIZATION_ID || '').trim(),
    );
  }
  return false;
}

function isAccountingSyncWorkerEnabled(env = process.env) {
  if (parseBooleanFlag(env.ACCOUNTING_SYNC_WORKER_ENABLED) === false) return false;
  if (getAccountingSyncWorkerIntervalMs(env) <= 0) return false;
  return isAccountingSyncConfigured(env);
}

function toObjectIdOrString(id) {
  const value = String(id);
  if (/^[a-fA-F0-9]{24}$/.test(value)) {
    try {
      return new mongoose.Types.ObjectId(value);
    } catch {
      return value;
    }
  }
  return value;
}

/**
 * Runs one drain pass. Dependencies are injectable for tests; production uses
 * the shared drain from `@librechat/api` against the `indiarecords` collection.
 */
async function runAccountingSyncDrain(options = {}) {
  const env = options.env || process.env;
  if (!isAccountingSyncWorkerEnabled(env)) {
    return { skipped: 'disabled', claimed: 0, synced: 0, deadLettered: 0 };
  }
  const collection =
    options.collection ||
    (mongoose.connection && mongoose.connection.db
      ? mongoose.connection.db.collection('indiarecords')
      : null);
  if (!collection) {
    return { skipped: 'no_collection', claimed: 0, synced: 0, deadLettered: 0 };
  }
  let drain = options.drain;
  if (!drain) {
    const api = require('@librechat/api');
    drain = api.drainAccountingSyncJobs;
  }
  if (typeof drain !== 'function') {
    throw new Error('drainAccountingSyncJobs is unavailable');
  }
  const summary = await drain({
    collection,
    adapter: options.adapter,
    env,
    ownerId: options.ownerId || OWNER_ID,
    leaseMs: Number(options.leaseMs) || DEFAULT_LEASE_MS,
    maxJobs: Number(options.maxJobs) || DEFAULT_MAX_JOBS,
    now: options.now,
    parseId: toObjectIdOrString,
    logger: options.logger || logger,
  });
  if (summary?.synced || summary?.deadLettered) {
    logger.info(
      `[billing] accounting sync drain: ${summary.synced} synced, ${summary.deadLettered} dead-lettered`,
    );
  }
  return summary;
}

function startAccountingSyncWorker({ isLeader, runOnStart = false, env = process.env } = {}) {
  if (!isAccountingSyncWorkerEnabled(env)) return null;
  const intervalMs = getAccountingSyncWorkerIntervalMs(env);
  return startLeaderTimer({
    name: 'billing-accounting-sync',
    intervalMs,
    isLeader,
    runOnStart,
    run: async () => {
      try {
        await runAccountingSyncDrain({ env });
      } catch (err) {
        logger.warn('[billing] accounting sync worker tick failed', { error: err.message });
      }
    },
  });
}

module.exports = {
  runAccountingSyncDrain,
  startAccountingSyncWorker,
  isAccountingSyncWorkerEnabled,
  getAccountingSyncWorkerIntervalMs,
  DEFAULT_INTERVAL_MS,
};
