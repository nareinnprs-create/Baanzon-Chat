const mockSynthesizeBhashini = jest.fn();
const mockIsBhashiniConfigured = jest.fn();

jest.mock(
  '@librechat/api',
  () => ({
    synthesizeWithBhashini: (...args) => mockSynthesizeBhashini(...args),
    isBhashiniConfigured: (...args) => mockIsBhashiniConfigured(...args),
  }),
  { virtual: true },
);

jest.mock(
  '@librechat/data-schemas',
  () => ({
    logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  }),
  { virtual: true },
);

describe('voice TTS provider ladder', () => {
  const originalFetch = global.fetch;
  let ladder;

  beforeEach(() => {
    jest.resetModules();
    mockSynthesizeBhashini.mockReset();
    mockIsBhashiniConfigured.mockReset();
    global.fetch = jest.fn();
    ladder = require('./ttsLadder');
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('uses Bhashini for Indic languages when configured', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockSynthesizeBhashini.mockResolvedValue({
      ok: true,
      buffer: Buffer.from('RIFF'),
      mime: 'audio/wav',
      engine: 'bhashini',
    });
    const audio = await ladder.synthesize('வணக்கம்', 'ta', {
      BHASHINI_USER_ID: 'u',
      BHASHINI_ULCA_API_KEY: 'k',
      BHASHINI_PIPELINE_ID: 'p',
    });
    expect(audio).toEqual({
      buffer: Buffer.from('RIFF'),
      mime: 'audio/wav',
      engine: 'bhashini',
    });
    expect(mockSynthesizeBhashini).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'வணக்கம்', language: 'ta' }),
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('prefers aura for English when Cloudflare is configured and falls back to Bhashini', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockSynthesizeBhashini.mockResolvedValue({
      ok: true,
      buffer: Buffer.from('RIFF'),
      mime: 'audio/wav',
      engine: 'bhashini',
    });
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      arrayBuffer: async () => new ArrayBuffer(0),
    });
    const audio = await ladder.synthesize('Hello', 'en', {
      CF_ACCOUNT_ID: 'acct',
      CF_API_TOKEN: 'token',
      BHASHINI_USER_ID: 'u',
      BHASHINI_ULCA_API_KEY: 'k',
      BHASHINI_PIPELINE_ID: 'p',
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/ai/run/@cf/deepgram/aura-1'),
      expect.any(Object),
    );
    expect(audio.engine).toBe('bhashini');
  });

  it('uses the sidecar when it is configured', async () => {
    mockIsBhashiniConfigured.mockReturnValue(false);
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from(Buffer.from('RIFF')).buffer,
    });
    const audio = await ladder.synthesize('Bonjour', 'fr', {
      VOICE_TTS_URL: 'http://tts.local:8471',
    });
    expect(audio).toEqual({
      buffer: Buffer.from('RIFF'),
      mime: 'audio/wav',
      engine: 'sidecar:fr',
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'http://tts.local:8471/tts',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('throws an explicit unconfigured error when every provider is disabled', async () => {
    mockIsBhashiniConfigured.mockReturnValue(false);
    global.fetch.mockRejectedValue(new Error('connect ECONNREFUSED'));
    await expect(
      ladder.synthesize('Hello', 'hi', { VOICE_TTS_DISABLED: 'true' }),
    ).rejects.toMatchObject({
      code: 'unconfigured',
      message: 'No TTS provider is configured on this server',
    });
    expect(ladder.getConfiguredTtsProviders({ VOICE_TTS_DISABLED: 'true' })).toEqual([]);
    // The local sidecar is the default provider even without VOICE_TTS_URL.
    expect(ladder.getConfiguredTtsProviders({})).toEqual(['sidecar']);
    expect(ladder.isSidecarConfigured({})).toBe(true);
    expect(ladder.isSidecarConfigured({ VOICE_TTS_DISABLED: 'true' })).toBe(false);
    mockIsBhashiniConfigured.mockImplementation((env) =>
      Boolean(env?.BHASHINI_USER_ID && env?.BHASHINI_ULCA_API_KEY && env?.BHASHINI_PIPELINE_ID),
    );
    expect(
      ladder.getConfiguredTtsProviders({
        BHASHINI_USER_ID: 'u',
        BHASHINI_ULCA_API_KEY: 'k',
        BHASHINI_PIPELINE_ID: 'p',
        VOICE_TTS_URL: 'http://tts.local',
      }),
    ).toEqual(['bhashini', 'sidecar']);
  });

  it('reports provider_failed (not unconfigured) when the default sidecar fails', async () => {
    mockIsBhashiniConfigured.mockReturnValue(false);
    global.fetch.mockRejectedValue(new Error('connect ECONNREFUSED'));
    await expect(ladder.synthesize('Hello', 'hi', {})).rejects.toMatchObject({
      code: 'provider_failed',
    });
  });

  it('throws provider_failed when a configured provider fails and fallbacks fail', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockSynthesizeBhashini.mockResolvedValue({
      ok: false,
      code: 'provider_failed',
      message: 'bhashini down',
    });
    global.fetch.mockRejectedValue(new Error('sidecar down'));
    await expect(
      ladder.synthesize('வணக்கம்', 'ta', {
        BHASHINI_USER_ID: 'u',
        BHASHINI_ULCA_API_KEY: 'k',
        BHASHINI_PIPELINE_ID: 'p',
      }),
    ).rejects.toMatchObject({ code: 'provider_failed' });
  });

  it('passes a timeout signal to cfRun and throws a clean timeout error', async () => {
    global.fetch.mockImplementation((_url, init) => {
      const signal = init.signal;
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    });
    await expect(
      ladder.cfRun(
        '@cf/deepgram/aura-1',
        { text: 'hi' },
        { CF_ACCOUNT_ID: 'a', CF_API_TOKEN: 't' },
        { timeoutMs: 15 },
      ),
    ).rejects.toMatchObject({ code: 'timeout' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/ai/run/@cf/deepgram/aura-1'),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('falls back to the next provider when a per-sentence attempt times out', async () => {
    mockIsBhashiniConfigured.mockReturnValue(true);
    mockSynthesizeBhashini.mockResolvedValue({
      ok: false,
      code: 'timeout',
      message: 'Bhashini speech synthesis timed out for language ta.',
    });
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from(Buffer.from('RIFF')).buffer,
    });
    const audio = await ladder.synthesize(
      'வணக்கம்',
      'ta',
      {
        BHASHINI_USER_ID: 'u',
        BHASHINI_ULCA_API_KEY: 'k',
        BHASHINI_PIPELINE_ID: 'p',
        VOICE_TTS_URL: 'http://tts.local:8471',
      },
      { timeoutMs: 25 },
    );
    expect(audio.engine).toBe('sidecar:ta');
    expect(mockSynthesizeBhashini).toHaveBeenCalledWith(
      expect.objectContaining({ timeoutMs: 25, signal: undefined }),
    );
    expect(global.fetch).toHaveBeenCalledWith(
      'http://tts.local:8471/tts',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('stops trying providers when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      ladder.synthesize(
        'hello',
        'en',
        { VOICE_TTS_URL: 'http://tts.local:8471' },
        {
          signal: controller.signal,
        },
      ),
    ).rejects.toMatchObject({ code: 'aborted' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('times out a stalled sidecar call', async () => {
    global.fetch.mockImplementation((_url, init) => {
      const signal = init.signal;
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    });
    await expect(
      ladder.sidecarTts(
        'Bonjour',
        'fr',
        { VOICE_TTS_URL: 'http://tts.local:8471' },
        { timeoutMs: 15 },
      ),
    ).rejects.toMatchObject({ code: 'timeout' });
  });
});

describe('ordered bounded TTS queue', () => {
  const originalFetch = global.fetch;
  let ladder;

  beforeEach(() => {
    jest.resetModules();
    global.fetch = jest.fn();
    ladder = require('./ttsLadder');
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it('bounds concurrency and emits audio in push order even when later sentences finish first', async () => {
    const gates = [deferred(), deferred(), deferred()];
    let active = 0;
    let maxActive = 0;
    const emitted = [];
    const queue = ladder.createOrderedTtsQueue({
      concurrency: 2,
      synthesize: async (text) => {
        const index = Number(text.slice(1));
        active += 1;
        maxActive = Math.max(maxActive, active);
        try {
          return await gates[index].promise;
        } finally {
          active -= 1;
        }
      },
      onAudio: (audio) => emitted.push(audio),
    });

    queue.push('s0', 'ta');
    queue.push('s1', 'ta');
    queue.push('s2', 'ta');
    expect(maxActive).toBe(2);

    gates[1].resolve('audio-1');
    await new Promise((resolve) => setImmediate(resolve));
    expect(emitted).toEqual([]);

    gates[0].resolve('audio-0');
    await new Promise((resolve) => setImmediate(resolve));
    expect(emitted).toEqual(['audio-0', 'audio-1']);

    gates[2].resolve('audio-2');
    await queue.flush();
    expect(emitted).toEqual(['audio-0', 'audio-1', 'audio-2']);
    expect(maxActive).toBe(2);
  });

  it('reports per-sentence failures and continues with later sentences', async () => {
    const errors = [];
    const emitted = [];
    const queue = ladder.createOrderedTtsQueue({
      concurrency: 2,
      synthesize: async (text) => {
        if (text === 'bad') {
          throw new Error('tts failed');
        }
        return `audio-${text}`;
      },
      onAudio: (audio) => emitted.push(audio),
      onError: (error, seq) => errors.push(`${seq}:${error.message}`),
    });
    queue.push('bad', 'ta');
    queue.push('good', 'ta');
    await queue.flush();
    expect(errors).toEqual(['0:tts failed']);
    expect(emitted).toEqual(['audio-good']);
  });

  it('drops queued and in-flight results on cancel and resolves flush', async () => {
    const gates = [deferred(), deferred()];
    const emitted = [];
    const queue = ladder.createOrderedTtsQueue({
      concurrency: 1,
      synthesize: (text) => gates[Number(text.slice(1))].promise,
      onAudio: (audio) => emitted.push(audio),
    });
    queue.push('s0', 'ta');
    queue.push('s1', 'ta');
    queue.cancel();
    gates[0].resolve('audio-0');
    gates[1].resolve('audio-1');
    await queue.flush();
    expect(emitted).toEqual([]);
  });
});
