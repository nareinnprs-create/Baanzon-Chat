# Deploy migrations operator step

Production deploys are blue-green: `scripts/pod-apply-release.sh` stages the new
release into the inactive slot, then flips traffic only after the slot passes
`/readyz`.

## Automatic pre-flip step

Before the staging slot boots (and before any traffic flip), the apply script
runs the versioned migration/index runner from the **staged release**:

```bash
cd "$STAGE_DIR"
timeout 600 env NODE_ENV=production node scripts/run-migrations.js --tenant
```

The runner:

1. Applies pending boot migrations (`runBootMigrations`), including index specs
   for workflows, notifications, India records, billing, marketplace listings/
   installs/reviews, and the artifact gallery.
2. Runs the offline tenant-index migration (`migrateTenantIndexes`).
3. Verifies every tenant-scoped collection carries a `tenantId` index
   (`verifyTenantIndexes`) and exits non-zero if any collection is missing one.

A timeout, migration failure, or tenant-index verification failure aborts the
deploy with a non-zero exit code; the active slot keeps serving and no flip
happens. The timeout defaults to 600 seconds and can be overridden with
`MIGRATION_TIMEOUT_SECONDS`. Preview deploys run the same step against the seeded
preview database before stopping short of the flip.

## Manual verification / operator runbook

If a deploy fails at the pre-flip migration step, fix the migration or index
issue, then verify manually on the pod before re-running the deploy:

```bash
# verification only (no writes)
node scripts/run-migrations.js --verify

# apply boot migrations + tenant indexes + verification
node scripts/run-migrations.js --tenant
```

Both commands read `MONGO_URI` from the environment or `.env` in the current
directory. When `MONGO_AUTO_INDEX=false` (production default), these versioned
migrations are the only path that creates the required indexes, so do not skip
the step.

## Local/CI checks

```bash
bash scripts/pod-apply-release.migration.test.sh
```
