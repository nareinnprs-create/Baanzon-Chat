# Diya Voice plan (target architecture, rollout and gates)

Status: 2026-12-30. Current lane is the Cloudflare-cascade WebSocket voice
session. WebRTC SFU, provider bake-off and optional S2S remain blocked on
external approvals (tracker V-32..V-34). This document records the target
design, decisions and gates; it does not claim blocked items are live.

## Current state (as built)

- Transport: one WebSocket per client at `/api/voice/realtime` (JSON control
  frames + raw binary PCM), attached by `api/server/services/Voice/voiceGateway.js`.
- HTTP voice routes: `/api/voice/config`, `/api/voice/stt`, `/api/voice/stt/urdu`,
  `/api/voice/tts`, `/api/voice/live/turn`, `/api/diya/turn`.
- Turn orchestrator: `packages/api/src/voice/session.ts` — mic audio in → flux
  STT → Opraiz LLM (streaming) → sentence splitter → aura TTS → playback PCM.
  Non-English output falls back to the TTS sidecar/Bhashini ladder.
- STT ladder: Deepgram flux streaming, optional Nova-3 when a single language is
  pinned, Whisper re-decode for auto language, Bhashini ULCA when configured.
- Caps: daily minutes by tier in `packages/api/src/voice/caps.ts` (free 10,
  lite 30, pro 120, enterprise 400), IST day boundary.
- Visual turns: `packages/api/src/voice/visualContext.ts` + `/api/voice/live/turn`
  (camera/screen frames, explicit consent UX owned by V1).
- Client: unified Diya overlay (header orb, `/voice` redirect to `/c/new?voice=1`,
  composer voice mode) rides the chat-backed HTTP STT -> chat/tools -> TTS path
  so every turn is persisted and tool-capable. The WebSocket protocol-v1 lane
  remains available at `/api/voice/realtime` (flag `voice.realtime`) as the
  direct/fallback realtime transport; it is not the default overlay surface yet.
- Observability and kill switches: `voice/metrics.ts` + `voiceLogger` are wired
  into `session.ts`; flags `voice.realtime`, `voice.visual`, `voice.tools` and
  per-provider switches resolve from config + DB overrides in the gateway.
- Orb TTS exemption uses a server-signed orb context token minted after the
  charged `/api/voice/stt` turn (300s), so `purpose:'orb'` is never trusted
  from the client.

## Target architecture

```text
Client (Diya orb, /voice, visual consent)
  ├─ WebRTC SFU lane (primary, flag voice.webrtc)  ── LiveKit/self-hosted + TURN
  └─ WebSocket lane (fallback, flag voice.realtime) ── /api/voice/realtime
                 │
        Voice gateway / turn orchestrator (pod, packages/api/src/voice)
          ├─ STT: flux / nova / whisper / Bhashini
          ├─ LLM: Opraiz streaming (chat bridge, tools, visual context)
          ├─ TTS: aura / Bhashini / TTS sidecar
          ├─ Caps + metering (Redis session/limits, Mongo usage)
          └─ Observability: voice/metrics.ts counters, histograms, turn traces,
                            redacted structured logs
```

## Transport decision

**WebRTC SFU primary + WebSocket fallback.** WebSocket stays the default until
the SFU lane is approved and validated; `voice.webrtc` ships `false` and
`voice.realtime` ships `true` so current behavior is preserved. Selection is
per-session via flags; fallback to WS must be automatic when WebRTC negotiation
or the SFU is unavailable.

External approvals required before enabling WebRTC (tracker V-32, O-01..O-10):

| Item                                                                        | Owner              | Status             |
| --------------------------------------------------------------------------- | ------------------ | ------------------ |
| SFU choice (managed LiveKit vs self-hosted) and vendor/procurement sign-off | Operator + product | `blocked_external` |
| TURN server infrastructure, UDP/TCP port and firewall policy on pod/edge    | Operator + SRE     | `blocked_external` |
| Short-lived WebRTC token issuer and auth review (no long-lived JWT in URL)  | Security           | `blocked_external` |
| SFU data-flow/privacy review (media path, recording off, residency)         | Legal/security     | `blocked_external` |
| Load/soak test of SFU lane on staging                                       | SRE                | `blocked_external` |

## Latency budgets (eval harness defaults)

