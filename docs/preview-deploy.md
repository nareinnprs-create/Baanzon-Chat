# Preview deployments

Production is blue-green: a gate owns `127.0.0.1:3080` (what cloudflared
forwards to) and routes every request to whichever port `data/active-port`
names. Two API slots alternate — blue `:3090` (`/workspace/baanzon`), green
`:3091` (`/workspace/baanzon-next`).

A normal deploy stages the **inactive** slot, health-gates it, then writes one
file to flip. A preview does the same work and **stops before the flip**, so the
live slot keeps serving while you review the staged one.

## Running a preview

Actions → *Deploy b1 to Runpod* → *Run workflow* → branch `b1` → `mode: preview`.

A `push` to `b1` always runs `mode: cut`, which is the production deploy. A
preview only ever runs from a manual dispatch.

The job ends with:

```
[apply] PREVIEW READY on 127.0.0.1:3090 (release <sha>)
[apply] live untouched: baanzon-api-next :3091 still serving
```

The port varies: a preview always stages into the **inactive** slot, so it is
whichever of `:3090` / `:3091` is not serving. Read it from the log line above.

## Reviewing it

```
ssh -i <pod key> -p <pod ssh port> -N -L 4000:127.0.0.1:<preview port> root@<pod host>
```

Then open `http://localhost:4000`. Nothing is exposed publicly: the tunnel
targets loopback on the pod, and the gate is not involved.

Cookies work over `http://localhost` because browsers treat it as a trustworthy
origin. If a login bounces to the production domain, the preview `.env` is
missing the `DOMAIN_CLIENT` override — see the isolation notes below.

## Cutting

Re-run the workflow with `mode: cut` (or push to `b1`). It rebuilds the same
commit, stages the inactive slot, health-gates, and flips. There is no
"promote the staged artifact" step: a rebuild of the same SHA is the artifact.

Rollback is unchanged — start the previous program and write its port back:

```
supervisorctl start baanzon-api          # or baanzon-api-next
echo 3090 > /workspace/data/active-port  # the port that was live
```

## Measured on the first run (2026-12-01)

- Build + deploy job: 21 minutes; staging slot healthy ~48s after boot.
- Seed: 86 collections, ~14 seconds (`$out` is server-side).
- `active-port` was not touched - its mtime stayed at the previous cut.
- The gate had 14 days of uptime across the run, so nothing restarted.

## What a preview isolates

A preview slot inherits the active slot's `.env`, which carries production
secrets. Three things are changed so a review cannot damage production:

| Concern | Preview behaviour |
|---|---|
| Database | `MONGO_URI` points at `LibreChat_preview`, seeded from live by `scripts/pod-seed-preview-db.js` (`$out`, server-side, indexes recreated) |
| Outbound mail | `PREVIEW=true` — `api/server/utils/sendEmail.js` compiles the template and returns without opening a transport |
| Push notifications | `PREVIEW=true` — `api/server/services/Push/handlers.js` resolves without calling `webpush.sendNotification` |
| Cookies / redirects | `DOMAIN_CLIENT` and `DOMAIN_SERVER` point at `http://localhost:4000` |

Deliberately **not** isolated: model provider calls. Reviewing generated output
is the point of the preview, so images, research and chat hit the real
providers and cost real money.

Payments are not live yet. When the Pricing module lands, its checkout mutation
must honour `PREVIEW=true` the same way.

## Reviewer account

The seed drops and recopies `users`, so any reviewer account created in the
preview database disappears on the next preview. Recreate it after each seed:

```
NODE_PATH=/workspace/baanzon/node_modules node /tmp/preview-user.js
```

It upserts `preview@opraiz.com` with role `ADMIN` and `emailVerified: true`
directly into `LibreChat_preview`. Do not add it to the seed script: a password
in the repository is a credential leak even when the database is disposable.

## Constraints

- The seed drops and recopies every collection on each preview, so review state
  resets per round.
- Uploads live in the slot's own `client/public/images`, copied from the active
  slot during staging — preview writes never touch the live tree.
- Preview and cut share one concurrency group (`pod-release`) because both stage
  into the same inactive slot.
- A preview refuses to run if the blue-green gate is not installed, because
  installing it restarts the API and would interrupt production.
- A preview left running holds the inactive slot's memory. Stop it with
  `supervisorctl stop baanzon-api-next` (or `baanzon-api` if that is the staged
  one); the next preview or cut replaces it anyway.
