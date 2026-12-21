import type { AudioOverviewScript } from './types';
import {
  concatAudioParts,
  createSilentWav,
  estimateSpeechDurationMs,
  parseWav,
  synthesizeAudioOverview,
} from './audio';

function scriptFixture(): AudioOverviewScript {
  return {
    title: 'Test overview',
    description: 'Test',
    engine: 'template',
    language: 'en',
    style: 'conversational',
    length: 'short',
    sources: [{ id: 's1', title: 'Notes' }],
    segments: [
      { speaker: 'host', text: 'Welcome to the overview.', citations: ['s1'] },
      { speaker: 'guest', text: 'Thanks for having me on the show.' },
    ],
  };
}

describe('WAV helpers', () => {
  it('creates a valid silent WAV with the requested duration', () => {
    const silent = createSilentWav(1000);
    expect(silent.mime).toBe('audio/wav');
    expect(silent.durationMs).toBeGreaterThanOrEqual(900);
    expect(silent.durationMs).toBeLessThanOrEqual(1100);
    const info = parseWav(silent.buffer);
    expect(info).not.toBeNull();
    expect(info?.sampleRate).toBe(8000);
    expect(info?.channels).toBe(1);
    expect(info?.bitsPerSample).toBe(16);
    expect(info?.data.every((byte) => byte === 0)).toBe(true);
  });

  it('concatenates WAV parts with exact combined duration', () => {
    const a = createSilentWav(500);
    const b = createSilentWav(700);
    const combined = concatAudioParts([
      { buffer: a.buffer, mime: 'audio/wav' },
      { buffer: b.buffer, mime: 'audio/wav' },
    ]);
    expect(combined.mime).toBe('audio/wav');
    expect(combined.durationMs).toBe(a.durationMs + b.durationMs);
    const info = parseWav(combined.buffer);
    expect(info?.data.length).toBe(
      parseWav(a.buffer)!.data.length + parseWav(b.buffer)!.data.length,
    );
  });

  it('concatenates MP3 buffers and rejects mixed formats', () => {
    const mp3 = concatAudioParts([
      { buffer: Buffer.from('aaa'), mime: 'audio/mpeg' },
      { buffer: Buffer.from('bbb'), mime: 'audio/mpeg' },
    ]);
    expect(mp3.mime).toBe('audio/mpeg');
    expect(mp3.buffer.toString()).toBe('aaabbb');

    expect(() =>
      concatAudioParts([
        { buffer: createSilentWav(200).buffer, mime: 'audio/wav' },
        { buffer: Buffer.from('aaa'), mime: 'audio/mpeg' },
      ]),
    ).toThrow(/incompatible/i);
  });
});

describe('synthesizeAudioOverview', () => {
  it('uses the synthesizer for each segment and times segments', async () => {
    const calls: Array<{ speaker: string; language: string }> = [];
    const synthesize = jest.fn(async (input: { speaker: string; language: string }) => {
      calls.push({ speaker: input.speaker, language: input.language });
      return createSilentWav(400);
    });

    const result = await synthesizeAudioOverview(scriptFixture(), {
      synthesize,
      silentFallback: false,
    });

    expect(synthesize).toHaveBeenCalledTimes(2);
    expect(calls.map((call) => call.speaker)).toEqual(['host', 'guest']);
    expect(calls.every((call) => call.language === 'en')).toBe(true);
    expect(result.mime).toBe('audio/wav');
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0].startMs).toBe(0);
    expect(result.segments[1].startMs).toBe(result.segments[0].endMs);
    expect(result.segments[1].endMs).toBe(result.durationMs);
    expect(result.engine).toBe('tts');
  });

  it('falls back to silence when no synthesizer is configured', async () => {
    const result = await synthesizeAudioOverview(scriptFixture(), {});
    expect(result.mime).toBe('audio/wav');
    expect(result.engine).toBe('silent');
    expect(result.buffer.length).toBeGreaterThan(44);
    expect(result.durationMs).toBeGreaterThan(0);
    expect(result.segments.every((segment) => segment.endMs >= segment.startMs)).toBe(true);
  });

  it('falls back to silence when the synthesizer fails and silent fallback is on', async () => {
    const synthesize = jest.fn().mockRejectedValue(new Error('tts offline'));
    const result = await synthesizeAudioOverview(scriptFixture(), {
      synthesize,
      silentFallback: true,
    });
    expect(synthesize).toHaveBeenCalledTimes(2);
    expect(result.engine).toBe('silent');
    expect(result.mime).toBe('audio/wav');
  });

  it('surfaces a synthesis error when silent fallback is off', async () => {
    const synthesize = jest.fn().mockRejectedValue(new Error('tts offline'));
    await expect(
      synthesizeAudioOverview(scriptFixture(), { synthesize, silentFallback: false }),
    ).rejects.toThrow(/tts offline/);
  });

  it('re-voices as one call when segments come back in mixed formats', async () => {
    let call = 0;
    const synthesize = jest.fn(async () => {
      call += 1;
      if (call === 1) {
        return createSilentWav(300);
      }
      if (call === 2) {
        return { buffer: Buffer.from('mp3-bytes'), mime: 'audio/mpeg', engine: 'aura' };
      }
      return { buffer: Buffer.from('single-voice-mp3'), mime: 'audio/mpeg', engine: 'aura' };
    });
    const result = await synthesizeAudioOverview(scriptFixture(), {
      synthesize,
      silentFallback: false,
    });
    expect(synthesize).toHaveBeenCalledTimes(3);
    expect(result.mime).toBe('audio/mpeg');
    expect(result.buffer.toString()).toBe('single-voice-mp3');
    expect(result.segments).toHaveLength(2);
  });

  it('estimates speech duration within sensible bounds', () => {
    expect(estimateSpeechDurationMs('')).toBe(600);
    expect(estimateSpeechDurationMs('hello world')).toBeGreaterThanOrEqual(600);
    expect(estimateSpeechDurationMs('word '.repeat(100))).toBeGreaterThan(10000);
  });
});
