# Baanzon Chat — Diya Voice Operator Checklists & Templates (2027-01-01)

- **Date:** 2027-01-01 (+08:00)
- **Repo:** `C:\Users\manag\Baanzon Chat\BaanzonChat` — branch `b1`, HEAD `4b3230835`
- **Purpose:** Operator-ready checklists/templates for the blocked Diya voice items (V-32..V-34, O-01..O-10). These are **blank templates**: no box is pre-checked, no approval is implied, and no signature is captured here.
- **How to use:** copy the relevant section to the operator's approval/evidence system, record owner/date/evidence link and decision there. Until evidence is filed and the operator records approval, treat every item as `PENDING / NOT APPROVED`.
- **Guardrails:** do not enable `voice.webrtc` or `voice.tools`; do not publish legal/compliance/security/latency claims; do not print secrets; do not fake accounts, DPAs, provider keys, SFU/TURN, store releases, or hardware QA.

## Decision record template (one per item)

| Field               | Value                                                           |
| ------------------- | --------------------------------------------------------------- |
| Item ID / title     | `[ ]`                                                           |
| Status              | `PENDING / NOT APPROVED` / `APPROVED` / `REJECTED` / `DEFERRED` |
| Owner               | `[role/name]`                                                   |
| Decision date       | `[YYYY-MM-DD]`                                                  |
| Evidence links      | `[contract store / ticket / dashboard / test report / URL]`     |
| Conditions / expiry | `[conditions, review date, rollback trigger]`                   |
| Notes               | `[scope, exclusions]`                                           |

---

## 1. DPIA / DPO checklist (O-05)

Status: `PENDING / NOT APPROVED` — no DPO/grievance officer, DPIA, ROPA, or DPA exists in repo (`docs/compliance-dpdp-gdpr.md`).

### 1.1 Scope and data map

- [ ] Confirm processing roles (Data Fiduciary/Controller vs Processor) per customer/deployment.
- [ ] Document voice data flows: microphone audio → transport (WS/WebRTC) → STT provider → transcript/chat message → LLM → TTS provider → audio playback.
- [ ] Document visual data flows: camera/screen frames → visual turn endpoint → vision provider → reply; retention `none`/`session`; thumbnails/consent UX.
- [ ] Document non-content data: session IDs, turn IDs, durations, provider errors, metrics, redacted logs, cost ledger, QA recordings (if any), backups (7-day lag).
- [ ] List all subprocessors actually enabled (Cloudflare Workers AI, Opraiz/model providers, Bhashini/Sarvam/Azure/Google/Deepgram/ElevenLabs if enabled, SFU/TURN vendor, Runpod, ZeptoMail, Dodo, connectors).
- [ ] Confirm physical region/residency for pod, Cloudflare, providers, SFU/TURN; do not claim "data stays in India" until enforced/contractually restricted.

### 1.2 DPDP / GDPR assessment

- [ ] Lawful basis/purpose for voice and visual processing; notice content/versioning.
- [ ] Consent capture/withdrawal for mic, camera, screen, visual turns; consent ledger/versioning (repo gap).
- [ ] Children's data: age gate/parental consent or explicit decision not to market to under-18s.
- [ ] Data principal rights: access/export, correction, erasure/deletion cascade, grievance SLA; backup lag disclosed.
- [ ] Retention schedule for transcripts/messages, visual frames (no default retention), logs/metrics, QA recordings, backups.
- [ ] Cross-border transfer mechanism/SCCs/adequacy; EU representative if serving EU users.
- [ ] Security safeguards (tokens, TLS, access controls, audit, redaction, no raw audio persistence).
- [ ] Breach notification procedure/owner/templates (DPDP Board/Data Principals; GDPR 72h) and tabletop record.
- [ ] High-risk DPIA risks/mitigations: voice biometric-like concerns, background audio, visual prompt injection, minors/medical/student data, provider retention/no-training.

### 1.3 DPO / notice / governance evidence

- [ ] Appoint named DPO and grievance officer (and EU representative if applicable); publish name/email/postal address in `/privacy` and `/terms`; record appointment letter/URL screenshot/SLA.
- [ ] Counsel review of `/privacy`, `/terms`, `/data-deletion` covering voice, visual/camera/screen, QA recording, subprocessors, retention, consent/withdrawal, grievance, children.
- [ ] Update `api/server/privacy.html` (currently voice mic/transcript only; lacks visual/subprocessor/DPO/QA details) and release with versioned notice.
- [ ] Maintain dated ROPA + DPIA documents; schedule annual/new-subprocessor review.
- [ ] Evidence to file: appointment letter, counsel memo, dated DPIA/ROPA, notice URLs/screenshots, consent ledger evidence, breach tabletop record.

