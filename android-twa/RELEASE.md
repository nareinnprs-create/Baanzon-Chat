# Baanzon Chat — Android (TWA) release playbook

Decisions (updated 2026-11-26): Play Billing ships in v1.0.1 through the Digital
Goods API with server-side verification, and the web checkout stays hidden inside
the TWA. Phone is collected at signup (no OTP; email verification suffices).
Offline fallback page, app shortcuts, a manual CI build lane and a staged rollout
complete the set.

## Locked facts

| Item | Value |
| --- | --- |
| Package | `com.opraiz.baanzonchat` |
| min / target / compile SDK | 24 (Android 7.0) / 36 (Android 16) / 36 |
| Signing | upload key `C:\Users\manag\.bubblewrap\baanzon-upload-2.jks` (generated 2026-11-27), alias `baanzon-upload`; password in `~/.bubblewrap/baanzon-upload-2-password.txt` |
| assetlinks.json | live; upload-key SHA-256 `E8:16:…:E0:13` verified matching |
| Notifications | delegated (`POST_NOTIFICATIONS` permission, TrustedWebActivityService) |
| Purchase gate | `PlayBilling.tsx` (Digital Goods API) inside the TWA, verified by `/api/billing-play`; the web checkout is hidden there |
| Offline fallback | `client/public/sw.js` serves cached `/offline.html` for failed navigations (covers TWA, PWA, mobile web); before SW activation Chrome's own offline page shows |

## 1. Store listing (Play Console → Main store listing)

- **App name** (≤30): `Baanzon Chat`
- **Short description** (≤80): `Every AI for everyone. Chat, voice, agents & deep research — 9+ languages.`
- **Full description** (draft):
  > Baanzon Chat brings every AI to everyone — one assistant for conversations, voice,
  > agents, research and images, in English, Hindi, Gujarati, Bengali, Tamil, Telugu,
  > Kannada, Malayalam, Nepali, Sinhala and more.
  >
  > • Chat with fast, balanced or reasoning model lanes — free, every day
  > • Talk instead of typing with the Diya voice orb
  > • Explore the agent marketplace or build your own agents
  > • Deep research mode with cited sources
  > • Image generation built in
  > • Your conversations stay in sync on web and mobile at baanzonchat.opraiz.com
  >
  > Free tier included. Upgrade any time on the website for larger limits.
  > Support: support@opraiz.com · Privacy: https://baanzonchat.opraiz.com/privacy
- **Category**: Productivity · **Tags**: AI, chatbot, assistant
- **Assets needed** (upload-time): ≥2 phone screenshots (recommend 4: chat screen,
  voice orb, agent marketplace, deep research), 512×512 icon (store_icon.png exists),
  1024×500 feature graphic (TODO), promo video optional.
- Screenshots: no Android device on hand — capture from the emulator or from the
  user's phone; desktop-width captures do NOT qualify for the phone screenshot slot.

## 2. Data safety form (answers to enter)

Collected (all transmitted securely, deletion supported):

| Data | Collected | Shared | Purpose |
| --- | --- | --- | --- |
| Email | Yes (required) | No | Account management |
| Username | Yes (required) | No | Account management |
| Phone number | Yes (required, not verified/OTP) | No | Account management |
| User-generated content — chat text, files, images | Yes | No | App functionality |
| Audio (voice mode) | Yes, ephemeral (transcribed, not stored long-term) | No | App functionality |
| App interactions (usage metrics via RUM) | Yes | No | Analytics |
| Purchase history (tier, packs) | Yes | No (payment processing by Dodo Payments) | App functionality |

- Encryption in transit: **Yes**. Deletion request mechanism: **Yes**
  (in-app Settings → Delete account + web: `https://baanzonchat.opraiz.com/settings`).
- Committed to Play Families policy: No. Ads: No. Ephemeral: No (chat history stored
  at user request).

## 3. Content rating questionnaire (suggestions)

- No violence, sex, gambling, drugs, self-harm topics beyond general AI chat.
- **User-generated content shared between users: YES** (agent marketplace
  publications). IARC will still land at Everyone/PEGI 3 for a productivity app, but
  UGC obligations apply: in-app report + block for marketplace agents — shipped
  (`31bb698a7`: marketplace report/block + server-side list filtering, blocked-agent
  chat guard, Play `content_report` moderation + message/recap reporting). The
  pending batch adds Canvas + Artifacts report buttons and a Settings → Feedback
  "My reports" status list (all 57 non-English locales have the new report keys
  natively translated; human review external). Policy compliance response is
  ready.
- AI-generated content declaration: answer per the current form prompt ( declare chat
  assistant with content moderation).

## 4. Play App Signing (after first upload — APPROVED, do at that point)

