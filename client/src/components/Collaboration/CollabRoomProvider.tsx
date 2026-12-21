import { useMemo, type ReactNode } from 'react';
import { createStore, Provider } from 'jotai';
import { CollabSessionContext, useCollabSession } from './hooks/useCollabSession';

export interface CollabRoomProviderProps {
  roomId: string;
  children: ReactNode;
  /** Test/embedding override for the REST fallback polling cadence. */
  pollIntervalMs?: number;
  /** Test/embedding override for the presence heartbeat cadence. */
  presenceHeartbeatMs?: number;
}

function CollabSessionBinding({
  roomId,
  pollIntervalMs,
  presenceHeartbeatMs,
  children,
}: CollabRoomProviderProps) {
  const session = useCollabSession(roomId, { pollIntervalMs, presenceHeartbeatMs });
  return <CollabSessionContext.Provider value={session}>{children}</CollabSessionContext.Provider>;
}

/**
 * Isolates a room's Jotai atoms and owns its REST load, SSE subscription,
 * polling fallback, presence heartbeat and optimistic mutations. Embeddable
 * panels (RoomPanel, CommentsPanel, PresenceBar, SharedDraftEditor) read the
 * session through context and must sit inside this provider.
 */
export default function CollabRoomProvider({
  roomId,
  children,
  pollIntervalMs,
  presenceHeartbeatMs,
}: CollabRoomProviderProps) {
  const store = useMemo(() => createStore(), [roomId]);
  return (
    <Provider store={store}>
      <CollabSessionBinding
        roomId={roomId}
        pollIntervalMs={pollIntervalMs}
        presenceHeartbeatMs={presenceHeartbeatMs}
      >
        {children}
      </CollabSessionBinding>
    </Provider>
  );
}