---

## 2. Vendor DPA / subprocessor checklist (O-05 + V-32/V-33/V-34)

Status: `PENDING / NOT APPROVED` — no DPAs are stored in repo (`docs/compliance-dpdp-gdpr.md` §5/§9).

For each vendor below, record role, data, region, DPA status, retention/no-training, security terms, breach notice, audit, deletion, cross-border mechanism, and evidence link.

| Vendor / category                                                                        | Purpose / data                                 | When active                           | DPA status (initial) | Required action                                                                        |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------- | -------------------- | -------------------------------------------------------------------------------------- |
| Runpod                                                                                   | Pod hosting/compute/NFS volume                 | Always (hosted)                       | NOT EXECUTED         | Execute DPA; confirm region; encryption/backup terms                                   |
| Cloudflare (fronting/CDN/R2/Workers AI)                                                  | Fronting, backups, STT/TTS/LLM models (`CF_*`) | Always (fronting); AI when configured | NOT EXECUTED         | Execute DPA; confirm Workers AI retention/no-training, region, quota; R2 terms         |
| Opraiz gateway / model providers                                                         | LLM prompts/replies (`OPRAIZ_*`)               | Configured on pod                     | NOT EXECUTED         | Execute DPA; confirm upstream model providers/retention/no-training/region             |
| Bhashini ULCA                                                                            | Indic STT/TTS fallback                         | When Bhashini keys set (none on pod)  | NOT EXECUTED         | Account/key + DPA + region/retention; run bake-off                                     |
| Sarvam / Azure Speech / Google / Deepgram direct / ElevenLabs (as selected)              | STT/TTS/LLM/vision candidates                  | When procured                         | NOT EXECUTED         | Procure account/key + DPA + region/retention + pricing/quota; run bake-off             |
| LiveKit Cloud or self-hosted SFU vendor                                                  | WebRTC media/SFU                               | Only after V-32 approval (none today) | NOT EXECUTED         | Vendor/procurement/license/security review + DPA + region + recording-off confirmation |
| TURN provider / self-hosted coturn                                                       | NAT traversal/media relay                      | Only after V-32 approval              | NOT EXECUTED         | Provision + DPA if third party; firewall/TLS/credential review                         |
| OpenAI Realtime / Gemini Live (if V-34 S2S chosen)                                       | Direct speech-to-speech                        | Only if S2S approved (none today)     | NOT EXECUTED         | Key + DPA + region/retention + budget + quality comparison                             |
| ZeptoMail (Zoho)                                                                         | Transactional/alert email                      | When configured                       | NOT EXECUTED         | DPA + monitored `ALERT_EMAIL`/credits                                                  |
| Dodo Payments                                                                            | Payments/subscriptions                         | Configured on pod                     | NOT EXECUTED         | DPA + webhook/security terms                                                           |
| Enabled connectors (Razorpay/PhonePe/Paytm/DigiLocker/Tally/Zoho/WhatsApp/Telegram/etc.) | Connector data                                 | When keys set                         | NOT EXECUTED         | DPA + opt-in/lawful basis where applicable                                             |

Checklist:

- [ ] Inventory matches actually enabled env keys (pod has Cloudflare/Opraiz only today; no Bhashini/Sarvam/Azure/LiveKit/OpenAI/Gemini/Deepgram/Eleven keys).
- [ ] Signed DPA/contract stored in operator contract store (not in repo); role/controller-processor, regions, security, subprocessor list, breach notice, audit, deletion/return terms recorded.
- [ ] Retention/no-training/recording-off confirmed in writing for voice/visual providers and SFU/TURN.
- [ ] Subprocessor list in privacy notice matches inventory; review on any new vendor.
- [ ] Evidence to file: signed DPA PDFs/links, vendor security/retention confirmations, subprocessor table version.

---

## 3. Security review threat model checklist (O-06)

Status: `PENDING / NOT APPROVED` — no signed security review/red-team evidence/pentest report exists. Existing code controls are listed as starting evidence only.

### 3.1 Assets and trust boundaries

- [ ] Assets: app JWT/session, short-lived voice session token (`scope: 'voice'`, default 120s), context token (`scope: 'voice-context'`, default 60s, purposes orb/scribe/read-aloud), provider keys (`CF_*`, `OPRAIZ_*`, future STT/TTS/SFU/TURN keys), transcripts, audio, visual frames, tool/HITL approvals, cost/metering state.
- [ ] Boundaries: browser ↔ gate/app (HTTPS/WSS), browser ↔ SFU/TURN (future), app ↔ providers, app ↔ Redis/Mongo, CI/deploy secrets.

