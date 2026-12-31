# Baanzon Chat — Diya Voice WebRTC/SFU Feasibility Assessment (2027-01-01)

- **Date:** 2027-01-01 (+08:00)
- **Repo:** `C:\Users\manag\Baanzon Chat\BaanzonChat` — branch `b1`, HEAD `4b3230835`
- **Scope:** V-32 / O-01 (WebRTC SFU + TURN) code-only feasibility, current installed state, minimal safe implementation plan, and why it cannot be completed without external SFU/TURN/dependency approval. Read-only assessment; no code, dependencies, config, or infrastructure changed.
- **Conclusion:** A WebRTC/SFU lane is **not feasible to complete code-only on the current pod/repo**. The browser already has native `RTCPeerConnection`, but there is no SFU/TURN service, no SFU/TURN credentials/endpoints, no open media ports, no LiveKit/mediasoup/wrtc dependency installed, and no approval for the dependency/lockfile change, vendor, DPA/DPIA, security review, or budget. The existing WebSocket lane remains the working realtime transport and fallback. `voice.webrtc` must stay `false` until external assets exist and the acceptance tests below pass.

## 1. Current-state evidence (read-only, 2027-01-01)

| Area                        | Evidence found                                                                                                                                                                                                                                                                                                                           | Implication                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Feature flag                | `packages/data-provider/src/flags.ts`: `voice.webrtc` registered, default `false`; `voice.realtime` default `true`                                                                                                                                                                                                                       | Flag exists as a gate only; no implementation behind it                                            |
| Server voice code           | `packages/api/src/voice/**`: no matches for `webrtc`, `livekit`, `RTCPeerConnection`, `sfu`, or TURN implementation                                                                                                                                                                                                                      | No SFU token issuer, room manager, signaling, or media bridge                                      |
| Client voice code           | `client/src/components/Voice/**`: no `RTCPeerConnection`/LiveKit/WebRTC SDK; uses `AudioContext`/`MediaRecorder`/`getUserMedia` + WebSocket/HTTP                                                                                                                                                                                         | Browser-native WebRTC APIs are available but unused; no WebRTC transport adapter                   |
| Realtime gateway            | `api/server/services/Voice/voiceGateway.js`: `ws` WebSocket upgrade only; subprotocol `[token, 'baanzon.voice.v1']`, Origin allowlist, token verify/revoke, Redis limiter/resume, metrics/logger                                                                                                                                         | Working WS lane; no WebRTC upgrade/signaling path                                                  |
| Repo deps / lockfile        | `package.json` / `package-lock.json`: 0 matches for `livekit`, `@livekit/*`, `livekit-server-sdk`, `livekit-client`, `mediasoup`, `wrtc`, `werift`, `janus-gateway`; none installed in `node_modules`                                                                                                                                    | Any SFU/WebRTC SDK requires a new dependency + lockfile change and security review                 |
| Pod node modules            | `/workspace/baanzon/node_modules` and `/workspace/baanzon-next/node_modules`: no `@livekit`, `livekit-server-sdk`, `livekit-client`, `mediasoup`, `wrtc`                                                                                                                                                                                 | Server-side SFU agent/SDK not present on either slot                                               |
| Pod binaries                | `livekit-server`, `coturn`/`turnserver`, `mediasoup`, `janus`: none found                                                                                                                                                                                                                                                                | No self-hosted SFU/TURN binary installed                                                           |
| Pod env (key names only)    | Both slots: `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `CF_TOKEN`, `OPRAIZ_API_KEY`, `OPRAIZ_BASEURL`; no `LIVEKIT_*`, `TURN_*`, `SFU_*`, `VOICE_*` keys                                                                                                                                                                                           | No SFU/TURN credentials or endpoints configured                                                    |
| Pod processes/ports         | Only voice process is TTS sidecar `python3.12 /workspace/voice-tts/server.py --port 8471`. Listening TCP: 3090/3080 app/gate, 6379 Redis, 27017 Mongo, 7700 Meili, 8888 gunicorn, nginx/cloudflared; UDP only cloudflared + Docker DNS. No `7880`/`7881` (LiveKit defaults), no `3478`/`5349` (TURN defaults), no WebRTC UDP media range | No SFU/TURN listener or media relay; pod/edge firewall and NAT path for WebRTC are not provisioned |
| GitHub secrets (names only) | `POD_SSH_HOST`, `POD_SSH_KEY`, `POD_SSH_PORT`, `RESCUE_DODO_API_KEY`, `RESCUE_OPRAIZ_API_KEY`, `RESCUE_OPRAIZ_BASEURL`                                                                                                                                                                                                                   | No SFU/TURN/provider secret available to CI/deploy                                                 |
| Plan/docs                   | `docs/diya-voice-plan.md`: WebRTC SFU primary target, `voice.webrtc=false` until approved; SFU choice, TURN, token issuer, privacy review, staging soak are `blocked_external`                                                                                                                                                           | Design intent documented; gates not met                                                            |
| Prior report                | `docs/diya-voice-execution-report-2026-12-30.md`: V-32 `blocked_external`; WS lane implemented/tested; overlay uses chat-backed HTTP path                                                                                                                                                                                                | No claim of WebRTC support today                                                                   |
| Legal/compliance            | `docs/compliance-dpdp-gdpr.md`: NOT CERTIFIED; no DPO/DPAs/DPIA; privacy page covers mic voice streaming but not SFU/TURN subprocessors or camera/screen visual processing                                                                                                                                                               | Media-path data-flow/privacy review not done                                                       |

## 2. What a code-only WebRTC/SFU lane would require

### 2.1 Client (browser/PWA)

- Native `RTCPeerConnection` (no package needed for raw WebRTC) or managed-SFU client SDK (`livekit-client` if LiveKit Cloud/self-hosted is chosen).
- `getUserMedia` audio capture, audio track lifecycle, device selection, mute/PTT, track-ended handling.
- ICE configuration: STUN and TURN servers with short-lived credentials; `iceTransportPolicy: 'relay'` test mode for forced TURN verification.
- Signaling: create offer/answer, ICE candidate exchange over authenticated WS/HTTP; reconnect and renegotiation.
- Remote audio playback with autoplay gesture unlock, echo/barge-in behavior, playback-drained/stop signals.
- Automatic fallback to the existing WebSocket lane (`/api/voice/realtime`) when WebRTC negotiation fails, SFU is unavailable, or ICE fails.
- Feature-flag gating (`voice.webrtc`) and telemetry for negotiation/ICE/SFU failures (no raw audio/transcript logging).

### 2.2 Server (pod/edge)

- **Auth/token service:** authenticated endpoint (existing app JWT session) that mints short-lived SFU/WebRTC tokens (no long-lived JWT in URL), binds token to user/session/tenant/room, enforces expiry/revocation/one-session eviction, rate limits, and does not expose provider API secrets to the client.
- **Signaling/room management:** create/join room mapped to voice session, enforce one active session per user, carry `sessionId`/`turnId`/resume semantics, Origin allowlist, CORS/WS origin checks.
- **SFU:** managed LiveKit Cloud or self-hosted LiveKit/mediasoup/Janus (or equivalent). If self-hosted: install/pin binary/image, run as supervised process, configure TLS/DTLS/SRTP, ports, TURN integration, health checks, logs/metrics.
- **Media bridge to voice pipeline:** subscribe to client audio track → PCM frames → existing STT ladder (`flux`/Nova/Whisper/Bhashini); TTS output PCM → audio track back to client (or agent worker). Must preserve existing turn orchestration, barge-in (`start-of-turn`, epoch/turnId gating), caps/metering, cost ledger, and redacted logging.
- **TURN:** coturn or managed TURN with ephemeral credentials; UDP/TCP 3478, TLS 5349, relay port range; public IP/DNS/TLS; firewall/edge configuration; TURN REST auth secret stored server-side.
- **Observability:** SFU/WebRTC metrics (connect success, ICE failure, TURN relay ratio, jitter/loss/RTT, audio gaps, reconnects), alerts, soak evidence.
- **Privacy/security:** media path documented in DPIA/ROPA/privacy notice; recording off; region/residency approved; SFU/TURN vendor DPA executed; security review of token/signaling/media path.

### 2.3 Dependencies / config changes that would be needed (not approved here)

- New npm packages (examples, exact choice depends on SFU decision): `livekit-client` + `livekit-server-sdk` (managed/self-hosted LiveKit), or `mediasoup-client` + `mediasoup` (self-hosted SFU), or equivalent; possibly TURN client helper.
- Lockfile changes and dependency/security review (repo already has open upstream `npm audit` advisories tracked as X-13; adding dependencies without remediation/approval is not safe).
- Config schema levers in `packages/data-provider/src/config.ts` / `baanzon.yaml` (e.g. SFU URL, token TTL, room prefix, TURN URLs/credential TTL, fallback policy), plus pod env secret names (e.g. `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `TURN_URL`, `TURN_SECRET`) — none present today.
- Build/CSP changes: `connect-src`/`media-src` for SFU/TURN endpoints, bundle-size budget for client SDK, Docker/pod image changes if self-hosting SFU/TURN.

