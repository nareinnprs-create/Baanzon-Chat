# Mobile Wrapper — Offline, Low-Data & Shortcuts Guidance

Additive guidance only: no native modules, permissions, or dependencies were
added. `App.tsx` and `app.json` are unchanged, so `expo export` / existing
self-checks keep working.

## What already works in the WebView

The wrapper loads the live PWA (`https://baanzonchat.opraiz.com`) in
`react-native-webview`, so the web offline layer runs unchanged inside it:

- **Offline banner & queue**: `OfflineRoot` (`OfflineBanner`, `InstallPrompt`,
  `ShareTargetHandler`) and `OfflineSettings` work inside the WebView once the
  parent wires them in the web app. Chat sends persist in IndexedDB
  (`domStorageEnabled` is on) and feature actions in `localStorage`; both drain
  on the WebView `online` event.
- **Cached notes/tasks/study/today**: `offlineCache.ts` uses `localStorage`
  inside the WebView, so the last-known payloads survive app restarts as long as
  the WebView keeps its data (default).
- **Low-data mode**: `navigator.connection` is often unavailable in Android
  WebView/iOS WKWebView; the manual toggle persisted in
  `localStorage['baanzon.lowDataMode']` still applies images/video rules, and
  Save-Data is honoured where the platform exposes it.
- **Camera scan**: `app.json` already requests `android.permission.CAMERA` and
  `NSCameraUsageDescription`; `App.tsx` enables `allowFileAccess` and
  `mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"`. The hidden
  `<input type="file" accept="image/*" capture="environment">` in
  `CameraScanButton` therefore opens the native camera/file chooser.
- **Offline cold start**: the existing `ErrorOverlay` in `src/Overlay.tsx`
  shows the load error with **Retry** and **Open in browser**. The WebView uses
  the platform HTTP cache (`LOAD_DEFAULT`); no explicit offline page is bundled.

## Safe native tuning (optional, not applied here)

If cold-start offline UX needs to be stronger later, these are additive
`WebView` props in `App.tsx` (verify with `npm run typecheck` + `npm run selfcheck`
inside `mobile/` before merging):

```tsx
cacheEnabled
cacheMode="LOAD_DEFAULT" // Android: use LOAD_CACHE_ELSE_NETWORK only for an offline-first build
```

Do not set `cacheMode="LOAD_CACHE_ONLY"` for the main app: it would serve stale
JS bundles after deploys. For a custom native offline screen, prefer keeping
`ErrorOverlay` and letting the web shell load from cache.

## Share intent (Android)

`mobile/app.json` registers `ACTION_SEND` / `text/plain`, which launches the
app, but `Intent.EXTRA_TEXT` is not readable from JS without a native module or
config plugin (deliberately not added: no new native dependencies). Until a
plugin is added, shared text is not forwarded into the WebView. The PWA
`share_target` (`/share` → `ShareTargetHandler`) covers installed-browser
sharing; for in-app sharing, the web UI's own share buttons work in the WebView.

If native share is added later, a config plugin should map `EXTRA_TEXT` to a
deep link (`baanzonchat://c/new?text=...`) or inject it via the bridge script
in `src/bridge.ts`; no change is needed in the offline queue.

## Deep links

`baanzonchat://` links are mapped by `src/links.ts` to the app origin. The
camera scan manifest shortcut (`/document-ai?scan=1`) can be opened from the
home-screen shortcut or via `baanzonchat://document-ai?scan=1` (the wrapper
keeps query strings in `resolveDeepLink`).

## iOS notes

- WKWebView does not fire `beforeinstallprompt`; the native app is already
  installed, so `InstallPrompt` renders nothing.
- iOS may purge WKWebView website data under storage pressure; cached notes are
  best-effort, not a guaranteed archive. The API remains the source of truth.
- `capture="environment"` opens the camera picker in WKWebView on iOS 11+;
  photo library selection is still available through the same input.

## Desktop (Tauri)

`desktop/` wraps the same web build, so the offline components and cache behave
identically. Tauri's webview shares the same `localStorage`/IndexedDB
limitations as the mobile wrapper; no extra config is required for this slice.
