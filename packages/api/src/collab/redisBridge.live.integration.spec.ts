import IoRedis from 'ioredis';
import { randomUUID } from 'node:crypto';
import type { CollabStreamBridge, CollabStreamEvent } from './events';
import { createCollabRedisBridge } from './redisBridge';
import { createCollabStreamHub } from './events';

const REDIS_URI = process.env.TEST_REDIS_URI || process.env.REDIS_URI;
const describeWithRedis = REDIS_URI ? describe : describe.skip;

function event(seq: number | null, type = 'activity'): CollabStreamEvent {
  return {
    seq,
    roomId: 'room-live',
    type,
    actor: 'user-1',
    payload: { seq },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 10000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out waiting for live Redis soak condition');
}

interface Replica {
  id: string;
  publisher: IoRedis;
  subscriber: IoRedis;
  bridge: CollabStreamBridge;
  received: CollabStreamEvent[];
}

describeWithRedis('collab Redis bridge live soak', () => {
  jest.setTimeout(30000);

  it('soaks 3 replicas with a mid-stream subscriber reconnect and replay', async () => {
    const channel = `collab:stream:test:${randomUUID()}`;
    const roomId = `room-${randomUUID()}`;
    const clients: IoRedis[] = [];
    const replicas: Replica[] = [];

    const createReplica = async (id: string): Promise<Replica> => {
      const publisher = new IoRedis(REDIS_URI!, { maxRetriesPerRequest: 1 });
      const subscriber = new IoRedis(REDIS_URI!, { enableOfflineQueue: false });
      clients.push(publisher, subscriber);
      const bridge = createCollabRedisBridge({
        publisher,
        subscriber,
        channel,
        instanceId: `replica-${id}`,
      });
      const received: CollabStreamEvent[] = [];
      await bridge.subscribe((_room, item) => {
        received.push(item);
      });
      return { id, publisher, subscriber, bridge, received };
    };

    try {
      replicas.push(await createReplica('a'));
      replicas.push(await createReplica('b'));
      replicas.push(await createReplica('c'));

      const total = 60;
      const missed: CollabStreamEvent[] = [];
      let offline = false;
      for (let seq = 1; seq <= total; seq++) {
        if (seq === 21) {
          // Drop replica-b's subscriber mid-stream. Events published until it
          // reconnects are lost live and recovered through DB replay below.
          offline = true;
          replicas[1].subscriber.disconnect();
          await waitFor(async () => {
            const counts = (await replicas[1].subscriber.pubsub('NUMSUB', channel)) as unknown[];
            return Number(counts[1] ?? 0) === 0;
          });
        }
        if (seq === 41) {
          await replicas[1].subscriber.connect();
          await waitFor(() => replicas[1].subscriber.status === 'ready');
          await waitFor(async () => {
            const counts = (await replicas[1].subscriber.pubsub('NUMSUB', channel)) as unknown[];
            return Number(counts[1] ?? 0) > 0;
          });
          offline = false;
        }
        const item = { ...event(seq), roomId };
        if (offline) {
          missed.push(item);
        }
        await replicas[seq % replicas.length].bridge.publish(roomId, item);
      }

      // Let the last pub/sub deliveries flush.
      await new Promise((resolve) => setTimeout(resolve, 100));

      const expectedFor = (index: number) => {
        const expected = new Set<number>();
        for (let seq = 1; seq <= total; seq++) {
          if (seq % 3 === index) continue;
          if (index === 1 && missed.some((item) => item.seq === seq)) continue;
          expected.add(seq);
        }
        return expected;
      };
      for (const [index, replica] of replicas.entries()) {
        const seqs = replica.received
          .filter((item) => item.roomId === roomId)
          .map((item) => item.seq);
        expect(new Set(seqs).size).toBe(seqs.length);
        expect(new Set(seqs)).toEqual(expectedFor(index));
      }
      expect(missed.length).toBeGreaterThan(0);

      // Reconnect/replay: a fresh hub subscription on replica-b with a durable
      // DB replay source recovers the sequenced events missed while offline.
      const written: string[] = [];
      const res = {
        writeHead: jest.fn(),
        flushHeaders: jest.fn(),
        write: jest.fn((chunk: string) => {
          written.push(chunk);
          return true;
        }),
        end: jest.fn(),
        on: jest.fn(),
      };
      const hub = createCollabStreamHub({ bridge: replicas[1].bridge });
      await hub.subscribe({
        roomId,
        userId: 'user-1',
        res: res as never,
        lastSeq: 0,
        loadMissed: async (afterSeq) => missed.filter((item) => (item.seq ?? 0) > afterSeq),
      });
      for (const item of missed) {
        expect(written.filter((chunk) => chunk.includes(`"seq":${item.seq}`))).toHaveLength(1);
      }
      hub.close();
    } finally {
      await Promise.all(
        replicas.map(async (replica) => {
          await replica.bridge.close?.();
        }),
      );
      for (const client of clients) {
        client.disconnect();
      }
    }
  });
});
