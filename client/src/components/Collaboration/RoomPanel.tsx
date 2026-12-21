import { useState } from 'react';
import { Button, EmptyState } from '@librechat/client';
import { Activity, Link2, RefreshCw, UserPlus, Users, Wifi, WifiOff } from 'lucide-react';
import type { CollabActivityEvent, CollabRoom } from './types';
import {
  collabConnectionLabel,
  collabRoleLabel,
  formatCollabTime,
  getCollabMemberLabel,
  getCollabMemberName,
} from './utils';
import { useCollabLocalize, type CollabLocalize } from './localize';
import { useCollabSessionContext } from './hooks/useCollabSession';
import InviteMemberDialog from './InviteMemberDialog';
import PresenceBar from './PresenceBar';
import { cn } from '~/utils';

function activityText(
  event: CollabActivityEvent,
  room: CollabRoom | null,
  localize: CollabLocalize,
  currentUserId?: string,
): string {
  const actor = getCollabMemberName(room, event.actor, localize, currentUserId);
  switch (event.type) {
    case 'comment.created':
      return localize('com_ui_collab_activity_comment_created', { actor });
    case 'comment.resolved':
      return localize('com_ui_collab_activity_comment_resolved', { actor });
    case 'comment.deleted':
      return localize('com_ui_collab_activity_comment_deleted', { actor });
    case 'draft.updated':
      return localize('com_ui_collab_activity_draft_updated', { actor });
    case 'member.added':
      return localize('com_ui_collab_activity_member_added', { actor });
    case 'member.removed':
      return localize('com_ui_collab_activity_member_removed', { actor });
    default:
      return localize('com_ui_collab_activity_generic', { actor });
  }
}

export interface RoomPanelProps {
  className?: string;
  showActivity?: boolean;
}

export default function RoomPanel({ className, showActivity = true }: RoomPanelProps) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();
  const { room, activity, streamStatus, currentUserId } = session;
  const [inviteOpen, setInviteOpen] = useState(false);

  if (!room) {
    return null;
  }

  const members = room.members ?? [];
  const recentActivity = [...activity].reverse().slice(0, 20);
  const connected = streamStatus === 'connected';

  return (
    <div className={cn('flex flex-col gap-4', className)} data-testid="collab-room-panel">
      <section
        aria-labelledby="collab-room-heading"
        className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="collab-room-heading"
              className="text-base font-semibold tracking-tight text-text-primary"
            >
              {room.name}
            </h2>
            {room.description && (
              <p className="mt-1 text-sm leading-relaxed text-text-secondary">{room.description}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-text-secondary">
              {room.projectId && (
                <span className="inline-flex items-center gap-1">
                  <Link2 className="size-3" aria-hidden="true" />
                  {localize('com_ui_collab_linked_project')}: {room.projectId}
                </span>
              )}
              {room.conversationId && (
                <span className="inline-flex items-center gap-1">
                  <Link2 className="size-3" aria-hidden="true" />
                  {localize('com_ui_collab_linked_conversation')}: {room.conversationId}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                {connected ? (
                  <Wifi className="size-3 text-status-success" aria-hidden="true" />
                ) : (
                  <WifiOff className="size-3 text-status-warning" aria-hidden="true" />
                )}
                {collabConnectionLabel(streamStatus, localize)}
              </span>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => void session.refresh()}
            aria-label={localize('com_ui_collab_retry')}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <PresenceBar className="mt-4" />
      </section>

      <section
        aria-labelledby="collab-members-heading"
        className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2
            id="collab-members-heading"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-text-primary"
          >
            <Users className="size-4 text-text-secondary" aria-hidden="true" />
            {localize('com_ui_collab_members')}
            <span className="text-xs font-normal tabular-nums text-text-secondary">
              {localize('com_ui_collab_members_count', { count: members.length })}
            </span>
          </h2>
          {session.canManageMembers && (
            <Button type="button" variant="outline" size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus className="size-3.5" aria-hidden="true" />
              {localize('com_ui_collab_invite')}
            </Button>
          )}
        </div>
        <ul className="flex flex-col gap-1.5">
          {members.map((member) => {
            const label = getCollabMemberLabel(room, member.userId, localize);
            return (
              <li
                key={member.userId}
                className="flex items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1 truncate text-text-primary">
                  {label}
                  {member.userId === currentUserId && (
                    <span className="ml-2 text-xs text-text-secondary">
                      ({localize('com_ui_collab_you')})
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-text-secondary">
                  {collabRoleLabel(member.role, localize)}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {showActivity && (
        <section
          aria-labelledby="collab-activity-heading"
          className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
        >
          <h2
            id="collab-activity-heading"
            className="mb-3 flex items-center gap-2 text-sm font-semibold tracking-tight text-text-primary"
          >
            <Activity className="size-4 text-text-secondary" aria-hidden="true" />
            {localize('com_ui_collab_activity')}
          </h2>
          {recentActivity.length === 0 ? (
            <EmptyState icon={Activity} title={localize('com_ui_collab_activity_empty')} />
          ) : (
            <ol className="flex flex-col gap-1.5">
              {recentActivity.map((event) => (
                <li
                  key={`${event.seq}-${event.id}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-xs"
                >
                  <span className="text-text-primary">
                    {activityText(event, room, localize, currentUserId)}
                  </span>
                  <time dateTime={event.createdAt} className="text-text-tertiary">
                    {formatCollabTime(event.createdAt)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {session.canManageMembers && (
        <InviteMemberDialog open={inviteOpen} onOpenChange={setInviteOpen} />
      )}
    </div>
  );
}
