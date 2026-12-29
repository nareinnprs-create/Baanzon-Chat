# Security workstream S3 — memory, RAG indexes, e-invoice/accounting

Date: 2026-12-29. Scope: S-11, S-19, S-20.

## S-11 Temporary-chat memory exclusion

- Shared helper `packages/api/src/memory/temporary.ts`:
  - reads `memory_preferences` IndiaRecord (`excludeTemporaryChats`, default `true`),
  - detects `isTemporary`/`temporary` from `_agentEventBindingRetention`,
    `resolvedConversation`, `body` or `query`,
  - fails closed (excludes) when the preference lookup is missing or throws.
- Wired into the main agent paths:
  - `getRequestMemories` / `buildInlineMemoryContext` / `buildInlineMemoryTool`
    and `createMemoryProcessor` in `packages/api/src/agents/memory.ts`,
  - `AgentClient.useMemory` (`api/server/controllers/agents/client.js`),
  - `buildInlineMemoryContext` in `responses.js` and `openai.js`,
  - inline memory tool loader in `api/app/clients/tools/util/handleTools.js`.
- Temporary chats with exclusion on receive no memory context, cannot call
  `set_memory`/`delete_memory`, and do not create a memory extraction processor
  (so nothing is persisted). `excludeTemporaryChats: false` explicitly restores
  normal behavior. REST `/api/memories/recall?temporary=1` already had the same
  rule and now has a fail-closed lookup-failure test.

## S-19 RAG / memory indexes, backfill and isolation

- `MongoVectorStore` (`packages/api/src/rag/mongoVectorStore.ts`):
  - public `ensureIndexes()` (also lazily called on search and upsert) creates
    identity, token and tenant-scoped indexes:
    - `rag_chunk_identity` unique `(collectionId, documentId, chunkIndex)`
    - `rag_chunk_collection` `(collectionId)`
    - `rag_chunk_tokens` `(collectionId, tokens)`
    - `rag_chunk_tenant_tokens` `(tenantId, collectionId, tokens)`
    - `rag_chunk_tenant_collection` `(tenantId, collectionId)`
  - writes stamp `tenantId` from the active tenant context; reads/deletes/counts
    are scoped by tenant (legacy rows without `tenantId` remain readable only
    through the globally unique, tenant-checked `collectionId`).
- Memory schema (`packages/data-schemas/src/schema/memory.ts`) adds
  tenant-scoped recall/backfill indexes:
  - `{ tenantId: 1, userId: 1, updated_at: -1, _id: -1 }`
  - `{ tenantId: 1, userId: 1, 'embedding.vectorId': 1 }`
- Existing safe maintenance routes remain the backfill/reindex entry points:
  - `POST /api/memories/embeddings/backfill` (bounded, per-user, skips bad rows),
  - `POST /api/knowledge/:collectionId/reindex` (owner/admin write-gated,
    re-embeds stored chunks).
- Atlas `$vectorSearch` index creation/management remains external (Atlas UI/API
  or operator script); the app only stores vectors and performs bounded scans.
  PostgreSQL/pgvector schema is still created by `initializeRagVectorStore`.

## S-20 E-invoice signing/IRN and Tally/Zoho retry/signature

- `packages/api/src/india/business/einvoice.ts`:
  - `resolveEInvoiceConfig(env, { sellerGstin, hasSigner })` requires
    `IRP_ENDPOINT`, `IRP_CLIENT_ID`, `IRP_CLIENT_SECRET` (or `IRP_API_KEY`),
    `IRP_GSTIN` (or invoice seller GSTIN) and a signing hook or
    `IRP_SIGNING_KEY`.
  - `createEInvoiceAdapter` signs the serialized payload through an injected
    `EInvoiceSigner` hook (HMAC fallback via `IRP_SIGNING_KEY` for non-production
    tests) and POSTs `{ payload, signature }` to the IRP endpoint.
  - Missing config or signing hook throws explicit 503
    (`einvoice_not_configured` / `einvoice_signing_not_configured`); signer or
    IRP failures throw 502; no IRN is ever fabricated.
  - `verifyEInvoiceSignature(payload, signature, secret)` verifies the HMAC
    signing fallback with constant-time comparison.
  - Handler `POST /api/india/business/invoices/:id/submit-einvoice` (JWT auth)
    persists the returned IRN/ack/QR on the invoice record.
- `packages/api/src/india/business/accounting.ts`:
  - `syncInvoiceWithRetry` retries transient 5xx failures with bounded
    exponential backoff; unconfigured/unavailable errors are not retried.
  - `createAccountingSyncQueue` provides an in-process retry queue with a
    bounded dead-letter list.
  - Handler `syncInvoiceAccounting` uses retry (`ACCOUNTING_SYNC_MAX_ATTEMPTS`,
    `ACCOUNTING_SYNC_RETRY_DELAY_MS`) and records exhausted jobs as
    `india_accounting_sync_dlq` IndiaRecords (best effort).
  - `resolveAccountingWebhookConfig` / `verifyAccountingWebhookSignature` add
    HMAC-SHA256 verification (`ACCOUNTING_WEBHOOK_SECRET`,
    `x-baanzon-signature` or `x-accounting-signature`).
  - `POST /api/india/business/accounting/webhook` is mounted before JWT auth and
    fails closed 503 when unconfigured, 401 on invalid/missing signature.

## Wiring / operator configuration

```env
# E-invoice IRP (external credentials + signing service required)
IRP_ENDPOINT=https://irp.example/einvoice
IRP_CLIENT_ID=...
IRP_CLIENT_SECRET=...
IRP_API_KEY=...
IRP_GSTIN=27ABCDE1234F1Z0
# Non-production/tests only: HMAC signing fallback; production should inject a
# certified DSC/EVC signer via createEInvoiceAdapter({ signer }).
IRP_SIGNING_KEY=...

# Accounting retry / inbound webhook
ACCOUNTING_SYNC_MAX_ATTEMPTS=3
ACCOUNTING_SYNC_RETRY_DELAY_MS=100
ACCOUNTING_WEBHOOK_SECRET=...
```

## External / residual

- Live IRP/GSP credentials and a certified DSC/EVC signing service are external;
  the adapter seam is tested with injected signer/fetch but no live IRP call was
  made.
- Live Tally/Zoho credentials and their inbound webhook payload contract are
  external; the HMAC route currently verifies and acknowledges signed events
  without applying provider-specific ledger mutations.
- Accounting retry/DLQ state is in-process plus best-effort IndiaRecord dead
  letters; no durable multi-replica job queue/worker was added.
- Atlas `$vectorSearch` index creation/optimization is external. Existing
  `rag_chunks` rows written before tenant tagging have no `tenantId`; new writes
  are tagged and searches include them only via the tenant-checked collection id.
- Deployments with `MONGO_AUTO_INDEX=false` still need the boot migration runner
  or a one-time `MongoVectorStore.ensureIndexes()` / schema index sync to create
  the new tenant-scoped memory/rag indexes.
