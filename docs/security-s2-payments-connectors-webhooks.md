# Security workstream S2 — payments, connectors, webhooks (2026-12-29)

Scope: S-09 (UPI reference uniqueness), S-10 (billing crash-safe reservations /
Dodo dedupe / RTDN), S-16 (connector OAuth state + durable sync), S-17 (webhook
verification, dedupe, replay).

## S-09 UPI

- Durable partial unique index on `indiarecords`:
  `{ kind: 1, 'data.providerTxnId': 1 }`, `unique: true`,
  `partialFilterExpression: { kind: 'india_payment', 'data.providerTxnId': { $type: 'string' } }`.
  Mirrored in the schema (`packages/data-schemas/src/methods/india.ts`) and the
  boot migration `010-indiarecords-upi-reference-index`
  (`packages/api/src/db/migrations.ts`). Verify with `verifyUpiReferenceIndex()`
  / `node scripts/run-migrations.js` on deploy when `MONGO_AUTO_INDEX=false`.
- `verifyIndiaUpiPayment` maps Mongo duplicate-key errors (11000/11001) on the
  unique reference to HTTP 409 and leaves the payment pending with no credits.
- Live verification remains fail-closed: production needs `UPI_VPA`,
  `UPI_PROVIDER`, and `UPI_VERIFY_URL`; a client-supplied UTR is never accepted
  as proof. **External/operator:** provision live UPI merchant keys + PSP
  verification endpoint and set those env vars; reconciliation against the PSP
  settlement report remains an operator runbook step.

## S-10 Billing

- `BillingPayment.status` now supports `pending | processing | paid | canceled | revoked`.
  Play verify and Dodo webhook/admin replay reserve `pending`, move to
  `processing`, grant idempotently, then finalize `paid`. A retry on a
  pending/processing row resumes the same grant idempotency key:
  - Play packs: `usage.grantPack(..., 'play:<externalId>')`.
  - Dodo packs: `usage.grantPack(..., 'dodo:<externalId>')`; the user-document
    update is guarded by `billingGrantKeys: { $ne: key }` so credits increment at
    most once even across crashes/retries.
  - Subscriptions use idempotent `setSubscription`.
- Dodo webhook event dedupe covers **all** event types via the durable
  `billingwebhookevents` collection (unique `eventId`, 30-day TTL, boot
  migration `012-billingwebhookevents-indexes`). A `processing` claim is
  re-run idempotently; a `processed`/`ignored` claim returns `duplicate: true`.
  Refund/dispute clawback also takes a per-payment claim (`dodo-clawback:<paymentId>`)
  so distinct event ids cannot claw back twice.
- Dodo signature verification requires Standard Webhooks headers
  (`webhook-id`, `webhook-timestamp`, `webhook-signature`); the legacy
  plain-secret header fallback was removed. Missing `DODO_WEBHOOK_SECRET` -> 503.
- Play RTDN dedupes by Pub/Sub `message.messageId` (fallback hash of body) in the
  same event collection; token comparison is constant-time and the shared-secret
  path is rejected in production.
- **External/operator:** Play RTDN still needs a Google Play service account +
  Pub/Sub push subscription with OIDC audience
  (`PLAY_RTDN_OIDC_AUDIENCE`, optional `PLAY_RTDN_SERVICE_ACCOUNT_EMAIL`).
  Set `DODO_WEBHOOK_SECRET` from the Dodo dashboard. Dodo payment/refund
  reconciliation against the Dodo API is operator-run.

## S-16 Connectors

- `CONNECTORS_STATE_SECRET` is required in production; missing/empty fails
  OAuth start and callback closed with 503 (`getConnectorStateSecret`,
  `createOAuthState`, `verifyOAuthState`). Outside production a derived fallback
  is accepted only when `JWT_SECRET`/`CREDS_KEY` exists.
- Connector sync jobs/logs are persisted through an injected `ConnectorSyncStore`.
  `api/server/routes/connectors.js` wires `createDurableConnectorSyncStore(methods)`
  over the existing user-scoped `IndiaRecord` collection (kinds
  `connector_sync_job`, `connector_sync_log`), bounded to 100 jobs / 200 logs per
  user with 30-day retention pruning on append. Failed jobs carry
  `deadLettered: true` for operator DLQ triage. Without the store (tests/local)
  the in-memory registry still works.
- **Wiring snippet for other `createConnectorService` callers** (e.g.
  `api/server/routes/knowledge.js`, `api/server/services/Tools/chatFirstTools.js`)
  if durable sync history is wanted there too:

  ```js
  const { createConnectorService, createDurableConnectorSyncStore } = require('@librechat/api');
  const methods = require('~/models');
  const service = createConnectorService({
    store: methods,
    env: process.env,
    syncStore: createDurableConnectorSyncStore(methods),
  });
  ```

- **External/operator:** set `CONNECTORS_STATE_SECRET` in `.env` (required in
  production) and provider OAuth client id/secret env vars; there is no durable
  background sync queue/worker — sync runs inline on request and history is durable.

## S-17 Webhooks

- Messaging (`packages/api/src/india/core/messaging.ts`, `handlers.ts`):
  - WhatsApp POST: when `WHATSAPP_APP_SECRET` is set, requires a valid
    `X-Hub-Signature-256` HMAC over the raw body. In production the app secret is
    required; otherwise (non-production) a configured verify/webhook token is
    accepted. No configured secret fails closed (401).
  - Telegram POST: requires `TELEGRAM_WEBHOOK_SECRET` matching
    `X-Telegram-Bot-Api-Secret-Token` (constant-time). No secret fails closed.
  - Replay protection: an inbound `messageId` already persisted as an inbound
    message for that channel/user returns `{ duplicate: true }` without
    auto-reply or extra records.
  - Raw body wiring: the handler uses `req.rawBody` when present and otherwise
    falls back to `JSON.stringify(req.body)`. `api/server/index.js` currently
    mounts `express.json()` without a `verify` hook, so for byte-exact Meta
    signatures add (owner: server wiring agent):

    ```js
    app.use(
      express.json({
        limit: '3mb',
        verify: (req, _res, buf) => {
          req.rawBody = buf;
        },
      }),
    );
    ```

- Dodo: see S-10 (signature fail-closed, all-event dedupe, timestamp tolerance,
  legacy header fallback removed).
- Play RTDN: see S-10 (OIDC/shared secret fail-closed, messageId dedupe).
- OCR: there is no inbound OCR webhook route in this repo; OCR is an outbound
  provider call authenticated with `OCR_API_URL`/`OCR_API_KEY`. **External:**
  provision those credentials.
- UPI: there is no PSP callback webhook route; verification is pull-based via
  `UPI_VERIFY_URL` (S-09).