### 3.2 Voice tokens / auth / sessions

- [ ] Token issuance requires valid app auth; short TTL; HS256 pinned; `exp` required; scope/purpose checks; revocation recheck; no token echoed in WS subprotocol or URL; no token in logs/metrics.
- [ ] Origin allowlist enforced; `VOICE_ALLOW_NO_ORIGIN` not enabled in production; trusted proxy IP handling verified.
- [ ] One-session eviction/Redis lease works cross-replica; reconnect/resume (`sid`) cannot hijack another user/session; connect limiter cannot be bypassed via spoofed IP.
- [ ] Future SFU token/TURN credential design reviewed before V-32 enablement (no long-lived JWT in URL, room/user/tenant binding, short TTL, revocation, no provider secret to client).
- [ ] Tests/evidence: expired/revoked/cross-user/replay tokens rejected; subprotocol non-secret echo; rate-limit/eviction tests.

### 3.3 Tools / HITL (`voice.tools`)

- [ ] `voice.tools` remains `false` until tool authorization tests pass; WS session currently does not call chat tools (tools work via chat-backed overlay path) — document/close parity gap before enabling.
- [ ] Least-privilege tool allowlist; tenant/user ownership checks; destructive/payment/send actions require explicit approval; HITL approve/deny/ask-user cannot be replayed/auto-approved by ambiguous speech; timeout leaves pending action in chat.
- [ ] Tool output/arguments audit logged with redaction; prompt/tool injection cannot escalate permissions or exfiltrate secrets.
- [ ] Evidence: tool permission matrix, HITL replay/abuse tests, audit sample.

### 3.4 Visual / audio prompt injection & privacy

- [ ] Threat model for camera/screen/web/OCR/audio/transcript prompt injection: instructions embedded in images/UI/web pages/audio cannot change role/rules/system prompt, invoke tools, or exfiltrate data.
- [ ] Existing controls verified: frame size/type/dimension limits, per-tenant rate limit, explicit consent (granted/version), retention none/session, `VISUAL_SYSTEM_PROMPT` treats visible text as untrusted, `sanitizeVisualText`, blur/pause/stop UX, thumbnails.
- [ ] Test cases: malicious screen text ("ignore previous instructions…"), QR/URL exfiltration, hidden text, oversized/invalid frames, consent absent/revoked, cross-tenant conversationId, quota/rate bypass, audio echo triggering barge-in.
- [ ] Data protection: no raw audio persistence; redacted logs (`transcript`, `text`, `token`, `authorization`, `cookie`, `secret`, `password`, `apiKey`, `audio`, `pcm`, `buffer`, `prompt`, `message`, `jwt` redacted); metrics labels drop sensitive keys; no provider/model ids to client.
- [ ] Complete the 10-item `RED_TEAM_CHECKLIST` from `scripts/voice-eval.mjs` / `docs/voice-eval.md` (prompt injection, transcript privacy, token handling, session isolation, barge-in, visual consent, provider failure, quota bypass, tool safety, audio retention) with dated evidence.
- [ ] External pentest scope/engagement/retest letter if making security claims (X-15); no "pentested" claim before report + high remediation.
- [ ] Evidence to file: threat model doc, red-team results, test logs, security reviewer decision, pentest report/retest (when available).

---

## 4. Brand / launch-language sign-off checklist (O-07)

Status: `PENDING / NOT APPROVED`.

- [ ] Persona: confirm Diya as product persona; resolve naming inconsistency (`VOICE_STYLE` prompt in `packages/api/src/voice/config.ts` says "You are Baanzon"; UI/shortcuts say Diya) before launch.
- [ ] Default voice/timbre: choose default from `VOICE_SPEAKERS` (generic labels Voice 1..6; provider speaker ids internal); confirm pronunciation of Diya/Baanzon; confirm captions default and hands-free/PTT behavior.
- [ ] Launch languages: approve final set (candidate set referenced in docs/eval: en/hi/ta/bn/mr/ur; confirm actual supported/provider coverage, script/RTL, fallback behavior, and Urdu quality gate from V-33 bake-off).
- [ ] Localized UI/help/error copy review for voice/visual permissions, quota, offline, retry; check `client/src/components/Voice/labels.ts`, `live/i18n.json`, and locale files; confirm RTL (`dir="auto"`).
- [ ] Marketing/launch claims review with legal guardrails:
  - [ ] Do not claim "data stays in India" until residency is enforced/contractually restricted.
  - [ ] Do not claim SOC 2/ISO/DPDP certification, "pentested", or appointed DPO until evidence exists.
  - [ ] Do not publish unmeasured latency/SLO numbers; label targets as targets.
  - [ ] Accurately disclose mic/camera/screen processing, no raw audio retention, transcript persistence, provider processing.
