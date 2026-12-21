/**
 * Minimal Baanzon API client for the background service worker. All requests
 * go through the extension service worker so host permissions (not page CORS)
 * govern access to the configured server.
 */
import { buildApiUrl, normalizeServerUrl } from './config.js';
import {
  createSseParser,
  extractAssistantText,
  extractErrorMessage,
  parseModelsResponse,
} from './protocol.js';

async function readError(res) {
  // Reads the server error body and normalizes it to a single message.
  const fallback = 'Request failed (HTTP ' + res.status + ').';
  let body;
  try {
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  } catch {
    body = undefined;
  }
  return extractErrorMessage(body, fallback);
}

function authHeaders(apiKey, extra) {
  const key = String(apiKey == null ? '' : apiKey).trim();
  if (!key) {
    throw new Error('Add your Baanzon agent API key in Settings first.');
  }
  return { ...(extra || {}), Authorization: 'Bearer ' + key };
}

export async function listModels({ serverUrl, apiKey, fetchImpl = fetch }) {
  const url = buildApiUrl(serverUrl, '/api/agents/v1/models');
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: authHeaders(apiKey, { Accept: 'application/json' }),
    credentials: 'omit',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(await readError(res));
  }
  const body = await res.json();
  return parseModelsResponse(body);
}

/**
 * Calls the OpenAI-compatible agent endpoint. Streams SSE deltas through
 * onDelta and returns the complete assistant text.
 */
export async function streamChatCompletion({
  serverUrl,
  apiKey,
  model,
  messages,
  signal,
  onDelta,
  fetchImpl = fetch,
}) {
  const base = normalizeServerUrl(serverUrl);
  const agentId = String(model == null ? '' : model).trim();
  if (!agentId) {
    throw new Error('Choose an agent in Settings first.');
  }
  const url = buildApiUrl(base, '/api/agents/v1/chat/completions');
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: authHeaders(apiKey, {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    }),
    credentials: 'omit',
    cache: 'no-store',
    signal,
    body: JSON.stringify({ model: agentId, messages, stream: false }),
  });
  if (!res.ok) {
    throw new Error(await readError(res));
  }
  const contentType = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const body = await res.json();
    const text = extractAssistantText(body);
    if (!text) {
      throw new Error('The agent returned an empty response.');
    }
    if (typeof onDelta === 'function') {
      onDelta(text);
    }
    return text;
  }
  return readEventStream(res.body, onDelta);
}

