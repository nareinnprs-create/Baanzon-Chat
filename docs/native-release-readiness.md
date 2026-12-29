# Native / store release readiness (Batch 4, A1-A8)

Status date: 2026-12-28 (updated from 2026-12-26). Repo-verifiable state of
Android TWA, iOS/Expo mobile, Tauri desktop, PWA and browser extension, plus the
items that are **external** (signing keys, store accounts, physical devices,
store review). Nothing in this document was built, signed, uploaded or
submitted in this batch; code-side seams/config were completed where noted.

Legend: **ready** = artifact/config exists in repo; **partial** = scaffold or
config exists but needs external credentials/accounts or native work;
**external** = cannot be completed in this repo.

| ID  | Surface                     | Status                           | Notes                                                                                                                                                                                                                    |
| --- | --------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | Android TWA (AAB vc7)       | ready to upload / external store | Signed AAB + config exist; Play Console upload pending operator                                                                                                                                                          |
| A2  | iOS / Expo mobile           | partial / external               | Expo WebView scaffold + `app.json`, `eas.json`, native push seam (`src/nativePush.ts`), Android share-text config plugin; `expo-notifications` package, FCM/APNs credentials, signing and store accounts remain external |
| A3  | Tauri desktop               | partial / external               | Tauri v2 scaffold; updater now env-driven (no placeholder pubkey), explicit CSP, manual desktop release workflow, update manifest hosting documented; installers unsigned until certs/secrets provided                   |
| A4  | PWA / offline               | partial                          | Manifest/SW exist; `/share` route fixed; offline navigation serves cached `/offline.html` fallback via `sw-push.js` (not the full app shell); see `docs/pwa-release-checklist.md`                                        |
| A5  | Browser extension           | partial / external               | MV3 package + packaging script; Chrome Web Store account/listing external                                                                                                                                                |
| A6  | Signing keys & certificates | external                         | Upload key local to operator machine; Play App Signing, Apple certs, Tauri signer, Windows/macOS signing                                                                                                                 |
| A7  | Store accounts & listings   | external                         | Play Console, App Store Connect, Chrome Web Store, Microsoft Store/notarization accounts                                                                                                                                 |
| A8  | Physical-device QA          | external                         | Real device matrix for camera/mic/share/deep links/push/offline/Play billing                                                                                                                                             |

## A1 - Android TWA (AAB vc7 / Play Console)

**Locked facts in repo**

- Package `com.opraiz.baanzonchat`; minSdk 24, target/compile SDK 36.
- Current version: `versionCode 7`, `versionName 1.1.1` in both
  `android-twa/app/build.gradle` and `android-twa/twa-manifest.json`.
- Signed artifact: `release/baanzon-chat-1.1.1-vc7.aab` (also copies under
  `android-twa/app-release-bundle.aab`, `app-release-signed.apk`); signed with
  upload key `baanzon-upload` from `baanzon-upload-2.jks` (path/password are on
  the operator machine, not in repo).
- `assetlinks.json` is served by the API and verified for the upload-key
  SHA-256; the Google-managed Play App Signing SHA-256 must be added after the
  first Play upload (keeps the TWA fullscreen with no URL bar).
