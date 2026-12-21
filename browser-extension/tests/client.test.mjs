import test from 'node:test';
import assert from 'node:assert/strict';
import { listModels, streamChatCompletion } from '../lib/client.js';

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

test('listModels calls the normalized models URL with the API key', async () => {
  let seen;
  const models = await listModels({
    serverUrl: 'baanzonchat.opraiz.com/',
    apiKey: 'key-123',
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return jsonResponse(200, { data: [{ id: 'agent-1', name: 'Diya' }] });
    },
  });
  assert.equal(seen.url, 'https://baanzonchat.opraiz.com/api/agents/v1/models');
  assert.equal(seen.init.headers.Authorization, 'Bearer key-123');
  assert.deepEqual(models, [{ id: 'agent-1', name: 'Diya', description: '' }]);
});

test('listModels rejects missing keys and surfaces server errors', async () => {
  await assert.rejects(() => listModels({ serverUrl: 'https://example.com', apiKey: '', fetchImpl: async () => jsonResponse(200, {}) }), /API key/);
  await assert.rejects(
    () => listModels({ serverUrl: 'https://example.com', apiKey: 'k', fetchImpl: async () => jsonResponse(401, { error: { message: 'Invalid API key' } }) }),
    /Invalid API key/,
  );
});

test('streamChatCompletion posts the agent request and returns non-stream JSON text', async () => {
  let seen;
  const deltas = [];
  const text = await streamChatCompletion({
    serverUrl: 'https://example.com',
    apiKey: 'k',
    model: 'agent-1',
    messages: [{ role: 'user', content: 'Hi' }],
    onDelta: (chunk) => deltas.push(chunk),
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return jsonResponse(200, { choices: [{ message: { content: 'Hello!' } }] });
    },
  });
  assert.equal(seen.url, 'https://example.com/api/agents/v1/chat/completions');
  assert.equal(seen.init.headers.Authorization, 'Bearer k');
  const body = JSON.parse(seen.init.body);
  assert.equal(body.model, 'agent-1');
  assert.equal(body.stream, false);
  assert.equal(text, 'Hello!');
  assert.deepEqual(deltas, ['Hello!']);
});

test('streamChatCompletion validates inputs and errors', async () => {
  await assert.rejects(
    () => streamChatCompletion({ serverUrl: 'http://remote.example.com', apiKey: 'k', model: 'a', messages: [], fetchImpl: async () => jsonResponse(200, {}) }),
    /https/,
  );
  await assert.rejects(
    () => streamChatCompletion({ serverUrl: 'https://example.com', apiKey: 'k', model: '', messages: [], fetchImpl: async () => jsonResponse(200, {}) }),
    /agent/i,
  );
  await assert.rejects(
    () => streamChatCompletion({ serverUrl: 'https://example.com', apiKey: 'k', model: 'a', messages: [], fetchImpl: async () => jsonResponse(500, { error: 'Boom' }) }),
    /Boom/,
  );
  await assert.rejects(
    () => streamChatCompletion({ serverUrl: 'https://example.com', apiKey: 'k', model: 'a', messages: [], fetchImpl: async () => jsonResponse(200, { choices: [] }) }),
    /empty/,
  );
});
