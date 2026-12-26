# Wave 5 - Memory, Search, Notifications depth

Updated: 2026-12-26. Scope: remaining code-side C6 / C19 / C20 depth.
No deploy/Runpod changes, no new vector provider, no git commit.

## C6 - Memory

Delivered:

- Client wire types (`packages/data-provider/src/types/queries.ts`) now carry `source`, `confidence`, `expiresAt`, `metadata` on `TUserMemory`, `TMemoryMetadataInput`, and `expiringSoon` on `MemoriesResponse`.
- `dataService.updateMemory` / `updateMemoryById` / `createMemory` forward optional metadata/expiry fields; the Memories mutation forwards them from the edit dialog.
- Memory panel UI:
  - `MemoryCard` renders source, confidence, expiry and compact metadata entries.
  - `MemoryEditDialog` edits source, confidence, expiry (`expiresInDays` / clear expiry) and JSON metadata; validation lives in `client/src/utils/memory.ts` (`parseMemoryMetadataDraft`).
  - `MemoryPanel` shows an "Expiring soon" section from `GET /api/memories` `expiringSoon` (now includes `id` / `agentId` when present).
- Opaque `PATCH /api/memories/id/:id` now accepts `expiresInDays` (`null` clears) via `packages/api/src/memory/handlers.ts`; `setMemoryById` in `packages/data-schemas` persists/clears `expiresAt`.
- Deterministic recall:
  - New helper `packages/api/src/memory/recall.ts` (`recallMemories`) with optional injected `vectorSearch` seam. Without it (the default) it ranks live memories using `rankMemoriesForQuery` and returns `{ memories, mode: 'deterministic', fallback: true, fallbackReason: 'vector_not_configured', query, limit }`.
  - If an injected seam returns `null` or throws, recall falls back deterministically with `fallbackReason: 'vector_unavailable'`.
  - New endpoint `GET /api/memories/recall?q=&limit=` (same auth/permission/config middleware as `GET /api/memories`; default limit 5, hard cap 20).

External embedding config (not shipped):

- No memory embedding/vector provider is added or wired. Memory rows already have an `embedding` pointer field (`vectorId`, optional `model`, `dimensions`, `embeddedAt`) and `setMemoryEmbedding` exists for a future external embedder, but no env var currently configures one.
- To enable semantic memory recall later, wire an external embedder/vector store into `recallMemories({ vectorSearch })` (and backfill `embedding` pointers). Until then every recall call explicitly reports deterministic fallback; the route never claims semantic recall.
- The existing RAG vector settings (`rag.vectorStore` / `RAG_API_URL` / pgvector config) are for knowledge collections only and are not consumed by memory recall.

Limits:

- Vector recall path is an injection seam only; no live embedder/vector store was exercised.
- Clearing `source`/`metadata` back to absent is not supported (API treats absent fields as "unchanged"); edit dialog leaves stored values intact when fields are blank.
- Client edit dialog does not add metadata/expiry to the create dialog (create API already supports them).
- Mongo TTL sweep still performs hard deletion of expired memories (~60s cadence).

Tests:

- `packages/api/src/memory/recall.spec.ts`, `relevance.spec.ts`, `handlers.spec.ts`.
- `api/server/routes/__tests__/memories.spec.js`, `api/server/routes/memories.test.js`.
- `client/src/utils/memory.spec.ts`, `client/src/data-provider/__tests__/memories.test.ts`, `client/src/components/SidePanel/Memories/__tests__/{MemoryCard,MemoryPanel}.spec.tsx`.

## C19 - Workspace search

Delivered:

- Optional Meilisearch full-text path for conversations in `GET /api/search/all`:
  - `packages/api/src/search` accepts `searchConversationsFullText` on handler deps; it maps hits to conversation records and falls back to the bounded regex store when the adapter returns `null` or throws. An empty array is treated as an authoritative result.
  - `api/server/routes/search-all.js` wires the adapter only when `SEARCH=true` (truthy via `isEnabled`) and `MEILI_HOST` + `MEILI_MASTER_KEY` are set. It reuses `runRecall` (same `convos` / `messages` indexes, user-scoped filter, Mongo hydration/visibility filtering) and lets 1-character queries fall through to the regex path.
