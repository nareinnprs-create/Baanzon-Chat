# Baanzon Chat — Runpod 4 GB Cutover Report

Date: 2026-12-27 (Asia/Kolkata / +08:00 local; UTC timestamps below)
Repo: `C:\Users\manag\Baanzon Chat\BaanzonChat` (branch `b1`)
Operator approval: "okay start and complete it end to end... restore existing and update all new commits... always blue/green production active."

## Final state

| Item | Value |
|---|---|
| Pod | `6nnynkgfesvwzs` (`baanzon-chat-prod`) |
| Compute | 2 vCPU / 4 GB RAM, Secure Cloud, `US-CA-2` |
| Billing rate | `$0.06/hr` (plus existing 40 GB network volume) |
| Image | `runpod/base:1.0.2-ubuntu2204` |
| Volume | `ku7eqt28jz` (`baanzon-chat-data`, 40 GB) restored in place; ~4.9 GB used |
| Active release SHA | `4aaedf4551350dc19f4770ca1e8600ef44d882eddcad241ea6bec2586ad8a3fb` |
| Active slot | `baanzon-api-next` (`/workspace/baanzon-next`, `:3091`), gate `:3080` |
| Previous slot (rollback) | `baanzon-api` (`/workspace/baanzon`, `:3090`) stopped on disk |
| Code commits | `5028e6d04`, `38eec7f60`, `dec5d62c1` (on top of `9edef41e5` / `55554b687`) |
| Final deploy run | GitHub Actions `52046256732` — success (6m19s) |
| CI on `dec5d62c1` | All workflows success: Build, E2E, Integration, Lint, Security, Static checks, Tests (20m35s), Typecheck, Validate (43m01s), Deploy |
| Live checks | `/livez` 200, `/readyz` 200 (`server:ok`, `mongodb:ok`), `/` 200, `/login` 200 |
| Search | Meili `convos` 128 docs, `messages` 434 docs |
| Voice | `/health` on `127.0.0.1:8471` → `{"ok":true,"engines":["kokoro","mms"]}` |
| Backup | `/workspace/backups/librechat-pre-cut-20261227T021232Z.archive.gz` (1.3 MB gzip) |
| Old Meili data | `/workspace/data/meili_data.1.57.bak` (52 MB, preserved) |

## Timeline (UTC)

- **01:35:58** — Started from clean repo head `9edef41e5`; Runpod CLI available, `RUNPOD_API_KEY` in `~/.runpod/config.toml`; existing pod unreachable / 1 GB OOM.
- **01:43:59** — Created 4 GB Secure CPU pod `6nnynkgfesvwzs` with existing volume `ku7eqt28jz` mounted at `/workspace`.
- **01:44–01:54** — Provision attempt: Node 24 / MongoDB 8 / cloudflared installed; Meili latest required glibc 2.38+ on Ubuntu 22.04; SearXNG needed Python 3.12; SSH key issue diagnosed (local key passphrase-protected; generated unencrypted `baanzon-deploy-2026`, added to pod `PUBLIC_KEY` env and Runpod account keys; updated `POD_SSH_HOST`, `POD_SSH_KEY`, `POD_SSH_PORT`).
- **02:05–02:09** — Corrected provision script: Meili pinned to `v1.15.2`, SearXNG installed under `/usr/bin/python3.12` with gunicorn, supervisor started, old Meili data backed up and reset for reindex. Old release `bdd700dab` served live again; `/livez` and `/readyz` returned 200.
- **02:10:45** — Preview deploy `52042577627` triggered. **02:15:28** failed safely before flip: model health check reported retired `@cf/meta/llama-3.2-3b-instruct` (410). Active slot untouched.
- **02:20:45** — Commit `5028e6d04` (replace retired free fallback with `@cf/openai/gpt-oss-20b`; fix `cut -c2-` and Python 3.12/Meili install in `scripts/provision-pod.sh`). Deploy `52043654180` succeeded in 7m06s; flipped `:3090 → :3091`.
- **02:26–02:29** — Post-flip Meili 1.15.2 ignored cgroup RAM and allocated ~2.6 GB; cgroup OOM killed Meili/API repeatedly. Fixed supervisor command with `--max-indexing-memory 512MiB --max-indexing-threads 1`; reset Mongo `_meiliIndex` flags and reindexed 434 messages / 128 conversations. Runpod later restarted the container once due accumulated OOM health warnings.
- **02:33:08** — Commit `38eec7f60` (Meili memory cap, Python 3.12 voice sidecar/install, `.env` key extraction without shell-sourcing, restart bootstrap `scripts/pod-bootstrap.sh`). Deploy `52044970268` succeeded in 6m38s; flipped `:3091 → :3090`, release SHA `1a5cdd7...`.
- **02:41–02:44** — Tested container restart with bootstrap start command (`args` entrypoint wrapper). Overlay reset; bootstrap re-provisioned native stack and voice deps from `/workspace`, restored live in ~2 minutes. Stopped inactive slot after restart.
- **02:45:33** — Commit `dec5d62c1` (bootstrap stops inactive slot). Deploy `52046256732` succeeded in 6m19s; flipped `:3090 → :3091`, release SHA `4aaedf4...`. Final live checks green.
- **02:52** — Final verification: all supervisor services running (inactive API stopped intentionally), gate healthy, Meili counts intact, voice healthy, backup present, `oom_kill 0` in current container.

