#!/usr/bin/env node
/**
 * Standalone Mongo migration/index runner (B-05).
 *
 * Usage:
 *   node scripts/run-migrations.js            # apply pending boot migrations + verify
 *   node scripts/run-migrations.js --tenant   # also run the offline tenant-index migration
 *   node scripts/run-migrations.js --verify   # verification only (no writes)
 *
 * Reads MONGO_URI from the environment (or api/.env via dotenv). Exits non-zero
 * when a migration fails or tenant-strict verification finds a collection
 * without a tenantId index. The server also runs `runBootMigrations` on boot;
 * this script is for CI/deploy pre-steps and for `MONGO_AUTO_INDEX=false` ops.
 */
require('dotenv').config();
const path = require('path');
const repoRoot = path.resolve(__dirname, '..');
require('module-alias')({ base: path.join(repoRoot, 'api') });
const mongoose = require('mongoose');

const args = new Set(process.argv.slice(2));
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.error('[run-migrations] MONGO_URI is required');
  process.exit(1);
}

async function main() {
  const { runBootMigrations, verifyTenantIndexes } = require('@librechat/api');
  const { migrateTenantIndexes } = require('@librechat/data-schemas');

  await mongoose.connect(MONGO_URI, { autoIndex: false, autoCreate: false });
  try {
    const connection = mongoose.connection;
    if (args.has('--verify')) {
      const verification = await verifyTenantIndexes(connection);
      console.log('[run-migrations] verify:', JSON.stringify(verification));
      if (!verification.ok) {
        process.exitCode = 1;
      }
      return;
    }

    const result = await runBootMigrations(connection);
    console.log('[run-migrations] boot migrations:', JSON.stringify(result));

    if (args.has('--tenant')) {
      const tenantResult = await migrateTenantIndexes(connection);
      console.log('[run-migrations] tenant indexes:', JSON.stringify(tenantResult));
      if (tenantResult.errors.length > 0) {
        process.exitCode = 1;
        return;
      }
    }

    const verification = await verifyTenantIndexes(connection);
    console.log('[run-migrations] verify:', JSON.stringify(verification));
    if (!verification.ok) {
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect();
  }
}

main()
  .then(() => {
    // @librechat/api opens a Redis handle when USE_REDIS is set; without an
    // explicit exit this CLI would hang after mongoose.disconnect().
    process.exit(process.exitCode ?? 0);
  })
  .catch((error) => {
    console.error('[run-migrations] failed:', error);
    process.exit(1);
  });
