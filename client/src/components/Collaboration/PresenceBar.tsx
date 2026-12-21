import { Users } from 'lucide-react';
import type { CollabPresenceStatus } from './types';
import { useCollabSessionContext } from './hooks/useCollabSession';
import { collabInitials, getCollabMemberName } from './utils';
import { useCollabLocalize } from './localize';
import { cn } from '~/utils';

function statusLabel(
  status: CollabPresenceStatus,
  localize: ReturnType<typeof useCollabLocalize>,
): string {
  if (status === 'typing') {
    return localize('com_ui_collab_presence_status_typing');
  }
  if (status === 'editing') {
    return localize('com_ui_collab_presence_status_editing');
  }
  if (status === 'idle') {
    return localize('com_ui_collab_presence_idle');
  }
  return localize('com_ui_collab_presence_active');
}

export default function PresenceBar({ className }: { className?: string }) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();
  const { presence, room, currentUserId } = session;

  const typing = presence.find(
    (entry) => entry.userId !== currentUserId && entry.status === 'typing',
  );
  const editing = presence.find(
    (entry) => entry.userId !== currentUserId && entry.status === 'editing',
  );
  const onlineCount = presence.length;
  const nameFor = (userId: string, displayName?: string) =>
    displayName || getCollabMemberName(room, userId, localize, currentUserId);

  let activityLine = localize('com_ui_collab_presence_online', { count: onlineCount });
  if (editing) {
    activityLine = localize('com_ui_collab_presence_editing', {
      name: nameFor(editing.userId, editing.displayName),
    });
  } else if (typing) {
    activityLine = localize('com_ui_collab_presence_typing', {
      name: nameFor(typing.userId, typing.displayName),
    });
  }

  return (
    <section
      aria-label={localize('com_ui_collab_presence')}
      className={cn('flex flex-wrap items-center gap-3', className)}
      data-testid="collab-presence-bar"
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
        <Users className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_collab_presence')}</span>
      </div>
      <ul className="flex flex-wrap items-center gap-1.5">
        {presence.map((entry) => {
          const name = nameFor(entry.userId, entry.displayName);
          const isSelf = entry.userId === currentUserId;
          return (
            <li key={entry.userId}>
              <span
                title={`${name}${isSelf ? ` (${localize('com_ui_collab_you')})` : ''} — ${statusLabel(entry.status, localize)}`}
                aria-label={`${name} — ${statusLabel(entry.status, localize)}`}
                className="flex size-7 items-center justify-center rounded-full border border-border-light bg-surface-tertiary text-[10px] font-semibold text-text-primary"
              >
                {collabInitials(name)}
              </span>
            </li>
          );
        })}
      </ul>
      <p
        role="status"
        aria-live="polite"
        className="text-xs text-text-secondary"
        data-testid="collab-presence-activity"
      >
        {activityLine}
      </p>
    </section>
  );
}