## Root causes fixed

1. **SSH deploy failure** — original `~/.ssh/id_ed25519` required a passphrase; clients failed signing after server accepted the public key. New dedicated unencrypted deploy key added to pod env, Runpod account keys, and GitHub `POD_SSH_KEY`; host/port secrets updated after each container restart.
2. **Meilisearch incompatibility/OOM** — latest Meili requires glibc 2.38+ (Ubuntu 22.04 has 2.35); pinned `v1.15.2`. That release reads host RAM (1 TB) instead of cgroup limit, so indexing arena hit 4 GB; capped with `--max-indexing-memory 512MiB --max-indexing-threads 1`.
3. **Search index mismatch** — old volume had Meili 1.57 data; backed it up and reindexed from Mongo after resetting `_meiliIndex` flags.
4. **Retired model blocked deploy** — model health gate correctly refused `llama-3.2-3b-instruct` (410); replaced with live `gpt-oss-20b` in `baanzon-swift.free` and updated failover test (97 targeted tests passed).
5. **SearXNG on Python 3.10** — current SearXNG needs Python 3.11+ (`tomllib`); installed requirements/gunicorn under `/usr/bin/python3.12`.
6. **Voice sidecar** — install and supervisor used `python3` (3.10) while deps were installed for 3.12; switched install, prefetch and supervisor command to `/usr/bin/python3.12`. Remaining warning: `facebook/mms-tts-urd` is not available (Urdu falls back/degraded).
7. **Ephemeral container overlay** — Runpod wipes container disk on restart. Added persistent `/workspace/bootstrap.sh` and set pod start command to launch it before `/start.sh`; it re-provisions and starts all supervisor services, then stops the inactive API slot. Verified with a real restart.

## Rollback

Old slot is kept stopped on disk:

```bash
# on pod via SSH
supervisorctl start baanzon-api
printf '3090' > /workspace/data/active-port
# verify
curl -sf http://127.0.0.1:3080/readyz
```

Mongo restore if ever needed:

```bash
mongorestore --uri="mongodb://127.0.0.1:27017/LibreChat" \
  --archive=/workspace/backups/librechat-pre-cut-20261227T021232Z.archive.gz --gzip --drop
```

## Residual notes / limits

- Container restart re-runs bootstrap (~2–3 minutes downtime): reinstall of apt packages, Meili, SearXNG, and voice Python deps is not baked into a custom image yet. A custom pod image is the next reliability improvement.
- Runpod memory headroom is tight with the voice sidecar (~0.9 GB RSS) + API (~0.3 GB) + Mongo (~0.19 GB) + Meili (~0.05–0.5 GB); page cache can be dropped with `posix_fadvise` and Runpod's 96% OOM threshold must be watched. Meili indexing is capped at 512 MiB.
- `.env` has `EMAIL_FROM="Baanzon Chat" <noreply@opraiz.com>` (invalid shell syntax). Services now extract the keys they need with `grep` instead of sourcing; email sending itself was not live-verified.
- `mongosh` is not installed; `mongodump`/`mongorestore` are installed and backup was verified by file creation only (not a restore drill).
- External/held items remain unchanged: live provider credentials, certifications, store submissions/device QA, human translation review, pentest, real IdP/SCIM.
- No old GPU pods were terminated; only the new CPU pod and existing volume are in production use.
