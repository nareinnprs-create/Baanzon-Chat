import type { WorkflowControllableRun, WorkflowControlRedisClient } from './controllerStore';
import {
  createInMemoryWorkflowControllerStore,
  createRedisWorkflowControllerStore,
  createWorkflowControllerStore,
  WORKFLOW_CONTROL_CHANNEL,
} from './controllerStore';

class FakeControlBus {
  readonly clients: FakeControlClient[] = [];
  readonly keys = new Map<string, string>();

  createClient(): FakeControlClient {
    const client = new FakeControlClient(this);
    this.clients.push(client);
    return client;
  }

  publish(channel: string, message: string): number {
    let delivered = 0;
    for (const client of this.clients) {
      if (!client.channels.has(channel)) {
        continue;
      }
      delivered += 1;
      for (const listener of [...(client.listeners.get('message') ?? [])]) {
        listener(channel, message);
      }
    }
    return delivered;
  }
}

class FakeControlClient implements WorkflowControlRedisClient {
  readonly channels = new Set<string>();
  readonly listeners = new Map<string, Set<(...args: string[]) => void>>();
  failPublish = false;
  failSubscribe = false;
  disconnect = jest.fn();

  constructor(private readonly bus: FakeControlBus) {}

  async publish(channel: string, message: string): Promise<number> {
    if (this.failPublish) {
      throw new Error('redis down');
    }
    return this.bus.publish(channel, message);
  }

  async subscribe(channel: string): Promise<number> {
    if (this.failSubscribe) {
      throw new Error('subscribe failed');
    }
    this.channels.add(channel);
    return 1;
  }

  async unsubscribe(channel: string): Promise<number> {
    this.channels.delete(channel);
    return 1;
  }

  async set(key: string, value: string): Promise<'OK'> {
    this.bus.keys.set(key, value);
    return 'OK';
  }

  async del(key: string): Promise<number> {
    return this.bus.keys.delete(key) ? 1 : 0;
  }

  async exists(key: string): Promise<number> {
    return this.bus.keys.has(key) ? 1 : 0;
  }

  on(event: string, listener: (...args: string[]) => void): this {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener);
    this.listeners.set(event, set);
    return this;
  }

  off(event: string, listener: (...args: string[]) => void): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  emit(event: string, ...args: string[]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  simulateDisconnect(): void {
    this.channels.clear();
    this.emit('reconnect');
  }
}

function makeController() {
  const calls: string[] = [];
  const controller: WorkflowControllableRun & {
    calls: string[];
    cancelled: boolean;
    approved: number;
    rejected: string[];
  } = {
    calls,
    cancelled: false,
    approved: 0,
    rejected: [],
    pause() {
      calls.push('pause');
    },
    resume() {
      calls.push('resume');
    },
    cancel(reason?: string) {
      calls.push(`cancel:${reason ?? ''}`);
      this.cancelled = true;
    },
    approve() {
      calls.push('approve');
      this.approved += 1;
    },
    reject(reason?: string) {
      calls.push(`reject:${reason ?? ''}`);
      this.rejected.push(reason ?? '');
    },
    isCancelled() {
      return this.cancelled;
    },
  };
  return controller;
}

describe('createInMemoryWorkflowControllerStore', () => {
  it('controls registered runs and releases them on cancel/release', async () => {
    const store = createInMemoryWorkflowControllerStore();
    const controller = makeController();
    await store.register('u1', 'r1', controller);

    expect(await store.pause('u1', 'r1')).toBe(true);
    expect(await store.resume('u1', 'r1')).toBe(true);
    expect(await store.approve('u1', 'r1')).toBe(true);
    expect(await store.reject('u1', 'r1', 'no')).toBe(true);
    expect(await store.pause('u1', 'missing')).toBe(false);
    expect(await store.cancel('u1', 'r1', 'stop')).toBe(true);
    expect(controller.calls).toEqual(['pause', 'resume', 'approve', 'reject:no', 'cancel:stop']);
    expect(await store.pause('u1', 'r1')).toBe(false);

    const other = makeController();
    await store.register('u1', 'r2', other);
    await store.release('u1', 'r2');
    expect(await store.pause('u1', 'r2')).toBe(false);
  });

  it('defaults to the in-memory store when Redis clients are absent', async () => {
    const store = createWorkflowControllerStore();
    const controller = makeController();
    await store.register('u1', 'r1', controller);
    expect(await store.pause('u1', 'r1')).toBe(true);
    expect(controller.calls).toEqual(['pause']);
  });
});

