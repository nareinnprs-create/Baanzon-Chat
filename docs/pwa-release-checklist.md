# PWA release checklist & audit (A5, updated 2026-12-28)

Audit of `client/vite.config.ts` (manifest + Workbox), `client/sw/heal.js`
registration/healing, `client/public/sw-push.js`, `client/src/components/Offline/**`,
and the routes that back the manifest (`/share`, `/offline`, shortcuts). Drift
from the 2026-12-26 audit was corrected on 2026-12-28: the manifest theme color,
the `/share` route, the fourth shortcut and the offline navigation fallback are
described as they exist now.

## Verified findings

| Area | State | Action |
| --- | --- | --- |
| Manifest identity | `id: '/'`, `name: Baanzon Chat`, `short_name: Baanzon`, `start_url: '/c/new'`, `scope: '/'`, `display: standalone`, `display_override: ['standalone','minimal-ui']`, `orientation: 'any'`, `categories: ['productivity','utilities']` | OK |
| Theme/colors | `background_color: #F0F0E9`, `theme_color: #FFFFFF` | OK — matches the synced TWA raw manifest; keep in sync with native splash if rebranded |
| Icons | `client/public/assets/` contains `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon-180x180.png`, `icon-192x192.png`, `icon-512x512.png`, `maskable-icon.png`; all referenced by manifest | OK — verify maskable safe zone visually before store submission |
| Shortcuts | `/c/new` (New chat), `/voice` (Talk to Diya), `/deep-research` (Deep research), `/offline` (Scan document); routes exist | OK — note the "Scan document" shortcut currently targets `/offline`, not a camera-scan query |
| Camera-scan shortcut | Manifest has a fourth shortcut labelled "Scan document" pointing at `/offline`; no `/document-ai?scan=1` shortcut | Optional: retarget when a dedicated camera-scan URL is confirmed |
| `share_target` action | Manifest declares `action: '/share'`, `method: 'GET'`, params `title/text/url`. `routes/index.tsx` now defines a public `/share` route (`loadShareTargetRoute` → `ShareTargetRoute`, which renders `ShareTargetHandler`); the old missing-route blocker is resolved. | Verify on a device (installed PWA share sheet → `/share` preview → "Use in new chat"); no code blocker remains in the router. |
| Share target stale query | `ShareTargetHandler` kept the initial `window.location.search` in state; re-rendering with a new query did not update the preview | **Fixed** in `client/src/components/Offline/ShareTargetHandler.tsx` (`useEffect` sync on `search`) + test |
| Service worker navigation | `navigateFallback: null` and `index.html` in `globIgnores` (LibreChat mutates `index.html` per request for subpath/language). Precache covers hashed js/css + manifest icons; `locale-chunks` are StaleWhileRevalidate; `importScripts: ['sw-heal.js', 'sw-push.js']`; `registerType: 'autoUpdate'`; `devOptions.enabled: false`. `sw-push.js` intercepts navigation GETs network-first and falls back to the cached `/offline.html` page. | Expected trade-off: **offline cold navigation/refresh serves the cached `/offline.html` fallback, not the full app shell**. The shell relies on the browser HTTP cache once loaded; document "requires one online load per session". |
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
   - Go offline and refresh: confirm the cached `/offline.html` fallback is
     served by `sw-push.js` (after the first online load) and that the full
     app shell still requires network/HTTP cache.
3. **Install prompt**:
   - Fresh Chromium profile: banner appears after `beforeinstallprompt`;
     Install opens the prompt; accept hides it and launches standalone.
   - Dismiss persists across reload; standalone mode renders no banner.
   - iOS Safari: no banner; manual Add to Home Screen works.
4. **Share target** (`/share` route exists; device verification still required):
   - Install the PWA, share text/url from another app; it opens `/share` with
     params and shows the preview; "Use in new chat" seeds the draft and lands
     on `/c/new`; dismiss hides it.
   - Repeat while offline and confirm expected failure/fallback.
5. **Shortcuts**: long-press installed icon; New chat (`/c/new`), Diya
   (`/voice`), Deep research (`/deep-research`) and Scan document (`/offline`)
   open the right routes.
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
- The "Scan document" shortcut targets `/offline`; retargeting it to a
  camera-scan URL requires edits to `client/vite.config.ts` (outside this
  slice's allowed files).
- Offline cold start serves only the `/offline.html` fallback, not the app
  shell; the full shell still requires one online load per session. This
  remains the largest PWA UX gap.
