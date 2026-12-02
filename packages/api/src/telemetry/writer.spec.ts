import type { ITelemetryEvent } from '@librechat/data-schemas';
import { MASTER_KEY_BYTES, openRecord } from './crypto';
import { createTelemetryWriter } from './writer';

const keyHex = Buffer.alloc(MASTER_KEY_BYTES, 5).toString('hex');
const key = Buffer.alloc(MASTER_KEY_BYTES, 5);

function collect() {
  const batches: ITelemetryEvent[][] = [];
  return {
    batches,
    persist: async (events: ITelemetryEvent[]) => {
      batches.push(events);
    },
  };
}

const base = {
  userId: 'u1',
  module: 'chat' as const,
  action: 'send',
  outcome: 'success' as const,
};

describe('telemetry writer', () => {
  it('records nothing while the flag is off', async () => {
    const sink = collect();
    const writer = createTelemetryWriter({
      enabled: false,
      masterKey: keyHex,
      persist: sink.persist,
      flushIntervalMs: 0,
    });

    writer.record({ ...base, content: { prompt: 'secret' } });
    await writer.flush();

    expect(sink.batches).toEqual([]);
    expect(writer.enabled).toBe(false);
    writer.stop();
  });

  it('seals content so the stored record has no readable prompt', async () => {
    const sink = collect();
    const writer = createTelemetryWriter({
      enabled: true,
      masterKey: keyHex,
      persist: sink.persist,
      batchSize: 1,
      flushIntervalMs: 0,
    });

    writer.record({
      ...base,
      content: { prompt: 'what is dpdp', attachments: [{ sha256: 'ab' }] },
    });
    await writer.flush();

    const stored = sink.batches[0][0];
    expect(JSON.stringify(stored)).not.toContain('what is dpdp');
    expect(stored.module).toBe('chat');
    expect(stored.userId).toBe('u1');
    expect(JSON.parse(openRecord(stored.payload, key).toString('utf8'))).toEqual({
      prompt: 'what is dpdp',
      attachments: [{ sha256: 'ab' }],
    });
    writer.stop();
  });

  it('skips a user who opted out, including when the check is async', async () => {
    const sink = collect();
    const writer = createTelemetryWriter({
      enabled: true,
      masterKey: keyHex,
      persist: sink.persist,
      isOptedOut: async (userId) => userId === 'u1',
      batchSize: 1,
      flushIntervalMs: 0,
    });

    writer.record({ ...base, content: { prompt: 'a' } });
    writer.record({ ...base, userId: 'u2', content: { prompt: 'b' } });
    await writer.flush();

    expect(sink.batches.flat().map((event) => event.userId)).toEqual(['u2']);
    writer.stop();
  });

  it('does not throw when persistence fails', async () => {
    const writer = createTelemetryWriter({
      enabled: true,
      masterKey: keyHex,
      persist: async () => {
        throw new Error('storage down');
      },
      batchSize: 1,
      flushIntervalMs: 0,
    });

    expect(() => writer.record({ ...base, content: { prompt: 'a' } })).not.toThrow();
    await writer.flush();
    expect(writer.stats().failedBatches).toBe(1);
    writer.stop();
  });

  it('refuses to start with a bad key instead of dropping records silently', () => {
    expect(() =>
      createTelemetryWriter({
        enabled: true,
        masterKey: 'too-short',
        persist: async () => {},
        flushIntervalMs: 0,
      }),
    ).toThrow(/must decode to 32 bytes/);
  });
});
