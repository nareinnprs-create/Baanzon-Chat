import { logger } from '@librechat/data-schemas';
import {
  buildSearxngSearchUrl,
  createDeepResearchLlm,
  createDeepResearchSearchProvider,
} from './providers';

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response;
}

function abortError(): Error {
  const error = new Error('aborted');
  error.name = 'AbortError';
  return error;
}

function hangingFetch(): jest.Mock {
  return jest.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(abortError()), { once: true });
      }),
  );
}

describe('buildSearxngSearchUrl', () => {
  it('fills a <query> placeholder and appends format=json', () => {
    const url = buildSearxngSearchUrl(
      'http://127.0.0.1:8888/search?q=<query>',
      'fusion energy & ai',
    );
    expect(url).toBe('http://127.0.0.1:8888/search?q=fusion%20energy%20%26%20ai&format=json');
    expect(url.match(/format=json/g)).toHaveLength(1);
  });

  it('does not duplicate format=json already present with a placeholder', () => {
    const url = buildSearxngSearchUrl(
      'http://searx.internal:8888/search?q=<query>&format=json',
      'ev charging',
    );
    expect(url).toBe('http://searx.internal:8888/search?q=ev%20charging&format=json');
    expect(url.match(/format=json/g)).toHaveLength(1);
  });

  it('keeps other query parameters around the placeholder', () => {
    const url = buildSearxngSearchUrl(
      'http://searx.internal:8888/search?language=en&q=<query>',
      'battery',
    );
    expect(url).toBe('http://searx.internal:8888/search?language=en&q=battery&format=json');
  });

  it('accepts a plain base URL and appends q and format=json', () => {
    expect(buildSearxngSearchUrl('http://127.0.0.1:8888/search', 'solar power')).toBe(
      'http://127.0.0.1:8888/search?q=solar%20power&format=json',
    );
  });

  it('appends q safely to a plain base URL that already has query parameters', () => {
    const url = buildSearxngSearchUrl('  http://127.0.0.1:8888/search?engines=bing  ', 'solar');
    expect(url).toBe('http://127.0.0.1:8888/search?engines=bing&q=solar&format=json');
  });

  it('does not duplicate format=json on a plain base URL', () => {
    const url = buildSearxngSearchUrl('http://127.0.0.1:8888/search?format=json', 'wind');
    expect(url).toBe('http://127.0.0.1:8888/search?format=json&q=wind');
    expect(url.match(/format=json/g)).toHaveLength(1);
  });

  it('replaces every <query> placeholder', () => {
    const url = buildSearxngSearchUrl('http://host/search?q=<query>&alt=<query>', 'a b');
    expect(url).toBe('http://host/search?q=a%20b&alt=a%20b&format=json');
  });
});

describe('createDeepResearchSearchProvider', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
  });

  it('returns no results without fetching when no instance URL is configured', async () => {
    const fetchImpl = jest.fn();
    const provider = createDeepResearchSearchProvider({ fetchImpl });

    await expect(provider.search('topic', new AbortController().signal)).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('calls SearXNG with the built URL and normalizes and caps results at 8', async () => {
    const rawResults: Array<Record<string, unknown>> = Array.from({ length: 12 }, (_, index) => ({
      title: `  Result ${index}  `,
      url: ` https://example.com/${index} `,
      content: `  snippet ${index}  `,
      engine: 'bing',
      score: 1,
    }));
    rawResults.splice(1, 0, {
      title: '',
      url: 'https://example.com/url-only',
      content: '',
    });
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({ results: rawResults }));
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://127.0.0.1:8888/search?q=<query>',
      fetchImpl,
    });

    const results = await provider.search('fusion', new AbortController().signal);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8888/search?q=fusion&format=json');
    expect(init).toMatchObject({ headers: { Accept: 'application/json' } });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(results).toHaveLength(8);
    expect(results[0]).toEqual({
      title: 'Result 0',
      url: 'https://example.com/0',
      snippet: 'snippet 0',
    });
    expect(results[1]).toEqual({
      title: 'https://example.com/url-only',
      url: 'https://example.com/url-only',
    });
    expect(results[0]).not.toHaveProperty('engine');
  });

  it('skips non-object and title-less entries and accepts snippet fallback', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        results: [
          null,
          'nope',
          { title: '', url: '' },
          { title: 'A', snippet: '  fallback snippet  ' },
        ],
      }),
    );
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      fetchImpl,
    });

    const results = await provider.search('q', new AbortController().signal);

    expect(results).toEqual([{ title: 'A', snippet: 'fallback snippet' }]);
  });

  it('returns [] when results is not an array', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({ results: 'nope' }));
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      fetchImpl,
    });

    await expect(provider.search('q', new AbortController().signal)).resolves.toEqual([]);
  });

  it('logs and returns [] on a non-2xx response', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({}, { ok: false, status: 503 }));
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      fetchImpl,
    });

    await expect(provider.search('q', new AbortController().signal)).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledWith('[deepResearch] SearXNG search failed', { status: 503 });
  });

  it('logs and returns [] on invalid JSON', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('bad json');
      },
    } as unknown as Response);
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      fetchImpl,
    });

    await expect(provider.search('q', new AbortController().signal)).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledWith('[deepResearch] SearXNG returned invalid JSON', {
      error: 'bad json',
    });
  });

  it('logs and returns [] on a network error', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      fetchImpl,
    });

    await expect(provider.search('q', new AbortController().signal)).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledWith('[deepResearch] SearXNG search error', {
      error: 'fetch failed',
    });
  });

  it('logs and returns [] when the search times out', async () => {
    const fetchImpl = hangingFetch();
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      timeoutMs: 10,
      fetchImpl,
    });

    await expect(provider.search('q', new AbortController().signal)).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledWith('[deepResearch] SearXNG search timed out', {
      timeoutMs: 10,
    });
    expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('returns [] on timeout even when fetch ignores the signal', async () => {
    const fetchImpl = jest.fn(() => new Promise<Response>(() => undefined));
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      timeoutMs: 10,
      fetchImpl,
    });

    await expect(provider.search('q', new AbortController().signal)).resolves.toEqual([]);
  });

  it('rejects with AbortError before fetching when the signal is already aborted', async () => {
    const fetchImpl = jest.fn();
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      fetchImpl,
    });
    const controller = new AbortController();
    controller.abort();

    await expect(provider.search('q', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects with AbortError when the caller aborts mid-search', async () => {
    const fetchImpl = hangingFetch();
    const provider = createDeepResearchSearchProvider({
      instanceUrl: 'http://searx/search',
      timeoutMs: 5000,
      fetchImpl,
    });
    const controller = new AbortController();
    const pending = provider.search('q', controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true);
  });
});

