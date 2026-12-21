import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, EmptyState, Spinner } from '@librechat/client';
import { FileText, MessageSquare, MessageSquareText, Plus, Users } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import type { CollabRoom } from './types';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import { useCollabSessionContext } from './hooks/useCollabSession';
import CollabRoomProvider from './CollabRoomProvider';
import SharedDraftEditor from './SharedDraftEditor';
import CreateRoomDialog from './CreateRoomDialog';
import { useCollabLocalize } from './localize';
import CommentsPanel from './CommentsPanel';
import { listCollabRooms } from './api';
import PresenceBar from './PresenceBar';
import RoomPanel from './RoomPanel';
import { cn } from '~/utils';

type WorkspaceTabId = 'room' | 'comments' | 'draft';

function RoomBody({ activeTab }: { activeTab: WorkspaceTabId }) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();

  if (session.loading && !session.room) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[12rem] items-center justify-center gap-2 p-6 text-sm text-text-secondary"
      >
        <Spinner className="size-4" aria-hidden="true" />
        {localize('com_ui_collab_loading_room')}
      </div>
    );
  }

  if (session.error && !session.room) {
    return (
      <div className="p-4 sm:p-6">
        <Alert variant="error">
          <div className="flex flex-col items-start gap-2">
            <span className="text-sm">{session.error}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void session.refresh()}
            >
              {localize('com_ui_collab_retry')}
            </Button>
          </div>
        </Alert>
      </div>
    );
  }

  if (!session.room) {
    return null;
  }

  if (activeTab === 'comments') {
    return (
      <div className="flex flex-col gap-4 p-4 sm:p-6">
        <PresenceBar />
        <CommentsPanel />
      </div>
    );
  }

  if (activeTab === 'draft') {
    return (
      <div className="flex flex-col gap-4 p-4 sm:p-6">
        <PresenceBar />
        <SharedDraftEditor />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <RoomPanel />
    </div>
  );
}

export interface CollaborationWorkspaceProps {
  className?: string;
  initialRoomId?: string;
  projectId?: string;
  conversationId?: string;
}

/**
 * Full-page Collaboration workspace: lists rooms, creates a room linked to a
 * conversation or project, and hosts the room panels. Each selected room owns
 * a fresh Jotai store through CollabRoomProvider.
 */
export default function CollaborationWorkspace({
  className,
  initialRoomId,
  projectId,
  conversationId,
}: CollaborationWorkspaceProps) {
  const localize = useCollabLocalize();
  const localizeRef = useRef(localize);
  localizeRef.current = localize;

  const [rooms, setRooms] = useState<CollabRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(initialRoomId ?? null);
  const [activeTab, setActiveTab] = useState<WorkspaceTabId>('room');
  const [createOpen, setCreateOpen] = useState(false);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await listCollabRooms({
        projectId: projectId || undefined,
        conversationId: conversationId || undefined,
      });
      const nextRooms = response.rooms ?? [];
      setRooms(nextRooms);
      setSelectedRoomId((previous) => {
        if (previous && nextRooms.some((room) => room.id === previous)) {
          return previous;
        }
        if (initialRoomId && nextRooms.some((room) => room.id === initialRoomId)) {
          return initialRoomId;
        }
        return nextRooms[0]?.id ?? null;
      });
    } catch {
      setError(localizeRef.current('com_ui_collab_error_load'));
    } finally {
      setLoading(false);
    }
  }, [conversationId, initialRoomId, projectId]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  const tabs = useMemo<WorkspaceTab[]>(
    () => [
      {
        id: 'room',
        label: localize('com_ui_collab_tab_room'),
        icon: <Users className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'comments',
        label: localize('com_ui_collab_tab_comments'),
        icon: <MessageSquareText className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'draft',
        label: localize('com_ui_collab_tab_draft'),
        icon: <FileText className="size-3.5" aria-hidden="true" />,
      },
    ],
    [localize],
  );

  const headerActions = (
    <>
      {rooms.length > 0 && (
        <label className="flex items-center gap-1 text-xs text-text-secondary lg:hidden">
          <span className="sr-only">{localize('com_ui_collab_rooms')}</span>
          <select
            value={selectedRoomId ?? ''}
            onChange={(event) => {
              setSelectedRoomId(event.target.value || null);
              setActiveTab('room');
            }}
            aria-label={localize('com_ui_collab_rooms')}
            className="h-8 max-w-[10rem] rounded-lg border border-border-light bg-surface-primary px-2 text-xs text-text-primary"
          >
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button type="button" variant="default" size="sm" onClick={() => setCreateOpen(true)}>
        <Plus className="size-4" aria-hidden="true" />
        {localize('com_ui_collab_new_room')}
      </Button>
    </>
  );

  const sidebar = (
    <nav aria-label={localize('com_ui_collab_rooms')} className="flex flex-col gap-1">
      <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">
        {localize('com_ui_collab_rooms')}
      </p>
      {rooms.map((room) => {
        const selected = room.id === selectedRoomId;
        return (
          <button
            key={room.id}
            type="button"
            onClick={() => {
              setSelectedRoomId(room.id);
              setActiveTab('room');
            }}
            aria-current={selected ? 'true' : undefined}
            className={cn(
              'flex flex-col items-start gap-0.5 rounded-lg px-2 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary',
              selected
                ? 'bg-surface-tertiary text-text-primary'
                : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <span className="flex w-full items-center gap-2">
              <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium">{room.name}</span>
            </span>
            {room.description && (
              <span className="line-clamp-1 pl-5 text-xs text-text-tertiary">
                {room.description}
              </span>
            )}
          </button>
        );
      })}
      {rooms.length === 0 && !loading && (
        <p className="px-2 py-2 text-xs text-text-secondary">
          {localize('com_ui_collab_rooms_empty')}
        </p>
      )}
    </nav>
  );

  return (
    <>
      <WorkspaceShell
        title={localize('com_ui_collab_title')}
        description={localize('com_ui_collab_description')}
        icon={<Users className="size-4" aria-hidden="true" />}
        actions={headerActions}
        tabs={selectedRoomId ? tabs : undefined}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as WorkspaceTabId)}
        sidebar={sidebar}
        sidebarLabel={localize('com_ui_collab_rooms')}
        className={className}
        loading={loading && rooms.length === 0}
        loadingLabel={localize('com_ui_collab_loading')}
        error={error}
        onRetry={() => void loadRooms()}
        empty={!loading && !error && rooms.length === 0}
        emptyTitle={localize('com_ui_collab_rooms_empty')}
        emptyDescription={localize('com_ui_collab_rooms_empty_description')}
        emptyIcon={Users}
        emptyAction={
          <Button type="button" variant="default" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            {localize('com_ui_collab_new_room')}
          </Button>
        }
      >
        {selectedRoomId ? (
          <CollabRoomProvider key={selectedRoomId} roomId={selectedRoomId}>
            <RoomBody activeTab={activeTab} />
          </CollabRoomProvider>
        ) : (
          <div className="p-6">
            <EmptyState
              icon={MessageSquare}
              title={localize('com_ui_collab_select_room')}
              description={localize('com_ui_collab_select_room_description')}
            />
          </div>
        )}
      </WorkspaceShell>
      <CreateRoomDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultProjectId={projectId}
        defaultConversationId={conversationId}
        onCreated={(room) => {
          setRooms((previous) => [room, ...previous.filter((entry) => entry.id !== room.id)]);
          setSelectedRoomId(room.id);
          setActiveTab('room');
        }}
      />
    </>
  );
}
