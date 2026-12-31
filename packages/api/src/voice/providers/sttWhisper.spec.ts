import { detectLanguage, encodeWav, parseWhisperResponse, sttWhisper } from './sttWhisper';

describe('sttWhisper helpers', () => {
  it('encodeWav writes a 44-byte PCM16 mono header', () => {
    const pcm = Buffer.alloc(3200); // 0.1s at 16 kHz
    const wav = encodeWav(pcm, 16000);
    expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav.subarray(8, 12).toString()).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt16LE(22)).toBe(1); // mono
    expect(wav.readUInt32LE(40)).toBe(pcm.length);
    expect(wav.length).toBe(pcm.length + 44);
  });

  it('parseWhisperResponse extracts text and language', () => {
    expect(
      parseWhisperResponse({
        result: {
          text: '  નમસ્તે  ',
          transcription_info: { language: 'gu', language_probability: 0.9 },
        },
      }),
    ).toEqual({ text: 'નમસ્તે', language: 'gu' });
  });

  it('parseWhisperResponse returns null without usable text', () => {
    expect(parseWhisperResponse({ result: { text: '' } })).toBeNull();
    expect(parseWhisperResponse(null)).toBeNull();
    expect(parseWhisperResponse({ result: {} })).toBeNull();
  });

  it('parseWhisperResponse defaults the language to en', () => {
    expect(parseWhisperResponse({ result: { text: 'hello' } })).toEqual({
      text: 'hello',
      language: 'en',
    });
  });

  it('passes a pinned language hint to Whisper and encodes WAV audio', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ result: { text: 'hello', transcription_info: { language: 'ur' } } }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      const result = await sttWhisper({
        accountId: 'acct',
        token: 'token',
        audio: Buffer.alloc(320, 1),
        sampleRate: 16000,
        language: 'ur',
      });
      expect(result).toEqual({ text: 'hello', language: 'ur' });
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toContain('/accounts/acct/ai/run/@cf/openai/whisper-large-v3-turbo');
      const body = JSON.parse(String(init.body));
      expect(body.language).toBe('ur');
      expect(typeof body.audio).toBe('string');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it.each([
    ['नमस्ते, कैसे हो?', 'hi'],
    ['તમે કેમ છો?', 'gu'],
    ['வணக்கம்', 'ta'],
    ['hello there, how are you?', 'en'],
    ['ok wait 2 minutes', 'en'],
  ])('detectLanguage(%j) -> %s', (text, expected) => {
    expect(detectLanguage(text)).toBe(expected);
  });

  it('reports a clean timeout and returns null when Whisper hangs', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async (_url, init) => {
      const signal = (init as RequestInit).signal as AbortSignal;
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }) as unknown as typeof fetch;
    try {
      const onError = jest.fn();
      const result = await sttWhisper({
        accountId: 'acct',
        token: 'token',
        audio: Buffer.alloc(320, 1),
        timeoutMs: 15,
        onError,
      });
      expect(result).toBeNull();
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'timeout' }));
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('reports caller abort, http and network errors cleanly', async () => {
    const originalFetch = global.fetch;
    try {
      global.fetch = jest.fn(async (_url, init) => {
        const signal = (init as RequestInit).signal as AbortSignal;
        if (signal.aborted) {
          throw new Error('aborted');
        }
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        });
      }) as unknown as typeof fetch;
      const controller = new AbortController();
      controller.abort();
      const onAborted = jest.fn();
      await expect(
        sttWhisper({
          accountId: 'acct',
          token: 'token',
          audio: Buffer.alloc(10),
          signal: controller.signal,
          onError: onAborted,
        }),
      ).resolves.toBeNull();
      expect(onAborted).toHaveBeenCalledWith(expect.objectContaining({ code: 'aborted' }));

      global.fetch = jest.fn(async () => ({ ok: false, status: 429 })) as unknown as typeof fetch;
      const onHttp = jest.fn();
      await expect(
        sttWhisper({
          accountId: 'acct',
          token: 'token',
          audio: Buffer.alloc(10),
          onError: onHttp,
        }),
      ).resolves.toBeNull();
      expect(onHttp).toHaveBeenCalledWith(expect.objectContaining({ code: 'http', status: 429 }));

      global.fetch = jest.fn(async () => {
        throw new Error('ECONNRESET');
      }) as unknown as typeof fetch;
      const onNetwork = jest.fn();
      await expect(
        sttWhisper({
          accountId: 'acct',
          token: 'token',
          audio: Buffer.alloc(10),
          onError: onNetwork,
        }),
      ).resolves.toBeNull();
      expect(onNetwork).toHaveBeenCalledWith(expect.objectContaining({ code: 'network' }));
    } finally {
      global.fetch = originalFetch;
    }
  });
});