Defined in `scripts/voice-eval.fixtures.json` and checked by
`scripts/voice-eval.mjs`. These are harness targets to tune after the provider
bake-off (V-33).

| Stage                                | Budget  |
| ------------------------------------ | ------- |
| STT final (`sttMs`)                  | 400 ms  |
| End-of-turn (`eotMs`)                | 300 ms  |
| LLM first token (`llmMs`)            | 500 ms  |
| TTS first chunk (`ttsMs`)            | 350 ms  |
| First audio to user (`firstAudioMs`) | 1200 ms |
| Drain after reply (`drainMs`)        | 800 ms  |
| Barge-in stop (`bargeInMs`)          | 200 ms  |

Network impairment profiles in the harness: `wifi`, `mobile-4g` (+40 ms,
±20 ms jitter, 0.5% loss), `weak-3g` (+150 ms, ±80 ms jitter, 3% loss),
`offline` (100% loss → 2000 ms timeout).

## Rollout and feature flags

Flags are in the closed registry `packages/data-provider/src/flags.ts` and are
resolved as ship default → `baanzon.yaml featureFlags.*` → global DB override →
organization DB override. Kill switches can be written through
`PUT /api/flags/:key` (organization admin or global owner) and read via
`GET /api/flags`.

| Flag                      | Default | Purpose                                         |
| ------------------------- | ------- | ----------------------------------------------- |
| `voice.realtime`          | `true`  | Master kill switch for the WebSocket voice lane |
| `voice.webrtc`            | `false` | WebRTC SFU lane (blocked_external)              |
| `voice.visual`            | `true`  | Visual/camera/screen turns                      |
| `voice.tools`             | `false` | Voice tool calls (not live in session yet)      |
| `voice.provider.flux`     | `true`  | Flux streaming STT                              |
| `voice.provider.nova`     | `true`  | Nova-3 STT (pinned-language path)               |
| `voice.provider.aura`     | `true`  | Aura TTS                                        |
| `voice.provider.bhashini` | `true`  | Bhashini ULCA STT/TTS                           |
| `voice.provider.opraiz`   | `true`  | Opraiz LLM                                      |
| `voice.provider.whisper`  | `true`  | Whisper auto-language re-decode                 |

Suggested rollout: (1) internal team only with `voice.webrtc=false`; (2) widen
WebSocket lane by tier while watching latency/provider errors/cap denials;
(3) enable `voice.webrtc` per organization after SFU sign-off and soak;
(4) enable `voice.tools` only after tool authorization tests and red-team gate.
Rollback is a single flag write; `voice.realtime=false` disables the WS lane.

## Observability

Module: `packages/api/src/voice/metrics.ts` (exported from `voice/index.ts`).
It is pure and dependency-injected (`now`, log sink); wired into `session.ts`
(turn stage traces, provider errors, barge-ins, cap denials, session gauge,
redacted structured logs) and exposed from the gateway.

- Counters: `voice_sessions_total`, `voice_turns_total`,
  `voice_provider_errors_total`, `voice_cap_denied_total`, `voice_barge_ins_total`.
- Histograms: `voice_turn_stage_ms` (labels include `stage` from `VOICE_TURN_STAGES`:
  `stt`, `eot`, `llm`, `tts`, `first-audio`, `drain`, `barge-in`) and
  `voice_turn_total_ms`.
- Active sessions gauge via `sessionStarted()` / `sessionEnded()` /
  `getActiveSessions()`.
- Turn trace: `metrics.startTurn({ turnId, labels })` → `mark(stage)` →
  `finish()`; `summary()` exposes per-stage durations.
- Structured logging: `createVoiceLogger(sink)` emits
  `{ ts, level, event, fields }` with sensitive keys (`transcript`, `text`,
  `token`, `authorization`, `cookie`, `secret`, `password`, `apiKey`, `audio`,
  `pcm`, `buffer`, `prompt`, `message`, `jwt`) replaced by `[redacted]`;
  `Error` values keep only `name`/`code`. Metric labels drop sensitive keys.

## Security and consent

- Auth: JWT on HTTP routes; WS upgrade uses a short-lived voice session token
  (POST `/api/voice/session-token`) offered as the WebSocket subprotocol
  `[token, 'baanzon.voice.v1']`. The server echoes only the public protocol
  marker, never the token; Origin allowlist, HS256 pinning, expiry and
  revocation rechecks are enforced on the upgrade/session.
