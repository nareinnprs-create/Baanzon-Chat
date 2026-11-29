import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dataService, QueryKeys } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  TNotification,
  TNotificationsListResponse,
  TNotificationsSettings,
} from 'librechat-data-provider';
import { useAuthContext, useAuthToken } from '~/hooks/AuthContext';
import { getResponseStatus } from '~/utils/errors';

/** `/api/notifications` answers 404 on every route when `notifications.enabled` is false. */
const NOTIFICATIONS_DISABLED_STATUS = 404;

/**
 * Settings assumed before the first list response arrives. The server carries
 * the authoritative values in every list/unread-count payload, so these only
 * govern the very first poll.
 */
export const DEFAULT_NOTIFICATIONS_SETTINGS: TNotificationsSettings = {
  enabled: true,
  realtime: true,
  pollingIntervalMs: 60000,
};

export interface UseNotificationsResult {
  notifications: TNotification[];
  unreadCount: number;
  hasMore: boolean;
  settings: TNotificationsSettings;
  isLoading: boolean;
  isError: boolean;
  /** True when the server has the feature switched off (404), so the UI hides itself. */
  isDisabled: boolean;
  refetch: () => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  remove: (id: string) => void;
}

interface NotificationsCacheContext {
  previous?: TNotificationsListResponse;
}

/**
 * Activity Center data layer.
 *
 * One `[notifications]` query is the source of truth for the list and the unread
 * badge. Realtime delivery prefers a same-origin `EventSource` (the browser
 * replays cookies, so `requireJwtAuth` accepts it) and only while the stream is
 * healthy; otherwise the query polls at `settings.pollingIntervalMs`. Mutations
 * optimistically update the cache and revalidate once the server confirms.
 */
