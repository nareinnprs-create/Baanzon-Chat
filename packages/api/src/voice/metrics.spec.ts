import type { VoiceLogEntry } from './metrics';
import {
  VOICE_REDACTED,
  VOICE_TURN_STAGES,
  createVoiceLogger,
  createVoiceMetrics,
  redactVoiceFields,
} from './metrics';

function labelsKey(labels: Record<string, string | number | boolean>): string {
  return JSON.stringify(
    Object.keys(labels)
      .sort()
      .map((key) => [key, labels[key]]),
  );
}

function counterValue(
  metrics: ReturnType<typeof createVoiceMetrics>,
  name: string,
  labels: Record<string, string | number | boolean> = {},
) {
  const sample = metrics
    .snapshot()
    .counters.find((entry) => entry.name === name && labelsKey(entry.labels) === labelsKey(labels));
  return sample?.value ?? 0;
}

function histogram(
  metrics: ReturnType<typeof createVoiceMetrics>,
  name: string,
  labels: Record<string, string | number | boolean> = {},
) {
  return metrics
    .snapshot()
    .histograms.find(
      (entry) => entry.name === name && labelsKey(entry.labels) === labelsKey(labels),
    );
}

describe('voice metrics', () => {
  it('covers every turn stage named in the plan', () => {
    expect(VOICE_TURN_STAGES).toEqual([
      'stt',
      'eot',
      'llm',
      'tts',
      'first-audio',
      'drain',
      'barge-in',
    ]);
  });

  it('aggregates counters and histograms with sorted scalar labels', () => {
    const metrics = createVoiceMetrics(() => 1000);
    metrics.increment('voice_sessions_total', { tier: 'pro', lang: 'hi' }, 2);
    metrics.observe('voice_turn_stage_ms', 120.126, { stage: 'stt' });
    metrics.observe('voice_turn_stage_ms', 80, { stage: 'stt' });

    const snap = metrics.snapshot();
    expect(snap.counters).toEqual([
      {
        name: 'voice_sessions_total',
        labels: { lang: 'hi', tier: 'pro' },
        value: 2,
      },
    ]);
    expect(snap.histograms).toEqual([
      {
        name: 'voice_turn_stage_ms',
        labels: { stage: 'stt' },
        count: 2,
        sum: 200.13,
        min: 80,
        max: 120.13,
      },
    ]);
  });

  it('drops sensitive label keys so PII cannot leak into metrics', () => {
    const metrics = createVoiceMetrics();
    metrics.increment('voice_turns_total', {
      provider: 'flux',
      userId: 'u1',
      transcript: 'secret words',
      token: 'jwt',
    });
    expect(metrics.snapshot().counters[0].labels).toEqual({ provider: 'flux', userId: 'u1' });
  });

  it('tracks active sessions, floors at zero and counts session starts', () => {
    const metrics = createVoiceMetrics();
    metrics.sessionStarted({ transport: 'ws' });
    metrics.sessionStarted({ transport: 'ws' });
    expect(metrics.getActiveSessions()).toBe(2);
    metrics.sessionEnded();
    expect(metrics.getActiveSessions()).toBe(1);
    metrics.sessionEnded();
    metrics.sessionEnded();
    expect(metrics.getActiveSessions()).toBe(0);
    expect(counterValue(metrics, 'voice_sessions_total', { transport: 'ws' })).toBe(2);
  });

  it('counts provider errors, cap denials and barge-ins with stage labels', () => {
    const metrics = createVoiceMetrics();
    metrics.providerError('aura', 'tts', { tier: 'free' });
    metrics.providerError('flux', 'stt');
    metrics.capDenied({ tier: 'free' });
    metrics.recordBargeIn({ tier: 'pro' }, 140);

    expect(
      counterValue(metrics, 'voice_provider_errors_total', {
        provider: 'aura',
        stage: 'tts',
        tier: 'free',
      }),
    ).toBe(1);
    expect(
      counterValue(metrics, 'voice_provider_errors_total', { provider: 'flux', stage: 'stt' }),
    ).toBe(1);
    expect(counterValue(metrics, 'voice_cap_denied_total', { tier: 'free' })).toBe(1);
    expect(counterValue(metrics, 'voice_barge_ins_total', { tier: 'pro' })).toBe(1);
    expect(
      histogram(metrics, 'voice_turn_stage_ms', { stage: 'barge-in', tier: 'pro' }),
    ).toMatchObject({
      count: 1,
      sum: 140,
    });
  });

  it('records stage deltas and total for a turn trace', () => {
    let clock = 1000;
    const metrics = createVoiceMetrics(() => clock);
    const trace = metrics.startTurn({ turnId: 't1', labels: { provider: 'flux', tier: 'free' } });

    clock = 1120;
    expect(trace.mark('stt')).toBe(120);
    clock = 1250;
    expect(trace.mark('eot')).toBe(130);
    clock = 1600;
    expect(trace.mark('llm')).toBe(350);
    clock = 1700;
    expect(trace.mark('tts')).toBe(100);
    clock = 1800;
    expect(trace.mark('first-audio')).toBe(100);
    clock = 2400;
    expect(trace.mark('drain')).toBe(600);

    const summary = trace.finish();
    expect(summary).toEqual({
      turnId: 't1',
      totalMs: 1400,
      stages: [
        { stage: 'stt', ms: 120 },
        { stage: 'eot', ms: 130 },
        { stage: 'llm', ms: 350 },
        { stage: 'tts', ms: 100 },
        { stage: 'first-audio', ms: 100 },
        { stage: 'drain', ms: 600 },
      ],
    });
    expect(trace.finish(9999)).toEqual(summary);
    expect(counterValue(metrics, 'voice_turns_total', { provider: 'flux', tier: 'free' })).toBe(1);
    expect(
      histogram(metrics, 'voice_turn_total_ms', { provider: 'flux', tier: 'free' }),
    ).toMatchObject({
      count: 1,
      sum: 1400,
    });
    expect(
      histogram(metrics, 'voice_turn_stage_ms', { provider: 'flux', tier: 'free', stage: 'stt' }),
    ).toMatchObject({
      count: 1,
      sum: 120,
    });
  });

  it('defaults turn ids and keeps live summary totals until finish', () => {
    let clock = 500;
    const metrics = createVoiceMetrics(() => clock);
    const trace = metrics.startTurn();
    clock = 800;
    expect(trace.summary()).toEqual({ turnId: 'turn-1', totalMs: 300, stages: [] });
    expect(trace.finish().totalMs).toBe(300);
  });

  it('reset clears counters, histograms and active sessions', () => {
    const metrics = createVoiceMetrics();
    metrics.sessionStarted();
    metrics.recordBargeIn();
    metrics.reset();
    expect(metrics.snapshot()).toEqual({ counters: [], histograms: [], activeSessions: 0 });
  });
});