## 3. Why it cannot be completed without external SFU/TURN/dependency approval

1. **No SFU/TURN asset exists.** Pod has no SFU/TURN process, binary, listener, media port, or credentials; GitHub secrets have none. A code-only change cannot conjure a working media relay.
2. **No approved vendor/region/contract.** Managed vs self-hosted choice, India-appropriate region, DPA/DPIA/data-flow review, license/security review, and budget are all `blocked_external` (`docs/diya-voice-plan.md`, O-01/O-05/O-10).
3. **No approved dependency/lockfile change.** No LiveKit/mediasoup/wrtc/werift/janus package is installed or in the lockfile. Adding one requires dependency approval, audit review, lockfile update, CI/deploy validation, and bundle/CSP review; B-05 is docs-only and cannot change code/deps.
4. **No port/TLS/DNS/firewall provisioning.** WebRTC needs public reachable signaling and TURN/media ports; current pod only exposes app/gate and cloudflared sockets. Opening ports is an operator/SRE infrastructure change.
5. **No security review of the token/signaling/media path.** The existing WS token/Origin/revocation controls are reviewed for WS; an SFU token issuer and TURN credential endpoint need separate security review (O-06).
6. **No acceptance evidence.** Real ICE/TURN/SFU behavior cannot be tested without assets; claiming completion with mocks/fakes would violate the tracker ground rule ("never fake accounts, credentials, ... hardware, or external approvals").
7. **Existing lane already works.** The WebSocket lane is implemented/tested and remains the realtime transport; the overlay uses the chat-backed HTTP path. WebRTC is an optimization/primary target, not a prerequisite for current voice functionality.