- Other entities (projects, memories, files, artifacts) keep the existing bounded, user-scoped, regex-escaped store searches.
- File-hit links:
  - File with `conversationId` -> `/c/:conversationId`.
  - Conversation-less file -> `/files?fileId=:fileId`, served by a new minimal client route `client/src/routes/FilesRoute.tsx` that uses the authenticated preview/download hooks (`useFilePreview`, `useFileDownload`) and renders extracted preview text or a download action.

Meilisearch config (optional):

- `SEARCH=true` (enable search), `MEILI_HOST`, `MEILI_MASTER_KEY` — same gates as the existing `/api/recall` route and `mongoMeili` plugin.
- Without them, `/api/search/all` keeps the bounded regex path with no behavior change.

Limits:

- Full-text path covers conversation titles and message text only; projects/memories/files/artifacts remain regex.
- Files route previews extracted text (`status: ready` + `text`) and offers download; it does not render binary/office/PDF inline previews.
- Live Meilisearch integration was not exercised (unit/route tests use injected/mocked search functions).

Tests:

- `packages/api/src/search/handlers.spec.ts` (full-text hit, null/throw fallback, authoritative empty result, file route href).
- `api/server/routes/__tests__/search-all.spec.js` (route wiring, file route href, mocked Meilisearch + `runRecall`).
- `client/src/routes/__tests__/FilesRoute.spec.tsx`.

## C20 - Notifications digest

Delivered:

- Cross-replica scheduler lock in `createDigestDelivery` (`packages/api/src/notifications/delivery.ts`):
  - Optional `lock` (`acquire(key, ttlMs)` / `release(key, token)`), `lockKey`, `lockTtlMs` deps; `runDueDigests` returns `locked: true` with zero candidates when another replica holds the lock.
  - Lock release always runs in `finally`, including when a pass throws.
  - Fail-safe fallback: an in-process guard is always active, so concurrent passes in one process are deduped even without Redis; if the shared lock acquire throws, the pass logs a warning and continues under the in-process guard.
  - `api/server/services/Notifications/handlers.js` wires a Redis `SET key token PX ttl NX` lock + compare-and-delete Lua release when `ioredisClient` is available, and passes `null` otherwise. Key: `notifications:digest:lock`; TTL default 300000 ms (override with `NOTIFICATION_DIGEST_LOCK_TTL_MS`).
- Localized digest copy:
  - `buildNotificationDigest` accepts `locale` and returns localized `title`/overflow copy plus `locale`. Supported copy: `en`, `hi`, `bn`, `ta`, `te`, `mr`, `gu`, `kn`, `ml`, `pa`, `ur`, `es`, `fr`, `de`, `pt`, `ar`, `ja`, `zh-hans` (aliases such as `zh-CN`, `pt-BR`, `hi-IN` normalize; unknown locales fall back to English).
  - `getDigestLocaleStrings(locale)` provides email template strings; `notificationDigest.hbs` now renders localized greeting/title/open/settings/footer text.
  - `deliverDueDigest` and the `GET /api/notifications/digest` preview both pass `prefs.locale` so preview matches delivery.
- No fake delivery: sender remains `null` unless SMTP (`checkEmailConfig()`) or web push (`pushConfigured`) is configured and the deployment is not preview; with no sender the result is `delivery: 'not_configured'` and `digestLastSentAt` is not written.

Limits:

- Translations were authored for the listed locales but have not had native-speaker review; notification titles themselves are not translated.
- DB-backed lock was not added; cross-replica dedupe relies on Redis when configured (single-process fallback otherwise).
- Lock TTL is fixed per process; a pass longer than the TTL could overlap another replica after expiry.
- Live SMTP / web-push delivery was not exercised.

Tests:

- `packages/api/src/notifications/delivery.spec.ts` (injected lock + clock: locked skip, acquire/release, release on throw, lock failure fallback + in-process concurrency, localization, `not_configured`).
- `packages/api/src/notifications/digest.spec.ts` (locale titles/overflow/fallback/aliases/template strings).
- `packages/api/src/notifications/service.spec.ts` (localized preview).
- `api/server/services/Notifications/__tests__/handlers.spec.js` (Redis lock wiring, null fallback, sender configuration).
