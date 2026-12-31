# Baanzon Chat - Diya Voice Blocked/Skipped Completion Report

Date: 2027-01-01 (+08:00)
Repo: `C:\Users\manag\Baanzon Chat\BaanzonChat` (branch `b1`, base HEAD `4b3230835`, delivered HEAD `2218a4dd1`)
Approval: "COMPLETE THE BLOCKED AND SKIPPED. END TO END COMPLETION. USE MAXIMUM AGENTS AND SUBAGENTS. TRACK EVERYTHING END TO END WITH TIMESTAMP, PROGRESS AND REPORT."

## Outcome

**All in-repo and operator-actionable blocked/skipped items are completed, tested, deployed, and verified live.** Truly external items (third-party accounts/DPAs, SFU/TURN infrastructure, legal/DPO sign-off, app-store releases, budget/brand decisions, physical device QA) remain blocked by missing external assets and are documented with evidence and exact actions in `docs/diya-voice-external-blockers-2027-01-01.md`. No credentials, signatures, approvals, or hardware results were faked.

- Delivered commit: `2218a4dd1` (`feat(voice): complete streaming TTS, WS tools, live verification and security deps`)
- Live pod: active slot `:3091` (`/workspace/baanzon-next`), gate `:3080`, `baanzon-api-next` RUNNING, `baanzon-api` STOPPED
- `/readyz`: `{server, mongodb, meilisearch, redis, llm: ok}`; `/livez` 200
- **Security workflow now passes** (previously failed on upstream advisories): `ws` 8.23.4, `js-yaml` 4.3.3; audit gate passed; no new direct dependencies
- CI on `2218a4dd1`: **Build, Typecheck, Lint, Static checks, Integration, E2E, Security, Tests, Validate, Deploy all success** (all 10 workflows green)

## Completed workstreams

### B-01 Security dependency remediation (was blocked by Security failure)
- Bumped existing root overrides only: `ws` `^8.23.1` → `^8.23.4`, `js-yaml` `^4.3.2` → `^4.3.3`.
- Lockfile diff: 6 lines, only root `node_modules/ws` (8.23.1→8.23.4) and `node_modules/js-yaml` (4.3.2→4.3.3); all consumers deduped.
- Cleared advisories: `GHSA-25qv-j4h4-x525`, `GHSA-8862-65x6-997w`, `GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr` (ws), `GHSA-2xrw-5p2q-h55j` (js-yaml).
- `audit-ci --high --config .audit-ci.jsonc`: **Passed npm security audit**; remaining allowlisted advisories are pre-existing (major mongoose/agents/parse5/axios etc. migrations not safe patch bumps; tracked).
- Report: `docs/security-deps-remediation-2027-01-01.md`.
- CI Security workflow on `2218a4dd1`: **success**.

### B-02 Chat-path streaming TTS (was skipped)
- Added `VoiceTextStream` + `createDiyaTextStream` and `createStreamingSpeechBuffer` (`client/src/hooks/Chat/diyaChatBridge.ts`).
- Chat assistant deltas now flow `useDiyaChatTurn` → event writer → text stream → `useDiyaVoice` speech queue; complete sentences (and early first clause) are synthesized/played before the final reply resolves.
- Final reply reconciliation speaks only the unspoken tail (no duplicate sentences); streaming state resets/cancels on barge-in, timeout, error, and teardown.
- Non-streaming/stateless fallback, HITL/handoff prompts, and tool-progress exclusion preserved.
- Files: `client/src/hooks/useDiyaVoice.ts`, `client/src/hooks/Chat/diyaChatBridge.ts`, `client/src/components/Voice/{HeaderVoiceButton,VoicePanel,types}.tsx/ts`, tests.
- Verified: client streaming/bridge suites pass; full client voice+bridge+flags run: **27 suites, 209 tests passed**.

### B-03 WS realtime tool bridge + client confirmation (was skipped)
- New `packages/api/src/voice/toolBridge.ts`: allowlisted chat-first feature tools (21), conservative read-only classifier (10 auto-run), approval policy via existing `assessActionApproval`; generic action/connector/browser tools remain on chat overlay path.
- `llmOpraiz.ts`: optional OpenAI-compatible `tools` request + streamed tool-call delta assembly.
- `session.ts`: tool loop behind `voice.tools` flag (default remains false):
  - read-only tools auto-run; side-effect tools pause for explicit `tool-confirm`; never auto-approve
  - HMAC approval token binding via existing chat-first safety; 30s approval timeout → deny
  - 4 tool rounds max, 30s execution timeout, model failover preserved
  - barge-in/close denies pending approvals and aborts tool signal
  - only final assistant text spoken/persisted; tool results not saved as turns
  - speculative eager-EOT disabled while tools are on
