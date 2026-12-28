# Baanzon Chat Mobile

Expo (React Native) wrapper that loads the live web app at
`https://baanzonchat.opraiz.com` in a `react-native-webview`. Dependencies are
limited to `expo`, `expo-status-bar`, `react`, `react-native`,
`react-native-safe-area-context` and `react-native-webview`; this directory has
its own `package.json`/`package-lock.json` and is not part of the root npm
workspace.

## Structure

| File | Responsibility |
| --- | --- |
| `App.tsx` | WebView host: navigation, deep links, back button, foreground refresh, device/push sync orchestration |
| `src/config.ts` | App URL/origin, scheme, colors, app version (read from `app.json`) |
| `src/links.ts` | `baanzonchat://` → `https://baanzonchat.opraiz.com/...` mapping and URL validation |
| `src/bridge.ts` | Injected WebView bridge, message parsing, token expiry helper |
| `src/devices.ts` | `POST /api/devices` / `PATCH /api/devices/:id` registration with Bearer token |
| `src/push.ts` | `GET /api/push` config + `POST /api/push/subscribe` with Bearer token |
| `src/nativePush.ts` | Optional `expo-notifications` adapter: detects the linked Expo native modules (`ExpoPushTokenManager`, `ExpoNotificationPermissionsModule`) on `globalThis.expo.modules` without importing the package, requests permission, stores the FCM/APNs token on the device row (`pushToken`/`pushProvider`), reports `unavailable`/`unsupported` instead of pretending |
| `plugins/withAndroidShareText.js` | Expo config plugin that forwards Android `ACTION_SEND` `EXTRA_TEXT` as `baanzonchat://share?text=…` (reuses the existing Linking/deep-link path) |
| `eas.json` | EAS build/submit profiles (`development`, `preview`, `production`); no project id until `eas init` |
| `src/safeArea.tsx` | Safe-area provider/frame and light status bar |
| `src/Overlay.tsx` | Loading overlay and offline/error overlay with Retry and Open in browser |
| `scripts/selfcheck.ts` | Assert-based checks for links, bridge, devices, push and share-plugin logic |

## Behaviour

- **WebView**: cookies, DOM storage and third-party cookies enabled; web
  navigations (including auth/checkout redirects) stay in the WebView, only
  `mailto:` and `tel:` are handed to the OS. File uploads, camera capture and
  microphone use the WebView file chooser and inline media playback
  (`allowFileAccess`, `allowsInlineMediaPlayback`,
  `mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"`).
- **Errors**: main-frame load errors, HTTP errors and renderer/process crashes
  show an overlay with the reason, **Retry** (remounts the WebView) and **Open
  in browser**.
- **Deep links**: `scheme` is `baanzonchat`. `baanzonchat://c/new?x=1` maps to
  `https://baanzonchat.opraiz.com/c/new?x=1`. Links are rejected when they
  contain whitespace/control characters/backslashes, `//` or `..` segments, or
  resolve outside the app origin. Android registers a `VIEW` intent filter for
  `baanzonchat://`; iOS registers the URL scheme.
- **Share to app**: Android registers an `ACTION_SEND` / `text/plain` intent
  filter. The local config plugin `plugins/withAndroidShareText.js` (registered
  in `app.json`) patches the generated Kotlin `MainActivity` so `onCreate` and
  `onNewIntent` rewrite shared text into `baanzonchat://share?text=<encoded>`.
  React Native `Linking` then delivers it through the existing deep-link path to
  the web `/share` route (`ShareTargetRoute`), with no new npm dependency.
- **Bridge** (`src/bridge.ts`): injected before content load and after load,
  only on the app origin. It exposes `window.__baanzonBridge` to:
  - read/create a persistent `deviceId` in `localStorage['baanzon.deviceId']`
    (same key as the web client) and remember the mobile device row id in
    `baanzon.mobileDeviceRowId`;
  - observe `Authorization: Bearer …` headers on XHR/fetch and `tokenUpdated`
    events, reporting the current token to the app;
  - refresh the session with `POST /api/auth/refresh` (`credentials: include`)
    and dispatch `tokenUpdated` so the web app swaps its axios header;
  - probe `PushManager`/`Notification`/`serviceWorker` and subscribe through
    `/sw.js` when available.
- **Devices**: once a token and bridge state exist, the app registers
  (`POST /api/devices`) or heartbeats (`PATCH /api/devices/:id`, 12 h throttle)
  with `Authorization: Bearer <token>`, `platform` (`android`/`ios`),
  `deviceName`, `os`, `browser: "Baanzon Chat Mobile"`, `appVersion`,
  `userAgent` and `lastSeenAt`. A `404` recreates the row; `401/403` triggers
  one token refresh and retry.
