# Offline & Low-Data Mode (A3 web/PWA)

Client-side offline/low-data building blocks for the web/PWA surface, plus
guidance for the Expo WebView wrapper (`mobile/`) and Tauri desktop. No new
dependencies; all storage is best-effort with in-memory fallback when
`localStorage`/IndexedDB is blocked.

## Files added / changed

| Path | Purpose |
| --- | --- |
| `client/src/hooks/useNetworkStatus.ts` | `useNetworkStatus()` (`online`, `saveData`, `effectiveType` + listeners), `getNetworkStatus()`, `isSlowNetwork()` |
| `client/src/utils/offlineCache.ts` | TTL + stale-while-revalidate cache for `notes`, `study`, `tasks`, `today` payloads (localStorage + memory fallback) |
| `client/src/hooks/useOfflineQueue.ts` | Existing chat-send queue hook extended with offline dedupe + `MAX_PENDING_SENDS`; new persisted feature-action queue (`createOfflineActionQueue`, `useOfflineActions`, `useOfflineActionSummary`) with dedupe, max size, error clearing, auto-drain on reconnect |
| `client/src/components/Offline/OfflineBanner.tsx` | App-level offline banner, 2G/Save-Data low-data prompt, queued/failed sync row |
| `client/src/components/Offline/OfflineSettings.tsx` | Settings panel: network summary, persisted low-data toggle, queue sync/clear-failed, cache list/clear |
| `client/src/components/Offline/InstallPrompt.tsx` | `beforeinstallprompt` install banner (hidden when standalone/installed/dismissed; dismissal persisted) |
| `client/src/components/Offline/CameraScanButton.tsx` | Rear-camera file input shortcut (`accept="image/*" capture="environment"`) |
| `client/src/components/Offline/ShareTargetHandler.tsx` | Share-target landing UI (`?title=&text=&url=`) that seeds a new-chat draft |
| `client/src/components/Offline/lowData.ts` | Persisted low-data preference, `useLowDataMode()`, DOM application (image placeholders, video autoplay/preload off) |
| `client/src/components/Offline/OfflineRoot.tsx` | Single mount point: applies low-data mode + renders banner/share/install |
| `client/src/components/Offline/offlineCache.ts` | `clearOfflineData()`: clears offline localStorage keys, all CacheStorage caches and offline IndexedDB databases |
| `client/src/components/Offline/index.ts` | Barrel exports |
| `mobile/OFFLINE.md` | Native wrapper offline/share/camera guidance (additive docs only) |
| `e2e/offline.spec.ts` | Playwright offline shell/banner/queue checks with graceful skip when not wired/authenticated |

Existing files untouched: `client/src/utils/offline/**` (chat IndexedDB store/queue),
`client/vite.config.ts`, locale files, registries listed in
`docs/india-api-contract.md`.

## Parent wiring

1. **Layout**: mount `<OfflineRoot />` once inside the authenticated app shell
   (above routes, e.g. next to the existing banner slot). It applies low-data
   mode globally and renders `OfflineBanner`, `ShareTargetHandler` and
   `InstallPrompt`.
2. **Settings**: render `<OfflineSettings />` inside the settings surface (or a
   new `/settings/offline` route).
3. **Camera scan**: place `<CameraScanButton onCapture={...} />` in the composer
   or document-AI screen. Without `onCapture` the default handler stores
   `sessionStorage['baanzon.pendingScan']` and dispatches
   `window` CustomEvent `baanzon:camera-scan` with
   `{ fileName, mimeType, size, dataUrl, capturedAt }`, which the parent can
   forward to `POST /api/india/documents/ocr` (`{ imageBase64: dataUrl.split(',')[1], fileName }`).
4. **Share target route**: add a public/authenticated route `/share` that renders
   `<ShareTargetHandler />` (or redirects to `/c/new` keeping the query string).
5. **Feature actions**: in each offline-capable feature screen (tasks, notes,
   study, today) call `useOfflineActions(handler)` once so the singleton queue
   registers its transport and auto-drains on reconnect. Multiple screens can
   enqueue; the last mounted handler drains.

```ts
const { enqueueAction, pendingCount, failedCount, clearErrors, flush } =
  useOfflineActions(async (action) => {
    switch (action.type) {
      case 'task.complete':
        await api.post(`/api/india/tasks/${id}/complete`, action.payload);
        return true;
      case 'note.save':
        await api.put(`/api/india/notes/${id}`, action.payload);
        return true;
      default:
        return true;
    }
  });

// while offline:
enqueueAction({ type: 'task.complete', payload: { id }, dedupeKey: `task:${id}` });
```

Queue guarantees:
- **Persistence**: feature actions in `localStorage['baanzon.offlineActions.v1']`;
  chat sends in the existing IndexedDB `baanzon-offline` / `pendingSends` store.