## 4. Minimal safe implementation plan (only after approvals/assets exist)

### Phase 0 — External prerequisites (must complete first)

- [ ] O-01/V-32: choose managed LiveKit Cloud vs self-hosted SFU (or other); document decision.
- [ ] O-05: DPIA/ROPA + DPA for SFU/TURN vendor; privacy notice updated for media path; DPO/grievance officer appointed.
- [ ] O-06: security review plan for short-lived SFU token, TURN credentials, signaling auth, room isolation, revocation/one-session.
- [ ] O-10: approved SFU/TURN + provider budget/spend ceiling.
- [ ] Provision SFU/TURN in approved region; DNS/TLS; open approved ports; store secrets in pod secret store (names only in docs); confirm no recording/retention by default.
- [ ] O-09: monitoring/alerting destination ready for SFU/WebRTC metrics.

### Phase 1 — Repo/config preparation (smallest diff)

- [ ] Add chosen SDK dependency on a branch with pinned version + lockfile; run dependency/security review and CI audit gate.
- [ ] Add config levers (default preserves current behavior): `voice.webrtc=false`, SFU URL/region, token TTL, room prefix, TURN URL/TTL, fallback policy; never expose provider secrets or model ids to client.
- [ ] Add env key placeholders in `.env.example` (names only) and pod secret setup procedure; no secrets in repo.