- `voiceGateway.js`: wires `getChatFirstToolDefinitions()` + `createChatFirstTools().invoke()` via bridge; guarded if package build lacks exports.
- Protocol: server `tool-call` frame (`pending-approval|running|completed|denied|error|cancelled` + approval info), client `tool-confirm` frame.
- Client: `useVoiceRealtime` tracks tool calls, pending approval state, `confirmTool(callId, approved)`; `VoiceRealtime.tsx` renders accessible approval panel + tool status list; `types.ts`/`atoms.ts`/en locale keys updated; no auto-approve path.
- Tests: `packages/api` toolBridge/llmOpraiz/session tests; gateway test; client `useVoiceRealtime`/`VoiceRealtime` tests. Full `packages/api` voice run: **15 suites, 190 tests passed**.
- Enablement note: `voice.tools` stays default false per rollout policy; enable per org/config after red-team/sign-off. Approval UI is button-explicit (optional browser speech announcement); spoken approve/reject parsing is not client-side.

### B-04 Live pod verification (was skipped)
Scripts added: `scripts/voice-live-verify.js`, `scripts/voice-redis-verify.mjs` (safe, no secret printing; copied to `/tmp` on pod and run).

**Live HTTP voice E2E (en/hi/ta, active slot `:3090` at time of run; re-run on new slot `:3091` after deploy):**
- TTS: en 608ms `aura-1`; hi 3.99s `sidecar:hi`; ta 5.56s `sidecar:ta` (all 200)
- STT auto: en 7.2s text match; hi 1.36s Devanagari match; ta 3.77s Tamil match (all 200)
- `/api/diya/turn` after deploy: en replyLanguage `en`; hi replyLanguage **`hi`** with Devanagari reply (fix below); ta replyLanguage `ta` with Tamil reply
- **Fix applied from live finding:** `/api/diya/turn` now infers Indic/Urdu language from input script when STT omits a language hint (`api/server/routes/diya.js`), preventing romanized Hinglish replies for Devanagari input. Test added; diya tests **8 passed**; live re-run confirmed `hi` reply in Devanagari.

**WS protocol v1 live handshake (re-verified on `:3091`):**
- `POST /api/voice/session-token` 200, `expiresIn=120`, protocol `baanzon.voice.v1`
- WS upgrade 101, negotiated protocol `baanzon.voice.v1`, token leaked in headers/frames **false**, `ready` frame keys correct, `state` received, `{type:'stop'}` closes 1000 `client stop`, no errors.

**Live Redis cross-replica/lease/metering (8/8 passed):**
- 20 concurrent `addUsed` across two runtimes → raw Redis 20, both reads 20, TTL 172800s
- lease exclusive, expiry takeover loss, release, session claim eviction via pubsub exactly once, wrong-owner release protection, connect limiter across replicas, cleanup 0 leftover `verify-*` keys.

**Load/latency smoke:** `load-smoke.mjs --url http://127.0.0.1:3080 --concurrency 8 --requests 100` on `/livez`: 100/100 ok, 0 errors; p50 **26.18ms**, p95 **54.68ms**, p99 **58.32ms**, max 100ms.

**Eval harness:** local `voice-eval.mjs` 17/17 passed; `--network weak-3g --seed 7` 14/17 (expected impairment failures: hi latency/bargeIn/firstAudio, ta bargeIn/eot, hi interrupt 213ms > 200ms budget).

**TTS sidecar/matrix:** `baanzon-voice` RUNNING, `/health` 200; `voice-matrix.mjs --skip-nova` 23 languages: TTS available for **en, hi, bn, ta** only; **19 missing** (te, mr, gu, kn, ml, pa, or, as, ur, sa, ne, kok, doi, brx, mai, sat, mni, ks, sd). Mean CER auto 27.5%, hinted 6.0%; bn auto misdetected as hi (100% CER) vs hinted 14% CER. Sidecar restarted during window (pid changed); health remained 200. This is an external/model-coverage gap (needs sidecar models/provider accounts), not fakeable.

### B-05 External/operator evidence + WebRTC feasibility
Docs created:
- `docs/diya-voice-external-blockers-2027-01-01.md` — evidence-backed status of V-32/V-33/V-34 and O-01..O-10 with exact missing assets/actions/owners.
- `docs/diya-voice-webrtc-feasibility-2027-01-01.md` — code-only WebRTC/SFU cannot complete: no LiveKit/mediasoup/wrtc/werift/janus deps, no SFU/TURN binaries/listeners/ports, no credentials/secrets, no DPA/security/budget approval; includes W-01..W-15 implementation plan, rollback, acceptance tests.
- `docs/diya-voice-operator-checklist-2027-01-01.md` — blank operator-ready checklists (DPIA/DPO, vendor DPA/subprocessor, security threat model, brand/launch languages, app-store/background audio, SRE monitoring/soak, budget/margin). No signatures claimed.

## Remaining truly blocked/skipped (external, not code-fixable)

