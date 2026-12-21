import type { CollabMemberRole, CollabRole, CollabRoomRecord } from './types';

export const COLLAB_ROLE_RANK: Readonly<Record<CollabRole, number>> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export const COLLAB_MEMBER_ROLES: readonly CollabMemberRole[] = ['viewer', 'commenter', 'editor'];

/** The owner field outranks any member row, exactly as project ownership works. */
export function resolveCollabRole(
  room: Pick<CollabRoomRecord, 'owner' | 'members'>,
  userId: string,
): CollabRole | null {
  if (!userId) {
    return null;
  }
  if (room.owner === userId) {
    return 'owner';
  }
  const member = (room.members ?? []).find((entry) => entry.userId === userId);
  return member?.role ?? null;
}

export function roleAtLeast(role: CollabRole | null, minimum: CollabRole): boolean {
  if (role == null) {
    return false;
  }
  return COLLAB_ROLE_RANK[role] >= COLLAB_ROLE_RANK[minimum];
}

export function canManageMembers(role: CollabRole | null): boolean {
  return role === 'owner';
}

export function canDeleteComment(role: CollabRole | null, userId: string, author: string): boolean {
  if (role == null) {
    return false;
  }
  if (role === 'owner' || role === 'editor') {
    return true;
  }
  return role === 'commenter' && userId === author;
}

export function isMemberRole(value: unknown): value is CollabMemberRole {
  return typeof value === 'string' && (COLLAB_MEMBER_ROLES as readonly string[]).includes(value);
}
