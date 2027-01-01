#!/usr/bin/env bash
# Blue-green deploy apply for the pod. Runs on the pod over SSH from GH Actions.
#
# Steady state: the gate process owns 127.0.0.1:3080 (cloudflared's target) and
# never restarts. Two api slots - blue (baanzon-api, /workspace/baanzon, :3090)
# and green (baanzon-api-next, /workspace/baanzon-next, :3091) - alternate as
# the active release via /workspace/data/active-port, which the gate re-reads
# per request. Each release stages the INACTIVE slot, boots and health-gates it
# there (the 5-8 minute cold start is invisible: the active release keeps
# serving), then flips one file. The previous release stays on disk as instant
# rollback (start its program + flip the file back).
set -u

RELEASE_SRC=/workspace/_release
GATE_DIR=/workspace/gate
NEW_SHA=$(sha256sum "$RELEASE_SRC/baanzon-app.tar.gz" 2>/dev/null | cut -d' ' -f1 || echo unknown)

# MODE=cut (default) stages, health-gates and flips - the production deploy.
# MODE=preview stages into the inactive slot against a seeded copy of the
# database and STOPS before the flip, so a human can review it first. The live
# slot keeps serving in both modes. See docs/preview-deploy.md.
MODE=${MODE:-cut}
case "$MODE" in
  cut | preview) ;;
  *)
    echo "[apply] unknown MODE '$MODE' (expected cut|preview)"
    exit 1
    ;;
esac
PREVIEW_DB=LibreChat_preview
PREVIEW_PORT_FILE=/workspace/data/preview-port

if [ ! -f "$RELEASE_SRC/baanzon-app.tar.gz" ]; then
  echo "[apply] no release tarball at $RELEASE_SRC - nothing to do"
  exit 0
fi

# already applied and serving: skip the redundant redeploy (a preview of the
# same commit must still stage, so this early exit is cut-only)
if [ "$MODE" = cut ] && [ -f /workspace/.release-sha ] && [ "$(cat /workspace/.release-sha)" = "$NEW_SHA" ]; then
  if curl -sf http://127.0.0.1:3080/readyz >/dev/null; then
    echo "[apply] release $NEW_SHA already applied and healthy - skipping"
    exit 0
  fi
fi

BLUE_DIR=/workspace/baanzon        BLUE_PORT=3090  BLUE_PROG=baanzon-api
GREEN_DIR=/workspace/baanzon-next  GREEN_PORT=3091 GREEN_PROG=baanzon-api-next
ACTIVE_FILE=/workspace/data/active-port

mkdir -p /workspace/data "$GATE_DIR" "$BLUE_DIR/logs" "$GREEN_DIR/logs"

# ---- which slot is active? -------------------------------------------------
if [ -f "$ACTIVE_FILE" ]; then
  ACTIVE_PORT=$(cat "$ACTIVE_FILE" 2>/dev/null | tr -dc 0-9)
fi
case "${ACTIVE_PORT:-}" in
  3091) ACTIVE_DIR=$GREEN_DIR; ACTIVE_PROG=$GREEN_PROG ;;
  *)    ACTIVE_PORT=3090; ACTIVE_DIR=$BLUE_DIR; ACTIVE_PROG=$BLUE_PROG ;;
esac
if [ "$ACTIVE_PORT" = "$BLUE_PORT" ]; then
  STAGE_DIR=$GREEN_DIR; STAGE_PORT=$GREEN_PORT; STAGE_PROG=$GREEN_PROG
else
  STAGE_DIR=$BLUE_DIR; STAGE_PORT=$BLUE_PORT; STAGE_PROG=$BLUE_PROG
fi
echo "[apply] active: $ACTIVE_PROG ($ACTIVE_DIR) :$ACTIVE_PORT - staging into $STAGE_PROG ($STAGE_DIR) :$STAGE_PORT"

# ---- stop the stale staging release before overwriting its tree ------------
if supervisorctl status "$STAGE_PROG" 2>/dev/null | grep -q RUNNING; then
  echo "[apply] stopping stale $STAGE_PROG (not serving; active is $ACTIVE_PROG)"
  supervisorctl stop "$STAGE_PROG" >/dev/null 2>&1 || true
fi

# ---- stage the new tree ----------------------------------------------------
for i in 1 2 3 4; do
  if rm -rf "$STAGE_DIR" 2>/dev/null; then break; fi
  echo "[apply] rm retry $i (network-volume rm race)"; sleep 5
done
rm -rf "$STAGE_DIR" 2>/dev/null || true
# A rename is the only reliable way to clear this volume when rm leaves native
# binaries behind; the tarball then extracts into a guaranteed-empty tree.
if [ -e "$STAGE_DIR" ]; then
  STALE_DIR="$STAGE_DIR.stale.$(date +%s)"
  if mv "$STAGE_DIR" "$STALE_DIR" 2>/dev/null; then
    (rm -rf "$STALE_DIR" >/dev/null 2>&1 &)
  else
    echo "[apply] could not clear $STAGE_DIR - refusing to stage over it"
    exit 1
  fi