- Playbook: `android-twa/RELEASE.md` (listing copy, data-safety answers,
  content rating, signing, CI lane) and `android-twa/RELEASE-PLAN.md`
  (rollout history/plan). CI lane `.github/workflows/android-release.yml` is
  manual `workflow_dispatch` only and needs `ANDROID_KEYSTORE_B64`,
  `ANDROID_KEYSTORE_PASS`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASS`.
- `android-twa/app/src/main/res/raw/web_app_manifest.json` was synced on
  2026-12-28 with the live manifest in `client/vite.config.ts`: `id: "/"`,
  `display_override: ["standalone","minimal-ui"]`, `categories`
  `["productivity","utilities"]`, four shortcuts (`/c/new`, `/voice`,
  `/deep-research`, `/offline`), `share_target` (`/share` GET
  title/text/url), `icon-512x512.png`, `theme_color: "#FFFFFF"`,
  `background_color: "#F0F0E9"`, `start_url: "/c/new"`.
  `android-twa/manifest-checksum.txt` now holds the SHA-256 of that file
  (`1c915023dafdb342ff2f0c76dab6581beab93ccada0e33fef3f66cf64048c168`).
  `twa-manifest.json` launcher shortcuts (Voice, Agent marketplace) still
  describe the previously built vc7 AAB until the next rebuild/version bump.

**Play Console steps (operator, external)**

1. Confirm the web release with the policy/content-reporting fixes is live on
   `baanzonchat.opraiz.com` (TWA loads the live site; vc7 itself is a version
   bump over vc6).
2. Play Console -> app `com.opraiz.baanzonchat` -> Release -> upload
   `release/baanzon-chat-1.1.1-vc7.aab` (closed/internal testing first).
3. Complete App content: privacy policy URL, data safety (answers in
   `RELEASE.md` section 2), content rating questionnaire (UGC = yes; reporting
   and blocking shipped), ads = none, AI-generated content declaration.
4. Store listing: app name, short/full description, 512x512 icon
   (`android-twa/store_icon.png` exists), 1024x500 feature graphic and phone
   screenshots (must be captured from a phone/emulator; desktop-width captures
   do not qualify). Assets/status tracked in `android-twa/store-assets/`.
5. Release -> Setup -> App signing: copy the Play App Signing SHA-256, add it
   to served `assetlinks.json` while keeping the upload-key fingerprint, then
   deploy and verify no URL bar.
6. Play Console products (`B8`), pre-launch report (`M1`) and physical-device
   QA (`M2`/`V3`) are external/manual. If the developer account is new
   (personal, <90 days), Play requires 14 days of closed testing with >=20
   testers before production; staged rollout 20% -> 50% -> 100%.
7. Bump `versionCode` in both `app/build.gradle` and `twa-manifest.json` before
   every future upload.

**Before resubmitting:** verify `assetlinks.json` matches production host and
key, confirm the web-side report/moderation endpoints are live, and re-check
the Play policy response.

## A2 - iOS / Expo mobile (partial / external)

**Exists**

- `mobile/` Expo (React Native) WebView wrapper for
  `https://baanzonchat.opraiz.com`; `mobile/app.json` has name, slug
  `baanzon-chat`, version `1.0.0`, iOS bundle id `com.opraiz.baanzonchat`,
  Android package `com.opraiz.baanzonchat`, permissions (camera, mic, photo
  library, notifications), URL scheme `baanzonchat`, Android `ACTION_SEND`
  text intent filter.
- Source: `App.tsx`, `src/{config,links,bridge,devices,push,nativePush,safeArea,Overlay}.ts(x)`,
  `scripts/selfcheck.ts`, `plugins/withAndroidShareText.js`, `eas.json`; docs in
  `mobile/README.md` (WebView bridge, device registration, push probe, native
  push seam, deep links, error overlay, `npm run selfcheck`, `npx expo export`).

**Code-side done (2026-12-28)**

- Native push seam: `src/nativePush.ts` detects the native modules
  `expo-notifications` links (`ExpoPushTokenManager`,
  `ExpoNotificationPermissionsModule`) on `globalThis.expo.modules` without a
  static package import, requests permission, reads the FCM/APNs token (or an
  Expo push token when an injected module/project id supplies one) and
  `PATCH`es `/api/devices/:id` with `pushToken` + `pushProvider`. The devices
  API/schema now store `pushToken` (select: false, never echoed) and
  `pushProvider`; if the modules are absent or the server does not echo
  `pushProvider`, the adapter returns `unavailable`/`unsupported` instead of
  claiming success.
- Android share text: local config plugin `plugins/withAndroidShareText.js`
  patches Kotlin `MainActivity` (`onCreate`/`onNewIntent`) to rewrite
  `ACTION_SEND` `EXTRA_TEXT` into `baanzonchat://share?text=...`, which reaches
  the existing `/share` web route. It only applies on `expo prebuild`.
- `eas.json` build/submit profiles (`development`, `preview`, `production`)
  added; native credential files (`google-services.json`,
  `GoogleService-Info.plist`, `*.p8`, `*.p12`) are gitignored.

**Gaps / external**

- No `ios/` or `android/` native project in repo (generated by `expo prebuild`,
  gitignored); no EAS/Expo account build yet; `eas.json` has no owner/projectId
  until `eas init` is run by the operator.
- iOS signing requires Apple Developer account, distribution certificate,
  provisioning profile, Push Notifications capability and APNs key (external).
- `expo-notifications` is **not installed** (no dependency was added). The
  native push seam stays dormant until the operator adds it with Expo's version
  resolver, adds its config plugin, supplies FCM `google-services.json` / APNs
  key or `GoogleService-Info.plist`, sets an Expo project id, and a server-side
  native sender actually delivers notifications.
- Android share-text forwarding needs a fresh `expo prebuild --platform android`
  and real-device verification; it has not been compiled in this batch.