describe('createDeepResearchLlm', () => {
  it('rejects with a clear error when configuration is missing', async () => {
    const fetchImpl = jest.fn();
    const llm = createDeepResearchLlm({ fetchImpl });

    await expect(llm.complete('hello', new AbortController().signal)).rejects.toThrow(
      /not configured/,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects with a clear error when the model is missing', async () => {
    const fetchImpl = jest.fn();
    const llm = createDeepResearchLlm({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'secret',
      fetchImpl,
    });

    await expect(llm.complete('hello', new AbortController().signal)).rejects.toThrow(
      /not configured/,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('posts the model and prompt to the gateway and returns the content', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        choices: [{ message: { content: 'Synthesized answer' } }],
      }),
    );
    const llm = createDeepResearchLlm({
      baseUrl: 'https://gateway.example/v1/',
      apiKey: 'test-key',
      model: '@cf/zai-org/glm-5.3',
      fetchImpl,
    });

    const answer = await llm.complete('Summarize this', new AbortController().signal);

    expect(answer).toBe('Synthesized answer');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://gateway.example/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      Authorization: 'Bearer test-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body)).toEqual({
      model: '@cf/zai-org/glm-5.3',
      messages: [{ role: 'user', content: 'Summarize this' }],
      max_tokens: 4000,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns an empty string when the response has no content', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({ choices: [] }));
    const llm = createDeepResearchLlm({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'test-key',
      model: 'model-x',
      fetchImpl,
    });

    await expect(llm.complete('hello', new AbortController().signal)).resolves.toBe('');
  });

  it('throws a meaningful error on a non-2xx gateway response', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({}, { ok: false, status: 502 }));
    const llm = createDeepResearchLlm({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'test-key',
      model: 'model-x',
      fetchImpl,
    });

    await expect(llm.complete('hello', new AbortController().signal)).rejects.toThrow(
      'Deep research LLM request failed (502)',
    );
  });

  it('throws a meaningful error on invalid JSON from the gateway', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('bad json');
      },
    } as unknown as Response);
    const llm = createDeepResearchLlm({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'test-key',
      model: 'model-x',
      fetchImpl,
    });

    await expect(llm.complete('hello', new AbortController().signal)).rejects.toThrow(
      'Deep research LLM returned invalid JSON',
    );
  });

  it('propagates caller aborts as AbortError', async () => {
    const fetchImpl = hangingFetch();
    const llm = createDeepResearchLlm({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'test-key',
      model: 'model-x',
      fetchImpl,
    });
    const controller = new AbortController();
    const pending = llm.complete('hello', controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects with a clear error when the gateway times out', async () => {
    const fetchImpl = hangingFetch();
    const llm = createDeepResearchLlm({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'test-key',
      model: 'model-x',
      timeoutMs: 10,
      fetchImpl,
    });

    await expect(llm.complete('hello', new AbortController().signal)).rejects.toThrow(/timed out/);
  });
});
