import { DiyaTurnError, getOrbContextToken, setOrbContextToken } from '~/components/Voice/api';
import { requestVisualTurn } from '../api';

jest.mock('~/components/Voice/authFetch', () => ({
  voiceFetch: (...args: unknown[]) =>
    (globalThis as unknown as { fetch: jest.Mock }).fetch(...args),
}));

describe('requestVisualTurn', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'fetch');
  });

  const frames = [
    { image: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg', source: 'screen' as const },
  ];

  it('posts text, history and frames to the live endpoint with the auth token', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ reply: '  It is a settings page.  ' }),
    });
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;

    const reply = await requestVisualTurn(
      'read this',
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      'tok',
      'en',
      frames,
    );

    expect(reply).toBe('It is a settings page.');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/voice/live/turn',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body).toMatchObject({
      text: 'read this',
      history: [{ role: 'user', content: 'hi' }],
      language: 'en',
      frames,
    });
  });

  it.each([
    [503, 'unavailable'],
    [403, 'denied'],
    [413, 'invalid'],
    [502, 'upstream'],
  ])('maps HTTP %i to the %s error code', async (status, code) => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: false,
      status,
      json: () => Promise.resolve({}),
    });
    await expect(
      requestVisualTurn('hi', [], new AbortController().signal, 'tok', undefined, frames),
    ).rejects.toMatchObject({ name: 'DiyaTurnError', code });
  });

  it('classifies a 429 quota body as quota and a burst rate limit as rate', async () => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: 'voice_quota_exhausted' }),
    });
    await expect(
      requestVisualTurn('hi', [], new AbortController().signal, 'tok', undefined, frames),
    ).rejects.toMatchObject({ code: 'quota' });

    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ message: 'Too many requests' }),
    });
    await expect(
      requestVisualTurn('hi', [], new AbortController().signal, 'tok', undefined, frames),
    ).rejects.toMatchObject({ code: 'rate' });
  });

  it('consumes the orb context token returned by the visual turn', async () => {
    setOrbContextToken(null);
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ reply: 'ok', voiceContextToken: 'orb-from-visual' }),
    });
    await requestVisualTurn('hi', [], new AbortController().signal, 'tok', undefined, frames);
    expect(getOrbContextToken()).toBe('orb-from-visual');
    setOrbContextToken(null);
  });

  it('rejects empty replies and network failures as upstream errors', async () => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ reply: '   ' }),
    });
    await expect(
      requestVisualTurn('hi', [], new AbortController().signal, 'tok', undefined, frames),
    ).rejects.toEqual(new DiyaTurnError('upstream'));

    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest
      .fn()
      .mockRejectedValue(new TypeError('offline'));
    await expect(
      requestVisualTurn('hi', [], new AbortController().signal, 'tok', undefined, frames),
    ).rejects.toMatchObject({ code: 'upstream' });
  });

  it('rethrows abort errors so the voice hook can cancel cleanly', async () => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest
      .fn()
      .mockRejectedValue(new DOMException('aborted', 'AbortError'));
    await expect(
      requestVisualTurn('hi', [], new AbortController().signal, 'tok', undefined, frames),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