- Store submission: 1024x1024 icons, screenshots, privacy policy, App Store
  Connect / Play data-safety answers, review accounts (external).

## A3 - Tauri desktop (partial / external)

**Exists**

- `desktop/` Tauri v2 client loading the live web app; config in
  `desktop/src-tauri/tauri.conf.json` (`productName Baanzon Chat`, version
  `1.0.0`, identifier `com.opraiz.baanzonchat`, window 1280x800, tray, deep link
  scheme `baanzon`, explicit CSP, bundle targets all; updater config is injected
  at build time from `TAURI_UPDATER_PUBKEY`).
- Features documented in `desktop/README.md`: tray/menu, single instance,
  global shortcut, navigation guard, notifications, file dialog, updater
  command, JS bridge `window.BaanzonDesktop`, deep-link mapping; Rust unit
  tests via `cargo test --manifest-path src-tauri/Cargo.toml`.

**Code-side done (2026-12-28)**

- Updater is env/config driven: base `tauri.conf.json` keeps a valid empty
  updater block (`pubkey: ""`, `endpoints: []`) and `createUpdaterArtifacts:
false` (no placeholder pubkey; plugin still initialises).
  `desktop/scripts/tauri-config.mjs` (run by `npm run build`, tested by
  `npm run test:config`) writes a gitignored `tauri.release.conf.json` override:
  empty without `TAURI_UPDATER_PUBKEY` (unsigned build, update checks report
  "not configured"); with a real pubkey it injects `plugins.updater` and enables
  updater artifacts (still requires `TAURI_SIGNING_PRIVATE_KEY`).
- Explicit CSP set in `app.security.csp` (self + `https://baanzonchat.opraiz.com`,
  no `object-src`, `frame-ancestors 'none'`); note it covers bundled/local
  content, while the remote page also depends on server CSP headers.
- Update manifest hosting documented in `desktop/updates/README.md` with
  `manifest.example.json`; the updater endpoint
  (`/desktop/updates/{{target}}/{{arch}}/{{current_version}}`) is static JSON
  hosted by the operator.
- `.github/workflows/desktop-release.yml` added: manual `workflow_dispatch`
  build matrix (Windows/macOS/Linux), unsigned by default, optional
  `updater=true` with `TAURI_UPDATER_PUBKEY`/`TAURI_SIGNING_PRIVATE_KEY`
  secrets; uploads artifacts only.

**Gaps / external**

- Installers are unsigned: Windows needs a code-signing certificate
  (`bundle.windows.certificateThumbprint`/`signCommand`), macOS needs Developer
  ID certificate + notarization and `icons/icon.icns`, Linux packages are
  unsigned by default. The desktop release workflow has not been run yet and
  `cargo test` did not finish locally within the batch time limit.
- Update hosting at `/desktop/updates/...` is documented but not deployed; no
  release artifacts or manifest are published from this repo automatically.
- Tauri signer keypair, platform code-signing certs and `TAURI_UPDATER_PUBKEY`
  remain external operator secrets.

## A4 - PWA / offline (partial)

- Covered in `docs/pwa-release-checklist.md`: manifest identity/icons/theme OK
  (`theme_color: #FFFFFF`, `background_color: #F0F0E9`, `start_url: /c/new`);
  service worker precaches hashed assets with `navigateFallback: null`, and
  `sw-push.js` serves the cached `/offline.html` fallback for failed
  navigations (not the full app shell), `/clear-cache` wipes all CacheStorage
  including precache, `/share` route now exists (`ShareTargetRoute`), manifest
  includes four shortcuts (the fourth, "Scan document", points at `/offline`),
  install prompt only on Chromium (`beforeinstallprompt`), iOS needs manual Add
  to Home Screen.
- Manual checks (Lighthouse PWA, install prompt, SW update, shortcuts, offline
  behavior) require a browser/device; no automated manifest/SW test lane.

## A5 - Browser extension (partial / external)

**Exists**

- `browser-extension/` Manifest V3: popup + side panel + options + content
  script + background service worker, commands, context menus, screenshot
  capture; talks to server agent API using an agent API key (not the web login
  token). Packaging script `browser-extension/scripts/package-extension.mjs`
  produces `dist/baanzon-chat-extension-<version>.zip`.
- README documents permissions (`storage`, `activeTab`, `scripting`,
  `contextMenus`, `sidePanel`, broad `host_permissions`), load-unpacked steps
  and Chrome/Edge 116+ requirement.