### Phase 2 — Token + signaling endpoint

- [ ] Add authenticated `POST /api/voice/webrtc/token` (or equivalent) gated by app JWT + `voice.webrtc` flag + caps/quota/entitlement; returns short-lived SFU token + room/session binding, no long-lived JWT in URL.
- [ ] Enforce expiry/revocation, one-session eviction, Origin allowlist, rate limits, tenant/user binding; audit/log without tokens.
- [ ] Add TURN credential issuance if self-hosted TURN (ephemeral credentials, short TTL, server-side secret).
- [ ] Reuse existing session/metering/cost-ledger hooks; emit metrics for token issuance/denials.

### Phase 3 — Client WebRTC transport behind flag

- [ ] Implement `VoiceWebRtc` transport adapter using native `RTCPeerConnection` (or chosen SDK) behind `voice.webrtc`; keep existing WS transport untouched as default/fallback.
- [ ] Implement getUserMedia, ICE (STUN/TURN), offer/answer/candidate signaling, remote audio playback/autoplay unlock, mute/PTT/device change/track-ended, visibility teardown/wake lock.
- [ ] Implement automatic fallback to WS on negotiation failure/SFU unavailable/ICE failure; preserve session/transcript/tool/HITL behavior via existing turn controller.
- [ ] Add client tests for fallback, token refresh/expiry, cleanup, no-audio-retention logging.

### Phase 4 — Server media bridge

- [ ] Bridge SFU audio to existing STT ladder and TTS output to SFU track/agent; preserve turn orchestrator, barge-in (`start-of-turn`/epoch gating), ordered TTS, playback-drained.
- [ ] Keep visual turns on existing consent/limits/sanitization path (or data channel only after separate security review); no raw audio retention; redacted logs/metrics.
- [ ] Ensure caps/metering/cost ledger apply identically to WS (active-time accounting, one-session eviction, spend ceiling/anomaly).
- [ ] Add SFU/WebRTC metrics: negotiation success, ICE/TURN relay ratio, connect time, jitter/loss, reconnect, fallback count, audio gaps.

### Phase 5 — Verification, soak, staged rollout

- [ ] Run acceptance tests in §6 on staging with real SFU/TURN (including forced TURN relay and network impairment).
- [ ] Run load/soak (concurrent sessions, reconnect storms, SFU restart, TURN outage, Redis failover) and record latency/error SLOs.
- [ ] Red-team checklist (10 items) + visual/tool review evidence; legal/privacy notice live.
- [ ] Enable `voice.webrtc` per organization only after sign-off; keep `voice.realtime=true`; monitor dashboards/alerts; rollback on any gate failure.

## 5. Fallback / rollback note

- **Default stays WS/chat-backed:** `voice.webrtc=false`, `voice.realtime=true`. Current overlay uses chat-backed HTTP (STT→chat/tools→TTS); WS `/api/voice/realtime` is the realtime fallback transport. No user-visible change until flag flip.
- **Runtime fallback:** client must automatically fall back to WS if WebRTC negotiation fails, SFU/TURN is unreachable, or ICE fails; active WS sessions must be unaffected by SFU incidents.
- **Rollback:** write `voice.webrtc=false` via `PUT /api/flags/:key` or config/DB override (single flag write) to disable the WebRTC lane; keep `voice.realtime=true`; if the WS lane itself is unhealthy, `voice.realtime=false` disables it. Disable/rotate SFU/TURN credentials if compromised. Deploy rollback uses existing blue/green slot procedure (`docs/reliability-runbook.md` §4) with no data migration required for the transport flag.
- **Data/consent rollback:** keep existing no-raw-audio-retention and visual consent behavior; if SFU vendor changes, re-run DPIA/notice/DPA review before re-enabling.