- **Dedupe**: explicit `dedupeKey`, otherwise `type + JSON.stringify(payload)`.
  Re-enqueuing a duplicate refreshes payload and resets a failed item to pending.
- **Max size**: 50 (`MAX_OFFLINE_ACTIONS` / `MAX_PENDING_SENDS`); further
  enqueues throw `Offline action queue is full` / `Offline queue is full`.
- **Errors**: failed actions stay queued with `status: 'failed'` and `error`;
  `clearErrors()` resets them to pending, `flush()` retries them. Chat sends
  show the existing composer retry/failure toast behaviour.
- **Auto-drain**: `useOfflineActions` and `useOfflineQueue` flush when
  connectivity returns (`online` event) and on mount when already online.

## Cached workspace payloads (TTL + stale-while-revalidate)

```ts
import { getOfflineCache } from '~/utils/offlineCache';

const cache = getOfflineCache();
// returns fresh cache, or stale cache immediately + refreshes in background when online,
// or null when offline with nothing cached.
const notes = await cache.swr('notes', () => fetchNotes(), {
  ttlMs: 5 * 60_000, // default 5 min
  onUpdate: (fresh) => setNotes(fresh),
});
```

Keys are `notes`, `study`, `tasks`, `today` (any string key works) stored under
`baanzon.offlineCache.v1:<key>` as `{ data, updatedAt }`. Expired entries are
kept and flagged `stale` for offline fallback. Writes are best-effort; quota or
blocked storage never fails the screen.

## Clearing offline data (`clearOfflineData`)

`client/src/components/Offline/offlineCache.ts` exports async
`clearOfflineData()`, returning
`{ cleared, localStorageKeys, cacheNames, indexedDbNames }`. It is best-effort
and never throws when a storage API is missing or blocked.

- **localStorage**: removes keys starting with `baanzon.offline.` or
  `baanzon.offlineCache` (plus legacy keys containing `offlinecache`). This
  covers the workspace SWR cache (`baanzon.offlineCache.v1:*`). Unrelated keys,
  the low-data preference (`baanzon.lowDataMode`) and the feature action queue
  (`baanzon.offlineActions.v1`, which does not use those prefixes) are left
  untouched — queued feature actions survive `/clear-cache`; clear them via the
  queue API if a hard reset is needed.
- **CacheStorage**: when `caches` is available, deletes **every** cache returned
  by `caches.keys()` via `caches.delete(name)`, including Workbox precache,
  runtime caches and `locale-chunks`. After a clear, an installed PWA has no
  precached shell until the next online load repopulates it; an offline cold
  start immediately after clearing can fail. `cleared` counts each deleted
  cache name.
- **IndexedDB**: deletes the known offline chat database `baanzon-offline`
  (composer drafts and `pendingSends`) and any database returned by
  `indexedDB.databases()` whose name matches `/offline/i`. Older
  Firefox/Safari builds without `indexedDB.databases()` still delete the known
  `baanzon-offline` database. If an open connection blocks deletion,
  `onblocked` resolves as not deleted and the database is left until reload.
- **Wiring**: `/clear-cache` in `useChatFirstSlash` awaits `clearOfflineData()`
  and returns `data: { cleared, localStorageKeys, cacheNames, indexedDbNames }`;
  the server `clientAction: { type: 'clearCache' }` path awaits the same
  utility. `cleared` is the total count of localStorage keys + caches +
  IndexedDB databases removed.
- **Settings panel**: `OfflineSettings` "Clear cached data" still calls only
  `getOfflineCache().clear()` (workspace payloads), so queued offline actions,
  CacheStorage and IndexedDB survive it. Use `/clear-cache` for a full device
  clear.

## Sync and conflict limitations

- **Single-device only**: both queues and the SWR cache live in this browser's
  localStorage/IndexedDB. There is no server-side queue, cross-tab lock or
  cross-device replay; clearing site data drops unsent items, and `/clear-cache`
  drops queued chat sends (IndexedDB `baanzon-offline`) plus the SWR cache
  while feature actions in `baanzon.offlineActions.v1` remain.
- **Queue drain order**: chat sends drain per conversation in FIFO order on
  reconnect; feature actions drain sequentially over a snapshot of the queue.
  Failed items stay with `status: 'failed'` and are retried on the next flush.
  A retried request that already reached the server can duplicate unless the
  API handler is idempotent; the client sends no idempotency key.
- **No conflict resolution**: cached payloads use last-write-wins per key
  (stale-while-revalidate overwrites with the newest response). Two tabs or
  devices editing the same note/task while offline will overwrite each other;
  there is no version check, merge or tombstones.
- **Queue full**: both queues cap at 50 items (`MAX_PENDING_SENDS` /
  `MAX_OFFLINE_ACTIONS`); further enqueues throw and the UI shows a failure.
