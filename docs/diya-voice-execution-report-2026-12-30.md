# Baanzon Chat - Diya Orb / Voice Execution Report

Window: 2026-12-30 19:00 to 2026-12-31 20:00 (+08:00)
Repo: `C:\Users\manag\Baanzon Chat\BaanzonChat` (branch `b1`, base HEAD `9a0de5f32`)
Approval: "I approve all. make sure to track everything with timestamp, progress, report end to end. make sure to complete everything end to end. use maximum agents."

## Outcome

**Released and live on the pod** (active slot `:3090`, gate `:3080`, `31d23e404`). **In-repo implementation is code-complete for V-01..V-31 and V-35..V-37** (frontend, chat bridge, realtime gateway/security/metering, providers, visual context, flags/metrics/eval harness/docs), with tests and verification evidence below.

**External items remain `blocked_external` and were not faked:** V-32 WebRTC SFU/TURN, V-33 commercial provider bake-off/DPAs, V-34 optional speech-to-speech lane, and O-01..O-10 (SFU choice, provider accounts/DPAs, billing model, legal/DPDP/GDPR, security review, brand sign-off, app-store/background audio, SRE monitoring/soak, provider budget).

Honest scope notes:

- The unified Diya overlay (header orb, `/voice` redirect to `/c/new?voice=1`, composer voice mode) uses the chat-backed HTTP path: STT -> chat/agents/tools -> sentence TTS. The WebSocket protocol-v1 lane at `/api/voice/realtime` is implemented and tested as the direct/fallback realtime transport but is not the default overlay surface yet.
- Chat-path streaming updates captions/transcript/tool progress live; final reply text still drives TTS. Streaming TTS first-audio is implemented on the WebSocket lane, not yet wired into the chat path.
- Latency and device targets (p50 <=800ms / p95 <=1.5s, barge-in p95 <=200ms, iOS/Android/Bluetooth matrix) are harness targets; they were not live-measured because external SFU/provider/device approvals and physical device QA are blocked.

## Workstreams completed

| IDs | Area | Result |
|---|---|---|
| V-01..V-09 | Unified Orb UI/UX | Header orb, `/voice`, `/voice` slash command and composer voice mode share one overlay/controller; `/voice` redirects to `/c/new?voice=1` and opens inside chat; Orb v2 output-reactive/reduced-motion; hold-to-talk/PTT, keyboard, device picker, track-ended; retry/offline/quota/auth errors; `inert` background, focus trap/restore, `dir="auto"`, localized durations/RTL; wake lock, visibility teardown, autoplay suppression; visual consent sheet, blur/pause/stop, thumbnails. |
| V-10..V-18 | Chat / agents / tools | Event-driven chat bridge (message subscription + pending-action atom, 500ms fallback), 180s turn timeout aligned (`DIYA_TURN_TIMEOUT_MS` / `diya.clientTurnTimeoutMs`), barge-in calls `stopGenerating`, final-reply selection skips tool/commentary/intermediate messages, spoken condense, HITL spoken approve/deny/ask-user resume, conversation-backed visual turns with memory/tenant checks, handoff/session summary, language hint propagation, feature handoff map, metering parity on `/diya/turn` and `/voice/live/turn`. |
| V-19..V-23, V-27, V-28, V-30 | Realtime backend / security / billing | Protocol v1 with `seq`/`turnId`/`sessionId`; short-lived `POST /api/voice/session-token`; WS subprotocol `[token, 'baanzon.voice.v1']` with non-secret echo; Origin allowlist, HS256 pin, expiry/revocation recheck; client `purpose` no longer trusted; signed orb/scribe context tokens; Redis lease/atomic active-time metering, idle/max session, session registry/one-session eviction, Redis connect limiter with trusted IP; pong/zombie termination; reconnect/resume via `?sid=` + `resume`; full voice config schema levers; LLM model-chain failover; per-turn cost ledger and spend ceiling/anomaly hooks. |
| V-24..V-26, V-29, V-31 | Realtime quality / providers / visual | Aura `cancel()` + pending queue fix, epoch/turnId gating drops stale audio; `Speak` without per-sentence Flush and flush at end; server-side `start-of-turn` barge-in with 2s pre-roll; eager EOT speculative LLM (text only) with `turn-resumed` rollback and commit-on-match; client `playback-drained` immediate handoff with timer fallback; streaming assistant captions; bounded ordered non-English TTS queue (concurrency 2, prefetch, cancel); provider timeouts/AbortSignals; Bhashini pipeline TTL/negative cache; visual frame size/dimension/rate/consent checks and prompt-injection sanitization. |
| V-35..V-37 | Observability / flags / QA / docs | Closed flag registry additions (`voice.realtime`, `voice.webrtc`, `voice.visual`, `voice.tools`, per-provider switches) resolved from config + DB overrides in gateway; metrics/redacted structured logger wired into session; offline eval harness (`scripts/voice-eval.mjs`, 17 fixtures, 10 tests); `docs/diya-voice-plan.md`, `docs/diya-voice-chat-bridge.md`, `docs/voice-eval.md`. |
| V-32..V-34 | WebRTC SFU / provider bake-off / S2S | `blocked_external` (see below). Flags ship `voice.webrtc=false`; WS lane remains active. |

