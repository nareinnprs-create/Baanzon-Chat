import test from 'node:test';
import assert from 'node:assert/strict';
import { BaanzonClient, BaanzonError, parseSSEBlocks } from '../src/index.js';

function mockResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    body: null,
  };
}

test('client lists models and sends bearer auth', async () => {
  const calls = [];
  const client = new BaanzonClient({
    apiKey: 'sk-test',
    baseURL: 'https://example.test/api/v1',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return mockResponse(200, { object: 'list', data: [{ id: 'm1', object: 'model' }] });
    },
  });
  const result = await client.models.list();
  assert.equal(result.data[0].id, 'm1');
  assert.equal(calls[0].url, 'https://example.test/api/v1/models');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
});

test('client maps API errors to BaanzonError', async () => {
  const client = new BaanzonClient({
    apiKey: 'sk-test',
    baseURL: 'https://example.test/api/v1',
    maxRetries: 0,
    fetch: async () =>
      mockResponse(401, { error: { message: 'Invalid API key', code: 'invalid_api_key' } }),
  });
  await assert.rejects(
    () => client.chat.completions.create({ model: 'm', messages: [] }),
    (error) =>
      error instanceof BaanzonError && error.status === 401 && error.code === 'invalid_api_key',
  );
});

test('client creates webhooks and batches', async () => {
  const seen = [];
  const client = new BaanzonClient({
    apiKey: 'sk-test',
    baseURL: 'https://example.test/api/v1',
    fetch: async (url, init) => {
      seen.push({ url, method: init.method, body: init.body });
      return mockResponse(201, { id: 'obj_1', object: 'webhook' });
    },
  });
  const hook = await client.webhooks.create({
    name: 'Test',
    url: 'https://example.test/hook',
    events: ['chat.completion.completed'],
  });
  assert.equal(hook.id, 'obj_1');
  assert.equal(seen[0].method, 'POST');
  const batch = await client.batches.create(
    '{"custom_id":"a","method":"POST","url":"/v1/chat/completions","body":{}}\n',
  );
  assert.equal(batch.id, 'obj_1');
});

test('parseSSEBlocks handles data frames and partial buffers', () => {
  const parsed = parseSSEBlocks('data: {"id":"1"}\n\ndata: {"id":"2"}\n\ndata: {"id"');
  assert.deepEqual(parsed.events, [{ id: '1' }, { id: '2' }]);
  assert.match(parsed.rest, /data: \{"id"/);
});

test('missing api key throws', () => {
  assert.throws(() => new BaanzonClient({ apiKey: '' }), BaanzonError);
});