- **Clock/TTL**: stale detection uses the device clock; a wrong clock only
  changes when entries are flagged stale, never drops data.

## Low-data / 2G-friendly behaviour

- `useNetworkStatus()` listens to `online`, `offline` and
  `navigator.connection` `change`; `saveData` and `effectiveType`
  (`slow-2g`, `2g`, `3g`, `4g`) drive behaviour.
- `useLowDataMode()` persists the toggle at `localStorage['baanzon.lowDataMode']`
  and activates automatically when the browser sends `Save-Data`.
- When active, `applyLowDataMode(true)`:
  - sets `<html data-low-data="true">` and injects `#baanzon-low-data-style`;
  - replaces non-essential `<img>` `src` with a 1x1 placeholder (original
    `src`/`srcset` stored and restored on disable); opt out per image or subtree
    with `data-low-data-allow`;
  - removes `autoplay`, sets `<video preload="none">` and pauses videos;
  - hides `[data-heavy-media]` and YouTube/Vimeo iframes via CSS;
  - watches newly inserted nodes with a `MutationObserver`.
- On 2G/3G/Save-Data links `OfflineBanner` offers a one-tap "Turn on low-data
  mode" action instead of silently changing layout.

## Manifest changes required (parent — do not edit shared config from this slice)

`client/vite.config.ts` already defines `share_target` (`GET /share`,
`params: title/text/url`) and three shortcuts. Only the camera scan shortcut
needs to be added inside `VitePWA({ manifest: { shortcuts: [...] } })`:

```json
{
  "name": "Scan document",
  "short_name": "Scan",
  "description": "Open the camera to scan a note or receipt",
  "url": "/document-ai?scan=1"
}
```

Notes:
- `url` must be a route the parent wires (`/document-ai?scan=1` per contract;
  `/c/new?scan=1` works if the composer hosts the scan button).
- Keep `share_target` as-is; it already matches `ShareTargetHandler`'s
  `title`/`text`/`url` query params.
- `workbox.navigateFallback` is currently `null`, so an offline cold navigation
  to `/share` is not served by the service worker. If offline share-target
  launches matter, add a precached shell/navigation fallback for `/share` (or
  accept that shared links require connectivity to open).
- Optional: add `NetworkFirst` runtime caching for `/api/india/today`,
  `/api/india/tasks`, `/api/india/notes` if you want SW-level caching in
  addition to `offlineCache`; the client cache already covers offline display.

## Install UX

- `InstallPrompt` shows only after Chromium fires `beforeinstallprompt`;
  `prompt()` is called from the click handler and the banner hides on accept,
  `appinstalled`, standalone display mode, or persisted dismissal
  (`localStorage['baanzon.installPromptDismissed'] = '1'`).
- iOS Safari does not fire `beforeinstallprompt`; document "Share → Add to Home
  Screen" in onboarding/help (no banner is rendered there).

## Mobile wrapper (Expo WebView) & desktop (Tauri)

See `mobile/OFFLINE.md`. Summary:
- The WebView loads the same PWA, so `OfflineRoot`, `OfflineSettings`,
  `offlineCache` and the action queue work unchanged; WebView keeps
  `domStorageEnabled`/`sharedCookiesEnabled` and uses `LOAD_DEFAULT` HTTP cache.
- Offline cold-start shows the existing native overlay (Retry / Open in
  browser); cached notes/tasks render once the shell loads from WebView cache.
- Android `ACTION_SEND` `text/plain` intent is registered in `mobile/app.json`
  but reading `Intent.EXTRA_TEXT` requires a native module/config plugin (not
  added). Shared text is not forwarded into the WebView yet; the PWA
  `share_target` covers installed-browser sharing.
- Camera capture uses the existing `CAMERA` permission and WebView file chooser
  (`allowFileAccess`, `mediaCapturePermissionGrantType`), so
  `<input capture="environment">` works in the wrapper.
- No native code or dependencies were added to `mobile/`; only
  `mobile/OFFLINE.md` was created.

## E2E

`e2e/offline.spec.ts` uses the existing Playwright stub server (unauthenticated
landing/login). It verifies the shell stays usable across
`context.setOffline(true/false)`, and checks the offline banner/queue drain only
when the banner/composer is present; otherwise those tests skip with a clear
reason (parent must wire `OfflineRoot` and provide an authenticated composer
session to exercise queue drain end-to-end).

## Unit tests

```bash
cd client
npx jest src/components/Offline src/utils/offline --coverage=false
```

Covers cache TTL/SWR/error paths, network listeners, low-data DOM transforms,
action queue dedupe/max/flush/retry/concurrency/hooks, chat-send dedupe/max/
reconnect, banner/settings/install/camera/share components.