fi
mkdir -p "$STAGE_DIR/logs"
tar --no-same-owner --no-same-permissions -xzf "$RELEASE_SRC/baanzon-app.tar.gz" -C "$STAGE_DIR"

# operator-managed files: .env is operator-managed (tarball must not carry it);
# baanzon.yaml is git-tracked, so the tarball's copy wins and the active slot's
# copy is only a fallback for tarballs built before it was tracked
if [ -f "$ACTIVE_DIR/.env" ]; then cp "$ACTIVE_DIR/.env" "$STAGE_DIR/.env"; fi
if [ ! -f "$STAGE_DIR/baanzon.yaml" ] && [ -f "$ACTIVE_DIR/baanzon.yaml" ]; then
  cp "$ACTIVE_DIR/baanzon.yaml" "$STAGE_DIR/baanzon.yaml"
fi
# runtime data the tarball cannot carry: uploaded/generated images live under
# client/public/images (LibreChat's default IMAGE_OUTPUT_DIR), not <slot>/images,
# so a flip used to delete every user's pictures and old conversations threw
# ENOENT when reopened.
for d in images uploads client/public/images; do
  mkdir -p "$STAGE_DIR/$d"
  if [ -d "$ACTIVE_DIR/$d" ]; then cp -a "$ACTIVE_DIR/$d/." "$STAGE_DIR/$d/" 2>/dev/null || true; fi
done

if [ ! -f "$STAGE_DIR/.env" ]; then
  echo "[apply] REQUIRED: no .env in $ACTIVE_DIR to carry forward - refusing to stage"
  exit 1
fi

# single-replica pod: without this the schedules engine refuses to arm and
# schedule writes 503 forever (matches the previous live deployment's setting)
if ! grep -qE "^SCHEDULES_SINGLE_PROCESS=" "$STAGE_DIR/.env"; then
  printf 'SCHEDULES_SINGLE_PROCESS=true\n' >> "$STAGE_DIR/.env"
fi

env_value() {
  awk -F= -v key="$1" '$1 == key { sub(/^[^=]*=/, ""); sub(/[[:space:]]*\r?$/, ""); print; exit }' "$STAGE_DIR/.env"
}
env_set() {
  local key="$1" value="$2" file="$STAGE_DIR/.env"
  grep -vE "^${key}=" "$file" > "$file.tmp" 2>/dev/null || true
  printf '%s=%s\n' "$key" "$value" >> "$file.tmp"
  mv "$file.tmp" "$file"
  chmod 600 "$file"
}
if [ -z "$(env_value OPRAIZ_API_KEY)" ] || [ -z "$(env_value OPRAIZ_BASEURL)" ]; then
  echo "[apply] WARNING: OPRAIZ_API_KEY and/or OPRAIZ_BASEURL empty - Opraiz models will not resolve until the operator re-enters them"
fi

echo "[apply] preparing prod deps (shared dependency store)"
cd "$STAGE_DIR" || exit 1
# npm ci peaks well above the pod's 4 GB while the TTS sidecar holds ~1 GB and
# the live api keeps serving; the install gets OOM-killed without this. The
# voice service is restarted by the sidecar step below.
supervisorctl stop baanzon-voice >/dev/null 2>&1 || true

# Dependency trees live once per lockfile in /workspace/.deps/<hash> and every
# slot links to them. Copying them per deploy cost 11m45s for 1.2 GB of
# hardlinks on the network volume (measured 2026-12-15) plus 6m22s to delete the
# previous copy, which was most of a deploy. Symlinked trees resolve normally
# (`require.resolve` returns the store path) and, unlike the earlier attempt,
# the target sits outside the slot so a stage reset cannot delete it.
DEPS_ROOT=/workspace/.deps
lock_hash() { sha256sum "$1/package-lock.json" 2>/dev/null | cut -d' ' -f1; }
ACTIVE_LOCK=$(lock_hash "$ACTIVE_DIR")
STAGE_LOCK=$(lock_hash "$STAGE_DIR")

# depth 3 reaches workspace trees (./api/node_modules, ./client/node_modules,
# ./packages/*/node_modules).
deps_trees() { (cd "$1" && find . -maxdepth 3 -name node_modules -type d -prune | sed 's#^\./##'); }

