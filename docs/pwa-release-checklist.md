# PWA release checklist & audit (A5, 2026-12-26)

Audit of `client/vite.config.ts` (manifest + Workbox), `client/sw/heal.js`
registration/healing, `client/src/components/Offline/**`, and the routes that
back the manifest (`/share`, `/offline`, shortcuts). No manifest/SW config was
changed in this slice (`vite.config.ts` and `routes/index.tsx` are owned
elsewhere); one verified UI bug in `ShareTargetHandler` was fixed and tested.

## Verified findings

| Area | State | Action |
| --- | --- | --- |
| Manifest identity | `id: '/'`, `name: Baanzon Chat`, `short_name: Baanzon`, `start_url: '/'`, `scope: '/'`, `display: standalone`, `display_override` | OK |
| Theme/colors | `background_color: #F0F0E9`, `theme_color: #303438` | OK — keep in sync with native splash if rebranded |
| Icons | `client/public/assets/` contains `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon-180x180.png`, `icon-192x192.png`, `icon-512x512.png`, `maskable-icon.png`; all referenced by manifest | OK — verify maskable safe zone visually before store submission |
| Shortcuts | `/c/new`, `/voice`, `/deep-research`; all three routes exist in `client/src/routes/index.tsx` | OK |
| Camera-scan shortcut | Not in manifest yet (documented in `docs/offline-low-data.md`) | Optional add when `/document-ai?scan=1` or `/c/new?scan=1` is confirmed as target |
| `share_target` action | Manifest declares `action: '/share'`, `method: 'GET'`, params `title/text/url`. **Verified bug:** `routes/index.tsx` only defines `share/:shareId` (public `ShareView`), so `/share?title=…` matches no route. `ShareTargetHandler` is rendered by `OfflineRoot` inside the authenticated `Root` shell, not on the public `/share` route. | **Blocker before advertising share-target**: add a public/authenticated `share` route that renders `<ShareTargetHandler />` (or redirects to `/c/new` preserving the query string), or point `share_target.action` at a new route that does. Not edited in this slice (route file outside scope). |
| Share target stale query | `ShareTargetHandler` kept the initial `window.location.search` in state; re-rendering with a new query did not update the preview | **Fixed** in `client/src/components/Offline/ShareTargetHandler.tsx` (`useEffect` sync on `search`) + test |
| Service worker navigation | `navigateFallback: null` and `index.html` in `globIgnores` (LibreChat mutates `index.html` per request for subpath/language). Precache covers hashed js/css + manifest icons; `locale-chunks` are StaleWhileRevalidate; `importScripts: ['sw-heal.js']`; `registerType: 'autoUpdate'`; `devOptions.enabled: false`. | Expected trade-off: **offline cold navigation/refresh to any route is not served by the SW**. The shell relies on the browser HTTP cache once loaded. If offline cold launch is a release requirement, add a precached shell/navigation fallback; otherwise document "requires one online load per session". |
| Cache clear vs SW | `/clear-cache` (`clearOfflineData`) deletes **all** CacheStorage caches, including Workbox precache, plus offline IndexedDB and offline localStorage keys | Expected: after clearing, the next load needs network to repopulate the precache; warn users in release notes/support docs |
| Install prompt | `InstallPrompt` listens for `beforeinstallprompt`, calls `preventDefault()`, prompts only from click, hides on accept/`appinstalled`/standalone/dismissed; dismissal persisted in `baanzon.installPromptDismissed`; no banner on iOS Safari (no event) | OK — document "Share → Add to Home Screen" for iOS |
| Offline route | `/offline` renders `WorkspaceShell` + `OfflineSettings`; settings clears only workspace SWR cache, `/clear-cache` clears device offline data | OK — copy explains the difference? Consider noting full clear in UI copy |
| Locale fallbacks | Offline/ChatFirst UI strings use `localizeOrFallback`; 44 keys are not in `en` (see `docs/translation-status.md`) | Non-English users see English fallbacks until keys are promoted |

## Pre-release manual checklist

1. **Build & serve production bundle** (`npm run build` in `client` + backend),
   open DevTools → Application:
   - Manifest loads with no console errors; `id`, `start_url`, `scope`,
     `display`, icons all resolve with HTTP 200 and correct sizes.
   - Run Lighthouse PWA audit; confirm installability criteria pass.
2. **Service worker**:
   - SW registers, activates, and `sw-heal.js` is imported.
   - Check precache manifest includes hashed js/css and manifest icons; no
     duplicate `manifest.webmanifest`; icons have content revisions (not
     `revision: null`).
   - Deploy a new build and confirm `autoUpdate` reloads stale clients.
   - Go offline and refresh: document/confirm current behaviour (no SW
     navigation fallback; browser HTTP cache only).
3. **Install prompt**:
   - Fresh Chromium profile: banner appears after `beforeinstallprompt`;
     Install opens the prompt; accept hides it and launches standalone.
   - Dismiss persists across reload; standalone mode renders no banner.
   - iOS Safari: no banner; manual Add to Home Screen works.
4. **Share target** (after `/share` route blocker is fixed):
   - Install the PWA, share text/url from another app; it opens `/share` with
     params and shows the preview; "Use in new chat" seeds the draft and lands
     on `/c/new`; dismiss hides it.
   - Repeat while offline and confirm expected failure/fallback.
5. **Shortcuts**: long-press installed icon; New chat, Diya (`/voice`), Deep
   research open the right routes.
6. **Offline/low-data**:
   - Toggle low-data in `/offline` and from the 2G banner; reload persists.
   - Queue a chat send/feature action offline, reconnect, confirm drain and
     failure retry.
   - Run `/clear-cache`; confirm offline localStorage keys, CacheStorage
     caches and `baanzon-offline` IndexedDB are gone; unrelated keys remain.
7. **Icons/branding**: verify 192/512/maskable safe zone, dark/light splash
   colors, and apple-touch-icon on iOS home screen.
8. **Analytics/RUM**: confirm `assets/rum.*.js` remains excluded from precache
   and `query-devtools` stays ignored.

## Known limitations

- No automated manifest/SW test was added in this slice; the only new test is
  `ShareTargetHandler` query-change coverage.
- `/share` share-target route and camera-scan shortcut require edits to
  `client/src/routes/index.tsx` and/or `client/vite.config.ts` (outside this
  slice's allowed files).
- Offline cold start without a navigation fallback remains the largest PWA UX
  gap; see the service worker row above.
