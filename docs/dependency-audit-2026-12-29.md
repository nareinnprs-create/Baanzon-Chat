# Dependency audit snapshot - 2026-12-29 (S-13)

Read-only snapshot: `npm audit --omit=dev --json` on Node `v24.22.1`, npm
`11.19.1`, branch `b1`. No package, lockfile or `node_modules` change was made
for this report.

## Result

`47` advisories in the production dependency graph: `3` critical, `16` high,
`17` moderate, `11` low (`1797` prod dependencies scanned).

### Critical / high findings (direct + transitive)

| Severity | Package                                                                                                                                   | Installed range affected | Root issue                                                                         | Available fix                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| critical | `mongodb`                                                                                                                                 | 3.3.3 - 7.9.0-dev        | SRV validation redirect, timeout cross-reply exposure, OIDC `ALLOWED_HOSTS` bypass | `mongodb@8.0.0` (semver-major)                  |
| critical | `mongoose`                                                                                                                                | 5.7.6 - 9.11.4           | inherits `mongodb` advisories                                                      | `mongoose@9.13.7` (semver-major)                |
| critical | `@langchain/langgraph-checkpoint-mongodb`                                                                                                 | <= 1.5.2                 | inherits `mongodb`                                                                 | `2.0.0` (semver-major)                          |
| high     | `axios`                                                                                                                                   | 1.0.0 - 1.21.1           | prototype-polluted unsubscribe crash; `allowAbsoluteUrls` redirect bypass          | patch available (`npm audit fix`)               |
| high     | `es-toolkit`                                                                                                                              | >= 1.26.0 < 1.53.1       | `compat.template` compiles attacker-controlled options                             | patch available (`npm audit fix`)               |
| high     | `mammoth`                                                                                                                                 | 1.3.0 - 1.12.2           | style-map tokenizer ReDoS                                                          | patch available (`npm audit fix`)               |
| high     | `@librechat/agents`                                                                                                                       | 2.4.33 - 4.2.30          | pulls vulnerable `cheerio`/`htmlparser2`/`parse5` tree                             | `4.2.45` (semver-major)                         |
| high     | `cheerio`, `cheerio-select`, `css-select`, `domutils`, `htmlparser2`, `parse5`, `parse5-htmlparser2-tree-adapter`, `parse5-parser-stream` | transitive               | HTML parsing DoS / ReDoS chains                                                    | via `@librechat/agents@4.2.45` / `jsdom@31.3.0` |
| high     | `jsdom`                                                                                                                                   | 20.0.0 - 27.0.0          | `parse5` DoS                                                                       | `jsdom@31.3.0` (semver-major)                   |
| high     | `rehype-katex`, `hast-util-from-html`, `hast-util-from-html-isomorphic`                                                                   | transitive               | `parse5` DoS chain                                                                 | `rehype-katex@1.2.0` (semver-major)             |

Exact advisory URLs, CVSS vectors and ranges are in the JSON output of
`npm audit --omit=dev --json`; regenerate before acting because the advisory
database changes.

## Remediation plan (operator / maintainer, ordered)

1. **Patch-level first (low risk):** on a branch, run
   `npm audit fix --omit=dev` to pick up `axios`, `es-toolkit`, `mammoth`
   patches, then run the full validation (`npm run validate` or targeted
   api/packages tests + `npx tsc --noEmit` in changed workspaces) and commit
   the lockfile change together with any needed code fixes.
2. **Mongo driver major (critical):** upgrade `mongoose` to `9.13.x` and align
   `mongodb` to `8.x` in `api`/`packages/data-schemas`; check Mongoose 9
   breaking changes (query casting, `strictQuery`, session/transaction API,
   `ObjectId` handling) and run the API + data-schemas suites. This is a
   semver-major change and must not be bundled with unrelated work.
3. **LangGraph checkpoint major (critical):** bump
   `@langchain/langgraph-checkpoint-mongodb` to `2.0.0` after the driver
   upgrade; verify checkpoint persistence/serialization in agent tests.
4. **HTML/parsing chain (high):** bump `@librechat/agents` to `4.2.45`,
   `jsdom` to `31.3.0` and `rehype-katex` to `1.2.0` (or overrides where the
   parent package has not released yet), then re-run the agents/artifact
   tests.
5. **Re-audit:** `npm audit --omit=dev --json` must report zero high/critical
   before release sign-off; document any accepted residual with owner, expiry
   and compensating control.

## 4 GB `npm ci` check

Not tested in this workstream: running `npm ci` rewrites `node_modules` and is
outside the read-only audit scope. Operator action on a clean CI runner or
container with a 4 GB memory cap:

```bash
# Docker example; measure peak RSS/time, do not run against a live slot
docker run --rm -m 4g -v "$PWD":/app -w /app node:24-bullseye npm ci
```

Record peak memory, duration, and whether `NODE_OPTIONS=--max-old-space-size=...`
was needed in the release evidence. Until measured, do not claim 4 GB is
sufficient; if it fails, lower `maxWorkers`/use `npm ci --omit=dev` for the
production image build only.

## CI note

The repo already runs gitleaks and an audit gate in CI; this snapshot does not
change CI thresholds. Do not add `audit fix` to CI - it mutates lockfiles.