## 6. Acceptance tests required once SFU/TURN assets exist

| ID   | Test                                     | Pass criteria / evidence                                                                                                                                                                                                                           |
| ---- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W-01 | Token auth/expiry/revocation/one-session | Unauthenticated/expired/revoked token rejected; second session evicts first; token TTL short; no token in logs/URL; unit + integration evidence                                                                                                    |
| W-02 | Origin/CORS/CSRF/signaling auth          | Disallowed Origin rejected; allowed origin works; signaling requires valid app session + voice flag; headers/CSP updated; test evidence                                                                                                            |
| W-03 | ICE/TURN forced relay                    | With host/srflx blocked, connection succeeds via TURN (UDP and TLS/TCP); TURN credentials expire; no open relay; firewall evidence                                                                                                                 |
| W-04 | Audio round-trip                         | Mic audio reaches STT; TTS audio returns to client with correct sample rate/format; no raw audio persisted; transcript only as chat message                                                                                                        |
| W-05 | Barge-in                                 | User interruption stops assistant audio; p95 stop latency <=200ms target (measure/record); no stale assistant audio after interrupt                                                                                                                |
| W-06 | Automatic WS fallback                    | Kill/deny SFU/TURN or force negotiation failure; client falls back to `/api/voice/realtime` within agreed timeout; transcript/tool/HITL flow continues; no duplicate turns                                                                         |
| W-07 | Reconnect/resume                         | Network handoff/ICE restart/reconnect resumes session (`sid`/resume) or cleanly restarts; no orphan sessions; one-session eviction works                                                                                                           |
| W-08 | Metering/caps/cost parity                | Daily minutes/caps, Redis active-time lease, one-session, cost ledger/spend ceiling match WS behavior; cap denial error code                                                                                                                       |
| W-09 | Privacy/logging                          | No raw audio/PCM/token/transcript in logs/metrics labels; redaction test; retention/recording off confirmed with SFU vendor/config                                                                                                                 |
| W-10 | Visual/security                          | Visual consent required, blur/pause/stop works, frame limits/rate limits enforced, prompt-injection red-team cases blocked; `voice.tools` disabled or tool auth/HITL tests pass                                                                    |
| W-11 | Latency targets                          | Measure p50/p95 first-audio and stage latencies under wifi/mobile-4g/weak-3g profiles; compare against agreed targets (prior report targets p50 <=800ms / p95 <=1.5s first audio; plan harness firstAudioMs 1200ms — confirm/record chosen target) |
| W-12 | Load/soak                                | Concurrent-session soak (duration/target agreed with SRE), SFU restart, TURN outage, Redis failover, reconnect storm; error rate/memory/FD/CPU stable; evidence recorded                                                                           |
| W-13 | Device/browser matrix                    | iOS Safari/PWA, Android Chrome/TWA, desktop Chromium/Firefox/Safari, Bluetooth/headset, mic deny/revoke, camera/screen consent; physical-device QA evidence                                                                                        |
| W-14 | Rollback drill                           | Flip `voice.webrtc=false`; new sessions use WS/chat path; active sessions behave per documented policy; dashboards/alerts confirm; restore flag after drill                                                                                        |
| W-15 | Dependency/security gate                 | Pinned SDK/lockfile audit passes agreed policy; SBOM/license check; no known critical/high blockers; security review sign-off (O-06)                                                                                                               |

## 7. Honest limits of this assessment

- This is a read-only feasibility/evidence document; no WebRTC code, SDK, SFU, TURN, port, credential, DPA, or budget was added.
- Exact port numbers, SDK choice, and latency targets depend on the SFU vendor decision (LiveKit Cloud vs self-hosted vs other) and must be confirmed during O-01/V-32.
- No live ICE/TURN/SFU test was possible; acceptance tests above are unexecuted until assets exist.