describe('createRedisWorkflowControllerStore', () => {
  it('controls a run owned by another replica through Redis pub/sub', async () => {
    const bus = new FakeControlBus();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    const caller = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
    });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);

    expect(await caller.pause('u1', 'r1')).toBe(true);
    expect(await caller.resume('u1', 'r1')).toBe(true);
    expect(await caller.approve('u1', 'r1')).toBe(true);
    expect(await caller.reject('u1', 'r1', 'nope')).toBe(true);
    expect(controller.calls).toEqual(['pause', 'resume', 'approve', 'reject:nope']);
    expect(bus.keys.has(`${WORKFLOW_CONTROL_CHANNEL}:run:u1:r1`)).toBe(true);

    expect(await caller.cancel('u1', 'r1', 'stop')).toBe(true);
    expect(controller.calls).toContain('cancel:stop');
    expect(bus.keys.has(`${WORKFLOW_CONTROL_CHANNEL}:run:u1:r1`)).toBe(false);
    expect(await caller.pause('u1', 'r1')).toBe(false);
  });

  it('does not echo its own commands back to its local controller twice', async () => {
    const bus = new FakeControlBus();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);

    expect(await owner.pause('u1', 'r1')).toBe(true);
    expect(controller.calls).toEqual(['pause']);
  });

  it('returns false for unknown runs without publishing', async () => {
    const bus = new FakeControlBus();
    const publisher = bus.createClient();
    const publishSpy = jest.spyOn(publisher, 'publish');
    const store = createRedisWorkflowControllerStore({
      publisher,
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });

    expect(await store.pause('u1', 'missing')).toBe(false);
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('re-subscribes after a reconnect and keeps delivering commands', async () => {
    const bus = new FakeControlBus();
    const ownerSubscriber = bus.createClient();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: ownerSubscriber,
      instanceId: 'replica-a',
    });
    const caller = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
    });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);

    ownerSubscriber.simulateDisconnect();
    expect(ownerSubscriber.channels.size).toBe(0);
    ownerSubscriber.emit('ready');
    await Promise.resolve();
    expect(ownerSubscriber.channels.has(WORKFLOW_CONTROL_CHANNEL)).toBe(true);

    expect(await caller.pause('u1', 'r1')).toBe(true);
    expect(controller.calls).toEqual(['pause']);
  });

  it('fails soft on subscribe/publish errors and retries publish once', async () => {
    const bus = new FakeControlBus();
    const publisher = bus.createClient();
    const subscriber = bus.createClient();
    subscriber.failSubscribe = true;
    const store = createRedisWorkflowControllerStore({
      publisher,
      subscriber,
      instanceId: 'replica-a',
      publishRetryDelayMs: 1,
    });
    const controller = makeController();
    await expect(store.register('u1', 'r1', controller)).resolves.toBeUndefined();
    expect(await store.pause('u1', 'r1')).toBe(true);

    // Caller path exercises publish failure + retry.
    const callerPublisher = bus.createClient();
    callerPublisher.failPublish = true;
    const publishSpy = jest.spyOn(callerPublisher, 'publish');
    const caller = createRedisWorkflowControllerStore({
      publisher: callerPublisher,
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
      publishRetryDelayMs: 1,
    });
    expect(await caller.pause('u1', 'r1')).toBe(false);
    expect(publishSpy).toHaveBeenCalledTimes(2);
  });

  it('detaches listeners, unsubscribes and optionally disconnects on close', async () => {
    const bus = new FakeControlBus();
    const publisher = bus.createClient();
    const subscriber = bus.createClient();
    const store = createRedisWorkflowControllerStore({
      publisher,
      subscriber,
      instanceId: 'replica-a',
      disconnectOnClose: true,
    });
    await store.register('u1', 'r1', makeController());
    await store.close?.();
    expect(subscriber.channels.size).toBe(0);
    expect(publisher.disconnect).toHaveBeenCalledTimes(1);
    expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
    expect(await store.pause('u1', 'r1')).toBe(false);
  });
});
