# Baanzon Chat — Diya Voice External Blockers Audit (2027-01-01)

- **Audit date:** 2027-01-01 (+08:00)
- **Repo:** `C:\Users\manag\Baanzon Chat\BaanzonChat` — branch `b1`, HEAD `4b3230835`
- **Workstream:** B-05 (external/operator evidence + WebRTC feasibility). Read-only audit; no code, config, credential, legal, provider, or infrastructure changes were made.
- **Scope:** V-32, V-33, V-34 and O-01..O-10 from `DIYA-VOICE-BLOCKED-COMPLETION-TRACKER-2027-01-01.md` and `DIYA-VOICE-EXECUTION-REPORT-2026-12-30.md`.
- **Honest status:** **No SFU/TURN, provider account/DPA, legal/DPO sign-off, security review sign-off, brand sign-off, app-store approval, external monitoring approval, or budget approval exists.** Nothing below is claimed approved or complete.

## Status legend

| Status             | Meaning                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `blocked_external` | Requires a third-party account, contract, credential, vendor, legal/DPO action, store account, or physical device outside this repo/pod. |
| `blocked_operator` | Requires an internal operator/product/security/finance decision or action; not a code task.                                              |
| `ready_in_repo`    | Code/config/docs that exist and are usable as the starting point; does not imply the external gate is met.                               |
| `partial`          | Some code or evidence exists, but the item is not complete.                                                                              |

## 1. Read-only evidence snapshot (2027-01-01)

### 1.1 Pod environment — key names only (no values read/printed)

Both slots (`/workspace/baanzon/.env` and `/workspace/baanzon-next/.env`) were inspected with key-name extraction only.

Provider/voice-relevant keys present in **both** pod slots:

