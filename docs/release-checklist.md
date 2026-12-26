# Release checklist (Batch 4, Q7)

Status date: 2026-12-26. This is the pre-release gate for Baanzon Chat web/API
releases. Pod/deploy actions remain **held** until the operator approves them
(see `docs/approval-batch-2026-12-26.md`); this checklist does not change
deployment state. Related: `docs/deployment.md` (tag + approval pipeline),
`docs/reliability-runbook.md`, `docs/dr-runbook.md`.

## 0. Scope and freeze

- [ ] Release commit/version identified (`package.json` version, e.g.
      `v0.8.8-rc2`); release notes drafted from merged PRs.
- [ ] Confirm no in-progress edits in owned areas; record `git status --short`
      and the exact commit SHA being released.
- [ ] Confirm whether the release includes migrations, new env vars, feature
      flags, native/store artifacts or only web/API changes.
- [ ] Operator approval for any pod/deploy/runbook action is recorded.

## 1. Pre-deploy quality gates

- [ ] Workspace packages build: `npm run build:packages` (or
      `npm run build` / `npm run build:safe`).
- [ ] Client builds: `npm run build:client` (or `cd client && npm run build`).
- [ ] Typecheck every changed workspace (`npx tsc --noEmit` in `packages/api`,
      `client`, `api`, etc.); client specs: `npm run typecheck:spec` in
      `packages/client`.
- [ ] Static checks / formatting: `npm run static-checks` (or
      `npm run validate:static`); lint changed files.
- [ ] Test suites for changed areas, at minimum:
      - `npm run test:api`
      - `npm run test:packages:api` (coverage floors enforced: branches ≥ 70.3
        in `packages/api`; do not lower thresholds)
      - `npm run test:client` / `npm run test:packages:client` when client or
        shared packages changed
      - `npm run test:packages:data-provider`, `npm run test:packages:data-schemas`
        when schemas/provider changed.
- [ ] Chat-first targeted tests:
      `cd packages/api && npx jest src/chatFirst --coverage=false --runInBand`
      and `src/chatFirst/actions/{actionsCoverage,providerContracts,failureInjection}.spec.ts`.
- [ ] E2E: `npx playwright test e2e/chat-first.spec.ts e2e/chat-first-authenticated.spec.ts --config e2e/playwright.config.ts --reporter=list`
      (local stub server; route-mocked authenticated lane needs no backend).
- [ ] Dependency/secret hygiene: `npm audit` per `.audit-ci.jsonc` policy;
      `gitleaks` per `.gitleaks.toml`; no secrets in diff.
- [ ] Env validation: compare changed env keys against `.env.example` and
      `baanzon.example.yaml`; confirm required secrets exist in the target slot
      (`.env` mode `600`, see `docs/reliability-runbook.md` section 5).

## 2. Migrations (Q6)

- [ ] List migrations in the release (scripts in `config/migrate-*.js`:
      tenant indexes, terms timestamp, agent/prompt/shared-link permissions,
      orphaned agent files, code-file duplicates).
- [ ] Take/verify a fresh backup before any migration (section 3).
- [ ] Run the dry-run first for every migration (e.g.
      `npm run migrate:tenant-indexes:dry-run`, `migrate:agent-permissions:dry-run`,
      `migrate:prompt-permissions:dry-run`, `migrate:shared-link-permissions:dry-run`,
      `migrate:orphaned-agent-files:dry-run`, `migrate:code-file-duplicates:dry-run`)
      and review counts/output.
- [ ] Confirm migrations are idempotent and batched (`--batch-size=50` variants)
      for large collections; record expected runtime and indexes built.
- [ ] Apply to staging/preview first; verify application reads/writes and
      rollback plan (restore from backup or forward-fix) before production.
- [ ] Migration safety notes: never run destructive migrations without a
      verified backup; do not drop/rename collections in the same release as
      code that still reads them (two-phase deploy for breaking schema
      changes); record migration start/end in the release log.

## 3. Backup and restore readiness

- [ ] Confirm nightly `db-backup` ran recently on the pod (Mongo dump,
      uploads tar, Meili dump to R2 `baanzon-backups`, 7-nightly retention).
- [ ] Confirm `.env` snapshot is current (`env/env-<UTC>` in R2) if secrets
      changed.
- [ ] Run restore drill on the newest archive: `bash scripts/dr-drill-mongo.sh`
      (restores to scratch `drill_restore`, checks counts, drops scratch).
      Update the drill date in `docs/dr-runbook.md`.
- [ ] Confirm backup credentials/bucket access and restore commands in
      `docs/dr-runbook.md` are usable by the on-call operator.

## 4. Feature flags and configuration