- **Push**: Web Push is attempted only when the WebView reports `PushManager`
  support and `GET /api/push` returns `{ enabled: true, publicKey }`; the
  subscription JSON is posted to `POST /api/push/subscribe` with the Bearer
  token. Android WebView and iOS WKWebView normally do not expose `PushManager`,
  so `src/nativePush.ts` adds the native seam: when `expo-notifications` is
  installed and linked it asks permission, reads the FCM/APNs token (or an Expo
  token when `extra.eas.projectId`/`projectId` is supplied) and `PATCH`es the
  existing device row with `pushToken` + `pushProvider`. The server stores the
  token (`Device.pushToken`, never echoed back) and returns `pushProvider`; if
  the module is missing or the server does not echo `pushProvider`, the adapter
  returns `unavailable`/`unsupported` and does not claim registration. Delivery
  (FCM/APNs credentials, a native sender) is still external.
- **Foreground refresh**: on `AppState` `active`, the token is refreshed when
  missing or within two minutes of expiry, and device heartbeat/push sync are
  re-run.
- **Permissions**: `app.json` declares camera, microphone, photo library and
  notification usage on iOS (`infoPlist`) and `CAMERA`, `RECORD_AUDIO`,
  `READ_MEDIA_IMAGES`, `POST_NOTIFICATIONS` on Android. The system file picker
  used by `<input type="file">` does not require storage permission; remove
  `READ_MEDIA_IMAGES` if Play data-safety review objects to it.

## Requirements

- Node.js 20+ and npm
- Expo Go (SDK 58) or an Android/iOS simulator for local runs
- Android Studio + JDK 17 (Android) or Xcode on macOS (iOS) for native builds
- Expo account / EAS CLI for cloud builds (`npm install -g eas-cli`)

## Install / checks

```bash
cd mobile
npm install
npm run typecheck                  # tsc --noEmit
npm run selfcheck                  # assert-based logic checks
npx expo export --platform android # Metro/Hermes bundle check -> dist/
```

## Run in development

```bash
npm start          # Expo dev server; scan QR with Expo Go
npm run android    # open on a connected Android device/emulator
npm run ios        # open on an iOS simulator (macOS only)
```

## Build installable artifacts

Native `android/` and `ios/` projects are generated by Expo prebuild and are
gitignored.

### Android

```bash
npx expo prebuild --platform android --clean
cd android
./gradlew assembleRelease        # APK -> app/build/outputs/apk/release/
./gradlew bundleRelease          # AAB -> app/build/outputs/bundle/release/
```

Or with EAS (cloud): `npx eas-cli build --platform android --profile production`.

### iOS

```bash
npx expo prebuild --platform ios --clean
npx eas-cli build --platform ios --profile production
```

## External steps not done in this repo

- **Signing**: create/obtain a release keystore (or EAS credentials) for
  `com.opraiz.baanzonchat`; the TWA upload key in `android-twa/RELEASE.md` can
  be reused only if its signing details are supplied. For iOS, an Apple
  Developer account, distribution certificate and provisioning profile are
  required.
- **EAS config**: `eas.json` profiles exist, but `owner`/`extra.eas.projectId`
  are not set; run `npx eas-cli init` / `eas build:configure` with an Expo
  account and log in before cloud builds.
- **iOS capabilities**: `UIBackgroundModes: ["remote-notification"]` is set,
  but the Push Notifications capability/APNs key must be enabled in the Apple
  Developer portal and Xcode during signing.
- **Native push**: `src/nativePush.ts` is ready, but `expo-notifications` is not
  installed (no dependency was added in this change). Install it with Expo's
  version resolver, add its config plugin, supply Firebase
  `google-services.json` (Android) and an APNs key / `GoogleService-Info.plist`
  or APNs auth key (iOS), and set the Expo project id for Expo push tokens.
  These credential files are gitignored and must come from EAS secrets/operator.
- **Share-to-app payload**: handled by `plugins/withAndroidShareText.js`; run
  `npx expo prebuild --platform android --clean` and verify on a device that
  sharing text opens `/share` with the text prefilled.
- **Store submission**: replace `assets/icon.png` / `assets/adaptive-icon.png`
  with 1024x1024 sources if required, prepare screenshots, privacy policy and
  Play/App Store data-safety answers (camera, microphone, photos, notifications,
  device identifiers), and complete Play Console / App Store Connect listings.

## Related web-app wiring (not in `mobile/`)

- `client/vite.config.ts` PWA manifest declares `share_target` (`GET /share`
  with `title`, `text`, `url`) and `client/src/routes/index.tsx` now serves
  `/share` via `ShareTargetRoute` (renders `ShareTargetHandler`). Android
  share-sheet text maps to the same `/share?text=…` URL.
- Deep links target existing web routes (`/c/new`, `/voice`, `/deep-research`,
  `/share`); the PWA manifest's fourth shortcut (`Scan document`) currently
  points at `/offline`, not a camera-scan deep link.
