import { useCallback, useEffect, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { useToastContext } from '@librechat/client';
import type { OfflineSendHandler, OfflineSendInput, OfflineSendItem } from '~/utils/offline';
import { offlineOnlineAtom, offlinePendingSendsAtom } from '~/utils/offline/atoms';
import { getOfflineQueue } from '~/utils/offline';
import { NotificationSeverity } from '~/common';
import useLocalize from '~/hooks/useLocalize';

/** One failure notice per item, across every mounted consumer of the queue. */
const notifiedFailures = new Set<string>();

/** Bounds for the chat send queue and the generic feature-action queue. */
export const MAX_PENDING_SENDS = 50;
export const MAX_OFFLINE_ACTIONS = 50;

/** Keeps the atom reference stable when nothing changed, so subscribers do not re-render (or
 *  trip act warnings) for the common "still empty" notify. */
const sameQueue = (prev: OfflineSendItem[], next: OfflineSendItem[]): boolean =>
  prev.length === next.length &&
  prev.every(
    (item, index) =>
      item.id === next[index].id &&
      item.status === next[index].status &&
      item.attempts === next[index].attempts &&
      item.error === next[index].error,
  );

/** Tracks `navigator.onLine` in the shared offline atom and re-flushes the queue on reconnect. */
export const useConnectivity = (): boolean => {
  const isOnline = useAtomValue(offlineOnlineAtom);
  const setIsOnline = useSetAtom(offlineOnlineAtom);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const update = (): void =>
      setIsOnline(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [setIsOnline]);

  return isOnline;
};

export type UseOfflineQueueOptions = {
  /** Transport for a queued item; `ask` in the chat composer. Should throw/reject to keep the item. */
  send: OfflineSendHandler;
  /** Scope the drain to this conversation so items cannot land in the wrong chat. */
  conversationId?: string | null;
  /** Show user-facing notices (queued / failed). Defaults to true. */
  notify?: boolean;
};

export type UseOfflineQueueResult = {
  isOnline: boolean;
  pending: OfflineSendItem[];
  pendingCount: number;
  enqueueSend: (input: Omit<OfflineSendInput, 'conversationId'>) => Promise<OfflineSendItem>;
  flush: () => Promise<void>;
};

/**
 * Bridges the app-wide offline queue to React: registers the send handler, mirrors
 * queue state into the feature atoms, and drains on reconnect. Every consumer
 * shares one queue, so concurrent mounts cannot double-send.
 */
export default function useOfflineQueue({
  send,
  conversationId = null,
  notify = true,
}: UseOfflineQueueOptions): UseOfflineQueueResult {
  const queue = getOfflineQueue();
  const { showToast } = useToastContext();
  const localize = useLocalize();
  const isOnline = useConnectivity();
  const pending = useAtomValue(offlinePendingSendsAtom);
  const setPending = useSetAtom(offlinePendingSendsAtom);

  const sendRef = useRef(send);
  sendRef.current = send;
  const registeredHandler = useRef<OfflineSendHandler | null>(null);

  useEffect(() => {
    const handler: OfflineSendHandler = (item) => sendRef.current(item);
    registeredHandler.current = handler;
    queue.setSendHandler(handler);
    return () => {
      if (registeredHandler.current === handler) {
        registeredHandler.current = null;
        queue.setSendHandler(() => false);
      }
    };
  }, [queue]);

  useEffect(() => {
    let active = true;
    const apply = (items: OfflineSendItem[]): void => {
      if (!active) {
        return;
      }
      setPending((prev) => (sameQueue(prev, items) ? prev : items));
      if (!notify) {
        return;
      }
      for (const item of items) {
        if (item.status === 'failed' && !notifiedFailures.has(item.id)) {
          notifiedFailures.add(item.id);
          showToast({
            message: localize('com_ui_offline_send_failed'),
            severity: NotificationSeverity.ERROR,
          });
        }
      }
    };
    const unsubscribe = queue.subscribe(apply);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [queue, setPending, notify, showToast, localize]);

  useEffect(() => {
    if (!isOnline) {
      return;
    }
    void queue.flush({ conversationId });
  }, [isOnline, queue, conversationId]);

  const enqueueSend = useCallback(
    async (input: Omit<OfflineSendInput, 'conversationId'>): Promise<OfflineSendItem> => {
      const existing = await queue.list();
      if (!isOnline) {
        const duplicate = existing.find(
          (item) =>
            item.conversationId === conversationId &&
            item.text === input.text &&
            item.status !== 'sending',
        );
        if (duplicate != null) {
          return duplicate;
        }
      }
      if (existing.length >= MAX_PENDING_SENDS) {
        throw new Error('Offline queue is full');
      }
      const item = await queue.enqueue({ ...input, conversationId });
      if (notify) {
        showToast({
          message: localize('com_ui_offline_send_queued'),
          severity: NotificationSeverity.INFO,
        });
      }
      return item;
    },
    [queue, conversationId, notify, showToast, localize, isOnline],
  );

  const flush = useCallback(async (): Promise<void> => {
    await queue.flush({ conversationId });
  }, [queue, conversationId]);

  return { isOnline, pending, pendingCount: pending.length, enqueueSend, flush };
}

/* -------------------------------------------------------------------------- */
/* Generic feature-action queue (tasks, notes, study, today)                    */
/* -------------------------------------------------------------------------- */

export const OFFLINE_ACTIONS_STORAGE_KEY = 'baanzon.offlineActions.v1';

export type OfflineActionStatus = 'pending' | 'failed';

export type OfflineAction = {
  id: string;
  type: string;
  payload?: unknown;
  dedupeKey?: string;
  createdAt: number;
  attempts: number;
  status: OfflineActionStatus;
  error?: string;
};

export type OfflineActionInput = {
  type: string;
  payload?: unknown;
  /** Defaults to `${type}:${JSON.stringify(payload)}` so identical actions collapse. */
  dedupeKey?: string;
};

/** `false` or a throw keeps the action queued with an error; anything else counts as handled. */
export type OfflineActionHandler = (
  action: OfflineAction,
) => boolean | void | Promise<boolean | void>;

export interface OfflineActionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type OfflineActionQueueOptions = {
  storage?: OfflineActionStorage;
  key?: string;
  maxSize?: number;
  now?: () => number;
  createId?: () => string;
  isOnline?: () => boolean;
};

export type OfflineActionFlushResult = {
  attempted: number;
  sent: string[];
  failed: string[];
  remaining: OfflineAction[];
};

export interface OfflineActionQueue {
  enqueue(input: OfflineActionInput): OfflineAction;
  list(): OfflineAction[];
  flush(handler?: OfflineActionHandler): Promise<OfflineActionFlushResult>;
  remove(id: string): void;
  clearErrors(): number;
  clear(): void;
  setHandler(handler: OfflineActionHandler | null): void;
  subscribe(listener: (actions: OfflineAction[]) => void): () => void;
}

const createMemoryActionStorage = (): OfflineActionStorage => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
};

const resolveActionStorage = (): OfflineActionStorage => {
  try {
    if (typeof localStorage !== 'undefined') {
      const ls = localStorage;
      const probe = `${OFFLINE_ACTIONS_STORAGE_KEY}:probe`;
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return {
        getItem: (key) => ls.getItem(key),
        setItem: (key, value) => ls.setItem(key, value),
        removeItem: (key) => ls.removeItem(key),
      };
    }
  } catch {
    // Blocked storage falls back to memory.
  }
  return createMemoryActionStorage();
};

const defaultActionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch {
      // Insecure origin / older webview.
    }
  }
  return `action-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const cloneAction = (action: OfflineAction): OfflineAction =>
  JSON.parse(JSON.stringify(action)) as OfflineAction;

const safePayloadKey = (payload: unknown): string => {
  try {
    return JSON.stringify(payload ?? null) ?? 'null';
  } catch {
    return String(payload);
  }
};

const resolvedDedupeKey = (action: {
  type: string;
  payload?: unknown;
  dedupeKey?: string;
}): string => action.dedupeKey ?? `${action.type}:${safePayloadKey(action.payload)}`;

const actionErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const isStoredAction = (value: unknown): value is OfflineAction => {
  if (value == null || typeof value !== 'object') {
    return false;
  }
  const record = value as Partial<OfflineAction>;
  return (
    typeof record.id === 'string' &&
    typeof record.type === 'string' &&
    typeof record.createdAt === 'number' &&
    typeof record.attempts === 'number' &&
    (record.status === 'pending' || record.status === 'failed')
  );
};

const defaultActionIsOnline = (): boolean =>
  typeof navigator === 'undefined' || navigator.onLine !== false;

export const createOfflineActionQueue = (
  options: OfflineActionQueueOptions = {},
): OfflineActionQueue => {
  const storage = options.storage ?? resolveActionStorage();
  const storageKey = options.key ?? OFFLINE_ACTIONS_STORAGE_KEY;
  const maxSize = options.maxSize ?? MAX_OFFLINE_ACTIONS;
  const now = options.now ?? Date.now;
  const createId = options.createId ?? defaultActionId;
  const isOnline = options.isOnline ?? defaultActionIsOnline;

  const load = (): OfflineAction[] => {
    try {
      const raw = storage.getItem(storageKey);
      if (raw == null) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isStoredAction).map((action) => ({
        ...action,
        status: action.status === 'failed' ? 'failed' : 'pending',
      }));
    } catch {
      return [];
    }
  };

  let items: OfflineAction[] = load();
  let registeredHandler: OfflineActionHandler | null = null;
  let drain: Promise<OfflineActionFlushResult> | null = null;
  const listeners = new Set<(actions: OfflineAction[]) => void>();

  const persist = (): void => {
    try {
      storage.setItem(storageKey, JSON.stringify(items));
    } catch {
      // shortcut: keep the in-memory queue if storage is full; survives until reload only.
    }
  };

  const list = (): OfflineAction[] => items.map(cloneAction);

  const notify = (): void => {
    if (listeners.size === 0) return;
    const snapshot = list();
    listeners.forEach((listener) => listener(snapshot));
  };

  const commit = (): void => {
    persist();
    notify();
  };

  const runDrain = async (
    handler: OfflineActionHandler | null,
  ): Promise<OfflineActionFlushResult> => {
    const sent: string[] = [];
    const failed: string[] = [];
    let attempted = 0;
    if (handler == null) {
      return { attempted, sent, failed, remaining: list() };
    }
    for (const snapshot of items.slice()) {
      if (!isOnline()) break;
      const index = items.findIndex((item) => item.id === snapshot.id);
      if (index < 0) continue;
      attempted += 1;
      items[index] = { ...items[index], attempts: items[index].attempts + 1 };
      persist();
      try {
        const outcome = await handler(cloneAction(items[index]));
        if (outcome === false) {
          throw new Error('Action was not accepted');
        }
        const current = items.findIndex((item) => item.id === snapshot.id);
        if (current >= 0) items.splice(current, 1);
        sent.push(snapshot.id);
      } catch (error) {
        const current = items.findIndex((item) => item.id === snapshot.id);
        if (current >= 0) {
          items[current] = {
            ...items[current],
            status: 'failed',
            error: actionErrorMessage(error),
          };
        }
        failed.push(snapshot.id);
      }
      commit();
    }
    return { attempted, sent, failed, remaining: list() };
  };

  return {
    enqueue: (input) => {
      const dedupeKey = resolvedDedupeKey(input);
      const existingIndex = items.findIndex((item) => resolvedDedupeKey(item) === dedupeKey);
      if (existingIndex >= 0) {
        const existing = items[existingIndex];
        const updated: OfflineAction = {
          ...existing,
          type: input.type,
          status: 'pending',
          error: undefined,
        };
        if (input.payload !== undefined) {
          updated.payload = input.payload;
        } else {
          delete updated.payload;
        }
        delete updated.error;
        items[existingIndex] = updated;
        commit();
        return cloneAction(updated);
      }
      if (items.length >= maxSize) {
        throw new Error('Offline action queue is full');
      }
      const action: OfflineAction = {
        id: createId(),
        type: input.type,
        createdAt: now(),
        attempts: 0,
        status: 'pending',
      };
      if (input.payload !== undefined) action.payload = input.payload;
      if (input.dedupeKey !== undefined) action.dedupeKey = input.dedupeKey;
      items.push(action);
      commit();
      return cloneAction(action);
    },

    list,

    flush: (handler) => {
      if (drain != null) {
        return drain;
      }
      const promise = runDrain(handler ?? registeredHandler);
      drain = promise;
      void promise.finally(() => {
        if (drain === promise) drain = null;
      });
      return promise;
    },

    remove: (id) => {
      const next = items.filter((item) => item.id !== id);
      if (next.length === items.length) return;
      items = next;
      commit();
    },

    clearErrors: () => {
      let cleared = 0;
      items = items.map((item) => {
        if (item.status !== 'failed') return item;
        cleared += 1;
        const next = { ...item, status: 'pending' as const };
        delete next.error;
        return next;
      });
      if (cleared > 0) commit();
      return cleared;
    },

    clear: () => {
      if (items.length === 0) return;
      items = [];
      commit();
    },

    setHandler: (handler) => {
      registeredHandler = handler;
    },

    subscribe: (listener) => {
      listeners.add(listener);
      listener(list());
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

let defaultActionQueue: OfflineActionQueue | null = null;

export const getOfflineActionQueue = (): OfflineActionQueue => {
  if (defaultActionQueue == null) {
    defaultActionQueue = createOfflineActionQueue();
  }
  return defaultActionQueue;
};

export type UseOfflineActionsResult = {
  isOnline: boolean;
  actions: OfflineAction[];
  pendingCount: number;
  failedCount: number;
  enqueueAction: (input: OfflineActionInput) => OfflineAction;
  flush: () => Promise<OfflineActionFlushResult>;
  clearErrors: () => number;
  removeAction: (id: string) => void;
};

/**
 * React bridge for the feature-action queue: registers the handler, mirrors
 * queue state, and drains on reconnect (and on mount when already online).
 */
export function useOfflineActions(handler?: OfflineActionHandler): UseOfflineActionsResult {
  const queue = getOfflineActionQueue();
  const isOnline = useConnectivity();
  const [actions, setActions] = useState<OfflineAction[]>(() => queue.list());
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const registeredRef = useRef<OfflineActionHandler | null>(null);
  const hasHandler = handler != null;

  useEffect(() => {
    if (!hasHandler) {
      return;
    }
    const registered: OfflineActionHandler = (action) => handlerRef.current?.(action);
    registeredRef.current = registered;
    queue.setHandler(registered);
    return () => {
      if (registeredRef.current === registered) {
        registeredRef.current = null;
        queue.setHandler(null);
      }
    };
  }, [queue, hasHandler]);

  useEffect(() => queue.subscribe(setActions), [queue]);

  useEffect(() => {
    if (!isOnline) {
      return;
    }
    void queue.flush();
  }, [isOnline, queue]);

  const enqueueAction = useCallback((input: OfflineActionInput) => queue.enqueue(input), [queue]);

  const flush = useCallback(() => queue.flush(), [queue]);
  const clearErrors = useCallback(() => queue.clearErrors(), [queue]);
  const removeAction = useCallback((id: string) => queue.remove(id), [queue]);

  const pendingCount = actions.filter((action) => action.status === 'pending').length;
  const failedCount = actions.filter((action) => action.status === 'failed').length;

  return {
    isOnline,
    actions,
    pendingCount,
    failedCount,
    enqueueAction,
    flush,
    clearErrors,
    removeAction,
  };
}

export type OfflineActionSummary = {
  actions: OfflineAction[];
  pendingCount: number;
  failedCount: number;
};

/** Read-only queue summary for banners/settings (registers no handler, never drains). */
export function useOfflineActionSummary(): OfflineActionSummary {
  const queue = getOfflineActionQueue();
  const [actions, setActions] = useState<OfflineAction[]>(() => queue.list());

  useEffect(() => queue.subscribe(setActions), [queue]);

  return {
    actions,
    pendingCount: actions.filter((action) => action.status === 'pending').length,
    failedCount: actions.filter((action) => action.status === 'failed').length,
  };
}