**Gaps / external**

- Chrome Web Store developer account ($5 one-time), listing assets, privacy
  practices disclosure for `activeTab`/page content and broad host permissions,
  review (external).
- Version `1.0.0`; no automated store submission or Firefox/Edge port in repo.
- Requires at least one agent shared with the API-key owner with Remote Agent
  access; test with a real key before publishing.

## A6-A8 - Signing, accounts, physical QA (external)

- **Signing (A6)**: Android upload key (`C:\Users\manag\.bubblewrap\baanzon-upload-2.jks`
  - password file on operator machine), Play App Signing SHA-256, Apple
    Developer distribution cert/profile/APNs key, Tauri signer keypair,
    Windows/macOS code-signing certificates. None are stored in this repo; keep
    them in the operator secret store/CI secrets.
- **Store accounts (A7)**: Play Console, App Store Connect, Chrome Web Store
  (and optionally Microsoft Store) accounts, tax/trader details, listing
  screenshots/feature graphics, privacy policy URLs. Operator must own and
  complete these.
- **Physical QA (A8)**: real-device checks for camera capture, microphone/voice,
  file picker, share target, deep links (`baanzonchat://`, `baanzon://`), push
  delivery, offline fallback, Play Billing (Digital Goods API + server verify),
  TWA fullscreen/assetlinks, install/update flows, and accessibility/visual
  pass (`docs/UI-PASS-CHECKLIST.md`). Emulator covers some TWA checks but not
  Play install flow, real push tray or live payments.

## Release order recommendation

1. Web/API release verified on production (store shells load live site).
2. Android vc7 upload -> Play App Signing fingerprint -> update
   `assetlinks.json` -> internal/closed testing -> staged production rollout.
3. Desktop/mobile/extension builds only after web API is stable; complete
   signing and store accounts first (external, long lead time).
4. Share-target (`/share` route + Android share plugin) is wired in code;
   native push still needs `expo-notifications` + FCM/APNs credentials and a
   native sender before advertising push delivery. Re-run `expo prebuild` and
   verify both on physical devices.

## S-24 code/config safeguards added 2026-12-29

- **Desktop updater/signing fail closed:** `desktop/scripts/tauri-config.mjs`
  now throws if `TAURI_UPDATER_PUBKEY` is set without a non-placeholder
  `TAURI_SIGNING_PRIVATE_KEY`, rejects non-base64 pubkeys, non-https or
  credentialed `TAURI_UPDATER_ENDPOINT`, and supports
  `TAURI_REQUIRE_UPDATER=true` to refuse an updater-less release build. The
  manual desktop release workflow sets that flag when `updater=true` so a
  missing secret fails the job instead of silently shipping without updates.
  Tests: `npm run test:config` in `desktop/`.
- **Android assetlinks template:** `android-twa/assetlinks.template.json`
  carries explicit `REPLACE_WITH_*` placeholders (no fake fingerprints). The
  live `/ .well-known/assetlinks.json` route in `api/server/index.js` keeps the
  real upload/Play signing fingerprints; the operator must replace both
  placeholders from Play Console -> App integrity before any rebuild/upload
  that changes keys, and verify the served JSON matches the installed APK.
- **Mobile cleartext hardening:** `mobile/src/links.ts` only loads `https://`
  web URLs inline (http is rejected; `baanzonchat://` maps to the https app
  origin); `mobile/App.tsx` `originWhitelist` is `https://*` (with
  `mixedContentMode="never"`); `mobile/app.json` sets iOS
  `NSAppTransportSecurity.NSAllowsArbitraryLoads: false`. Android cleartext is
  blocked at the WebView layer and by Android 9+ default; no `expo-build-properties`
  dependency was added. Selfcheck covers `http://` rejection.
- **Browser extension CSP:** `browser-extension/manifest.json` declares
  `content_security_policy.extension_pages: "script-src 'self'; object-src 'none'"`
  (MV3 default tightened explicitly); `manifest.test.mjs` asserts it.
- **Desktop CSP:** `desktop/src-tauri/tauri.conf.json` keeps explicit CSP with
  `object-src 'none'` and `frame-ancestors 'none'`. Residual: `script-src`
  still includes `'unsafe-inline'` because the remote SPA shell may need inline
  scripts; removing it requires testing against the server nonce CSP before
  release.
- **External (unchanged):** signing certificates, store accounts, physical
  device QA, real Play App Signing SHA-256, Tauri signer keys and update
  manifest hosting remain operator actions tracked in A6-A8 above.