1. Play Console → Release → Setup → App signing: copy the **App signing key
   certificate SHA-256** (Google-managed).
2. Add it to `sha256_cert_fingerprints` in the served `assetlinks.json` **keeping the
   upload-key entry** (the API serves it — search `assetlinks` in `api/`).
3. Redeploy; verify `adb shell pm get-signing-leases`-style check or just install and
   confirm no URL bar.

## 5. CI lane (workflow_dispatch, release-privileged)

`.github/workflows/android-release.yml` — manual dispatch only, never on push.
It sets up JDK 17 and the Android SDK, decodes the keystore from
`ANDROID_KEYSTORE_B64`, runs `gradlew bundleRelease` (and `assembleRelease` when
the APK input is on), prints the signing certificate SHA-256, and uploads both
artifacts for 14 days.

Secrets required:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_B64` | base64 of `C:\Users\manag\.bubblewrap\baanzon-upload-2.jks` |
| `ANDROID_KEYSTORE_PASS` | keystore password |
| `ANDROID_KEY_ALIAS` | `baanzon-upload` |
| `ANDROID_KEY_PASS` | key password (falls back to the keystore password) |

Local equivalent:

```powershell
$env:ANDROID_KEYSTORE_PATH = "$env:USERPROFILE\.bubblewrap\baanzon-upload-2.jks"
$env:ANDROID_KEYSTORE_PASS = "<password>"
$env:ANDROID_KEY_ALIAS     = "baanzon-upload"
cd android-twa; .\gradlew bundleRelease
```

Bump `versionCode` in `android-twa/app/build.gradle` (and `twa-manifest.json`)
before every upload.

## 6. Version policy

- `versionCode`: +1 on every uploaded build (simple, monotonic). Currently **7**.
- `versionName`: mirror the web app semver at release time. Currently **1.1.1**.

### 6.1 Resubmission after Play removal (2026-12-18)

Play removed `com.opraiz.baanzonchat` versionCode 6 under the AI-Generated Content
policy (missing in-app content reporting). Web-side reporting fix ships separately;
the TWA shell itself does not change, so vc7 is a version bump + rebuild only.

- Signed bundle: `release/baanzon-chat-1.1.1-vc7.aab` (versionCode 7, versionName 1.1.1) — **built and signed** (status 2026-12-19)
- Signed with `baanzon-upload-2.jks` alias `baanzon-upload`
  (SHA-256 `EA:98:46:0E:FE:CD:7F:FD:2D:AA:7F:C4:F9:6E:9A:69:B1:B9:99:0E:A4:03:23:1E:AC:4B:D0:80:C5:42:E5:AB`)
- `assetlinks.json` verified (upload-key SHA-256 matches; add the Play App Signing
  SHA-256 after the first Play upload per §4).
- **Play upload is manual and pending the user**: upload vc7 as a new release in
  Play Console (the web reporting/moderation fix — content reporting on messages and
  recaps, marketplace agent report/block, blocked-agent chat guard — must be live
  on `baanzonchat.opraiz.com` first, since the TWA loads the live site). The policy
  compliance response is ready.
- Play Console products (`B8`), pre-launch report (`M1`) and physical-device QA
  (`M2`/`V3`) remain external/manual. Other remaining items (not Play blockers):
  native signing/builds for the `desktop/` Tauri and `mobile/` Expo scaffolds,
  dependency majors/audit chain (audit 62 remaining; mongodb/mongoose/lhci
  deferred), MCP manager runtime pairing for workflow `mcp` tools, evals
  graph-only limitation, human native translation review, and the physical
  visual/a11y pass (`docs/UI-PASS-CHECKLIST.md`).
- `app/build.gradle` is what the build uses; `twa-manifest.json` carries the same
  values for `bubblewrap update`. Change both together and commit them.

## 7. Rollout tracks

1. **Internal testing** (email list ≤100): verify install, TWA fullscreen (no URL
   bar), splash, offline page, pricing gate, shortcuts, push — minutes to propagate.
2. **Closed testing**: if the developer account is NEW (<90 days / personal), Play
   requires 14 days with ≥20 opted-in testers before production — start recruiting
   early; otherwise skip straight to production staging.
3. **Production**: staged rollout 20% → 50% → 100%, one step per 24-48h watching
   Play vitals + RUM.

## 8. Testing without a device

No physical device available. Options:
- **Android Emulator on this machine** (install Android SDK command-line tools +
  system image ≈ 3-4 GB): covers launch, splash, assetlinks verification (Chrome on
  emulator), offline page, pricing gate, shortcuts, back button. Cannot cover: Play
  Store install flow, real FCM/web-push delivery to the tray, real Dodo payment.
- Real-device checks remain: push notification tray behavior, Dodo live payment,
  store listing preview (Play Console's preview pane covers this without a device).
