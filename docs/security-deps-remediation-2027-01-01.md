# Security dependency remediation (B-01) — 2027-01-01

Repo: `C:\Users\manag\Baanzon Chat\BaanzonChat` (branch `b1`, base HEAD `4b3230835`).
Scope touched: `package.json`, `package-lock.json` only. No source/voice code edited.
No commits/pushes; no new direct dependencies.

## Change

- `package.json` `overrides`: `"ws": "^8.23.1"` -> `"^8.23.4"`, `"js-yaml": "^4.3.2"` -> `"^4.3.3"` (2 lines).
- `package-lock.json` refreshed with:
  `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` (exit 0, ~21s).
- Lockfile diff: 6 lines changed, only the two root entries (`node_modules/ws` 8.23.1 -> 8.23.4,
  `node_modules/js-yaml` 4.3.2 -> 4.3.3, with matching resolved URL + integrity). No other package,
  no new nested copies, no lockfileVersion churn. All consumers stay deduped to these two entries.

## Resolved versions

- `ws` 8.23.4 (previously 8.23.1), single copy at `node_modules/ws`; all transitive `ws` deduped.
- `js-yaml` 4.3.3 (previously 4.3.2), single copy at `node_modules/js-yaml`; all transitive deduped.
- Verified via `npm ls ws js-yaml --all` and targeted grep of `package-lock.json`.

## Advisories cleared

`npm audit --json` after the bump contains none of:
`GHSA-25qv-j4h4-x525`, `GHSA-8862-65x6-997w`, `GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr` (ws),
`GHSA-2xrw-5p2q-h55j` (js-yaml). Neither `ws` nor `js-yaml` appears as a vulnerable package.

## Audit gate

Command per `.github/workflows/security.yml`: `audit-ci@7.1.0 --high --config .audit-ci.jsonc`.
Note: `npx --yes audit-ci@7.1.0 ...` fails in this workspace with
`EALLOWSCRIPTS: --allow-scripts is not allowed in project-scoped installs` (npm 11.19.1 local;
CI pins npm@11.13.0). Worked around by installing audit-ci into a temp prefix and running its bin
from the repo cwd. Result:

- `Passed npm security audit.` — exit 0.
- `Found vulnerable allowlisted advisories: GHSA-42h4-gpjh-8xhf, GHSA-6746-99mh-37fc,
GHSA-67qx-9g9r-35qr, GHSA-77w5-j825-v4qm, GHSA-c475-qrg2-pj4r, GHSA-fp33-4hh4-xjj5,
GHSA-mc5p-3gj7-h877, GHSA-qmhq-mh7j-xr7c, GHSA-wp8c-jm64-5g84.`
- `Consider not allowlisting advisories: GHSA-5pm8-86m8-9m6r, GHSA-c5cf-gf4q-92vj, GHSA-r4jh-29pc-gfqr.`
  (moderate-only entries; harmless under `--high`, left in place to keep the diff minimal).

`.audit-ci.jsonc` unchanged.

## Remaining advisories (all pre-existing, allowlisted or downstream of allowlisted roots)

`npm audit --json` totals: 3 critical, 21 high, 49 moderate, 17 low (90 total; prod 1797, dev 1639).
None are fixed by an existing override bump:

- `mongodb` / `mongoose` / `@langchain/langgraph-checkpoint-mongodb` (critical; SRV, timeout, OIDC):
  needs driver 7.8+/8.x + mongoose 9 major migration. Allowlisted / out of scope.
- `axios` (GHSA-6746-99mh-37fc high, allowlisted; GHSA-26pv-57r2-4g6r moderate): 1.x patch fix
  exists (`npm audit fix`), but axios is not currently an override and adding one is a new override,
  not a bump.
- `es-toolkit` (GHSA-mc5p-3gj7-h877 high, allowlisted): fix 1.53.1 same major, but no existing override.
- `mammoth` (GHSA-fp33-4hh4-xjj5 high, allowlisted): fix 1.13.1 same major, but no existing override.
- `parse5` / `domutils` / `cheerio` / `htmlparser2` / `css-select` / `cheerio-select` / `jsdom` /
  `@librechat/agents` / `rehype-katex` chain (high, allowlisted roots GHSA-wp8c-jm64-5g84,
  GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr): fixes require `@librechat/agents@4.2.47`,
  `jsdom@31.3.0`, `rehype-katex@1.2.0` (semver-major) or new parse5/domutils overrides across major
  boundaries. Not safe minimal override bumps; stopped here per scope.
- `basic-ftp` / `get-uri` (dev-only @lhci chain, allowlisted): no patched release.

## Risks / follow-ups

- Local `node_modules` still contains `ws@8.23.1` and `js-yaml@4.3.2` (lockfile-only refresh did not
  reinstall). Runtime/tests on this machine keep using the old copies until an install runs; CI
  audit reads the lockfile and is already clean for these five advisories.
- `npm ci` on the 1-4 GB pod remains unverified for the refreshed lockfile; change is two patch
  versions with identical dependency graphs, but the full tree install memory risk noted in
  `docs/dependency-audit-2026-12-29.md` still applies. Do not run a full `npm ci` on the pod without
  measuring peak RSS first.
- `npx --yes audit-ci@7.1.0` EALLOWSCRIPTS failure is an npm-version/environment difference, not a
  repo change; CI on npm 11.13.0 is unaffected. If it recurs locally, run audit-ci from a temp prefix.
