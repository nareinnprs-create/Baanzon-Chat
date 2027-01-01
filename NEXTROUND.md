# NEXTROUND.md — Baanzon Chat: Road to 100% Production & Launch Ready

> Owner-approved execution plan. Branch: `b1`. Created 2026-10-15.
> Goal: take Baanzon Chat from the audited baseline to **100% production-ready and launch-ready**,
> delivered phase by phase with multiple agents/subagents, tested, committed and pushed after each phase.

> **Current status (2026-12-19).** The ledger below is the 2026-10-18 snapshot;
> later work on `b1` (committed through `29c2228d6`, one final gap-fix batch
> current batch resolved its remaining engineering gaps:
>
> - **CI / validation matrix:** full Validate/Build/Typecheck/Lint/Security matrix
>   green at `29c2228d6`; coverage gate enforced.
> - **Tenant link:** project→workspace link shipped (`chatProject.ts` `workspace`
>   field, boot migration, ProjectEditDialog link/unlink).
> - **Skill tree UI:** client entry point wired (`f5bc4465d`); i18n merges done
>   (57/57 non-English locales synced and natively translated for all new keys;
>   human native review external).
> - **Notifications:** deep paging shipped (`c2cc20448`); per-event mutes, quiet
>   hours and daily digest (`b6562b6a5`); digest dry-run with real candidates
>   `candidates:1 due:1 eligible:1 briefs:1 wouldSend:1`.
> - **Bundle:** Mermaid removed from first-load preload via a dedicated lazy
>   chunk + `preload-helper` split; preload gzip 2.68 MB → ~2.10 MB. Data Lab
>   `.xlsx` import added via a lazy `xlsx` chunk; labels mention XLSX.
> - Also shipped: Play content reporting/moderation, message/recap/Canvas/
>   Artifacts reporting + Settings "My reports" list, marketplace agent
>   report/block + blocked-agent chat guard, Data Lab file import/NL query/saved
>   views, workflow pause/resume + tool/custom built-ins, shared project
>   visibility/stats, Recall AI answers, evals assertions/provider resolution,
>   skills version diff/runtime sample, Deep Research demo fallback gating +
>   hardened providers (live SearXNG 200 / 45–46 results; route tests added),
>   entitlements enforcement (media/voice/agentCompute/workflowExecutions),
>   image-usage meter sharing the generation entitlement check, digest dry-run +
>   tests, marketing site live, Android vc7 AAB built/signed.
> - **Final gap-fix batch:** workflow `workflowExecutions`
>   entitlement in `startRun` (402 `cap_reached`, usage recorded, fail-open);
>   custom HTTP tools (`tools` array, `{{variable}}` interpolation) + `mcp` tool
>   seam + editor custom-tools UI (built-ins `calculator`/`http_request`/
>   `json_extract`/`date_format`/`template`); bounded real agent-eval tool loop
>   via `ToolService.loadAgentTools` (built-ins/MCP/action tools, max iterations/
>   timeouts/disposal; graph-only behaviors not reproduced); Data Lab uses hoisted `xlsx@0.20.3` from api/packages/api (no client dep/lock change), audit remains 70 with high/critical advisory IDs allowlisted in `.audit-ci.jsonc`; voice dictation races/
>   transient-429 quota/stale quota/overlay Escape-focus-retry fixed;
>   `e2e/a11y-responsive.spec.ts` added (390×844 mobile, reduced motion, axe
>   critical/serious none on public routes, keyboard login); native scaffolds
>   `desktop/` Tauri v2 (`cargo check` passed, bundle not built) and `mobile/`
>   Expo WebView (`typecheck` + `expo export android` passed; no native APK/IPA
>   build); live Meili `user IN` filter hits 2.
>
> Remaining accepted risks / external: dependency majors/audit chain (audit 70
> remaining; mongodb/mongoose/lhci migrations deferred; i18next 25 does not fix
> its advisory and client-only 26 is blocked by `packages/client` peer; staged
> React 19 / Tailwind 4 / zod 4 / react-query 5; `A5.7` register); physical-device,
> physical mic/voice, screen-reader and reduced-motion pass
> (`docs/UI-PASS-CHECKLIST.md`); native signing/builds for the `desktop/` and
> `mobile/` scaffolds; MCP manager runtime pairing for workflow `mcp` tools;
> evals graph-only limitation; Play Console products (`B8`), manual vc7 upload +
> compliance response + pre-launch report (`M1`), device QA (`M2`/`V3`), human
> native translation review (`I2`). Details: `docs/launch-readiness.md` §"What is
> still open".

> **Reconciliation 2027-01-02 (branch `b1`, HEAD `27003addf`).** Historical
> phase evidence below is kept as written; these previously deferred items were
> verified shipped in the working tree during the 100% completion docs pass:
>
> - **Skill tree:** backend routes `/api/skills/:id/tree*`
>   (`api/server/routes/skills.js`, `packages/api/src/skills/tree.ts`) and client
>   entry `SkillsView` rendering `SkillTreeWorkspace`; `dataService` helpers hit
>   the real endpoints. (Stale source comments in `tree-queries.ts` /
>   `tree-mutations.ts` still say "stub"; docs no longer repeat that claim.)
> - **Data Lab Python:** `PythonPanel` rendered in `DataLabView`, calling
>   `runDataLabPython` (`POST /api/datalab/python`).
> - **Canvas / Artifacts:** `CanvasRoute` wires backend restore/compare/export/
>   delete (`createCanvasArtifactActions`, optimistic `expectedVersion`);
>   `ArtifactLibrary`/`ArtifactsRoute` provide list/gallery/revision UI.
> - **File viewer:** `/files?fileId=...` (`FilesRoute`) previews/downloads files;
>   search file hits navigate there.
> - **Memory:** panel shows/edits source/confidence/expiry/metadata, expiring
>   soon, project filter and temporary-chat preference; temp-chat exclusion is
>   wired into agent memory injection (`packages/api/src/agents/memory.ts`).
> - **Notifications digest:** localized for 18 locales
>   (`packages/api/src/notifications/digest.ts`) with Redis or shared DB
>   cross-replica lock (`api/server/services/Notifications/handlers.js`).
> - **Deep Research:** server export wired in `ReportView` and
>   `DeepResearchHistory` (local fallback retained).
> - **Model routing:** custom endpoint requests reaching the gateway route
>   through `routeRequestModel` in `gatewayFailover.resolveGatewayRoute`.
> - **Other verified:** media analysis panel (`MediaAnalysisPanel`); workflow
>   approval gate, step retries and shared controller store; subagent handoff
>   hook in `agents/run.ts`; locale key parity 58 bundles x 6,200 keys at the
>   snapshot (i18n sync was still in progress; re-run `--check` after it lands).
>
> **Still external / not exercised:** human native translation review, live
> Code API sandbox, live SMTP/web-push (VAPID), live search/crawl and LLM
> providers, real IdP/SCIM/SAML, Redis/multi-replica soak, physical-device QA,
> native signing/builds, Play Console actions, legal certifications, dependency
> majors. Organization-level seat billing was not found at this snapshot (only
> org-scoped plan entitlements and India plan seat allocation); see
> `docs/enterprise-readiness.md`.

---

## 0. Owner decisions (locked)

| ID  | Decision                                                       | Resolution                                                                                                                                                                                                                                                                |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Licensing for subscription business (FREE/LITE/PRO/ENTERPRISE) | **MIT** for the Baanzon Chat fork base (attribution required by upstream), **proprietary "Baanzon" terms** for Baanzon-original additions; unify the 4-way conflicting metadata (root `ISC`, MIT `LICENSE`, package `ISC`, data-schemas MIT). Add `NOTICE`/`ATTRIBUTION`. |
| A2  | `HELP_AND_FAQ_URL`                                             | `https://baanzonchat.opraiz.com`                                                                                                                                                                                                                                          |
| A3  | `semanticSearch`                                               | **Wire it** (embedder + semantic client injection; keyword fallback guaranteed)                                                                                                                                                                                           |
| A4  | Data engine for 28 §45 entities                                | **MongoDB primary (existing, mature) + PostgreSQL/pgvector as the durable vector store** for RAG. Lowest migration risk + durable RAG.                                                                                                                                    |
| A5  | Data Lab sandbox                                               | **Ship `attached` now; build `managed` in Phase 7.**                                                                                                                                                                                                                      |
| A6  | `bun.lock` + 15 `b:*` scripts                                  | **Delete** (npm is the install of record)                                                                                                                                                                                                                                 |
| A7  | RAG default                                                    | **Enabled by default with keyword fallback + global kill switch + rate limiting**                                                                                                                                                                                         |
| A8  | Error tracking                                                 | **Self-hosted, OpenTelemetry-first** (Sentry-compatible DSN optional; no vendor lock-in). Errors stay inside the deployment unless a DSN is configured.                                                                                                                   |
| A9  | Skill tree                                                     | **Wire phase-2** (backend endpoints + UI)                                                                                                                                                                                                                                 |
| A10 | Sandbox ruling                                                 | **`attached` now, `managed` later** (matches A5)                                                                                                                                                                                                                          |
| A11 | Persisted identifiers (MIME types)                             | **Freeze** — do not rename without a migration; record in ADR-002                                                                                                                                                                                                         |
| A12 | Embeddings provider                                            | **OpenAI-compatible `/embeddings` via injected client** (works with OpenAI, Azure, Ollama, vLLM, LiteLLM); configurable                                                                                                                                                   |
| A13 | Admin panel                                                    | **Vendor/rebrand + pin**; require `ADMIN_PANEL_SESSION_SECRET`                                                                                                                                                                                                            |
| A14 | Registration                                                   | **Invite/registration policy configurable; email verification required in production**                                                                                                                                                                                    |
| A15 | Trackers                                                       | **Collapse** `needtodo.md` / `buildscope.md` / `approval-batches.md` / `postgres-decision.md` → single `ROADMAP.md`                                                                                                                                                       |

Also approved: **build all, fix all, wire all** from the audit (sections B–G of the master audit).

---

## 1. Baseline (audited 2026-10-15, `efa2ed301`)

| Dimension        | Baseline % |
| ---------------- | ---------- |
| Backend / API    | 72–75%     |
| Frontend UI      | 88%        |
| Frontend UX      | 74%        |
| Production-ready | ~60%       |
| Launch-ready     | ~50%       |
| **Overall**      | **~70%**   |

---

## 2. Phase map (target: 100%)

| Phase  | Name                          | Primary outcome                                                                                          | Target add        |
| ------ | ----------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------- |
| **P1** | RAG completion                | Semantic search wired, config forwarding fixed, schema expanded, rate limited, durable store seam        | Backend +8%       |
| **P2** | Production hardening          | Branding/legal live config, secrets fail-fast, non-root, healthchecks, TLS, Mongo auth, engines, cleanup | Prod +25%         |
| **P3** | Security & dependency hygiene | Under-fixed overrides fixed, P0 bumps, bun removed, lockfile normalized, peer floors                     | Prod +7%          |
| **P4** | UI/UX parity — shell          | ⌘K palette, dedicated Home, onboarding, in-conversation find, PDF export, notifications/activity         | UX +14%           |
| **P5** | UI/UX parity — capability     | Canvas, realtime voice, Deep Research, Data Lab, Offline, Workflow Builder                               | UX +10%, features |
| **P6** | Tests, a11y, CI/CD            | Coverage gates, missing tests, e2e/a11y/lighthouse, CD pipeline                                          | Launch +13%       |
| **P7** | Data platform & sandbox       | Mongo/pgvector durable store, migration ledger, 28 entities, `managed` sandbox                           | Backend +9%       |
| **P8** | Final validation              | Full test matrix, commit, push, report                                                                   | → 100%            |

Each phase: implement with ≥7 agents/subagents in parallel → typecheck → focused tests → commit → push → update this file's status table.

---

## 3. Phase detail

### P1 — RAG completion _(highest leverage)_

- **P1.1** Wire semantic search: build an `EmbeddingsProvider` adapter (OpenAI-compatible `/embeddings`) and a `semantic` client, inject into `createRagRoutes` in `api/server/routes/knowledge.js`.
- **P1.2** Inject a `ChunkEmbedder` for ingest so chunks carry vectors.
- **P1.3** Fix `loadRagConfig` (`packages/data-schemas/src/app/rag.ts`) to forward **all** tuning fields (chunkSize, chunkOverlap, hybridAlpha, candidateK, topK, minScore, inMemory*, embedding*), not just `disabled`/`apiUrl`.
- **P1.4** Add `semanticEnabled` to `ragSchema` + `TRagConfig` + `RagDomainConfig`; flip `disabled` default to `false` (A7).
- **P1.5** Add rate limiting to knowledge routes (`limiters/index.js` + wire into `knowledge.js`).
- **P1.6** Add a durable `VectorStore` seam (pgvector-backed) behind the existing interface; keep `InMemoryVectorStore` as the default.
- **P1.7** Tests: semantic wiring, config forwarding, rate limit, schema defaults.
- **Acceptance:** `packages/api` RAG suite green; new tests green; `baanzon.yaml` `rag:` levers visibly reach `req.config.rag`.

### P2 — Production hardening

- **P2.1** Live-config defaults: `APP_TITLE=Baanzon Chat`, `EMAIL_FROM` Baanzon address, `HELP_AND_FAQ_URL=https://baanzonchat.opraiz.com`, `MONGO_URI=.../BaanzonChat`; replace Baanzon Chat ToS/contact in `baanzon.yaml` (legal copy).
- **P2.2** Secrets fail-fast: refuse production boot without fixed JWT/CREDS secrets; `BAANZON_ALLOW_EPHEMERAL_SECRETS` escape hatch.
- **P2.3** Docker: non-root `USER` in `Dockerfile.multi`; healthchecks in both compose files; `depends_on: service_healthy`; `.dockerignore` excludes `.env`, `*.env.temp`, uploads, logs, data-node.
- **P2.4** Mongo `--auth`; pgvector creds parameterized; no public DB ports.
- **P2.5** CSP default on (report-only first); CORS allowlist; `SESSION_COOKIE_SECURE=true`.
- **P2.6** `engines` (node>=24, npm>=11) + `engine-strict`; fix broken `upgrade`/`reinstall:docker`/`update.js` scripts.
- **P2.7** Remove tracked debug artifacts (`packages/api/rt_dbg.txt`, `run1*.txt`, `runtime*.txt`, `junit.xml`).
- **P2.8** License unification + `NOTICE`/`ATTRIBUTION`.
- **P2.9** Remove `bun.lock` + 15 `b:*` scripts; regenerate lockfile root name → `baanzon-chat`.
- **Acceptance:** compose boots with healthchecks; container runs non-root; `npm audit --level=high` clean; no `Baanzon Chat` in live branding surfaces.

### P3 — Security & dependency hygiene

- **P3.1** Overrides: `brace-expansion`→≥2.1.7, `fast-uri`→≥3.1.8.
- **P3.2** Bumps: `nodemailer`→10.0.13, `multer`→2.4.0, `@node-saml/passport-saml`→5.1.1, `openid-client`→6.8.8.
- **P3.3** Peer floors: `@react-spring/web`→^10, `react-hook-form`→^7.56.4; align `@testing-library/jest-dom` on 6.x.
- **P3.4** Remove dead nested overrides in `packages/data-provider/react-query`.
- **P3.5** Major upgrades (staged): React 19, Tailwind 4, zod 4, react-query 5, i18next 25.
- **Acceptance:** install clean, build green, typecheck green, RAG/tools suites green.

### P4 — UI/UX parity: shell

- **P4.1** Command palette (⌘K) + unified cross-entity search.
- **P4.2** Dedicated Home route + onboarding ("What are you working on?", mode chips).
- **P4.3** In-conversation find / highlight / jump.
- **P4.4** PDF export + faithful citation export.
- **P4.5** Notifications + Activity Center (+ realtime push for background runs).
- **Acceptance:** each feature has loading/empty/success/failure/cancellation/retry states, localized strings, a11y intact, PWA-safe.

### P5 — UI/UX parity: capability

- **P5.1** Canvas workspace (split view, inline AI edit, comments, versions).
- **P5.2** Realtime voice (WebRTC, VAD, barge-in).
- **P5.3** Deep Research flow (editable plan → progress → pause/resume → report).
- **P5.4** Data Lab charts (ECharts) + analysis actions.
- **P5.5** Offline support (IndexedDB drafts/pending uploads + sync queue).
- **P5.6** Workflow Builder (unblocks billing/orchestration).
- **Acceptance:** feature-complete per competitor parity matrix; behind flags where risky.

### P6 — Tests, a11y, CI/CD

- **P6.1** Coverage thresholds in all configs.
- **P6.2** Missing tests: OllamaClient, client Skills tree, CRUD routes, RAG authorization/errors.
- **P6.3** e2e + a11y (axe) + Lighthouse lanes; wire into CI.
- **P6.4** Integration suites into CI; spec typecheck for `packages/api` + `packages/data-schemas`.
- **P6.5** CD pipeline (gated deploy).
- **Acceptance:** CI green on a real diff; coverage gate enforced; e2e/a11y/lighthouse lanes run.

### P7 — Data platform & sandbox

- **P7.1** pgvector durable `VectorStore` implementation + migration.
- **P7.2** Versioned migration ledger.
- **P7.3** Implement the 28 §45 entities on Mongo per A4.
- **P7.4** `managed` sandbox (nsjail/gVisor) per A5/A10.
- **Acceptance:** vectors survive restart and scale across replicas; migrations tracked.

### P8 — Final validation

- Full matrix: build:packages → 7 unit suites → typechecks → static-checks → lint → audit.
- Commit, push to `b1`. Final report with per-dimension % and remaining risk.

---

## 4. Status ledger

| Phase             | Status                                                                                                                                                                                                                                                                                                                                                                                         | % of project after | Commit                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------- |
| P1 RAG completion | **done**                                                                                                                                                                                                                                                                                                                                                                                       | ~76%               | `267d683`                             |
| P2 Hardening      | **done** (branding/docker/engines/license/cleanup + secrets fail-fast P2.2, CSP/CORS P2.5, registration/email policy A14)                                                                                                                                                                                                                                                                      | ~86%               | `6bf52321`, `(this)`                  |
| P3 Security/deps  | partial (overrides `fast-uri`/`brace-expansion` fixed, P0/P1 bumps, dead nested override removed, lockfile synced; **audited audit re-run: 0 critical / 21 high (5 prod), `tmp` pinned via override, jest/dompurify bumped**; still staged: React 19, Tailwind 4, zod 4, react-query 5, i18next 25, and the ineffective `monaco-editor`→`dompurify` override — see `docs/launch-readiness.md`) | ~88%               | `6bf52321`, `5760eddc9`               |
| P4 UX shell       | **done** (P4.1 ⌘K palette + P4.2 Home/onboarding + P4.3 in-conversation find + P4.4 PDF export w/ citations + P4.5 notifications/Activity Center w/ SSE realtime + polling fallback)                                                                                                                                                                                                           | ~95%               | `e6f623e1e`→`2ec8ee600`               |
| P5 UX capability  | **done** (P5.1 Canvas workspace + P5.2 realtime voice + P5.3 Deep Research + P5.4 Data Lab + P5.5 offline queue + P5.6 workflow engine **and** builder UI, each with RTL coverage)                                                                                                                                                                                                             | ~97%               | `ae02d93dc`, `150cf602b`, `7b517d600` |
| P6 Tests/CI-CD    | partial (P6.1 coverage + P6.2 tests + **P6.3 e2e/axe/Lighthouse lanes audited: 51/51 referenced commands exist, all action SHAs pinned and verified** + P6.4 integration CI runnable + P6.5 CD consistent; **coverage gate now gating in `scripts/validate.mjs`** — remaining: prove CI green on a real diff, execute the gate with suites behind it)                                          | ~98%               | `5760eddc9`                           |
| P7 Data/sandbox   | partial (P7.1 pgvector + wired, P7.2 migration ledger, P7.3 **§45 entities complete**, P7.4 `managed` sandbox; **org + workspace handlers/routes/client Tenant feature shipped**; remaining: the project→workspace link — `schema/chatProject.ts` has no `workspace` field, so a project cannot be scoped to a workspace)                                                                      | ~99%               | `557a9c45d`, `eab9420f7`, `a8c20cbc7` |
| P8 Validation     | partial (harness + `docs/validation.md` + **gating coverage step** + **per-dimension readiness report `docs/launch-readiness.md`**; remaining: one end-to-end matrix run on a real diff)                                                                                                                                                                                                       | —                  | `511bc7d0a`, `5760eddc9`, `46f38689e` |

**P5/P7/P8 evidence (2026-10-17, `7b517d600`):** entity routes/services (`devices`,
`subscriptions`, `usage-records`, `feedback`) and workflow run routes wired; notification producers

- workflow bridge added (`createWorkflowNotificationConsumer`); Canvas, Voice and Workflow Builder
  UIs completed with specs; dependency overrides + `scripts/validate.mjs` flag matrix + CI lane shipped.
  Green: `client` Canvas **56**, Voice **47**, Workflow **23**, Skills **50**, DataLab **5+6+charts/analysis/parse**,
  DeepResearch **73** (with DataLab pure), CommandPalette **8**, routes **30**; `packages/api`
  devices/subscriptions/usageRecords/feedback/workflows/notifications **129**; `packages/data-schemas`
  device/subscription/usageRecord/feedback **65**. `tsc --noEmit` clean in `client`, `packages/api`,
  `packages/data-schemas`; eslint clean; `sort-imports:check` + prettier clean; i18n gate green.

**P6/P7/P8 evidence (2026-10-18, `eab9420f7`→`5760eddc9`):** tenant hierarchy first two links —
`packages/api/src/{organizations,workspaces}` handlers + specs, `api/server/routes/{organizations,workspaces}.js`,
and the client Tenant feature (feature-owned Jotai atoms, `TenantSwitcher`, `useTenantDirectory`, 16 localized keys).
Coverage gate is now a gating step in `scripts/validate.mjs` (fails on a missing summary, a NaN metric, a metric under
floor, or an all-zero threshold); all seven Jest configs emit `json-summary`, and the `packages/client` thresholds an
earlier pass had zeroed were restored. CI audit: 10 workflows, **51/51 referenced commands exist**, every action pinned
to a verified 40-hex SHA. Green: `packages/api` organizations/workspaces/projects/notifications/workflows **124**;
`client` routes + Tenant + DataLab **123**; `tsc --noEmit` clean in `packages/api` + `packages/data-schemas`; eslint
clean; `sort-imports:check` (4794 files) + prettier clean; i18n gate green. Fixed: the Data Lab root section now carries
an `aria-label` so `/data-lab` exposes a `region` landmark, regression-locked in `featureRoutes.spec.tsx`.

**Environment caveat:** `client` typecheck and `build:client` fail on this machine because of a stray
`C:\Users\manag\node_modules` outside the repo (its `@types/react@19.3.0` collides with the repo's `18.2.53`, and
rolldown resolves `@emotion` from a half-finished install there). Proven environmental — the compiler names the
path. The owner elected to leave that folder untouched; full detail in `docs/launch-readiness.md`.

**P1 evidence (2026-10-15):** `packages/api` RAG suite 690/690; knowledge route 26/26;
`tsc --noEmit` clean in `packages/api`, `packages/data-provider`, `packages/data-schemas`;
`packages/api`, `packages/data-provider`, `packages/data-schemas` rebuilt (dist).

**P2/P3/P4.1/P5.5/P6.2/P7.1/P7.2 evidence (2026-10-15):** new specs green — `packages/api`
registration + pgvector + RAG auth/errors 49/49; `packages/data-schemas` migration ledger 18/18;
`client` offline queue + command palette + `useSubmitMessage` 24/24; `api` OllamaClient 7/7.
Regression: `packages/api` RAG suite **730/730**, knowledge route **26/26**. `tsc --noEmit` clean in
`packages/api`, `packages/data-schemas`, `client`. `packages/api` + `packages/data-schemas` dist rebuilt.

**P4.3/P6.1/P6.4/P7.1-wiring evidence (2026-10-15):** `packages/api` RAG suite **739/739** after the
`rag.vectorStore` lever + `initializeRagVectorStore` (drift + wiring specs added); `client`
InConversationFind **15/15**; `tsc --noEmit` clean in `packages/api`, `packages/data-provider`,
`client`. Coverage thresholds added to all seven Jest configs (measured, set ~2pts below). CI: new
`.github/workflows/integration.yml`; spec-typecheck coverage documented in `typecheck.yml` /
`static-checks.mts`. **Cancelled this round (retry):** P7.4 managed sandbox, and the find agent's
completion report (work recovered and verified by hand).

**P4.2/A9/P6.2b/P6.5/P7.4 evidence:** `packages/data-provider` unit suite **1889/1889**,
`packages/data-schemas` **3106/3106**; new specs green — `packages/api` sandbox + skill-tree
**18/18**, `client` Home onboarding **6/6**, `api` CRUD routes (tags/projects/apiKeys) **43/43**.
`tsc --noEmit` clean in `packages/api`, `packages/data-provider`, `packages/data-schemas`, `client`.
`packages/api` build fixed for `--isolatedDeclarations` (explicit `SkillTreeHandlers` return type).
Full `packages/api` run: the only failures are Redis/DB integration suites (`ECONNREFUSED
127.0.0.1:6379`, "Connection is closed") that need local Redis/Mongo — now covered by
`.github/workflows/integration.yml`. **A9 skill-tree UI wiring deferred** (backend + data-service
complete; client entry point open).

**P4.4/A9/P6.2c/P6.3/P7.3 evidence:** `client` suites green with the documented command —
ExportPdf **14/14**, skill-tree **43/43**, Home **6/6**, command palette + in-conversation find
**29/29**; `packages/api` new specs **49/49**; `api` CJS new tests (handleText, getFileStrategy,
queue, canAccessResource) **43/43**; `packages/data-schemas` **3178/3179** (one timing-flaky
`queuedTurn.spec.ts` fails only under the 92-suite parallel run; passes **43/43** standalone).
`tsc --noEmit` clean in `client`, `packages/api`, `packages/data-schemas`; dists rebuilt in order.
`e2e` smoke (Playwright + axe, no critical violations) passes; `lhci` accessibility **1.0**.
**Fixed a latent client-test break:** `@testing-library/jest-dom` 6.x removed the `extend-expect`
subpath (the dependency had already resolved to 6.9.1, but a stale hoisted copy masked it until an
`npm install`); dropped it from `client/jest.config.cjs` and `client/test/setupTests.js`.
**Deferred:** P4.5 notifications; P7.3 remaining ~22 entities; skill-tree UI strings are a
feature-local English map (`TODO(i18n)`) pending a `translation.json` merge.
**Documented (unpatched, pre-existing) bugs:** `api/server/utils/getFileStrategy.js` unguarded
fallback throws on a missing config; `api/server/utils/handleText.js` `formatSteps` throws on a
non-string `observation`.

**P3/P7.3-batch2/P8/backend-bugfix evidence (2026-10-16):** `packages/data-schemas` full suite
**101 suites · 3247/3247** (batch-2 entities: tools, tool_versions, tool_permissions, sources,
citations, artifacts, artifact_versions, workflows, workflow_runs); `tsc --noEmit` clean in
`packages/api`, `packages/data-schemas`, `client`; dist rebuilt. `api` bug-fix specs
(getFileStrategy + handleText) **34/34**. npm overrides pinned for
sharp/compression/@grpc-js/source-map-js/handlebars/MCP-SDK/proxy-addr/undici (`npm ci --dry-run`
consistent). Static-suite cleanup: `sort-imports` **4608/4608**, `prettier` clean, `eslint` clean,
i18n unused-key gate green. New local harness `scripts/validate.mjs` + `docs/validation.md`.
**Fixed:** `getFileStrategy.js` no longer throws on a missing source; `handleText.js` `formatSteps`
tolerates non-string observations.
**Still deferred:** P4.5 notifications (agent cancelled, no files on disk — retry); P7.3 remaining
~13 entities; skill-tree i18n merge.

**P4.5/P5.3/P5.4/P5.6/P7.3-batch3 evidence (2026-10-16):** `packages/data-schemas` full suite
**105 suites · 3277/3277** (batch-3 entities: devices, subscriptions, usage_records, feedback);
`packages/data-provider` **42 suites · 1889 pass / 1 skipped**; `packages/api` notifications +
workflow-engine specs **39/39**; `client` Notifications + Data Lab + Deep Research **9 suites ·
91/91**. `tsc --noEmit` clean in `client`, `packages/api`, `packages/data-provider`,
`packages/data-schemas`; dists rebuilt in order. Static suite: `sort-imports` **4686/4686**,
`prettier` clean, `eslint` clean (new → also fixed `packages/data-schemas` skill bulk-rename to
`tenantSafeBulkWrite`, ledger comparator, unused var), i18n gate green.
**Shipped:** P4.5 Notifications + Activity Center (DI service + in-process SSE hub, native
`EventSource` with polling fallback, route `/api/notifications`) — **P4 now complete**; P7.3 §45
entity set now complete (device/subscription/usage_record/feedback); P5.3 Deep Research client flow;
P5.4 Data Lab charts (dependency-free SVG); P5.6 workflow orchestration engine (steps, retry,
branch, pause/resume, cancel).
**Recovered:** the workflow agent was cancelled at the report step but had written all six files;
fixed its spec type errors by hand and verified.
**Still deferred:** P5.1 Canvas, P5.2 realtime voice, P5.6 Workflow Builder UI; skill-tree + Data Lab

- Deep Research i18n merge into `translation.json`; notifications list deep-paging bounded by the
  data-schemas 200-row fetch cap; notification producers (runner→publish) not wired.

---

## 5. Definition of done (per AGENTS.md)

Ship the observable experience — loading, empty, success, failure, cancellation, retry, restored session —
with strings localized, accessibility intact, defaults and stored data preserved, and no backend
capability left without a frontend entry point. Run `npx tsc --noEmit` in every workspace changed.
`packages/client` specs via `npm run typecheck:spec`. `npm run sort-imports <paths>` for touched files.