### Coordinator integration fixes (after parallel agent merge)

- Threaded server-signed orb context token from charged `POST /api/voice/stt` responses into the client's `/api/voice/tts` calls, so orb replies are treated as orb speech without trusting client `purpose`.
- Aligned `diya.clientTurnTimeoutMs` schema default to `180000` (was `45000`) and updated docs.
- Fixed fake-timer test hangs (replaced with real-timer configurable timeout tests), missing `toolAction` fixture scope, and `useVoiceRealtime` ref typing.
- Updated `docs/diya-voice-plan.md` to reflect wired metrics/flags and current overlay/WS split.

## Verification evidence

| Check | Result |
|---|---|
| `packages/api` voice suite (`npx jest src/voice --coverage=false`) | 14 suites, **179 tests passed** (V3 follow-up run; includes metrics, flags, barge-in, drain, eager, ordered TTS, token/metering tests) |
| API voice routes (`voice.test.js`, `voice-live.test.js`, `diya.test.js`, `voiceGateway.test.js`, `ttsLadder.test.js`) | 5 suites, **38 tests passed** |
| Client voice/bridge suites (`src/components/Voice`, `diyaChatBridge.spec.ts`, `src/utils/voice`) | 25 suites total: 23 passed in full run; the 2 failing suites were fixed (real-timer timeout tests, `toolAction` fixture) and re-run: **53 tests passed** |
| Data-provider voice config (`specs/voice-config.spec.ts`) | 2 tests passed |
| Offline voice eval harness | `17/17` fixtures passed; `10/10` node tests passed |
| TypeScript | `client` exit 0; `packages/api` exit 0; `packages/data-provider` exit 0 |
| CI build / typecheck / lint / static checks / integration / E2E | **Success** on `31d23e404` (Build, Typecheck, Lint, Static checks, Integration, E2E all green; Security is the only failing workflow, see below) |
| CI Validate / Tests | **Success** on `31d23e404` (full validation matrix + all 7 Jest suites green; previous failure was the single `FeatureFlagsManagement` test, fixed in `3e8d94c9b`) |
| Deploy | **Success** on `31d23e404`; live pod flipped to blue slot `:3090`, gate `:3080` healthy |
| Live pod verification | `/readyz` 200 `{server,mongodb,meilisearch,redis,llm: ok}`; `/livez` 200; active port `3090`; `baanzon-api` RUNNING; `POST /api/voice/session-token` 401 (mounted, auth-gated); `/api/voice/config` 401; security headers (`strict-transport-security`, `x-frame-options`, `x-content-type-options`, `referrer-policy`) present |
| Security workflow | **Failure** on upstream `npm audit` advisories (`ws` GHSA-25qv-j4h4-x525/GHSA-8862-65x6-997w/GHSA-rx28-c24h-x234/GHSA-w7p6-25gg-jppr, `js-yaml` GHSA-2xrw-5p2q-h55j; 3 critical / 23 high / 49 moderate / 16 low). No dependency or lockfile changes were made in this work; tracked as the existing dependency-remediation external item. |

## Timeline

