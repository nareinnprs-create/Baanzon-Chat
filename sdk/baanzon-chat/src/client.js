import { streamChat } from './stream.js';

export class BaanzonError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'BaanzonError';
    this.status = options.status ?? 0;
    this.code = options.code ?? null;
    this.type = options.type ?? null;
    this.body = options.body ?? null;
    this.headers = options.headers ?? null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function trimTrailingSlash(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }
  return value.slice(0, end);
}

export async function verifyWebhookSignature(params) {
  const {
    secret,
    timestamp,
    payload,
    signature,
    toleranceSeconds = 300,
    now = Date.now(),
  } = params;
  const nowSeconds = Math.floor(now / 1000);
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) {
    return false;
  }
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(String(timestamp) + '.' + payload),
  );
  const hex = Array.from(new Uint8Array(mac))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  const expected = 'sha256=' + hex;
  if (expected.length !== signature.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return diff === 0;
}

export class BaanzonClient {
  constructor(options = {}) {
    const apiKey = options.apiKey ?? globalThis.process?.env?.BAANZON_API_KEY;
    if (!apiKey) {
      throw new BaanzonError('apiKey is required (or set BAANZON_API_KEY)', {
        code: 'missing_api_key',
      });
    }
    this.apiKey = apiKey;
    const base =
      options.baseURL ??
      globalThis.process?.env?.BAANZON_API_BASE_URL ??
      'https://baanzon.chat/api/v1';
    this.baseURL = trimTrailingSlash(base);
    this.fetch = options.fetch ?? globalThis.fetch;
    if (typeof this.fetch !== 'function') {
      throw new BaanzonError('A fetch implementation is required', { code: 'missing_fetch' });
    }
    this.timeoutMs = options.timeoutMs ?? 120000;
    this.maxRetries = options.maxRetries ?? 2;

    this.models = {
      list: () => this.request('GET', '/models'),
      retrieve: (id) => this.request('GET', '/models/' + encodeURIComponent(id)),
    };
    this.chat = {
      completions: {
        create: (params) => this.request('POST', '/chat/completions', { body: params }),
        createStream: (params) => this.stream('/chat/completions', { ...params, stream: true }),
      },
    };
    this.files = {
      create: (params) => this.uploadFile(params),
      list: (params = {}) => {
        const query = params.purpose ? '?purpose=' + encodeURIComponent(params.purpose) : '';
        return this.request('GET', '/files' + query);
      },
      retrieve: (id) => this.request('GET', '/files/' + encodeURIComponent(id)),
      del: (id) => this.request('DELETE', '/files/' + encodeURIComponent(id)),
    };
    this.webhooks = {
      create: (params) => this.request('POST', '/webhooks', { body: params }),
      list: () => this.request('GET', '/webhooks'),
      retrieve: (id) => this.request('GET', '/webhooks/' + encodeURIComponent(id)),
      update: (id, params) =>
        this.request('PATCH', '/webhooks/' + encodeURIComponent(id), { body: params }),
      del: (id) => this.request('DELETE', '/webhooks/' + encodeURIComponent(id)),
      test: (id) => this.request('POST', '/webhooks/' + encodeURIComponent(id) + '/test'),
      deliveries: (id, params = {}) => {
        const query = params.limit ? '?limit=' + encodeURIComponent(params.limit) : '';
        return this.request('GET', '/webhooks/' + encodeURIComponent(id) + '/deliveries' + query);
      },
    };
    this.batches = {
      create: (params) => {
        if (typeof params === 'string' || Array.isArray(params)) {
          return this.request('POST', '/batches', { body: params });
        }
        return this.request('POST', '/batches', { body: params });
      },
      list: (params = {}) => {
        const search = new URLSearchParams();
        if (params.limit) search.set('limit', String(params.limit));
        if (params.after) search.set('after', params.after);
        const query = search.toString();
        return this.request('GET', '/batches' + (query ? '?' + query : ''));
      },
      retrieve: (id) => this.request('GET', '/batches/' + encodeURIComponent(id)),
      cancel: (id) => this.request('POST', '/batches/' + encodeURIComponent(id) + '/cancel'),
      results: (id) => this.requestText('GET', '/batches/' + encodeURIComponent(id) + '/results'),
      resultsJson: (id) =>
        this.request('GET', '/batches/' + encodeURIComponent(id) + '/results?format=json'),
    };
    this.usage = {
      retrieve: (params = {}) => {
        const search = new URLSearchParams();
        if (params.from) search.set('from', params.from);
        if (params.to) search.set('to', params.to);
        if (params.key) search.set('key', params.key);
        const query = search.toString();
        return this.request('GET', '/usage' + (query ? '?' + query : ''));
      },
    };
  }

  async *stream(path, body) { yield* streamChat(this, path, body); }

  async request(method, path, options = {}) {
    const { body, headers = {}, retries = this.maxRetries } = options;
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    const requestHeaders = {
      Authorization: 'Bearer ' + this.apiKey,
      Accept: 'application/json',
      ...headers,
    };
    let payload;
    if (body !== undefined) {
      if (isFormData || typeof body === 'string') {
        payload = body;
        if (typeof body === 'string' && !requestHeaders['Content-Type']) {
          requestHeaders['Content-Type'] = 'application/json';
        }
      } else {
        payload = JSON.stringify(body);
        requestHeaders['Content-Type'] = 'application/json';
      }
    }
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetch(this.baseURL + path, {
          method,
          headers: requestHeaders,
          body: payload,
          signal: controller.signal,
        });
        if (response.status === 429 || response.status >= 500) {
          if (attempt < retries) {
            const retryAfter = Number(response.headers?.get?.('retry-after'));
            await sleep(Number.isFinite(retryAfter) ? retryAfter * 1000 : 250 * (attempt + 1));
            continue;
          }
        }
        return await this.handleResponse(response);
      } catch (error) {
        lastError = error;
        if (error instanceof BaanzonError) {
          throw error;
        }
        if (attempt >= retries) {
          break;
        }
        await sleep(250 * (attempt + 1));
      } finally {
        clearTimeout(timer);
      }
    }
    throw new BaanzonError(
      lastError?.message ? 'Request failed: ' + lastError.message : 'Request failed',
      { code: 'request_failed', body: null },
    );
  }

  async handleResponse(response) {
    const text = await response.text();
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (!response.ok) {
      const error = body && typeof body === 'object' ? body.error : null;
      throw new BaanzonError(error?.message ?? 'Request failed with status ' + response.status, {
        status: response.status,
        code: error?.code ?? null,
        type: error?.type ?? null,
        body,
        headers: response.headers,
      });
    }
    return body;
  }

  async requestText(method, path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetch(this.baseURL + path, {
        method,
        headers: {
          Authorization: 'Bearer ' + this.apiKey,
          Accept: 'application/jsonl, text/plain',
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        await this.handleResponse(response);
      }
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async uploadFile(params) {
    const form = new FormData();
    const file = params.file;
    if (!file) {
      throw new BaanzonError('file is required', { code: 'missing_file' });
    }
    form.append('file', file, params.filename ?? file.name ?? 'file');
    form.append('purpose', params.purpose ?? 'assistants');
    return this.request('POST', '/files', { body: form, retries: 0 });
  }
}
