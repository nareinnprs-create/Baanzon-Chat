import {
  DiyaTurnError,
  getOrbContextToken,
  requestDiyaTurn,
  requestDiyaTurnDetailed,
  setOrbContextToken,
} from '~/components/Voice/api';

jest.mock('~/components/Voice/authFetch', () => ({
  voiceFetch: (...args: unknown[]) =>
    (globalThis as unknown as { fetch: jest.Mock }).fetch(...args),
}));

describe('Diya turn api', () => {
  beforeEach(() => {
    setOrbContextToken(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'fetch');
    setOrbContextToken(null);
  });

  it('classifies 429 quota vs burst rate limits from the response body', async () => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: 'voice_quota_exhausted' }),
    });
    await expect(
      requestDiyaTurn('hi', [], new AbortController().signal, 'tok'),
    ).rejects.toMatchObject({ name: 'DiyaTurnError', code: 'quota' });

    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ message: 'Too many voice requests. Try again shortly' }),
    });
    await expect(
      requestDiyaTurn('hi', [], new AbortController().signal, 'tok'),
    ).rejects.toMatchObject({ name: 'DiyaTurnError', code: 'rate' });
    await expect(
      requestDiyaTurn('hi', [], new AbortController().signal, 'tok'),
    ).rejects.toBeInstanceOf(DiyaTurnError);
  });

  it('returns language and stores the server-signed orb context token', async () => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          reply: '  नमस्ते  ',
          language: 'hi',
          voiceContextToken: 'orb-token-1',
        }),
    });
    const result = await requestDiyaTurnDetailed('hi', [], new AbortController().signal, 'tok');
    expect(result).toEqual({
      reply: 'नमस्ते',
      language: 'hi',
      voiceContextToken: 'orb-token-1',
    });
    expect(getOrbContextToken()).toBe('orb-token-1');
  });
});