- Client payload (`voiceClientConfig`) exposes capability and remaining quota
  only — no provider or model ids.
- Caps: daily tier minutes enforced before and during sessions; denial sends
  error code `cap`; metering/idle/atomic accounting owned by V3.
- Barge-in: stop playback immediately, send `interrupted`, emit no stale
  assistant audio after the interrupt.
- Visual: camera/screen capture only after explicit consent, revocable,
  frames not retained by default; visual turns carry their own rate limit.
- Data protection: no raw audio persistence; transcripts only as normal chat
  messages; DPDP/GDPR consent copy, retention and deletion follow
  `docs/compliance-dpdp-gdpr.md` (legal review remains external, X-15).

## Provider and DPA external dependencies

| Dependency                                     | Use                                 | External action                                                            | Status             |
| ---------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------- | ------------------ |
| Cloudflare Workers AI                          | flux STT, aura TTS, nova, whisper   | Account limits/quota approval, DPA/ROPA entry, data-residency confirmation | `blocked_external` |
| Opraiz LLM (`OPRAIZ_BASEURL`/`OPRAIZ_API_KEY`) | Streaming chat replies              | DPA and capacity/billing confirmation                                      | `blocked_external` |
| Bhashini ULCA                                  | Indic STT/TTS fallback              | Production credentials/account and DPA                                     | `blocked_external` |
| TTS sidecar (Kokoro/MMS on pod)                | Non-English TTS fallback            | Image/model pinning and pod capacity sign-off                              | `blocked_operator` |
| LiveKit / self-hosted SFU                      | WebRTC primary transport            | Vendor/procurement approval, license/security review, infra                | `blocked_external` |
| TURN infrastructure                            | NAT traversal for WebRTC            | Provisioning and firewall approval                                         | `blocked_external` |
| Legal (DPO/counsel)                            | DPIA, privacy notice, provider DPAs | Appoint DPO/grievance officer; execute DPAs; ROPA/DPIA                     | `blocked_external` |

## QA gates

1. Unit/integration: targeted jest suites for flags, voice metrics, caps,
   session and providers (`packages/api`, `packages/data-provider`).
2. Types: `npx tsc --noEmit` in `packages/api` and `packages/data-provider`.
3. Lint/format: eslint and prettier on touched files.
4. Offline eval: `node scripts/voice-eval.mjs` and
   `node --test scripts/voice-eval.test.mjs` pass.
5. Red-team checklist (`RED_TEAM_CHECKLIST`, 10 items) evidenced before
   production enablement.
6. Live probes on pod: `scripts/voice-matrix.mjs` (language/STT/TTS matrix)
   and `scripts/voice-e2e.js` (STT/TTS loop); browser/PWA device QA for mic,
   barge-in and mobile network handoff.
7. WebRTC lane: SFU soak/load test and fallback-to-WS drill before flipping
   `voice.webrtc`.

## Operator checklist

- [ ] Approve transport: LiveKit managed vs self-hosted; provision SFU + TURN;
      open UDP/TCP ports; implement short-lived token issuer (V-32).
- [ ] Complete provider bake-off and voice catalog; confirm Indic/Urdu quality
      gates and latency against the budgets above (V-33).
- [ ] Execute DPAs/DPIA and update privacy notice for voice, visual frames and
      subprocessors; appoint DPO/grievance officer (X-15).
- [x] Wire `createVoiceMetrics` / `createVoiceLogger` into `session.ts` and
      expose them from the gateway (done in code).
- [ ] Export gateway metrics to the external monitoring pipeline and configure
      alerting for provider errors, cap denials, active sessions and latency
      SLOs (operator/SRE item; external dashboard credentials required).
- [ ] Keep defaults until rollout: `voice.realtime=true`, `voice.webrtc=false`,
      `voice.visual=true`, `voice.tools=false`; use `baanzon.yaml featureFlags`
      or `PUT /api/flags/:key` for staged enablement and rollback.
- [ ] Run `node scripts/voice-eval.mjs`, `node --test scripts/voice-eval.test.mjs`,
      targeted jest, `tsc --noEmit`, eslint and prettier before release.
- [ ] Run live `scripts/voice-matrix.mjs` and `scripts/voice-e2e.js` on pod;
      record results and red-team evidence.
- [ ] After SFU approval: soak test, then enable `voice.webrtc` per org and
      verify automatic fallback to WebSocket.
