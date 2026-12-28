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

  it('throws an explicit unconfigured error when no provider is configured', async () => {
    mockIsBhashiniConfigured.mockReturnValue(false);
    global.fetch.mockRejectedValue(new Error('connect ECONNREFUSED'));
    await expect(ladder.synthesize('Hello', 'hi', {})).rejects.toMatchObject({
      code: 'unconfigured',
      message: 'No TTS provider is configured on this server',
    });
    expect(ladder.getConfiguredTtsProviders({})).toEqual([]);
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
});