- 2026-12-30 19:00 (+08:00) - Plan approved; tracker created; 5 parallel agents dispatched (V1 UI, V2 chat bridge, V3 gateway/security, V4 providers/visual, V5 observability/eval/docs).
- 2026-12-30 19:20 - V5 complete: flags, metrics/redacted logger, eval harness, plan docs.
- 2026-12-30 19:30 - V4 complete: provider liveness/cancel, Flux eager events, splitter, Bhashini cache, ordered TTS ladder, visual guards.
- 2026-12-30 19:40 - V3 complete: protocol v1, auth/quota/metering/Redis/reconnect/config/cost ledger.
- 2026-12-30 19:45 - V1 complete: unified overlay/`/voice`, Orb v2, controls/errors/a11y/mobile/visual consent.
- 2026-12-30 19:50 - V2 complete: event chat bridge, HITL, visual chat, metering parity.
- 2026-12-31 18:30 - V1 follow-up: client protocol v1 (session-token + subprotocol, delta/final captions, audio-clear, playback-drained, voice-change, reconnect/resume, terminal errors); 14 tests passed.
- 2026-12-31 18:35 - V2 follow-up: chat event writer wired into shared Jotai store, 180s timeout alignment, visual `conversationId` forwarding, HITL/abort tests.
- 2026-12-31 19:20 - V3 follow-up: metrics/flags wiring, Aura cancel + ordered TTS queue, playback-drained, server barge-in/pre-roll, eager EOT speculative/rollback, close() hardening; 179 voice tests passed.
- 2026-12-31 19:25 - Coordinator: orb context token `/stt` -> `/tts`, timeout default alignment, test/doc fixes.
- 2026-12-31 19:55 - Final verification and release packaging in progress.
- 2026-12-31 20:32 - Committed `bc1c415fc` and pushed to `b1`; CI + Deploy started.
- 2026-12-31 20:40 - Fixed import sorting (`e2098dc2f`) after Lint/Static checks flagged 21 files; fixed `FeatureFlagsManagement` test/flag defaults (`3e8d94c9b`) after Validate failed on new voice flag rows; lazy-loaded visual-chat memory imports.
- 2026-12-31 21:20 - Diagnosed deploy hang: with Redis running on the pod, `@librechat/api` keeps a Redis handle open, so `node -e require(...)` and `run-migrations.js` never exited. Fixed both probes to `process.exit` explicitly (`e92b8bea6`, `31d23e404`); terminated stale staging attempts; canceled queued deploy of the broken tarball.
- 2026-12-31 22:00 - Deploy of `31d23e404` completed: blue slot `:3090` active, green stopped, gate `:3080` healthy; live checks passed. CI Build/Typecheck/Lint/Static/Integration/E2E/Deploy success; Security fails on upstream npm advisories; Validate/Tests still running.
- 2026-12-31 23:25 - CI on `31d23e404`: Tests and Validate (full validation matrix) completed **success**. All code/quality/deploy workflows are green; only Security fails on pre-existing/upstream `npm audit` advisories (no dependency/lockfile changes in this work).

## External / operator blockers (not completable in code)

| ID | Blocker | Exact external action needed |
|---|---|---|
| V-32 / O-01 | WebRTC SFU + TURN | Choose LiveKit Cloud or self-hosted; provision SFU/TURN in an India-appropriate region; open UDP/TCP; approve budget and data-flow review; then enable `voice.webrtc` per org after soak. |
| V-33 / O-02 | Provider bake-off / Indic-Urdu quality | Procure Sarvam/Azure/Google/Bhashini accounts + DPAs; run listening/WER gates per language; sign off launch list. |
| V-34 / O-03 | Optional S2S lane | Provider key/budget/DPA (OpenAI Realtime/Gemini Live or equivalent) and quality/latency comparison. |
| O-04 | Billing/pricing model | Product/finance approval for monthly voice pool/premium pricing/margin floor. |
| O-05 | Legal/privacy | DPIA/DPO, vendor DPAs, retention/consent policy, privacy-policy update for mic/camera/screen/QA recording (DPDP/GDPR). |
| O-06 | Security review | Review short-lived voice tokens, tool permissions, prompt-injection threat model for screen/web/audio. |
| O-07 | Brand/product | Diya persona vs timbre, default voice, launch languages. |
| O-08 | Mobile/app stores | TWA/iOS PWA background-audio/permission ownership and store release. |
| O-09 | SRE monitoring/soak | Export gateway metrics to external monitoring, configure alerts, run SFU/WS load/soak. |
| O-10 | Provider/voice budget | Approve STT/TTS/LLM/vision spend ceilings. |

## Residual risks / not verified

- WebRTC/SFU lane is not implemented (external approval); WebSocket remains the realtime transport and is not the default overlay UI.
- Chat-path streaming TTS is not implemented; captions/tool progress stream, final reply drives TTS. First-audio latency targets need live measurement.
- Device matrix (iOS Safari/PWA, Android Chrome/TWA, Bluetooth/headset, network handoff) and browser E2E were not run on physical devices.
- WS server-side barge-in depends on provider `start-of-turn`; speaker echo can trigger it if client VAD/mute fails (documented; client VAD remains primary).
- `voice.tools` flag exists but WS session does not call chat tools; tool use works through the chat-backed overlay path.
- Redis cross-replica paths were tested with fakes/unit tests; live Redis integration was not exercised end-to-end in tests.
- Provider pricing/quotas and DPAs are unverified; targets must be re-baselined against invoices and hardware.

## Approval checklist status

- [x] A-01 unified Diya controller + chat thread as source of truth (chat-backed overlay).
- [x] A-02 transport strategy implemented for WS v1; WebRTC SFU primary remains blocked_external.
- [x] A-03 Phase 0-1 in-repo code work V-01..V-31 implemented.
- [ ] A-04 Phase 2 WebRTC/provider/billing work: WebRTC + provider bake-off blocked_external; billing controls code done.
- [ ] A-05 optional Phase 3 S2S/multi-region: blocked_external.
- [ ] A-06 operator items O-01..O-10: blocked_external.