| Item | Evidence | Missing external action |
|---|---|---|
| V-32 / O-01 WebRTC SFU + TURN | Pod env only CF/Opraiz; no LIVEKIT/TURN keys; no livekit/coturn/mediasoup binaries; no 7880/7881/3478/5349 listeners; no WebRTC deps; `voice.webrtc=false` | Choose managed LiveKit/self-hosted SFU; procure + DPA/DPIA; provision SFU/TURN + ports/TLS/DNS; credentials; security review; soak/fallback drill |
| V-33 / O-02 Provider bake-off / Indic-Urdu | Only CF/Opraiz credentials on pod; no Bhashini/Sarvam/Azure/Google/Eleven; 19/23 languages lack TTS sidecar coverage; no DPAs | Procure accounts/DPAs; run listening/WER gates per language; approve launch language list; pin sidecar models |
| V-34 / O-03 Optional S2S | No OpenAI/Gemini realtime keys/budget/DPA | Procure key/DPA/budget; quality/latency comparison |
| O-04 Billing/pricing | Daily caps + cost ledger code exist; no product/finance approval | Approve monthly pool/premium pricing/margin floor |
| O-05 Legal/privacy | `compliance-dpdp-gdpr.md` NOT CERTIFIED; no DPO/DPAs/DPIA/ROPA; privacy page lacks voice subprocessors/visual/QA recording/DPO disclosures | Legal/DPO review, DPIA/ROPA, vendor DPAs, privacy notice update, consent ledger/age gate |
| O-06 Security review | Code/tests exist (tokens, tool approvals, visual prompt-injection guards); no independent sign-off | Security review/red-team sign-off |
| O-07 Brand/product | Flags/voices exist; no persona/timbre/launch-language sign-off | Brand/product sign-off |
| O-08 Mobile/app stores | Web/PWA code; no signing/store/background-audio approval | App-store/background-audio ownership + physical device QA |
| O-09 SRE monitoring/soak | Metrics/redacted logger wired; load smoke/live Redis done; no external dashboard/alert credentials or SFU soak | Export metrics, configure alerts, SFU load/soak |
| O-10 Provider/voice budget | No spend approval | Approve STT/TTS/LLM/vision spend ceilings |

Other honest limits:
- Physical device/browser microphone matrix (iOS Safari/PWA, Android Chrome/TWA, Bluetooth/headset, network handoff) was not run; no hardware in this environment. CI E2E passed; live API/WS/Redis probes passed.
- WS tool flow was verified with unit/integration tests, not a live paid-provider tool call; `voice.tools` default false until enablement.
- Local `node_modules` still has ws 8.23.1/js-yaml 4.3.2 (lockfile-only bump); CI audit reads lockfile and passes. Pod deploy installed the new lockfile deps and is live.

## Verification summary

| Check | Result |
|---|---|
| `packages/api` voice | **15 suites, 190 tests passed** |
| API voice routes (voice, voice-live, diya, gateway, ttsLadder) | **5 suites, 39 tests passed** |
| Client voice + bridge + flags | **27 suites, 209 tests passed** |
| TypeScript (client, packages/api, packages/data-provider) | **exit 0** |
| Prettier on changed code/docs | clean after formatting |
| Import sorting | clean (`sort-imports` applied) |
| Local `audit-ci --high` | Passed npm security audit |
| Live pod | active `:3091`, gate `:3080`, readyz all ok, livez 200, WS handshake verified, live HTTP en/hi/ta verified, Redis 8/8, load smoke 100/100 |
| CI on `2218a4dd1` | **All 10 workflows success**: Build, Typecheck, Lint, Static checks, Integration, E2E, Security, Tests, Validate, Deploy |

## Timeline

- 2027-01-01 00:20 - Tracker created; prior report reviewed; pod key audit found only CF/Opraiz credentials.
- 00:25 - 5 parallel agents dispatched (S1 security deps, S2 streaming TTS, S3 WS tools, S4 live verification, S5 external/WebRTC evidence).
- 00:35-00:50 - S1/S5/S4 completed (audit gate green; external docs; live E2E/WS/Redis/load/matrix evidence).
- 01:00-01:30 - S2 completed streaming TTS; S3 completed WS tool bridge; S3 follow-up wired client tool approval UI.
- 01:35 - Coordinator integrated; added script-language inference fix in `/api/diya/turn`; local tests/typechecks/prettier/sort-imports clean.
- 01:50 - Committed `2218a4dd1`; pushed to `b1`; CI + Deploy started.
- 01:55 - Security workflow **success**; Build/Static/Integration/Typecheck/E2E success.
- 01:58 - Deploy `2218a4dd1` success: active slot flipped to `:3091`, gate healthy; live re-verification passed (hi Devanagari reply, WS v1 handshake, readyz all ok).
- 01:59 - Report written; Validate/Tests still running.
- 02:20 - CI Tests completed **success**.
- 02:25 - CI Validate (full validation matrix) completed **success**. All 10 workflows green on `2218a4dd1`; live pod on `:3091` healthy.