describe('voice redacted logging', () => {
  it('redacts sensitive keys recursively and strips Error messages', () => {
    const redacted = redactVoiceFields({
      userId: 'u1',
      transcript: 'hello there',
      text: 'assistant reply',
      token: 'abc.def',
      authorization: 'Bearer x',
      nested: { userTranscript: 'secret', lang: 'hi' },
      error: new Error('upstream echoed secret token'),
      list: [{ pcm: 'raw' }, 'ok'],
    });

    expect(redacted).toEqual({
      userId: 'u1',
      transcript: VOICE_REDACTED,
      text: VOICE_REDACTED,
      token: VOICE_REDACTED,
      authorization: VOICE_REDACTED,
      nested: { userTranscript: VOICE_REDACTED, lang: 'hi' },
      error: { name: 'Error' },
      list: [{ pcm: VOICE_REDACTED }, 'ok'],
    });
    expect(JSON.stringify(redacted)).not.toContain('hello there');
    expect(JSON.stringify(redacted)).not.toContain('abc.def');
    expect(JSON.stringify(redacted)).not.toContain('upstream echoed');
  });

  it('emits structured entries through the sink with redaction applied', () => {
    const entries: VoiceLogEntry[] = [];
    const logger = createVoiceLogger(
      (entry) => entries.push(entry),
      () => 1234,
    );

    logger.warn('voice provider failed', {
      provider: 'aura',
      stage: 'tts',
      token: 'leak-me',
      transcript: 'private words',
    });

    expect(entries).toEqual([
      {
        ts: 1234,
        level: 'warn',
        event: 'voice provider failed',
        fields: {
          provider: 'aura',
          stage: 'tts',
          token: VOICE_REDACTED,
          transcript: VOICE_REDACTED,
        },
      },
    ]);
    expect(JSON.stringify(entries)).not.toContain('leak-me');
    expect(JSON.stringify(entries)).not.toContain('private words');
  });
});
