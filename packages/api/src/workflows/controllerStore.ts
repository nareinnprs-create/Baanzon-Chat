import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';

export type WorkflowControlAction = 'pause' | 'resume' | 'cancel' | 'approve' | 'reject';

/** Minimal controller surface the shared store needs to drive a live run. */
export interface WorkflowControllableRun {
  pause(): void;
  resume(): void;
  cancel(reason?: string): void;
  approve?(): void;
  reject?(reason?: string): void;
  isCancelled(): boolean;
}

/**
 * Shared run-control seam. The in-process implementation keeps the original
 * single-replica behavior; the Redis implementation publishes control commands
 * so any replica can pause/resume/cancel/approve a run owned by another one.
 */
export interface WorkflowControllerStore {
  register(
    userId: string,
    runId: string,
    controller: WorkflowControllableRun,
  ): Promise<void> | void;
  release(userId: string, runId: string): Promise<void> | void;
  pause(userId: string, runId: string): Promise<boolean> | boolean;
  resume(userId: string, runId: string): Promise<boolean> | boolean;
  cancel(userId: string, runId: string, reason?: string): Promise<boolean> | boolean;
  approve(userId: string, runId: string): Promise<boolean> | boolean;
  reject(userId: string, runId: string, reason?: string): Promise<boolean> | boolean;
  close?(): Promise<void> | void;
}

/** Minimal Redis command/pub-sub surface (ioredis-compatible). */
export interface WorkflowControlRedisClient {
  publish(channel: string, message: string): Promise<number> | number;
  subscribe(channel: string): Promise<unknown> | unknown;
  unsubscribe?(channel: string): Promise<unknown> | unknown;
  set?(key: string, value: string, ...args: unknown[]): Promise<unknown> | unknown;
  del?(key: string): Promise<unknown> | unknown;
  exists?(key: string): Promise<number> | number;
  on?(event: string, listener: (...args: string[]) => void): unknown;
  off?(event: string, listener: (...args: string[]) => void): unknown;
  removeListener?(event: string, listener: (...args: string[]) => void): unknown;
  disconnect?(): void;
}

export interface RedisWorkflowControllerStoreOptions {
  publisher: WorkflowControlRedisClient;
  subscriber: WorkflowControlRedisClient;
  /** Pub/sub channel for control commands; defaults to `workflow:control`. */
  channel?: string;
  /** Origin id used to skip this replica's own echoed commands. */
  instanceId?: string;
  /** How long a run registration key lives in Redis, ms (default 24h). */
  registrationTtlMs?: number;
  /** Disconnect both clients on `close()` when the store owns duplicates. */
  disconnectOnClose?: boolean;
  /** Retry a failed publish once after this delay; defaults to 100ms. */
  publishRetryDelayMs?: number;
}

export const WORKFLOW_CONTROL_CHANNEL = 'workflow:control';
export const WORKFLOW_CONTROL_REGISTRATION_TTL_MS = 24 * 60 * 60 * 1000;

function controlKey(userId: string, runId: string): string {
  return `${userId}:${runId}`;
}

function applyAction(
  controller: WorkflowControllableRun,
  action: WorkflowControlAction,
  reason?: string,
): boolean {
  if (action === 'cancel') {
    controller.cancel(reason);
    return true;
  }
  if (action === 'approve') {
    if (typeof controller.approve !== 'function') {
      return false;
    }
    controller.approve();
    return true;
  }
  if (action === 'reject') {
    if (typeof controller.reject !== 'function') {
      return false;
    }
    controller.reject(reason);
    return true;
  }
  if (controller.isCancelled()) {
    return false;
  }
  if (action === 'pause') {
    controller.pause();
  } else {
    controller.resume();
  }
  return true;
}