- `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `CF_TOKEN` (Cloudflare)
- `OPRAIZ_API_KEY`, `OPRAIZ_BASEURL` (Opraiz gateway)

Other non-voice keys present include `RAG_EMBEDDING_API_KEY`, `RAG_EMBEDDING_API_URL`, `RAG_EMBEDDING_MODEL`, `RAG_EMBEDDING_DIMENSION`, `CRW_API_KEY`, `CRW_API_URL`, `DODO_API_KEY`, `DODO_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SEARXNG_INSTANCE_URL`, `METRICS_SECRET`, `REDIS_URI`, `MONGO_URI`, `TUNNEL_TOKEN`, `VAPID_*`, `EMAIL_*`, `JWT_*`, `CREDS_*`, `CHAT_FIRST_APPROVAL_SECRET`, `CONNECTORS_STATE_SECRET`, `ACCOUNTING_WEBHOOK_SECRET`, `OPS_SUMMARY_KEY`, `USER_EXPORT_DIR`, `MCP_CATALOG_REMOTE_TRUST_POLICY`, `USE_REDIS`, `USE_REDIS_STREAMS`.

Voice/provider keys **absent from both pod slots**:

- No `BHASHINI_*`, `SARVAM_*`, `AZURE_*` (no Azure OpenAI/Speech/Search keys on pod), `LIVEKIT_*`, `TURN_*`, `OPENAI_*`, `GEMINI_*`, `DEEPGRAM_*`, `ELEVEN_*`, `STT_*`, `TTS_*`, `VOICE_*` keys.
- No `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`, or SFU/TURN secrets of any kind.

> Note: the local developer checkout `BaanzonChat/.env` contains local-only keys such as `OPENAI_API_KEY`, `STT_API_KEY`, `TTS_API_KEY`, `AZURE_AI_SEARCH_*`, `AZURE_STORAGE_*`. That file is **not** the pod config and was not treated as pod evidence. It does not change the pod findings above.

### 1.2 GitHub Actions secret names (authenticated `gh secret list`; names only)

Present: `POD_SSH_HOST`, `POD_SSH_KEY`, `POD_SSH_PORT`, `RESCUE_DODO_API_KEY`, `RESCUE_OPRAIZ_API_KEY`, `RESCUE_OPRAIZ_BASEURL`.

Absent: any provider, LiveKit/SFU, TURN, Bhashini, Sarvam, Azure Speech, OpenAI, Gemini, Deepgram, or ElevenLabs secret. CI cannot inject provider/SFU credentials today.

### 1.3 Pod runtime, listening ports, binaries, node modules (read-only)

- Listening TCP: `3090` (active app slot), `3080` (gate), `6379` (Redis on `127.0.0.1`), `27017` (Mongo on `127.0.0.1`), `7700` (Meilisearch), `8888` (gunicorn), `8471` (voice-tts sidecar `python3.12 /workspace/voice-tts/server.py --port 8471`), `9091`/`3001`/`8081`/`8001`/`7270`/`7861` (nginx), `22` (sshd), `20241`/cloudflared internals.
- Listening UDP: only `cloudflared` sockets and Docker DNS (`127.0.0.11`). No WebRTC media relay range.
- No listener on LiveKit defaults (`7880`/`7881`) or TURN defaults (`3478`/`5349`); no TURN/TLS media listener found.
- Binaries: `livekit-server`, `coturn`/`turnserver`, `mediasoup`, `janus` — **none found** on the pod.
- Node modules in both slots: no `@livekit`, `livekit-server-sdk`, `livekit-client`, `mediasoup`, `wrtc` in `/workspace/baanzon/node_modules` or `/workspace/baanzon-next/node_modules`.
- Voice process on pod: only the local TTS sidecar on `:8471`; no SFU, TURN, or WebRTC agent process.

### 1.4 Repo dependencies and lockfile

- `package.json` / `package-lock.json`: **zero matches** for `livekit`, `@livekit/*`, `livekit-server-sdk`, `livekit-client`, `mediasoup`, `wrtc`, `werift`, `janus-gateway`.
- `node_modules`: `@livekit`, `livekit-server-sdk`, `livekit-client`, `mediasoup`, `wrtc`, `werift`, `janus-gateway` are **not installed**.
- Existing transport dependency is `ws` (root `package.json` override `ws@^8.23.1`), used by the WebSocket voice gateway.
- Client has `react-speech-recognition` and browser-native `AudioContext`/`MediaRecorder`/`getUserMedia` usage; there is no WebRTC SDK or `RTCPeerConnection` wrapper in the voice client.
- Adding any SFU/WebRTC SDK would be a new dependency + lockfile change requiring dependency/security review (the repo already carries open upstream `npm audit` advisories tracked separately in `docs/external-items-report-2026-12-30.md` X-13 and `docs/dependency-audit-2026-12-29.md`).

### 1.5 Code references to WebRTC/SFU

- `packages/data-provider/src/flags.ts`: `voice.webrtc` is registered with default `false`; `voice.realtime` default `true`; `voice.visual` default `true`; `voice.tools` default `false`.
- `packages/api/src/voice/**`: no matches for `webrtc`, `livekit`, `RTCPeerConnection`, `sfu`, or TURN server implementation.
- `client/src/components/Voice/**`: no WebRTC/RTCPeerConnection/LiveKit implementation (only an unrelated test name containing "passes through").
- `api/server/services/Voice/voiceGateway.js`: WebSocket-only gateway (`ws` upgrade, subprotocol `[token, 'baanzon.voice.v1']`, Origin allowlist, token verification/revocation, Redis limiter, resume store, metrics/logger). It does not create WebRTC rooms or issue SFU tokens.
- `docs/diya-voice-plan.md` documents the target WebRTC lane as `blocked_external` and keeps `voice.webrtc=false`; rollout requires SFU approval and soak first.

### 1.6 Existing legal/privacy/compliance evidence

- `docs/compliance-dpdp-gdpr.md` (status date 2026-12-26): explicitly **NOT CERTIFIED**; no appointed DPO or grievance officer recorded; no subprocessor DPAs stored in repo; DPIA/ROPA gaps; no consent ledger/withdrawal UI; no age gate/parental consent; data-residency flag is a stored preference, not physical routing; open items §9 and S-15 operator/legal plan.
- `api/server/privacy.html`: has a **Voice input** section stating microphone audio is streamed while voice mode is active, processed in real time for transcription/spoken reply, audio itself is not stored, transcript becomes part of the conversation; microphone permission requested on voice use and revocable; on-screen indicator while mic is in use. It does **not** currently list voice/visual subprocessors (Cloudflare, Deepgram, Opraiz, Bhashini, LiveKit/TURN, etc.), camera/screen visual-frame processing, QA recording, DPO/grievance contact, or voice-specific retention/consent details.
- `docs/external-items-report-2026-12-30.md`: X-13 dependency audit open; X-15 legal/compliance/pentest blocked; X-16 native signing/stores/physical QA blocked; X-17 external monitoring/load soak partial/blocked; X-19 passkeys blocked.
- `docs/diya-voice-plan.md` §Provider and DPA external dependencies lists Cloudflare Workers AI, Opraiz LLM, Bhashini ULCA, TTS sidecar, LiveKit/self-hosted SFU, TURN, and Legal/DPO/counsel as `blocked_external`/`blocked_operator`.
- `docs/voice-eval.md`: 17 offline fixtures and 10 manual `RED_TEAM_CHECKLIST` items; latency budgets are harness targets, not measured SLOs; live provider/language checks require pod probes (`scripts/voice-matrix.mjs`, `scripts/voice-e2e.js`).

## 2. Blocked item audit

| ID          | Item                                            | Status                                  | Owner                                       |
| ----------- | ----------------------------------------------- | --------------------------------------- | ------------------------------------------- |
| V-32 / O-01 | WebRTC SFU + TURN                               | `blocked_external`                      | Operator + Product + SRE + Security + Legal |
| V-33 / O-02 | Provider bake-off / Indic-Urdu quality / DPAs   | `blocked_external`                      | Product + Legal/Procurement + Voice Eng     |
| V-34 / O-03 | Optional speech-to-speech lane                  | `blocked_external`                      | Product + Legal + Eng                       |
| O-04        | Billing/pricing model                           | `blocked_operator`                      | Product + Finance                           |
| O-05        | Legal/privacy (DPIA/DPO/DPAs/notices)           | `blocked_external`                      | Legal/DPO + Operator                        |
| O-06        | Security review (tokens/tools/visual injection) | `blocked_operator` / `blocked_external` | Security + Eng                              |
| O-07        | Brand/product sign-off                          | `blocked_operator`                      | Brand + Product                             |
| O-08        | Mobile/app stores/background audio              | `blocked_external`                      | Mobile/Release + Product + Legal            |
| O-09        | SRE monitoring/soak                             | `blocked_external` / `blocked_operator` | SRE + Operator                              |
| O-10        | Provider/voice budget                           | `blocked_operator`                      | Finance + Product + Eng                     |

### V-32 / O-01 — WebRTC SFU + TURN

- **Status:** `blocked_external`.
- **Evidence:** Pod env has only Cloudflare/Opraiz credentials; no `LIVEKIT_*`/`TURN_*` keys. Pod has no `livekit-server`/`coturn`/`turnserver`/`mediasoup`/`janus` binary, no SFU/TURN process, no `7880`/`7881`/`3478`/`5349` listener, no WebRTC UDP media range; only `cloudflared` UDP sockets. Both slot `node_modules` lack LiveKit/mediasoup/wrtc; repo lockfile has zero livekit/mediasoup/wrtc/werift/janus matches. `voice.webrtc` exists only as a flag defaulting `false`; no `RTCPeerConnection`/LiveKit/SFU code in `packages/api/src/voice` or `client/src/components/Voice`. `api/server/services/Voice/voiceGateway.js` is WebSocket-only. `docs/diya-voice-plan.md` lists SFU choice, TURN, token issuer, privacy review, and staging soak as `blocked_external`.
- **Exact missing asset/action:**
  1. Operator/product decision: managed LiveKit Cloud vs self-hosted SFU (or other vendor), with license/security review.
  2. Procurement/contract + DPA/DPIA/data-flow review for SFU/TURN (media path, recording off, India-appropriate region, residency).
  3. Provision SFU and TURN infrastructure; DNS/TLS certificates; public IP(s); open approved UDP/TCP ports (vendor-specific: e.g. signaling/TLS and TURN 3478/5349 + media relay range) on pod/edge/firewall/cloudflared ingress.
  4. SFU/TURN credentials or API keys stored as pod secrets (names only; never client-exposed).
  5. Budget approval for SFU/TURN (see O-10).
  6. Security review of short-lived WebRTC token issuer/auth/room mapping (no long-lived JWT in URL).
  7. Staging load/soak and fallback-to-WS drill before flipping `voice.webrtc` per org.
- **Code ready:** WS realtime lane (protocol v1, session-token auth, subprotocol, Origin allowlist, revocation/expiry, Redis limiter/lease/metering, resume, barge-in, ordered TTS, metrics/redacted logger), flags `voice.realtime=true`/`voice.webrtc=false`, `voice.visual`, per-provider switches, offline eval harness, rollout/rollback doc.
- **Code not ready:** WebRTC client transport, SFU room/token issuance endpoint, SFU agent/media bridge to STT/TTS pipeline, TURN credential issuance, WebRTC signaling/ICE handling, SFU metrics/load tests, automatic WebRTC→WS fallback implementation. See `docs/diya-voice-webrtc-feasibility-2027-01-01.md`.

### V-33 / O-02 — Provider bake-off / Indic-Urdu quality / DPAs

- **Status:** `blocked_external`.
- **Evidence:** Pod has only `CF_ACCOUNT_ID`/`CF_API_TOKEN` (Cloudflare Workers AI: defaults `@cf/deepgram/flux` STT, `@cf/deepgram/aura-1` TTS, Nova/Whisper models) and `OPRAIZ_API_KEY`/`OPRAIZ_BASEURL` (Opraiz LLM gateway). No Bhashini, Sarvam, Azure, OpenAI, Gemini, Deepgram-direct, or ElevenLabs keys on pod or in GitHub secrets. Local TTS sidecar runs on pod `:8471` (Kokoro/MMS path per plan doc). Code adapters exist for flux/nova/whisper/aura/Bhashini (`packages/api/src/voice/providers/*`), Bhashini is fail-closed/unconfigured without env keys, and `docs/voice-eval.md` says fixtures are synthetic and latency targets are unmeasured. No provider DPAs or invoices are stored in repo (`docs/compliance-dpdp-gdpr.md` §5/§9).
- **Exact missing asset/action:**
  1. Procure accounts/credentials for the candidate providers to compare (e.g. Sarvam, Azure Speech, Google/Vertex, Bhashini ULCA, Deepgram direct, ElevenLabs) as decided by product; store only in pod secret store.
  2. Execute DPAs/subprocessor terms with each enabled STT/TTS/LLM/vision provider and Cloudflare/Opraiz; confirm retention/no-training, region, quota, and breach terms.
  3. Run listening/WER/character-error and latency gates per candidate launch language (currently referenced: en/hi/ta/bn/mr/ur) using real audio and the pod probes `scripts/voice-matrix.mjs` and `scripts/voice-e2e.js`; record pass/fail per language/provider.
  4. Confirm provider quotas/limits and pricing; re-baseline cost model against invoices (see O-10).
  5. Product/content sign-off of launch language list, voices/timbres, and fallback behavior for unsupported languages/Urdu.
- **Code ready:** Provider adapters for flux streaming STT, Nova-3, Whisper re-decode, Aura TTS, Bhashini ULCA STT/TTS; ordered non-English TTS ladder; timeouts/AbortSignals; Bhashini TTL/negative cache; provider liveness/cancel; voice config levers; per-provider flags; offline eval harness (17 fixtures/10 tests); live matrix/e2e scripts exist; visual turn model chain.
- **Code not ready:** No production credentials for non-Cloudflare/Opraiz providers; no DPA/vendor approval; no measured WER/listening results or provider bake-off report; no confirmed launch-language/provider matrix; provider pricing/quota unverified; TTS sidecar model pinning/capacity sign-off is `blocked_operator` per plan.

### V-34 / O-03 — Optional speech-to-speech lane

- **Status:** `blocked_external`.
- **Evidence:** No S2S provider key on pod or GitHub secrets (`OPENAI_*`, `GEMINI_*` absent on pod); no S2S provider adapter/code path in `packages/api/src/voice`; no budget/DPA/security review for direct audio-to-audio provider; `docs/diya-voice-plan.md` marks S2S as optional/blocked.
- **Exact missing asset/action:**
  1. Choose whether to pursue S2S at all (optional phase) and which provider (e.g. OpenAI Realtime, Gemini Live, or equivalent) after DPA/DPIA/security review.
  2. Procure provider key, quota, and budget; confirm region/data-flow and retention/no-training terms.
  3. Run quality/latency comparison against the cascade (STT→LLM→TTS) per launch language; decide go/no-go.
  4. If go: implement provider adapter, token/auth, audio transport, metering/cost model, and fallback to cascade/WS; re-run red-team checklist.
- **Code ready:** Existing cascade/WS lane and provider abstraction patterns are reusable; no S2S-specific code.
- **Code not ready:** S2S adapter, auth/token flow, audio bridge/metering/cost ledger integration, latency/quality evidence, fallback.

### O-04 — Billing/pricing model

- **Status:** `blocked_operator`.
- **Evidence:** `packages/api/src/voice/caps.ts` defines daily tier minutes (`free: 10`, `lite: 30`, `pro: 120`, `enterprise: 400`) and separate tier values; `packages/api/src/voice/config.ts` defines `providerSpendCeilingUsd: 50` and `anomalyThresholdUsd: 5` defaults; `costLedger.ts` estimates per-turn provider spend and emits daily-ceiling/turn anomaly hooks. `docs/india-billing-compliance.md` describes plans/credits but has no approved voice pricing/margin model; no voice price book or finance approval in repo.
- **Exact missing asset/action:**
  1. Product/finance approval of voice billing model: monthly voice pool, premium tier, overage/credit consumption, or add-on, with margin floor.
  2. Map tier minutes/caps to paid plans and GST/tax/invoice treatment (including free credits) with finance/CA.
  3. Publish pricing/terms copy after legal/brand review; align `baanzon.yaml`/flags and caps to approved values.
- **Code ready:** Daily caps per tier, metering/Redis active-time accounting, per-turn cost ledger, spend ceiling/anomaly hooks, quota denial error code, `/api/voice/config` capability+remaining quota payload.
- **Code not ready:** Approved price book/margin model, final tier-to-plan mapping, invoice/GST treatment for voice, public pricing copy.

### O-05 — Legal/privacy (DPIA/DPO/DPAs/notices)

- **Status:** `blocked_external`.
- **Evidence:** `docs/compliance-dpdp-gdpr.md` states **NOT CERTIFIED**, no DPO/grievance officer, no DPAs stored, DPIA/ROPA gaps, no consent ledger/withdrawal UI, no age gate/parental consent, residency flag not enforced. `api/server/privacy.html` covers voice mic streaming/transcript/no-audio-retention but lacks voice subprocessor list, camera/screen visual-frame disclosure, QA recording disclosure, DPO/grievance contact, and voice-specific retention/consent versioning. `docs/diya-voice-plan.md` says legal/DPO/counsel and provider DPAs are external.
- **Exact missing asset/action:**
  1. Appoint named DPO/grievance officer (and EU representative if applicable); publish contact in `/privacy`/`/terms`.
  2. Counsel review and dated DPIA + ROPA covering voice audio, transcripts, camera/screen visual frames, QA recordings (if any), provider/SFU/TURN transfers, logs/metrics, retention, and cross-border transfers.
  3. Execute DPAs with Runpod, Cloudflare (Workers AI/R2/fronting), Opraiz/model providers, enabled STT/TTS/LLM/vision providers, SFU/TURN vendor, ZeptoMail, Dodo, and any connectors; keep signed copies in operator contract store.
  4. Update privacy notice/terms for voice, visual/camera/screen, subprocessors, retention, consent/withdrawal, grievance, and 7-day backup lag; add consent ledger/versioning and children/age-gate handling or explicitly restrict minors.
  5. Enforce or stop claiming India-only residency; record breach-notification procedure/owner and run tabletop.
- **Code ready:** Visual consent sheet/blur/pause/stop/thumbnails; no raw audio persistence by default; transcripts persisted as normal chat messages; visual frames retention `none`/`session` options and consent validation; redacted structured voice logs; per-tenant visual rate limits; DPO/legal action plan in compliance doc.
- **Code not ready:** Legal documents/DPO appointment/DPA execution; updated privacy/terms content; consent ledger/withdrawal UI and age gate (repo-wide gaps per compliance doc); physical residency enforcement.

### O-06 — Security review (voice tokens/tools/visual prompt injection)

- **Status:** `blocked_operator` / `blocked_external` (review/red-team evidence not signed off).
- **Evidence:** `packages/api/src/voice/tokens.ts`: HS256-pinned voice session token default TTL 120s (`scope: 'voice'`) and context token default TTL 60s (`scope: 'voice-context'`, purposes `orb`/`scribe`/`read-aloud`); tokens require `exp`; `voiceGateway.js` validates Origin allowlist, parses `[token, 'baanzon.voice.v1']` without echoing token, verifies/revokes, uses Redis connect limiter/resume store. Visual path (`visualContext.ts`) validates frame size/type/dimensions, requires consent, sanitizes text, uses `VISUAL_SYSTEM_PROMPT` treating screen/web/OCR text as untrusted content and forbidding instruction following/role change, and enforces per-tenant rate limits. `voice.tools` defaults `false`; prior report states WS session does not call chat tools (tools work through chat-backed overlay path). `docs/voice-eval.md` lists 10 manual `RED_TEAM_CHECKLIST` items not automated. No signed security review, red-team evidence, or pentest report exists; `docs/external-items-report-2026-12-30.md` X-15/X-17 remain open.
- **Exact missing asset/action:**
  1. Security review of voice session/context token issuance, storage, subprotocol handling, expiry/revocation, one-session eviction, Origin allowlist, and SFU token design once V-32 is chosen (no long-lived JWT in URL).
  2. Tool authorization review for `voice.tools`: least-privilege tool allowlist, HITL approve/deny replay protection, confused-deputy/tenant checks, audit logging; WS tool parity is not implemented today.
  3. Prompt-injection threat model/red-team for visual (camera/screen/web/OCR) and audio/transcript inputs, including exfiltration, consent bypass, and unsafe action approval; record evidence for the 10 red-team items.
  4. External pentest scope/engagement and retest letter (X-15) if relying on security claims; do not claim "pentested" until report received and highs remediated.
- **Code ready:** Short-lived voice/context tokens, HS256 pin, expiry/revocation rechecks, Origin allowlist, non-secret subprotocol echo, Redis connect limiter/session registry/one-session eviction, visual frame validation/consent/sanitization/system prompt, redacted logger, cost/spend hooks, offline eval harness with `RED_TEAM_CHECKLIST`.
- **Code not ready:** Signed security review/red-team evidence; WS tool-calling parity and tool permission tests; SFU token issuer review (depends on V-32); pentest.

### O-07 — Brand/product sign-off

- **Status:** `blocked_operator`.
- **Evidence:** `brand/` contains brand kit/guidelines/validation checklist; PWA/TWA shortcuts use `/voice` labelled "Talk to Diya" (`docs/pwa-release-checklist.md`); client voice labels/UI use Diya orb/voice copy; `VOICE_STYLE` in `packages/api/src/voice/config.ts` calls the assistant "Baanzon" (voice style prompt) while product surface is Diya — needs brand/product confirmation. `VOICE_SPEAKERS` uses generic labels "Voice 1..6" with provider speaker ids internal; no approved default voice/timbre, persona, or launch-language list recorded.
- **Exact missing asset/action:**
  1. Brand/product decision on Diya persona vs voice style prompt naming ("Baanzon" vs "Diya"), default timbre/voice, pronunciation of Diya/Baanzon, and default mode/captions.
  2. Approve launch language list and localized copy (en/hi/ta/bn/mr/ur candidates; confirm final set and fallback behavior).
  3. Approve marketing/launch language with legal guardrails: no "data stays in India" until residency enforced; no "certified/pentested/DPO appointed" claims; no unverified latency/SLO claims; disclose voice/visual processing accurately.
  4. Review app-store/PWA listing copy, screenshots, and voice/visual permission descriptions.
- **Code ready:** Diya orb/overlay, `/voice` route, header orb, composer voice mode, localized labels/languages, fixed TTS voice selection, PWA/TWA shortcut to `/voice`, visual consent UI.
- **Code not ready:** Approved brand/persona/timbre decision, final launch-language sign-off, approved marketing/store copy.

### O-08 — Mobile/app stores/background audio

- **Status:** `blocked_external`.
- **Evidence:** `docs/native-release-readiness.md`: A1 Android TWA AAB exists/ready to upload but Play Console upload pending; A2 iOS/Expo partial/external (Expo WebView scaffold, FCM/APNs/signing/store accounts external); A7 store accounts external; A8 physical-device QA external (camera/mic/voice). `docs/pwa-release-checklist.md`: PWA manifest/TWA shortcuts include `/voice` "Talk to Diya"; device verification for install/share/shortcuts still manual. `mobile/app.json`: `UIBackgroundModes` only `remote-notification`; Android permission includes `RECORD_AUDIO`; no background-audio mode/foreground service/media session found. Voice UI uses wake lock and visibility teardown (`VoicePanel.tsx`/`VoiceRealtime.tsx`); no background audio playback implementation or store entitlement found.
- **Exact missing asset/action:**
  1. Decide product policy: voice sessions run only in foreground/visible tab (current behavior) vs background audio. If background audio is required, implement platform-specific support (iOS `UIBackgroundModes` audio + justification, Android foreground service/media session/notification, PWA limitations) and get store policy review; otherwise document "no background audio" in listing/help.
  2. Provision Play Console/App Store Connect accounts, signing keys/certs, store listings, privacy/data-safety declarations for microphone/camera/screen/voice, and upload builds (A1/A2/A7).
  3. Run physical-device QA matrix: iOS Safari/PWA, Android Chrome/TWA, Bluetooth/headset, mic permission deny/revoke, camera/screen consent, network handoff, barge-in, background/visibility teardown; record evidence (A8).
  4. Store review/release approval; update assetlinks/store metadata as needed.
- **Code ready:** PWA manifest/SW/install prompt/shortcuts (`/voice`), Android TWA scaffold/AAB, iOS/Expo scaffold + permissions, wake lock/visibility teardown/autoplay suppression, device picker/track-ended handling, visual consent sheet.
- **Code not ready:** Store accounts/submissions/approvals; background-audio support or documented no-background-audio decision; physical-device QA evidence; store privacy/data-safety filings.

### O-09 — SRE monitoring/soak

- **Status:** `blocked_external` / `blocked_operator`.
- **Evidence:** Voice metrics/logger wired (`packages/api/src/voice/metrics.ts`, `session.ts`): counters `voice_sessions_total`, `voice_turns_total`, `voice_provider_errors_total`, `voice_cap_denied_total`, `voice_barge_ins_total`; histograms `voice_turn_stage_ms` (stt/eot/llm/tts/first-audio/drain/barge-in), `voice_turn_total_ms`; active sessions gauge; turn trace; redacted logger. Pod env has `METRICS_SECRET`; `/metrics` is bearer-gated and fail-closed. `docs/security-observability.md` is an alert-as-code/operator spec (rules for readyz/5xx/auth/rate-limit/metrics scrape/redis/uploads); `docs/reliability-runbook.md` says no hosted Grafana/Datadog stack in repo, external Prometheus/Cloudflare worker scraping needed, no public status page wired, uptime-monitor uses ZeptoMail/ALERT_EMAIL. No evidence of external scraper/alert routing configured, synthetic alert run, or WS/SFU load/soak results. `docs/diya-voice-execution-report-2026-12-30.md` states latency/device targets (p50 <=800ms / p95 <=1.5s, barge-in p95 <=200ms) are harness targets not live-measured; `docs/diya-voice-plan.md` stage budgets include firstAudioMs 1200ms (harness target).
- **Exact missing asset/action:**
  1. Configure external scraper/monitoring account to scrape `/livez`, `/readyz`, bearer `/metrics` with `METRICS_SECRET` stored only in scraper secret store; build voice dashboard.
  2. Load alert rules (extend `docs/security-observability.md` rules with voice metrics: provider errors, cap denials, active sessions, latency SLOs, spend ceiling/anomaly, barge-in) into Alertmanager/ticketing; route page/ticket to monitored on-call; publish status page; run one synthetic alert.
  3. Run WS load/soak and (after V-32) SFU/TURN load/soak on staging: concurrent sessions, weak network profiles, TURN relay forced, reconnect/resume, one-session eviction, Redis failover, cost/ceiling, memory/FD stability; record p50/p95 vs targets.
  4. Document on-call runbook/rollback drill (`voice.webrtc=false`, `voice.realtime=false`) and evidence.
- **Code ready:** Voice metrics/logger/turn traces, health endpoints, `/metrics` bearer auth, alert-as-code spec, eval harness network impairment profiles, voice-matrix/voice-e2e probes, flag kill switches.
- **Code not ready:** External monitoring/scraper/alert routing/status page (external accounts), verified alerts, WS/SFU soak results, live latency/device SLO measurements.

### O-10 — Provider/voice budget

- **Status:** `blocked_operator`.
- **Evidence:** Pod has only Cloudflare/Opraiz provider credentials; no provider budget/quota approval recorded. `packages/api/src/voice/config.ts` defaults `providerSpendCeilingUsd: 50` (daily) and `anomalyThresholdUsd: 5`; `costLedger.ts` estimates per-turn spend (includes Bhashini/other per-unit estimates) and emits ceiling/anomaly hooks; `caps.ts` daily minutes free 10/lite 30/pro 120/enterprise 400. No invoices, provider pricing confirmation, or SFU/TURN budget in repo. `docs/diya-voice-execution-report-2026-12-30.md` says provider pricing/quotas and DPAs are unverified and targets must be re-baselined against invoices/hardware.
- **Exact missing asset/action:**
  1. Finance/product approval of monthly/daily spend ceilings for STT, TTS, LLM, vision, SFU, TURN, and TTS sidecar capacity; assign budget owner and alert thresholds.
  2. Confirm provider quotas/pricing with Cloudflare, Opraiz/model providers, any new STT/TTS providers, and SFU/TURN vendor; reconcile `costLedger` estimates against invoices and update rates.
  3. Approve spend ceiling/anomaly values per environment (replace default $50/$5 if needed) and escalation/runaway policy; align with O-04 pricing/margin floor.
- **Code ready:** Cost ledger per-turn estimates, daily spend accumulator, ceiling/anomaly log hooks, `providerSpendCeilingUsd`/`anomalyThresholdUsd` config levers, tier caps/metering.
- **Code not ready:** Approved budget/quota ceilings, verified provider pricing/rates, SFU/TURN cost model, invoice reconciliation, margin model.

## 3. What is code-ready vs blocked (summary)

| Capability                                         | Ready in repo                                                    | Blocked external/operator                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Chat-backed Diya overlay (HTTP STT→chat/tools→TTS) | Yes                                                              | Provider accounts/DPAs (V-33), legal (O-05), brand (O-07), budget (O-10)            |
| WebSocket realtime lane (`/api/voice/realtime`)    | Yes, flag `voice.realtime=true`                                  | Live provider keys for full matrix (V-33), SRE soak (O-09)                          |
| WebRTC SFU/TURN lane                               | Flag only `voice.webrtc=false`; no implementation                | SFU/TURN choice, infra, ports, deps, token review, budget, DPIA, soak (V-32/O-01)   |
| Provider adapters / fallback ladder                | Flux/Nova/Whisper/Aura/Bhashini code + flags; TTS sidecar on pod | Bhashini/Sarvam/Azure/Google/etc accounts + DPAs + measured bake-off (V-33)         |
| S2S lane                                           | None specific                                                    | Provider key/DPA/budget/quality comparison (V-34)                                   |
| Visual consent/sanitization/limits                 | Yes                                                              | Security red-team sign-off (O-06), legal notice/DPIA (O-05), device QA (O-08)       |
| Tokens/auth/metering/cost ledger/flags/metrics     | Yes                                                              | Security review sign-off (O-06), budget approval (O-10), external monitoring (O-09) |
| Legal/privacy notices                              | Draft compliance doc + basic privacy voice note                  | DPO, DPIA/ROPA, DPAs, notice updates, consent ledger/age gate (O-05)                |
| Mobile/store/background audio                      | PWA/TWA/iOS scaffold, permissions, wake lock                     | Store accounts/signing, background-audio decision/implementation, device QA (O-08)  |
| Monitoring/soak                                    | Metrics/logger/health/alert spec                                 | External scraper/alerts/status page, synthetic alert, WS/SFU soak (O-09)            |

## 4. Recommended operator order (not approvals)

1. O-05 legal/DPO + O-06 security review + O-10 budget are prerequisites for every provider/SFU lane.
2. O-01/V-32 choose SFU/TURN + provision + review token issuer; O-02/V-33 procure providers/DPAs and run bake-off; O-03/V-34 decide S2S go/no-go.
3. O-04 pricing/margin and O-07 brand/launch language sign-off.
4. O-08 store/background-audio/device QA and O-09 monitoring/soak before widening traffic.
5. Keep defaults until then: `voice.realtime=true`, `voice.webrtc=false`, `voice.visual=true`, `voice.tools=false`. Rollback is a single flag write.

## 5. Evidence sources inspected

- `DIYA-VOICE-BLOCKED-COMPLETION-TRACKER-2027-01-01.md`, `DIYA-VOICE-EXECUTION-REPORT-2026-12-30.md`
- `docs/diya-voice-execution-report-2026-12-30.md`, `docs/diya-voice-plan.md`, `docs/diya-voice-chat-bridge.md`, `docs/voice-eval.md`
- `docs/external-items-report-2026-12-30.md`, `docs/compliance-dpdp-gdpr.md`, `docs/security-observability.md`, `docs/reliability-runbook.md`, `docs/pwa-release-checklist.md`, `docs/native-release-readiness.md`, `docs/india-billing-compliance.md`, `docs/dependency-audit-2026-12-29.md`
- `api/server/privacy.html`, `api/server/terms.html`
- `package.json`, `package-lock.json`, `client/package.json`, `api/package.json`, `packages/api/package.json`, `packages/data-provider/src/flags.ts`
- `packages/api/src/voice/**`, `api/server/services/Voice/voiceGateway.js`, `client/src/components/Voice/**`, `mobile/app.json`, `brand/**`
- Read-only pod inspection (both slot `.env` key names only; listening sockets; binaries; node_modules; processes), `gh auth status`/`gh secret list` names only, local `node_modules` presence check.

_No secrets were printed. No signatures, DPAs, accounts, SFU/TURN, budgets, store releases, or approvals were created or claimed._