link_deps_from() {
  local src="$1" dst="$2" rel
  deps_trees "$src" | while read -r rel; do
    [ -d "$src/$rel" ] || continue
    mkdir -p "$(dirname "$dst/$rel")"
    if [ "$rel" = "node_modules" ]; then
      # The root tree becomes a slot-local directory of links into the store,
      # so the workspace self-links (which must point at THIS slot's sources)
      # cannot be overwritten by the other slot staging.
      rm -rf "$dst/node_modules" 2>/dev/null || true
      if [ -e "$dst/node_modules" ] || [ -L "$dst/node_modules" ]; then
        mv "$dst/node_modules" "$dst/node_modules.stale.$$" 2>/dev/null || true
      fi
      mkdir -p "$dst/node_modules/@librechat"
      for entry in "$src/node_modules"/* "$src/node_modules"/.bin; do
        [ -e "$entry" ] || [ -L "$entry" ] || continue
        local name
        name=$(basename "$entry")
        case "$name" in
          @librechat | librechat-data-provider) continue ;;
        esac
        ln -sfn "$entry" "$dst/node_modules/$name"
      done
      for sub in "$src/node_modules/@librechat"/*; do
        [ -e "$sub" ] || [ -L "$sub" ] || continue
        local subname
        subname=$(basename "$sub")
        case "$subname" in
          api | client | data-schemas | backend | frontend) continue ;;
        esac
        ln -sfn "$sub" "$dst/node_modules/@librechat/$subname"
      done
      ln -sfn "$dst/packages/api" "$dst/node_modules/@librechat/api"
      ln -sfn "$dst/packages/client" "$dst/node_modules/@librechat/client"
      ln -sfn "$dst/packages/data-schemas" "$dst/node_modules/@librechat/data-schemas"
      ln -sfn "$dst/api" "$dst/node_modules/@librechat/backend"
      ln -sfn "$dst/client" "$dst/node_modules/@librechat/frontend"
      ln -sfn "$dst/packages/data-provider" "$dst/node_modules/librechat-data-provider"
      continue
    fi
    # `rm -rf` can leave a native-binary directory behind on this network volume
    # (@img, @napi-rs); a rename always works, and `ln -sfn` replaces rather than
    # nesting a second node_modules inside the one that survived.
    rm -rf "$dst/$rel" 2>/dev/null || true
    if [ -e "$dst/$rel" ] || [ -L "$dst/$rel" ]; then
      mv "$dst/$rel" "$dst/$rel.stale.$$" 2>/dev/null || true
    fi
    ln -sfn "$src/$rel" "$dst/$rel"
  done
}

# Workspace packages are self-linked with relative paths (`@librechat/api ->
# ../../packages/api`). A tree relocated into the shared store keeps that
# relative target, which then points inside the store, where only node_modules
# exists - the slot fails to resolve `@librechat/api` and never boots. Repoint
# those links at the slot's own sources after linking.
relink_workspace_links() {
  local dst="$1" link target rest
  for link in "$dst"/node_modules/* "$dst"/node_modules/@librechat/*; do
    [ -L "$link" ] || continue
    target=$(readlink "$link" 2>/dev/null) || continue
    case "$target" in
      ../*)
        rest=${target#../}
        rest=${rest#../}
        # Only links that point at the slot's own sources are workspace links;
        # `.bin` entries resolve inside node_modules and are left alone.
        if [ -e "$dst/$rest" ]; then
          ln -sfn "$dst/$rest" "$link"
        fi
        ;;
    esac
  done
}

if [ -n "$STAGE_LOCK" ] && [ -d "$DEPS_ROOT/$STAGE_LOCK/node_modules" ]; then
  echo "[apply] lockfile $STAGE_LOCK already staged - linking deps (no copy)"
  link_deps_from "$DEPS_ROOT/$STAGE_LOCK" "$STAGE_DIR"
elif [ -n "$ACTIVE_LOCK" ] && [ "$ACTIVE_LOCK" = "$STAGE_LOCK" ] && [ -d "$ACTIVE_DIR/node_modules" ]; then
  echo "[apply] adopting active node_modules into the shared store (one-time copy)"
  mkdir -p "$DEPS_ROOT/$STAGE_LOCK"
  deps_trees "$ACTIVE_DIR" | while read -r rel; do
    mkdir -p "$DEPS_ROOT/$STAGE_LOCK/$rel"
    rm -rf "$DEPS_ROOT/$STAGE_LOCK/$rel"
    cp -al "$ACTIVE_DIR/$rel/." "$DEPS_ROOT/$STAGE_LOCK/$rel/" 2>/dev/null \
      || cp -a "$ACTIVE_DIR/$rel/." "$DEPS_ROOT/$STAGE_LOCK/$rel/"
  done
  link_deps_from "$DEPS_ROOT/$STAGE_LOCK" "$STAGE_DIR"
else
  (NPM_CONFIG_CACHE=/workspace/.npm-cache npm ci --omit=dev --no-audit --no-fund --prefer-offline) >/workspace/npminstall.log 2>&1 \
    || { echo "[apply] npm ci FAILED"; tail -20 /workspace/npminstall.log; exit 1; }
  # Publish the install to the store, then link the slot to it so the next
  # deploy with this lockfile skips npm ci entirely.
  echo "[apply] publishing installed deps to $DEPS_ROOT/$STAGE_LOCK"
  mkdir -p "$DEPS_ROOT/$STAGE_LOCK"
  deps_trees "$STAGE_DIR" | while read -r rel; do
    mkdir -p "$DEPS_ROOT/$STAGE_LOCK/$rel"
    rm -rf "$DEPS_ROOT/$STAGE_LOCK/$rel"
    mv "$STAGE_DIR/$rel" "$DEPS_ROOT/$STAGE_LOCK/$rel"
    ln -s "$DEPS_ROOT/$STAGE_LOCK/$rel" "$STAGE_DIR/$rel"
  done
fi
# A partial link must never reach the health gate: resolve a module from the
# workspace root and one from the api tree, because the two trees fail
# independently (the root tree is what carries express, mongoose and dotenv),
# and a workspace package resolves only when its self-link was repointed.
relink_workspace_links "$STAGE_DIR"
# process.exit(0): @librechat/api opens a Redis connection when Redis is
# running on the pod; without an explicit exit the probe process never exits.
if ! (cd "$STAGE_DIR" 2>/dev/null && node -e "require('dotenv'); require('@librechat/api'); process.exit(0)" >/dev/null 2>&1); then
  echo "[apply] staged root deps unresolvable - refusing to boot"
  exit 1
fi
if ! (cd "$STAGE_DIR/api" 2>/dev/null && node -e "require('cookie-parser'); process.exit(0)" >/dev/null 2>&1); then
  echo "[apply] staged api deps unresolvable - refusing to boot"
  exit 1
fi
# Keep the current and previous store; older lockfiles are dead weight.
# Never delete the store the still-serving active slot is linked to.
ACTIVE_DEPS_REAL=$(readlink -f "$ACTIVE_DIR/node_modules" 2>/dev/null || true)
ls -1dt "$DEPS_ROOT"/* 2>/dev/null | tail -n +3 | while read -r old; do
  [ "$old" = "$DEPS_ROOT/$STAGE_LOCK" ] && continue
  [ -n "$ACTIVE_DEPS_REAL" ] && [ "$old/node_modules" = "$ACTIVE_DEPS_REAL" ] && continue
  rm -rf "$old"
done
echo "[apply] deps ready: $(ls node_modules | wc -l) top-level packages"
supervisorctl start baanzon-voice >/dev/null 2>&1 || true

echo "[apply] validating served model catalog (yaml parse + public-key contract)"
if ! NODE_PATH="$STAGE_DIR/node_modules" node "$STAGE_DIR/scripts/validate-provider-routing.js" "$STAGE_DIR/baanzon.yaml"; then
  echo "[apply] baanzon.yaml validation FAILED - active release untouched, no flip"
  exit 1
fi

echo "[apply] probing live model health (deprecation guard)"
if ! BAANZON_ENV="$ACTIVE_DIR/.env" NODE_PATH="$STAGE_DIR/node_modules" node "$STAGE_DIR/scripts/check-model-health.js"; then
  echo "[apply] model health check FAILED - a routed model is deprecated; active release untouched, no flip"
  exit 1
fi

# ---- db audit: repoint MONGO_URI before the new slot boots ------------------
# a stale pointer to an empty database breaks every login until the next
# rescue - audit per local database and repoint when the live one is empty
# Captured before the audit, which may rewrite MONGO_URI: a preview seeds from
# whatever the live slot was actually pointing at.
LIVE_DB=$(grep -oE "^MONGO_URI=mongodb://[^/]+/[^?[:space:]]+" "$STAGE_DIR/.env" 2>/dev/null | sed 's#.*/##')
[ -z "$LIVE_DB" ] && LIVE_DB=LibreChat
NODE_BIN=$(command -v node || true)
[ -z "$NODE_BIN" ] && for c in /usr/local/bin/node /usr/bin/node $(ls -t /root/.nvm/versions/node/*/bin/node 2>/dev/null | head -1); do
  [ -x "$c" ] && NODE_BIN="$c" && break
done
if [ -n "$NODE_BIN" ] && [ -d "$STAGE_DIR/node_modules/mongodb" ]; then
  AUDIT=$("$NODE_BIN" -e '
const path = process.argv[1];
let MongoClient;
try { MongoClient = require(path).MongoClient || require(path).default.MongoClient; }
catch (e) { console.log("audit-skip: no mongodb driver"); process.exit(0); }
(async () => {
  const c = new MongoClient("mongodb://127.0.0.1:27017", { serverSelectionTimeoutMS: 5000 });
  await c.connect();
  const dbs = await c.db("admin").admin().listDatabases();
  let best = { name: "", n: -1 };
  for (const d of dbs.databases) {
    if (["admin","local","config"].includes(d.name)) continue;
    // A preview database is a copy of production plus reviewer accounts, so it
    // can out-count the real one and win this audit - which would repoint
    // production at a throwaway copy. Never a candidate.
    if (d.name.endsWith("_preview")) continue;
    let n = 0;
    try { n = await c.db(d.name).collection("users").countDocuments({}); } catch (e) {}
    if (n > best.n) best = { name: d.name, n };
  }
  console.log("best-db=" + best.name + " users=" + best.n);
  await c.close();
})().catch(e => console.log("audit-error: " + String(e).slice(0,120)));
' "$STAGE_DIR/node_modules/mongodb" 2>/dev/null || true)
  echo "[apply] db audit: $AUDIT"
  CUR_DB=$(grep -oE "^MONGO_URI=mongodb://[^/]+/[^?[:space:]]+" "$STAGE_DIR/.env" 2>/dev/null | sed 's#.*/##')
  BEST_DB=$(echo "$AUDIT" | grep -oE "best-db=[^ ]+" | cut -d= -f2)
  BEST_N=$(echo "$AUDIT" | grep -oE "users=[0-9]+" | tail -1 | cut -d= -f2)
  if [ -n "$BEST_DB" ] && [ -n "$BEST_N" ] && [ "$BEST_N" -gt 0 ] && [ "$BEST_DB" != "$CUR_DB" ]; then
    echo "[apply] repointing MONGO_URI from '$CUR_DB' to '$BEST_DB'"
    grep -vE "^MONGO_URI=" "$STAGE_DIR/.env" > "$STAGE_DIR/.env.tmp"
    printf 'MONGO_URI=mongodb://127.0.0.1:27017/%s\n' "$BEST_DB" >> "$STAGE_DIR/.env.tmp"
    mv "$STAGE_DIR/.env.tmp" "$STAGE_DIR/.env"
    chmod 600 "$STAGE_DIR/.env"
  fi
fi

# ---- preview isolation: seeded database, no outbound side effects -----------
if [ "$MODE" = preview ]; then
  SUPERVISOR_CONF_CHECK=/etc/supervisor/conf.d/baanzon.conf

  # Installing the gate restarts the api. A preview must never interrupt
  # production, so it refuses rather than migrating.
  if ! grep -q "baanzon-gate" "$SUPERVISOR_CONF_CHECK" 2>/dev/null; then
    echo "[apply] PREVIEW refused: blue-green gate not installed - run a normal deploy first"
    exit 1
  fi
  if [ -z "$NODE_BIN" ]; then
    echo "[apply] PREVIEW refused: no node binary on PATH"
    exit 1
  fi

  SRC_DB=$LIVE_DB

  echo "[apply] preview: seeding $PREVIEW_DB from $SRC_DB"
  # A dropped localhost socket mid-copy fails one collection and the seed exits
  # non-zero by design; retry the whole copy once before giving up.
  if ! NODE_PATH="$ACTIVE_DIR/node_modules" "$NODE_BIN" "$STAGE_DIR/scripts/pod-seed-preview-db.js" "$SRC_DB" "$PREVIEW_DB"; then
    echo "[apply] preview: seed failed, retrying once"
    if ! NODE_PATH="$ACTIVE_DIR/node_modules" "$NODE_BIN" "$STAGE_DIR/scripts/pod-seed-preview-db.js" "$SRC_DB" "$PREVIEW_DB"; then
      echo "[apply] PREVIEW FAILED: seed error - active release untouched, no flip"
      exit 1
    fi
  fi

  env_set MONGO_URI "mongodb://127.0.0.1:27017/$PREVIEW_DB"
  # Suppresses mail and push (see api/server/utils/sendEmail.js and
  # api/server/services/Push/handlers.js) - the slot carries production keys.
  env_set PREVIEW true
  # Keep cookies and redirects on the SSH tunnel instead of bouncing to prod.
  env_set DOMAIN_CLIENT http://localhost:4000
  env_set DOMAIN_SERVER http://localhost:4000
  echo "[apply] preview: db=$PREVIEW_DB PREVIEW=true DOMAIN_CLIENT=http://localhost:4000"
fi

# ---- pre-flip migrations: boot migrations + tenant indexes + verification ---
# Runs from the staged release against the database the staged slot will use
# (production for cut, seeded preview DB for preview), before the staging slot
# boots or traffic flips. The runner exits non-zero on a failed migration or a
# collection missing a tenantId index, so a bad migration aborts the deploy with
# the active release untouched. Operators can tune the bound with
# MIGRATION_TIMEOUT_SECONDS; see docs/deploy-migrations.md.
MIGRATION_TIMEOUT_SECONDS=${MIGRATION_TIMEOUT_SECONDS:-600}
if [ -z "${NODE_BIN:-}" ] || [ ! -x "$NODE_BIN" ]; then
  echo "[apply] pre-flip migrations FAILED: no node binary available"
  exit 1
fi
if [ ! -f "$STAGE_DIR/scripts/run-migrations.js" ]; then
  echo "[apply] pre-flip migrations FAILED: scripts/run-migrations.js missing from staged release"
  exit 1
fi
echo "[apply] running pre-flip migrations + tenant index verification (timeout ${MIGRATION_TIMEOUT_SECONDS}s)"
if ! (cd "$STAGE_DIR" && timeout "$MIGRATION_TIMEOUT_SECONDS" env NODE_ENV=production "$NODE_BIN" scripts/run-migrations.js --tenant); then
  echo "[apply] pre-flip migrations FAILED - active release untouched, no flip"
  exit 1
fi
echo "[apply] pre-flip migrations and tenant index verification passed"

# ---- one-time migration: install gate + move api off 3080 -------------------
# The gate owns 3080 for the pod's lifetime; the api slots move to 3090/3091.
# This is the ONLY deploy that interrupts (the api restarts onto 3090); every
# later deploy flips the active-port file with zero downtime.
SUPERVISOR_CONF=/etc/supervisor/conf.d/baanzon.conf
if ! grep -q "baanzon-gate" "$SUPERVISOR_CONF" 2>/dev/null; then
  echo "[apply] MIGRATION: installing blue-green gate"
  cp "$STAGE_DIR/scripts/pod-gate.js" "$GATE_DIR/pod-gate.js" || exit 1
  # surgically replace the api block and append gate + second slot
  awk 'BEGIN{skip=0} /^\[program:(baanzon-api|baanzon-api-next|baanzon-gate)\]/{skip=1; next} skip && /^\[/{skip=0} !skip' \
    "$SUPERVISOR_CONF" > "$SUPERVISOR_CONF.tmp" 2>/dev/null || cp "$SUPERVISOR_CONF" "$SUPERVISOR_CONF.tmp"
  cat >> "$SUPERVISOR_CONF.tmp" <<'EOF'

[program:baanzon-gate]
command=/bin/bash -lc 'exec node /workspace/gate/pod-gate.js'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
environment=ACTIVE_PORT_FILE="/workspace/data/active-port",GATE_PORT="3080",GATE_DEFAULT_PORT="3090"
stdout_logfile=/workspace/baanzon/logs/supervisor-gate.log
redirect_stderr=true

[program:baanzon-api]
command=/bin/bash -lc 'exec node api/server/index.js'
directory=/workspace/baanzon
autostart=true
autorestart=true
stopasgroup=true
environment=NODE_ENV="production",PORT="3090"
stdout_logfile=/workspace/baanzon/logs/supervisor-api.log
redirect_stderr=true

[program:baanzon-api-next]
command=/bin/bash -lc 'exec node api/server/index.js'
directory=/workspace/baanzon-next
autostart=true
autorestart=true
stopasgroup=true
environment=NODE_ENV="production",PORT="3091"
stdout_logfile=/workspace/baanzon-next/logs/supervisor-api.log
redirect_stderr=true
EOF
  mv "$SUPERVISOR_CONF.tmp" "$SUPERVISOR_CONF"
  printf '%s' "$BLUE_PORT" > "$ACTIVE_FILE"
  supervisorctl reread >/dev/null 2>&1 || true
  supervisorctl update >/dev/null 2>&1 || true
  # the api restarts onto 3090 here - announced one-time cut
  for i in 1 2 3 4 5 6; do
    if supervisorctl status baanzon-gate 2>/dev/null | grep -q RUNNING; then break; fi
    sleep 3; supervisorctl start baanzon-gate >/dev/null 2>&1 || true
  done
  echo "[apply] waiting for api on :$BLUE_PORT (migration cold start)"
  for i in $(seq 1 150); do
    if curl -sf "http://127.0.0.1:$BLUE_PORT/readyz" >/dev/null; then break; fi
    sleep 3
  done
  if ! curl -sf "http://127.0.0.1:$BLUE_PORT/readyz" >/dev/null; then
    echo "[apply] MIGRATION FAILED: api did not come up on :$BLUE_PORT"
    supervisorctl status || true
    exit 1
  fi
  if ! curl -sf "http://127.0.0.1:3080/readyz" >/dev/null; then
    echo "[apply] WARNING: gate not answering on 3080 yet - checking again"
    for i in 1 2 3 4 5; do
      if curl -sf "http://127.0.0.1:3080/readyz" >/dev/null; then break; fi
      sleep 3; supervisorctl start baanzon-gate >/dev/null 2>&1 || true
    done
    curl -sf "http://127.0.0.1:3080/readyz" >/dev/null || { echo "[apply] MIGRATION FAILED: gate not serving"; supervisorctl status baanzon-gate || true; exit 1; }
  fi
  echo "[apply] MIGRATION COMPLETE: gate serving :3080 -> api :$BLUE_PORT"
fi

# ---- scraper sidecar (fastCRW contract on 127.0.0.1:3999) -------------------
# webSearch.scraperProvider is `crw`, but nothing was ever running here, so every
# page scrape failed with a connection error and results arrived as snippets
# only. This is the minimal implementation of the contract the agents package
# calls. It refuses private addresses, caps size and time, and follows redirects
# only after re-checking them.
if [ "$MODE" = cut ]; then
  cp "$STAGE_DIR/scripts/pod-scraper.js" /workspace/pod-scraper.js 2>/dev/null || true
  if ! grep -q "baanzon-scraper" "$SUPERVISOR_CONF" 2>/dev/null; then
    echo "[apply] installing scraper sidecar"
    cat >> "$SUPERVISOR_CONF" <<'EOF'

[program:baanzon-scraper]
command=/bin/bash -lc 'exec node /workspace/pod-scraper.js'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
environment=CRW_PORT="3999"
stdout_logfile=/workspace/baanzon/logs/supervisor-scraper.log
redirect_stderr=true
EOF
    supervisorctl reread >/dev/null 2>&1 || true
    supervisorctl update >/dev/null 2>&1 || true
  fi
fi

# ---- telemetry retention (hourly) ------------------------------------------
# The retention pass has to run on a schedule or capture accumulates forever,
# which is the opposite of the 90-day promise. It runs the deployed packages
# directly rather than calling the admin endpoint, so it needs no credentials,
# and it resolves the active slot per run so a blue/green flip cannot leave it
# pointed at a stopped tree.
if [ "$MODE" = cut ]; then
  cp "$STAGE_DIR/scripts/pod-telemetry-retention.js" /workspace/telemetry-retention.js 2>/dev/null || true
  cp "$STAGE_DIR/scripts/pod-notification-digest.js" /workspace/notification-digest.js 2>/dev/null || true
  cp "$STAGE_DIR/api/server/utils/emails/notificationDigest.hbs" /workspace/notificationDigest.hbs 2>/dev/null || true
  if ! grep -q "baanzon-telemetry-retention" "$SUPERVISOR_CONF" 2>/dev/null; then
    echo "[apply] installing telemetry retention service"
    cat >> "$SUPERVISOR_CONF" <<'EOF'

[program:baanzon-telemetry-retention]
command=/bin/bash -lc 'while true; do sleep 3600; PORT=$(cat /workspace/data/active-port 2>/dev/null); if [ "$PORT" = "3090" ]; then DIR=/workspace/baanzon; else DIR=/workspace/baanzon-next; fi; NODE_PATH="$DIR/node_modules" node /workspace/telemetry-retention.js >> /workspace/data/telemetry-retention.log 2>&1; done'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
stdout_logfile=/workspace/baanzon/logs/supervisor-retention.log
redirect_stderr=true
EOF
    supervisorctl reread >/dev/null 2>&1 || true
    supervisorctl update >/dev/null 2>&1 || true
  fi
  if ! grep -q "baanzon-notification-digest" "$SUPERVISOR_CONF" 2>/dev/null; then
    echo "[apply] installing notification digest service"
    cat >> "$SUPERVISOR_CONF" <<'EOF'

[program:baanzon-notification-digest]
command=/bin/bash -lc 'while true; do sleep 3600; PORT=$(cat /workspace/data/active-port 2>/dev/null); if [ "$PORT" = "3090" ]; then DIR=/workspace/baanzon; else DIR=/workspace/baanzon-next; fi; NODE_PATH="$DIR/node_modules" node /workspace/notification-digest.js >> /workspace/data/notification-digest.log 2>&1; done'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
stdout_logfile=/workspace/baanzon/logs/supervisor-digest.log
redirect_stderr=true
EOF
    supervisorctl reread >/dev/null 2>&1 || true
    supervisorctl update >/dev/null 2>&1 || true
  fi
fi

# ---- Diya voice sidecar (Kokoro/MMS on 127.0.0.1:8471) ---------------------
# One supervised service, independent of the blue/green slots: the api reaches
# it over localhost, models are cached in /workspace/models.
if [ "$MODE" = cut ] && ! grep -q "baanzon-voice" "$SUPERVISOR_CONF" 2>/dev/null; then
  echo "[apply] installing Diya voice sidecar service"
  cat >> "$SUPERVISOR_CONF" <<'EOF'

[program:baanzon-voice]
command=/bin/bash -lc 'exec /usr/bin/python3.12 /workspace/voice-tts/server.py --port 8471'
directory=/workspace/voice-tts
autostart=true
autorestart=true
stopasgroup=true
environment=VOICE_MODELS_DIR="/workspace/models"
stdout_logfile=/workspace/baanzon/logs/supervisor-voice.log
redirect_stderr=true
EOF
  supervisorctl reread >/dev/null 2>&1 || true
  supervisorctl update >/dev/null 2>&1 || true
fi
if [ "$MODE" = cut ]; then
  if [ -d "$STAGE_DIR/voice-tts" ]; then
    mkdir -p /workspace/voice-tts
    cp -r "$STAGE_DIR/voice-tts/." /workspace/voice-tts/
    # Idempotent install; a slow model download must never block the release.
    (bash /workspace/voice-tts/install.sh >>/workspace/baanzon/logs/voice-install.log 2>&1 || true) &
  fi
  # Restart (not start) so a changed server.py is actually loaded; restart also
  # brings a stopped program up. In-flight TTS requests are dropped for a second.
  supervisorctl restart baanzon-voice >/dev/null 2>&1 || true
fi

# ---- boot the staging slot and health-gate it there ------------------------
echo "[apply] starting $STAGE_PROG on :$STAGE_PORT"
supervisorctl reread >/dev/null 2>&1 || true
supervisorctl update >/dev/null 2>&1 || true
supervisorctl start "$STAGE_PROG" >/dev/null 2>&1 || true
for i in 1 2 3 4 5 6; do
  if supervisorctl status "$STAGE_PROG" 2>/dev/null | grep -q RUNNING; then break; fi
  sleep 5; supervisorctl start "$STAGE_PROG" >/dev/null 2>&1 || true
done

echo "[apply] health-gate node http://127.0.0.1:$STAGE_PORT/readyz (active keeps serving meanwhile)"
for i in $(seq 1 150); do
  if curl -sf "http://127.0.0.1:$STAGE_PORT/readyz" >/dev/null; then
    echo "[apply] staging slot healthy after ~$((i*3))s"
    break
  fi
  sleep 3
done
if ! curl -sf "http://127.0.0.1:$STAGE_PORT/readyz" >/dev/null; then
  echo "[apply] staging slot FAILED health gate - active release untouched, no flip"
  supervisorctl stop "$STAGE_PROG" >/dev/null 2>&1 || true
  supervisorctl status "$ACTIVE_PROG" || true
  if [ -f "$STAGE_DIR/logs/supervisor-api.log" ]; then tail -40 "$STAGE_DIR/logs/supervisor-api.log" || true; fi
  exit 1
fi

# ---- preview stops here: staged and healthy, but traffic is not moved ------
if [ "$MODE" = preview ]; then
  printf '%s' "$STAGE_PORT" > "$PREVIEW_PORT_FILE"
  echo "[apply] PREVIEW READY on 127.0.0.1:$STAGE_PORT (release $NEW_SHA)"
  echo "[apply] live untouched: $ACTIVE_PROG :$ACTIVE_PORT still serving"
  echo "[apply] review:  ssh -N -L 4000:127.0.0.1:$STAGE_PORT <pod ssh args>"
  echo "[apply]          then open http://localhost:4000"
  echo "[apply] cut:     re-run the deploy with MODE=cut (or push b1)"
  echo "[apply] cleanup: supervisorctl stop $STAGE_PROG"
  exit 0
fi

# ---- flip: one file write, gate routes new connections to the new slot -----
printf '%s' "$STAGE_PORT" > "$ACTIVE_FILE"
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -sf "http://127.0.0.1:3080/readyz" >/dev/null; then break; fi
  sleep 3
done
if ! curl -sf "http://127.0.0.1:3080/readyz" >/dev/null; then
  echo "[apply] flip verification FAILED - reverting gate to :$ACTIVE_PORT"
  printf '%s' "$ACTIVE_PORT" > "$ACTIVE_FILE"
  supervisorctl stop "$STAGE_PROG" >/dev/null 2>&1 || true
  exit 1
fi

# ---- retire the previous release (kept on disk for instant rollback) -------
supervisorctl stop "$ACTIVE_PROG" >/dev/null 2>&1 || true
printf '%s' "$NEW_SHA" > /workspace/.release-sha
echo "[apply] flipped: gate :3080 -> $STAGE_PROG :$STAGE_PORT (release $NEW_SHA)"
echo "[apply] previous release kept in $ACTIVE_DIR - rollback: start $ACTIVE_PROG + echo $ACTIVE_PORT > $ACTIVE_FILE"
supervisorctl status | grep baanzon || true
exit 0
