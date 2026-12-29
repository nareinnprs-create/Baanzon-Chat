#!/usr/bin/env bash
# Static shell check for the deploy pre-flip migration gate.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SCRIPT="$ROOT/scripts/pod-apply-release.sh"
WORKFLOW="$ROOT/.github/workflows/deploy.yml"

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

[ -f "$SCRIPT" ] || fail "pod-apply-release.sh missing"
[ -f "$WORKFLOW" ] || fail "deploy.yml missing"

grep -q 'scripts/run-migrations.js --tenant' "$SCRIPT" || fail "pre-flip migration invocation missing"
grep -q 'timeout "$MIGRATION_TIMEOUT_SECONDS"' "$SCRIPT" || fail "migration timeout bound missing"
grep -q 'pre-flip migrations FAILED' "$SCRIPT" || fail "migration failure abort missing"
grep -q 'verifyTenantIndexes' "$ROOT/scripts/run-migrations.js" || fail "tenant index verification missing from runner"
grep -q 'MIGRATION_TIMEOUT_SECONDS=600' "$WORKFLOW" || fail "deploy workflow timeout wiring missing"

MIG_LINE=$(grep -n 'scripts/run-migrations.js --tenant' "$SCRIPT" | head -1 | cut -d: -f1)
STAGE_BOOT_LINE=$(grep -n 'starting $STAGE_PROG' "$SCRIPT" | head -1 | cut -d: -f1)
FLIP_LINE=$(grep -n '# ---- flip:' "$SCRIPT" | head -1 | cut -d: -f1)
[ -n "$MIG_LINE" ] && [ -n "$STAGE_BOOT_LINE" ] && [ -n "$FLIP_LINE" ] || fail "anchor lines missing"
[ "$MIG_LINE" -lt "$STAGE_BOOT_LINE" ] || fail "migration must run before staging slot boots"
[ "$MIG_LINE" -lt "$FLIP_LINE" ] || fail "migration must run before traffic flip"

echo "PASS: pod-apply-release pre-flip migration gate"
