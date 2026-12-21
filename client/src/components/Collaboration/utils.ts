import type { CollabRole, CollabRoom, CollabStreamStatus } from './types';
import type { CollabLocalize } from './localize';

export function getCollabMemberName(
  room: CollabRoom | null,
  userId: string,
  localize: CollabLocalize,
  currentUserId?: string,
): string {
  if (userId === currentUserId) {
    return localize('com_ui_collab_you');
  }
  const member = room?.members.find((entry) => entry.userId === userId);
  return member?.name || member?.email || userId;
}

export function getCollabMemberLabel(
  room: CollabRoom | null,
  userId: string,
  _localize: CollabLocalize,
): string {
  const member = room?.members.find((entry) => entry.userId === userId);
  return member?.name || member?.email || userId;
}

export function collabRoleLabel(role: CollabRole, localize: CollabLocalize): string {
  switch (role) {
    case 'owner':
      return localize('com_ui_collab_role_owner');
    case 'editor':
      return localize('com_ui_collab_role_editor');
    case 'commenter':
      return localize('com_ui_collab_role_commenter');
    default:
      return localize('com_ui_collab_role_viewer');
  }
}

export function collabInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function collabConnectionLabel(
  status: CollabStreamStatus,
  localize: CollabLocalize,
): string {
  switch (status) {
    case 'connected':
      return localize('com_ui_collab_connection_connected');
    case 'connecting':
      return localize('com_ui_collab_connection_connecting');
    default:
      return localize('com_ui_collab_connection_offline');
  }
}

export function formatCollabTime(value?: string | null): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