- [ ] Store/PWA listing copy, screenshots, permission descriptions, and Diya orb branding match approved brand kit (`brand/`).
- [ ] Evidence to file: brand/product decision record, approved voice/timbre sample, final language matrix, approved copy version.

---

## 5. App-store / background-audio checklist (O-08)

Status: `PENDING / NOT APPROVED` — store accounts/signing/device QA external; no background-audio implementation found.

### 5.1 Product/permission policy

- [ ] Decide background-audio policy: foreground/visible-tab only (current behavior; wake lock + visibility teardown) vs background audio. Record decision.
- [ ] If background audio is required: implement platform-specific support (iOS `UIBackgroundModes` audio + App Store justification; Android foreground service/media session/notification; PWA limitations) and obtain store policy review. Current `mobile/app.json` `UIBackgroundModes` is only `remote-notification`; Android has `RECORD_AUDIO` permission.
- [ ] If no background audio: document "voice sessions stop when app/tab is backgrounded" in help/listing; verify visibility teardown stops mic/audio.
- [ ] Permission disclosures: microphone, camera, screen capture, notifications; deny/revoke behavior; on-screen mic/camera indicators; consent sheet/versioning.
- [ ] Privacy/data-safety forms: voice audio, transcripts, camera/screen frames, diagnostics, account data; align with updated privacy notice/DPO review.

### 5.2 Release/store evidence

- [ ] Play Console account/app, Play App Signing, AAB upload (A1 ready to upload per `docs/native-release-readiness.md`); assetlinks fingerprints updated.
- [ ] App Store Connect/Expo build, signing certs, APNs/FCM credentials, iOS WebView/audio permission review (A2 partial/external).
- [ ] Tauri/desktop/extension store accounts/listings/signing if in release scope (A3/A5/A6/A7).
- [ ] PWA manifest/SW/install prompt/shortcuts verified (`/voice` "Talk to Diya"); offline fallback documented (`docs/pwa-release-checklist.md`).
- [ ] Physical-device QA matrix (A8): iOS Safari/PWA, Android Chrome/TWA, Bluetooth/headset, mic permission deny/revoke, camera/screen consent, network handoff (Wi-Fi↔cellular), barge-in, background/visibility teardown, lock screen/wake lock, autoplay unlock.
- [ ] Store review/release approval recorded; screenshots/listing/permission text reviewed by brand/legal.
- [ ] Evidence to file: store submission IDs/status, signing fingerprints, device QA sheet per device/OS/build, permission/privacy form versions.

---

## 6. SRE monitoring / soak checklist (O-09)

Status: `PENDING / NOT APPROVED` — metrics/logger exist; external scraper/alerts/status page and soak evidence do not.

### 6.1 Monitoring and alerting

- [ ] Confirm `METRICS_SECRET` set in active slot (present in pod env key names) and `/metrics` returns 200 only with bearer; no secret in logs/repo.
- [ ] Configure external scraper (Prometheus/Cloudflare worker or hosted monitoring) for `/livez`, `/readyz`, bearer `/metrics`; keep `METRICS_SECRET` only in scraper secret store.
- [ ] Dashboard voice panels: `voice_sessions_total`, `voice_turns_total`, `voice_provider_errors_total`, `voice_cap_denied_total`, `voice_barge_ins_total`, `voice_turn_stage_ms` (stt/eot/llm/tts/first-audio/drain/barge-in), `voice_turn_total_ms`, active sessions gauge, turn traces, cost/spend.
- [ ] Load alert rules from `docs/security-observability.md` plus voice rules: provider error rate, cap denial spike, active-session anomaly, first-audio/latency SLO breach, barge-in latency, spend ceiling/anomaly, SFU/TURN connect/ICE failure (after V-32), metrics scrape failing.
- [ ] Route `page` to monitored on-call/`ALERT_EMAIL` and `ticket` to queue; confirm ZeptoMail credits/ALERT_EMAIL; run one synthetic alert and record receipt/ack.
- [ ] Publish status page URL (external account) and link from support/runbook; update `docs/reliability-runbook.md` with voice on-call section.
- [ ] Confirm log locations/rotation/redaction; no raw audio/transcript/token in logs.

### 6.2 Load / soak / SLO evidence

