# Baanzon Chat Public API SDK

Zero-dependency JavaScript/TypeScript client for the Baanzon Chat Public API (`/api/v1`).

## Install / use

The package lives in this repository at `sdk/baanzon-chat` and is not published to npm.
Copy the folder into your project or import it by relative path:

```js
import { BaanzonClient, verifyWebhookSignature } from './sdk/baanzon-chat/src/index.js';

const client = new BaanzonClient({
  apiKey: process.env.BAANZON_API_KEY,
  baseURL: 'https://baanzonchat.opraiz.com/api/v1',
});

const models = await client.models.list();
const completion = await client.chat.completions.create({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: 'Hello' }],
});

for await (const event of client.chat.completions.createStream({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: 'Hello' }],
})) {
  console.log(event);
}
```

## Methods

- `models.list()` / `models.retrieve(id)`
- `chat.completions.create(params)` / `chat.completions.createStream(params)`
- `files.create({ file, filename?, purpose? })`, `list`, `retrieve`, `del`
- `webhooks.create/list/retrieve/update/del/test/deliveries`
- `batches.create/list/retrieve/cancel/results/resultsJson`
- `usage.retrieve({ from?, to?, key? })`
- `verifyWebhookSignature({ secret, timestamp, payload, signature })`

## Webhook verification

Deliveries include `x-baanzon-timestamp` and `x-baanzon-signature` (`sha256=<hex>`)
computed over `${timestamp}.${rawBody}`.

```js
const ok = await verifyWebhookSignature({
  secret: process.env.BAANZON_WEBHOOK_SECRET,
  timestamp: req.headers['x-baanzon-timestamp'],
  signature: req.headers['x-baanzon-signature'],
  payload: rawBody,
});
```

## Tests

```bash
cd sdk/baanzon-chat && npm test
```