export default function useNotifications(): UseNotificationsResult {
  const { isAuthenticated } = useAuthContext();
  const token = useAuthToken();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => [QueryKeys.notifications], []);
  const [streamActive, setStreamActive] = useState(false);
  const streamActiveRef = useRef(false);
  streamActiveRef.current = streamActive;

  const query = useQuery<TNotificationsListResponse, Error>(
    queryKey,
    () => dataService.listNotifications(),
    {
      enabled: isAuthenticated,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      retry: (failureCount, error) =>
        getResponseStatus(error) !== NOTIFICATIONS_DISABLED_STATUS && failureCount < 2,
      /**
       * Poll only as a fallback: the settings ride on the payload, and the stream
       * (when healthy) is authoritative. A disabled feature never polls — a 404
       * will not clear itself.
       */
      refetchInterval: (data) => {
        const effective = data?.settings ?? DEFAULT_NOTIFICATIONS_SETTINGS;
        if (!effective.enabled) {
          return false;
        }
        if (effective.realtime && streamActiveRef.current) {
          return false;
        }
        return effective.pollingIntervalMs;
      },
    },
  );

  const settings = query.data?.settings ?? DEFAULT_NOTIFICATIONS_SETTINGS;
  const settingsKnown = query.data != null;

  useEffect(() => {
    if (!isAuthenticated || !settingsKnown || !settings.enabled || !settings.realtime) {
      setStreamActive(false);
      return;
    }

    const controller = new AbortController();
    let active = true;

    const applyNotification = (raw: string) => {
      let payload: { notification?: TNotification; unreadCount?: number };
      try {
        payload = JSON.parse(raw);
      } catch {
        return;
      }
      const incoming = payload?.notification;
      if (incoming == null) {
        return;
      }
      queryClient.setQueryData<TNotificationsListResponse>(queryKey, (previous) => {
        if (previous == null) {
          return previous;
        }
        const remaining = previous.notifications.filter((item) => item.id !== incoming.id);
        return {
          ...previous,
          notifications: [incoming, ...remaining],
          unreadCount:
            payload.unreadCount ?? Math.max(0, previous.unreadCount + (incoming.read ? 0 : 1)),
        };
      });
    };

    const handleBlock = (block: string) => {
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) {
          event = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          data.push(line.slice('data:'.length).trim());
        }
      }
      if (data.length === 0) {
        return;
      }
      if (event === 'ready') {
        setStreamActive(true);
      } else if (event === 'notification') {
        applyNotification(data.join('\n'));
      }
    };

    /**
     * Plain fetch, not EventSource: the stream route authenticates with the
     * Bearer header, which EventSource cannot set, so the old client 401-looped.
     */
    const connect = async () => {
      try {
        const response = await fetch(dataService.notificationStreamUrl(), {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          return;
        }
        setStreamActive(true);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (active) {
          const { value, done } = await reader.read();
          if (done) {
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            handleBlock(block);
          }
        }
      } catch {
        // Aborted or offline; the polling fallback takes over.
      } finally {
        if (active) {
          setStreamActive(false);
        }
      }
    };

    void connect();

    return () => {
      active = false;
      controller.abort();
      setStreamActive(false);
    };
  }, [
    isAuthenticated,
    settingsKnown,
    settings.enabled,
    settings.realtime,
    queryClient,
    queryKey,
    token,
  ]);

  const markReadMutation = useMutation((id: string) => dataService.markNotificationRead(id), {
    onMutate: async (id: string): Promise<NotificationsCacheContext> => {
      await queryClient.cancelQueries(queryKey);
      const previous = queryClient.getQueryData<TNotificationsListResponse>(queryKey);
      if (previous != null) {
        const target = previous.notifications.find((item) => item.id === id);
        const wasUnread = target != null && !target.read;
        queryClient.setQueryData<TNotificationsListResponse>(queryKey, {
          ...previous,
          notifications: previous.notifications.map((item) =>
            item.id === id ? { ...item, read: true, readAt: new Date().toISOString() } : item,
          ),
          unreadCount: Math.max(0, previous.unreadCount - (wasUnread ? 1 : 0)),
        });
      }
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous != null) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries(queryKey),
  });

  const markAllReadMutation = useMutation(() => dataService.markAllNotificationsRead(), {
    onMutate: async (): Promise<NotificationsCacheContext> => {
      await queryClient.cancelQueries(queryKey);
      const previous = queryClient.getQueryData<TNotificationsListResponse>(queryKey);
      if (previous != null) {
        queryClient.setQueryData<TNotificationsListResponse>(queryKey, {
          ...previous,
          notifications: previous.notifications.map((item) =>
            item.read ? item : { ...item, read: true, readAt: new Date().toISOString() },
          ),
          unreadCount: 0,
        });
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous != null) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries(queryKey),
  });

  const removeMutation = useMutation((id: string) => dataService.deleteNotification(id), {
    onMutate: async (id: string): Promise<NotificationsCacheContext> => {
      await queryClient.cancelQueries(queryKey);
      const previous = queryClient.getQueryData<TNotificationsListResponse>(queryKey);
      if (previous != null) {
        const target = previous.notifications.find((item) => item.id === id);
        const wasUnread = target != null && !target.read;
        queryClient.setQueryData<TNotificationsListResponse>(queryKey, {
          ...previous,
          notifications: previous.notifications.filter((item) => item.id !== id),
          unreadCount: Math.max(0, previous.unreadCount - (wasUnread ? 1 : 0)),
        });
      }
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous != null) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries(queryKey),
  });

  const refetch = useCallback(() => {
    void query.refetch();
  }, [query]);

  return {
    notifications: query.data?.notifications ?? [],
    unreadCount: query.data?.unreadCount ?? 0,
    hasMore: query.data?.hasMore ?? false,
    settings,
    isLoading: query.isLoading,
    isError: query.isError,
    isDisabled:
      settings.enabled === false ||
      getResponseStatus(query.error) === NOTIFICATIONS_DISABLED_STATUS,
    refetch,
    markRead: (id: string) => markReadMutation.mutate(id),
    markAllRead: () => markAllReadMutation.mutate(),
    remove: (id: string) => removeMutation.mutate(id),
  };
}