/** Single-replica controller store preserving the original in-process Map behavior. */
export function createInMemoryWorkflowControllerStore(): WorkflowControllerStore {
  const controllers = new Map<string, WorkflowControllableRun>();

  function lookup(userId: string, runId: string): WorkflowControllableRun | undefined {
    return controllers.get(controlKey(userId, runId));
  }

  return {
    register(userId, runId, controller) {
      controllers.set(controlKey(userId, runId), controller);
    },
    release(userId, runId) {
      controllers.delete(controlKey(userId, runId));
    },
    pause(userId, runId) {
      const controller = lookup(userId, runId);
      return controller == null ? false : applyAction(controller, 'pause');
    },
    resume(userId, runId) {
      const controller = lookup(userId, runId);
      return controller == null ? false : applyAction(controller, 'resume');
    },
    cancel(userId, runId, reason) {
      const key = controlKey(userId, runId);
      const controller = controllers.get(key);
      if (controller == null) {
        return false;
      }
      controllers.delete(key);
      return applyAction(controller, 'cancel', reason);
    },
    approve(userId, runId) {
      const controller = lookup(userId, runId);
      return controller == null ? false : applyAction(controller, 'approve');
    },
    reject(userId, runId, reason) {
      const controller = lookup(userId, runId);
      return controller == null ? false : applyAction(controller, 'reject', reason);
    },
    close() {
      controllers.clear();
    },
  };
}

interface ControlEnvelope {
  origin: string;
  key: string;
  action: WorkflowControlAction;
  reason?: string;
}