- [ ] New levers are in `configSchema`/`baanzon.example.yaml` with defaults
      reproducing current behavior; review `packages/api/src/flags/*` and
      `flags` config.
- [ ] Rollout flags (if any) are set for the canary target and documented with
      owner + removal date; prefer flags over hard-coded constants for risky
      features.
- [ ] Chat-first approval hardening: `CHAT_FIRST_APPROVAL_SECRET` set for
      multi-replica/shared verification (otherwise process-local fallback only
      verifies within one process and resets on restart).
- [ ] Confirm provider env vars for optional integrations are either set and
      verified or intentionally unset: unset providers must return
      `NOT_CONFIGURED` / `unconfigured` (see `providerContracts.spec.ts`).
- [ ] Rate limits/quotas configured for expected traffic; note in-memory
      limiter is single-replica (see `docs/reliability-runbook.md` section 6).

## 5. Deploy / canary

- [ ] Deploy via the gated pipeline (`docs/deployment.md`): tag `v*`, build
      job green, human approval on `production` environment, image pushed.
- [ ] Blue-green apply on the pod per `scripts/pod-apply-release.sh` (operator
      only, after approval): stage inactive slot, install, run `/readyz` gate,
      flip active port; keep previous slot intact for rollback.
- [ ] Canary/soak window: monitor `/livez`, `/readyz`, `/metrics`, error logs,
      LLM/provider error rates and payment webhook failures.
- [ ] Load smoke against the target:
      `node scripts/load-smoke.mjs --url http://127.0.0.1:3080 --concurrency 8 --requests 100`
      (localhost default; add `--allow-remote` only for staging/preview, and
      `--execute --token "$LOAD_TOKEN"` for an authenticated chat-first probe).
- [ ] Browser smoke: load `/login`, sign in, `/c/new` composer, slash picker
      `/`, `/study photosynthesis` inline card, approval-required action
      Approve/Reject, `/tools` role switch, `/today` and `/study` workspace
      routes, `/privacy` and `/terms` legal pages.
- [ ] PWA smoke per `docs/pwa-release-checklist.md` (manifest, SW update,
      install prompt, offline fallback, `/clear-cache`).
- [ ] Check store/native surfaces affected by web changes (TWA version/assetlinks,
      deep links, mobile WebView bridge) per `docs/native-release-readiness.md`.

## 6. Rollback

- [ ] Previous release remains in the inactive blue-green slot; verify its
      program is healthy before flipping.
- [ ] Rollback trigger criteria agreed (5xx rate, `/readyz` failures, payment
      errors, approval/audit failures, severe UI regression).
- [ ] Rollback steps (see `docs/dr-runbook.md` / `docs/reliability-runbook.md`):
      set `/workspace/data/active-port` to the previous slot, restart that
      slot's supervisor program, confirm gate serves old release, run smoke.
- [ ] If schema/config changed, roll back code first only if backward
      compatible; otherwise restore backup per `docs/dr-runbook.md` and
      re-apply forward fix.
- [ ] Post-incident: record timeline, affected users, data impact, follow-up
      actions; do not leave drift between active slot and repo.

## 7. Store / native release readiness (A1-A8)

- [ ] Android TWA: AAB built with expected `versionCode` (current
      `android-twa/twa-manifest.json`: `versionCode 7`, `versionName 1.1.1`,
      package `com.opraiz.baanzonchat`); Play Console steps in
      `android-twa/RELEASE.md`; Play App Signing SHA-256 added to served
      `assetlinks.json` after first upload; store listing assets (feature
      graphic, phone screenshots) and data-safety/content-rating forms ready.
- [ ] iOS/Expo: bundle id `com.opraiz.baanzonchat` in `mobile/app.json`; Apple
      Developer signing, EAS build/profiles, APNs push credentials and App
      Store listing are **external** (not present in repo).
- [ ] Tauri desktop: replace updater pubkey placeholder in
      `desktop/src-tauri/tauri.conf.json`; code-signing/notarization certs and
      update endpoint hosting are **external**.
- [ ] Browser extension: MV3 package under `browser-extension/`, store listing
      / privacy justification for broad host permissions; publishing account
      is **external**.
- [ ] Physical-device QA (camera/mic/share/deep links/push/offline) requires
      real devices and store accounts; see `docs/native-release-readiness.md`
      for the gap list.
- [ ] Do not submit store builds until the web/API release they depend on is
      verified and `assetlinks.json` / deep-link hosts match production.

## 8. Post-release

- [ ] Tag/release notes published; update `docs/approval-batch-2026-12-26.md`
      statuses only with evidence.
- [ ] Monitor 24-48h; verify backup ran after release; close or file follow-up
      issues for any skipped checklist item with owner and reason.
