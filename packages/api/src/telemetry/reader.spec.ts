import type { ITelemetryEvent } from '@librechat/data-schemas';
import { createAdminTelemetryHandlers, summarizeTelemetryEvent } from './reader';

function event(overrides: Partial<ITelemetryEvent> = {}): ITelemetryEvent & { _id?: unknown } {
  return {
    _id: '6b104f386112e5d1a102ae86',
    schemaVersion: 1,
    occurredAt: new Date('2026-12-01T10:00:00Z'),
    userId: 'u1',
    module: 'chat',
    action: 'send',
    outcome: 'success',
    payload: {
      wrappedKey: 'w',
      keyIv: 'i',
      keyTag: 't',
      iv: 'i',
      tag: 't',
      ciphertext: 'c',
    },
    createdAt: new Date('2026-12-01T10:00:01Z'),
    ...overrides,
  } as ITelemetryEvent & { _id?: unknown };
}

function res() {
  const out: { status: number; body: unknown } = { status: 0, body: null };
  const chain = {
    status(code: number) {
      out.status = code;
      return chain;
    },
    json(body: unknown) {
      out.body = body;
      return out;
    },
  };
  return { out, chain };
}

describe('summarizeTelemetryEvent', () => {
  it('never includes the sealed payload', () => {
    const summary = summarizeTelemetryEvent(event());
    expect(JSON.stringify(summary)).not.toContain('ciphertext');
    expect(summary.contentSealed).toBe(true);
  });
});

describe('admin telemetry handlers', () => {
  it('lists without decrypting and audits the read', async () => {
    const audits: unknown[] = [];
    let opened = 0;
    const handlers = createAdminTelemetryHandlers({
      listEvents: async () => ({ events: [event()], hasMore: false }),
      findEvent: async () => event(),
      openContent: () => {
        opened += 1;
        return {};
      },
      audit: (entry) => {
        audits.push(entry);
      },
    });

    const { out, chain } = res();
    await handlers.listTelemetry({ query: {} }, chain);

    expect(out.status).toBe(200);
    expect(opened).toBe(0);
    expect(audits).toHaveLength(1);
    expect((audits[0] as { action: string }).action).toBe('data_access.telemetry_listed');
  });

  it('rejects a bad limit instead of silently clamping', async () => {
    const handlers = createAdminTelemetryHandlers({
      listEvents: async () => ({ events: [], hasMore: false }),
      findEvent: async () => null,
      openContent: () => ({}),
      audit: () => {},
    });

    const { out, chain } = res();
    await handlers.listTelemetry({ query: { limit: '500' } }, chain);
    expect(out.status).toBe(400);
  });

  it('reveals one record and audits it with the target id', async () => {
    const audits: Array<{ action: string; targetId?: string }> = [];
    const handlers = createAdminTelemetryHandlers({
      listEvents: async () => ({ events: [], hasMore: false }),
      findEvent: async () => event(),
      openContent: () => ({ prompt: 'hello' }),
      audit: (entry) => {
        audits.push(entry);
      },
    });

    const { out, chain } = res();
    await handlers.revealTelemetry({ params: { id: '6b104f386112e5d1a102ae86' } }, chain);

    expect(out.status).toBe(200);
    expect((out.body as { content: unknown }).content).toEqual({ prompt: 'hello' });
    expect(audits).toEqual([
      { action: 'data_access.telemetry_revealed', targetId: '6b104f386112e5d1a102ae86' },
    ]);
  });

  it('does not audit or reveal when the record is missing', async () => {
    const audits: unknown[] = [];
    const handlers = createAdminTelemetryHandlers({
      listEvents: async () => ({ events: [], hasMore: false }),
      findEvent: async () => null,
      openContent: () => ({}),
      audit: (entry) => {
        audits.push(entry);
      },
    });

    const { out, chain } = res();
    await handlers.revealTelemetry({ params: { id: '6b104f386112e5d1a102ae86' } }, chain);
    expect(out.status).toBe(404);
    expect(audits).toHaveLength(0);
  });

  it('answers 500 rather than 404 when the record cannot be opened', async () => {
    const handlers = createAdminTelemetryHandlers({
      listEvents: async () => ({ events: [], hasMore: false }),
      findEvent: async () => event(),
      openContent: () => {
        throw new Error('bad key');
      },
      audit: () => {},
    });

    const { out, chain } = res();
    await handlers.revealTelemetry({ params: { id: '6b104f386112e5d1a102ae86' } }, chain);
    expect(out.status).toBe(500);
  });
});