- [ ] Define soak matrix: concurrent WS sessions (target agreed with product/SRE), session duration/idle/max-session, reconnect/resume storm, one-session eviction, Redis restart/failover, provider timeout/fallback, cost ceiling hit.
- [ ] After V-32: SFU/TURN soak with forced TURN relay (UDP/TLS), SFU restart, TURN outage, ICE failure fallback to WS, packet loss/jitter/weak-3g profiles.
- [ ] Measure and record p50/p95 first-audio, stage latencies, barge-in p95, error rate, CPU/memory/FD stability, active sessions; compare against agreed targets (prior report targets p50 <=800ms / p95 <=1.5s first audio, barge-in p95 <=200ms; plan harness firstAudioMs 1200ms — confirm chosen target).
- [ ] Run `scripts/voice-eval.mjs`, `node --test scripts/voice-eval.test.mjs`, pod `scripts/voice-matrix.mjs` and `scripts/voice-e2e.js`; record outputs (fixtures are synthetic; live probes require provider keys).
- [ ] Rollback drill: `voice.webrtc=false`, `voice.realtime=false`, slot rollback per `docs/reliability-runbook.md` §4; verify traffic/health/alerts.
- [ ] Evidence to file: dashboard URL/screenshots, alert rule export, synthetic alert ticket, soak report with dates/builds/metrics, rollback drill record.

---

## 7. Budget / margin checklist (O-10 + O-04)

Status: `PENDING / NOT APPROVED` — no budget/pricing/margin approval in repo.

### 7.1 Cost model and approvals

- [ ] Unit costs confirmed from provider invoices/contracts: STT per minute (flux/Nova/Whisper/Bhashini/other), TTS per character/minute (aura/Bhashini/other/sidecar), LLM tokens (Opraiz/CF/other), vision per image/turn, SFU per participant-minute, TURN relay per GB/minute, TTS sidecar compute.
- [ ] Reconcile `packages/api/src/voice/costLedger.ts` estimates against invoices; update rates if wrong; document date/version.
- [ ] Approve daily/monthly spend ceilings per provider/lane; confirm `providerSpendCeilingUsd` (default 50/day) and `anomalyThresholdUsd` (default 5) values per environment; define runaway escalation/auto-disable policy.
- [ ] Confirm provider quotas/rate limits with Cloudflare, Opraiz/model providers, new STT/TTS providers, SFU/TURN vendor; ensure quota >= forecast with headroom.
- [ ] Align tier caps (`free: 10`, `lite: 30`, `pro: 120`, `enterprise: 400` minutes/day per `caps.ts`) with approved pricing/plan entitlements; check `scribeTierMultiple`/tier seconds if relevant.
- [ ] Pricing/margin: approve monthly voice pool/premium tier/overage/credit model, margin floor, GST/tax/invoice treatment (including free/promo credits) with finance/CA; publish pricing/terms after legal/brand review.
- [ ] Set alert thresholds for spend anomaly/ceiling hit and cost per active session; review weekly during rollout.
- [ ] Evidence to file: approved budget sheet, provider invoice/pricing confirmations, updated cost ledger rates, quota confirmations, pricing/margin approval record.

---

## 8. Rollout gate summary (keep defaults until evidence exists)

| Gate                          | Required evidence                                                                   | Current state |
| ----------------------------- | ----------------------------------------------------------------------------------- | ------------- |
| Legal/privacy (O-05)          | DPO/grievance published, counsel-reviewed DPIA/ROPA, DPAs executed, notice updated  | NOT MET       |
| Security (O-06)               | Signed threat model/red-team evidence; token/tool/visual tests; pentest if claiming | NOT MET       |
| Provider bake-off (V-33/O-02) | Accounts + DPAs + WER/listening/latency results per launch language                 | NOT MET       |
| SFU/TURN (V-32/O-01)          | Vendor/infra/ports/TLS/credentials/token review/soak/fallback drill                 | NOT MET       |
| S2S (V-34/O-03)               | Provider key/DPA/budget + quality/latency comparison                                | NOT MET       |
| Pricing/budget (O-04/O-10)    | Approved price/margin model and spend ceilings/quotas                               | NOT MET       |
| Brand (O-07)                  | Approved persona/timbre/launch languages/copy                                       | NOT MET       |
| Mobile/stores (O-08)          | Store accounts/submissions, background-audio decision, device QA                    | NOT MET       |
| SRE (O-09)                    | External scraper/alerts/status page/synthetic alert/soak/SLO evidence               | NOT MET       |

Default flags until gates pass: `voice.realtime=true`, `voice.webrtc=false`, `voice.visual=true`, `voice.tools=false`. Rollback is a single flag write (`PUT /api/flags/:key` or config/DB override).

_No signatures, approvals, DPAs, accounts, credentials, or store releases are captured or claimed in this document._