function parseEnvelope(message: string): ControlEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Partial<ControlEnvelope>;
  if (
    typeof record.origin !== 'string' ||
    typeof record.key !== 'string' ||
    typeof record.action !== 'string' ||
    !['pause', 'resume', 'cancel', 'approve', 'reject'].includes(record.action)
  ) {
    return null;
  }
  return {
    origin: record.origin,
    key: record.key,
    action: record.action,
    ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/**
 * Redis-backed controller store for multi-replica workflow run control. Each
 * replica keeps its live controllers locally, registers a short-lived key in
 * Redis, and publishes control commands on a shared channel. The replica that
 * owns the run receives the command and applies it to its local controller.
 * Redis errors fail soft (logged, local behavior still works) so a Redis outage
 * cannot strand a run that is executing on this replica.
 */
export function createRedisWorkflowControllerStore(
  options: RedisWorkflowControllerStoreOptions,
): WorkflowControllerStore {
  const { publisher, subscriber } = options;
  const channel = options.channel?.trim() || WORKFLOW_CONTROL_CHANNEL;
  const instanceId = options.instanceId?.trim() || randomUUID();
  const ttlMs =
    options.registrationTtlMs != null && options.registrationTtlMs > 0
      ? Math.floor(options.registrationTtlMs)
      : WORKFLOW_CONTROL_REGISTRATION_TTL_MS;
  const retryDelayMs = options.publishRetryDelayMs ?? 100;
  const disconnectOnClose = options.disconnectOnClose === true;
  const local = new Map<string, WorkflowControllableRun>();
  let subscribed = false;
  let closed = false;
  let listenerAttached = false;

  const keyFor = (userId: string, runId: string): string =>
    `${channel}:run:${controlKey(userId, runId)}`;

  async function writeRegistration(key: string): Promise<void> {
    try {
      await publisher.set?.(key, instanceId, 'PX', ttlMs);
    } catch (error) {
      logger.warn('[workflows] Failed to register run in Redis controller store', error);
    }
  }

  async function removeRegistration(key: string): Promise<void> {
    try {
      await publisher.del?.(key);
    } catch (error) {
      logger.warn('[workflows] Failed to release run in Redis controller store', error);
    }
  }

  async function hasRegistration(key: string): Promise<boolean> {
    if (typeof publisher.exists !== 'function') {
      return true;
    }
    try {
      return (await publisher.exists(key)) > 0;
    } catch (error) {
      logger.warn('[workflows] Failed to read run registration from Redis', error);
      return false;
    }
  }

  async function subscribeChannel(): Promise<void> {
    try {
      await subscriber.subscribe(channel);
      subscribed = true;
    } catch (error) {
      subscribed = false;
      logger.warn('[workflows] Failed to subscribe workflow control channel', error);
    }
  }

  function onMessage(receivedChannel: string, message: string): void {
    if (closed || receivedChannel !== channel) {
      return;
    }
    const envelope = parseEnvelope(message);
    if (envelope == null || envelope.origin === instanceId) {
      return;
    }
    const controller = local.get(envelope.key);
    if (controller == null) {
      return;
    }
    if (envelope.action === 'cancel') {
      local.delete(envelope.key);
    }
    applyAction(controller, envelope.action, envelope.reason);
  }

  function onReconnect(): void {
    subscribed = false;
  }

  function onReady(): void {
    if (closed || subscribed) {
      return;
    }
    void subscribeChannel();
  }

  function onError(error: unknown): void {
    logger.warn('[workflows] Workflow control Redis subscriber error', error);
  }

  function attachListener(): void {
    if (listenerAttached) {
      return;
    }
    listenerAttached = true;
    subscriber.on?.('message', onMessage);
    subscriber.on?.('ready', onReady);
    subscriber.on?.('reconnect', onReconnect);
    subscriber.on?.('close', onReconnect);
    subscriber.on?.('end', onReconnect);
    subscriber.on?.('error', onError);
  }

  function detachListener(): void {
    if (!listenerAttached) {
      return;
    }
    listenerAttached = false;
    if (typeof subscriber.off === 'function') {
      subscriber.off('message', onMessage);
      subscriber.off('ready', onReady);
      subscriber.off('reconnect', onReconnect);
      subscriber.off('close', onReconnect);
      subscriber.off('end', onReconnect);
      subscriber.off('error', onError);
    } else {
      subscriber.removeListener?.('message', onMessage);
      subscriber.removeListener?.('ready', onReady);
      subscriber.removeListener?.('reconnect', onReconnect);
      subscriber.removeListener?.('close', onReconnect);
      subscriber.removeListener?.('end', onReconnect);
      subscriber.removeListener?.('error', onError);
    }
  }

  async function publishCommand(
    key: string,
    action: WorkflowControlAction,
    reason?: string,
  ): Promise<boolean> {
    const envelope: ControlEnvelope = {
      origin: instanceId,
      key,
      action,
      ...(reason !== undefined ? { reason } : {}),
    };
    const payload = JSON.stringify(envelope);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await publisher.publish(channel, payload);
        return true;
      } catch (error) {
        if (attempt === 0) {
          await delay(retryDelayMs);
          continue;
        }
        logger.warn('[workflows] Failed to publish workflow control command', error);
      }
    }
    return false;
  }

  async function control(
    userId: string,
    runId: string,
    action: WorkflowControlAction,
    reason?: string,
  ): Promise<boolean> {
    if (closed) {
      return false;
    }
    const key = controlKey(userId, runId);
    const controller = local.get(key);
    if (controller != null) {
      if (action === 'cancel') {
        local.delete(key);
        void removeRegistration(keyFor(userId, runId));
      }
      return applyAction(controller, action, reason);
    }
    const registrationKey = keyFor(userId, runId);
    if (!(await hasRegistration(registrationKey))) {
      return false;
    }
    const published = await publishCommand(key, action, reason);
    if (published && action === 'cancel') {
      await removeRegistration(registrationKey);
    }
    return published;
  }

  return {
    async register(userId, runId, controller) {
      const key = controlKey(userId, runId);
      local.set(key, controller);
      attachListener();
      if (!subscribed && !closed) {
        await subscribeChannel();
      }
      await writeRegistration(keyFor(userId, runId));
    },
    async release(userId, runId) {
      const key = controlKey(userId, runId);
      local.delete(key);
      await removeRegistration(keyFor(userId, runId));
    },
    pause: (userId, runId) => control(userId, runId, 'pause'),
    resume: (userId, runId) => control(userId, runId, 'resume'),
    cancel: (userId, runId, reason) => control(userId, runId, 'cancel', reason),
    approve: (userId, runId) => control(userId, runId, 'approve'),
    reject: (userId, runId, reason) => control(userId, runId, 'reject', reason),
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      local.clear();
      detachListener();
      try {
        await subscriber.unsubscribe?.(channel);
      } catch (error) {
        logger.warn('[workflows] Failed to unsubscribe workflow control channel', error);
      }
      if (disconnectOnClose) {
        subscriber.disconnect?.();
        publisher.disconnect?.();
      }
    },
  };
}

/** Creates the default in-memory store, or a Redis store when clients are supplied. */
export function createWorkflowControllerStore(options?: {
  publisher?: WorkflowControlRedisClient | null;
  subscriber?: WorkflowControlRedisClient | null;
  channel?: string;
  instanceId?: string;
  registrationTtlMs?: number;
  disconnectOnClose?: boolean;
}): WorkflowControllerStore {
  if (options?.publisher != null && options.subscriber != null) {
    return createRedisWorkflowControllerStore({
      publisher: options.publisher,
      subscriber: options.subscriber,
      channel: options.channel,
      instanceId: options.instanceId,
      registrationTtlMs: options.registrationTtlMs,
      disconnectOnClose: options.disconnectOnClose,
    });
  }
  return createInMemoryWorkflowControllerStore();
}
