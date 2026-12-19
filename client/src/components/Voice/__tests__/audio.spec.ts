import { VoiceQuotaError, synthesizeSpeech, transcribeAudio } from '../audio';

jest.mock('../authFetch', () => ({
  voiceFetch: jest.fn(),
}));

const { voiceFetch } = jest.requireMock('../authFetch') as { voiceFetch: jest.Mock };

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    blob: async () => new Blob(),
  } as unknown as Response;
}

describe('voice audio transport', () => {
  beforeEach(() => {
    voiceFetch.mockReset();
  });

  it('tells the server a dictation take is not an orb turn', async () => {
    voiceFetch.mockResolvedValue(jsonResponse(200, { text: 'hello', language: 'en' }));

    const result = await transcribeAudio(new Blob(['x']), 'token', undefined, 'scribe');

    expect(result.text).toBe('hello');
    const body = JSON.parse(voiceFetch.mock.calls[0][1].body);
    expect(body.purpose).toBe('scribe');
  });

  it('raises the scribe budget when dictation is rate-limited, not a generic failure', async () => {
    voiceFetch.mockResolvedValue(jsonResponse(429, { error: 'scribe_quota_exhausted' }));

    await expect(
      transcribeAudio(new Blob(['x']), 'token', undefined, 'scribe'),
    ).rejects.toMatchObject({ name: 'VoiceQuotaError', scope: 'scribe' });
  });

  it('raises the orb budget when a turn is rate-limited', async () => {
    voiceFetch.mockResolvedValue(jsonResponse(429, { error: 'voice_quota_exhausted' }));

    await expect(
      transcribeAudio(new Blob(['x']), 'token', undefined, 'orb'),
    ).rejects.toBeInstanceOf(VoiceQuotaError);
  });

  it('marks orb speech as orb so it does not spend the read-aloud budget', async () => {
    voiceFetch.mockResolvedValue(jsonResponse(200, {}));

    await synthesizeSpeech('hello', 'en', 'token', 'orb');

    const body = JSON.parse(voiceFetch.mock.calls[0][1].body);
    expect(body.purpose).toBe('orb');
  });

  it('raises the read-aloud budget when synthesis is rate-limited', async () => {
    voiceFetch.mockResolvedValue(jsonResponse(429, { error: 'read_aloud_limit' }));

    await expect(synthesizeSpeech('hello', 'en', 'token', 'read_aloud')).rejects.toMatchObject({
      name: 'VoiceQuotaError',
      scope: 'read_aloud',
    });
  });

  it('does not report a transient rate-limit 429 as an exhausted dictation budget', async () => {
    voiceFetch.mockResolvedValue(
      jsonResponse(429, { message: 'Too many voice requests. Try again shortly' }),
    );

    const error = await transcribeAudio(new Blob(['x']), 'token', undefined, 'scribe').catch(
      (caught: unknown) => caught,
    );

    expect(error).not.toBeInstanceOf(VoiceQuotaError);
    expect((error as Error).message).toBe('transcription failed (429)');
  });

  it('does not report a transient rate-limit 429 as an exhausted read-aloud budget', async () => {
    voiceFetch.mockResolvedValue(
      jsonResponse(429, { message: 'Too many speech requests. Try again shortly' }),
    );

    const error = await synthesizeSpeech('hello', 'en', 'token', 'read_aloud').catch(
      (caught: unknown) => caught,
    );

    expect(error).not.toBeInstanceOf(VoiceQuotaError);
    expect((error as Error).message).toBe('speech synthesis failed (429)');
  });
});
