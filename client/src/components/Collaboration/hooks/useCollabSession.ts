import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { useToastContext } from '@librechat/client';
import type {
  AddCollabCommentInput,
  CollabActivityEvent,
  CollabComment,
  CollabDraft,
  CollabDraftSaveResult,
  CollabMember,
  CollabPresence,
  CollabPresenceStatus,
  CollabRoom,
  CollabStreamEvent,
  InviteCollabMemberInput,
} from '../types';
import {
  addCollabComment as addCollabCommentRequest,
  deleteCollabComment as deleteCollabCommentRequest,
  getCollabConflictDraft,
  getCollabRoom,
  inviteCollabMember as inviteCollabMemberRequest,
  leaveCollabRoom,
  listCollabActivity,
  listCollabComments,
  removeCollabMember as removeCollabMemberRequest,
  resolveCollabComment as resolveCollabCommentRequest,
  updateCollabDraft as updateCollabDraftRequest,
  updateCollabPresence,
} from '../api';
import {
  collabActivityAtom,
  collabCommentsAtom,
  collabDraftConflictAtom,
  collabErrorAtom,
  collabLastSeqAtom,
  collabLoadingAtom,
  collabPresenceAtom,
  collabRoomAtom,
  collabStreamStatusAtom,
} from '../atoms';
import { COLLAB_POLL_INTERVAL_MS, COLLAB_PRESENCE_HEARTBEAT_MS } from '../stream';
import { canDeleteCollabComment, collabRoleAtLeast } from '../types';
import { useCollabStream } from './useCollabStream';
import { AuthContext } from '~/hooks/AuthContext';
import { NotificationSeverity } from '~/common';
import { useCollabLocalize } from '../localize';

export interface UseCollabSessionOptions {
  pollIntervalMs?: number;
  presenceHeartbeatMs?: number;
}

export interface CollabSession {
  roomId: string;
  room: CollabRoom | null;
  comments: CollabComment[];
  presence: CollabPresence[];
  activity: CollabActivityEvent[];
  loading: boolean;
  error: string | null;
  streamStatus: ReturnType<typeof useCollabStream>;
  draftConflict: boolean;
  currentUserId: string | undefined;
  canComment: boolean;
  canEditDraft: boolean;
  canManageMembers: boolean;
  canDeleteComment: (comment: CollabComment) => boolean;
  addComment: (input: AddCollabCommentInput) => Promise<CollabComment | null>;
  resolveComment: (commentId: string, resolved: boolean) => Promise<void>;
  deleteComment: (commentId: string) => Promise<void>;
  saveDraft: (content: string, expectedRevision?: number) => Promise<CollabDraftSaveResult>;
  inviteMember: (input: InviteCollabMemberInput) => Promise<boolean>;
  removeMember: (userId: string) => Promise<boolean>;
  setPresence: (
    status: CollabPresenceStatus,
    anchor?: { messageId?: string; blockId?: string } | null,
  ) => Promise<void>;
  refresh: () => Promise<void>;
}

export const CollabSessionContext = createContext<CollabSession | null>(null);

export function useCollabSessionContext(): CollabSession {
  const session = useContext(CollabSessionContext);
  if (session == null) {
    throw new Error('Collaboration panels must be rendered inside a CollabRoomProvider');
  }
  return session;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function readComment(value: unknown): CollabComment | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.id !== 'string' ||
    typeof value.roomId !== 'string' ||
    typeof value.author !== 'string' ||
    typeof value.body !== 'string'
  ) {
    return null;
  }
  return value as unknown as CollabComment;
}

function readDraft(value: unknown): CollabDraft | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.content !== 'string' || typeof value.revision !== 'number') {
    return null;
  }
  return {
    content: value.content,
    revision: value.revision,
    updatedBy: typeof value.updatedBy === 'string' ? value.updatedBy : null,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null,
  };
}

function readPresence(value: unknown): CollabPresence | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.userId !== 'string' || typeof value.status !== 'string') {
    return null;
  }
  return value as unknown as CollabPresence;
}

function readMembers(value: unknown): CollabMember[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value.filter(
    (entry): entry is CollabMember =>
      isRecord(entry) && typeof entry.userId === 'string' && typeof entry.role === 'string',
  );
}

function sortComments(comments: CollabComment[]): CollabComment[] {
  return [...comments].sort((left, right) => {
    const byDate = (left.createdAt ?? '').localeCompare(right.createdAt ?? '');
    return byDate !== 0 ? byDate : left.id.localeCompare(right.id);
  });
}

function upsertComment(comments: CollabComment[], incoming: CollabComment): CollabComment[] {
  const withoutIncoming = comments.filter((comment) => comment.id !== incoming.id);
  return sortComments([...withoutIncoming, incoming]);
}

function upsertPresence(list: CollabPresence[], incoming: CollabPresence): CollabPresence[] {
  const remaining = list.filter((entry) => entry.userId !== incoming.userId);
  return [...remaining, incoming];
}

function collectCommentTreeIds(comments: CollabComment[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const comment of comments) {
      if (comment.parentId && ids.has(comment.parentId) && !ids.has(comment.id)) {
        ids.add(comment.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function useCollabSession(
  roomId: string,
  options: UseCollabSessionOptions = {},
): CollabSession {
  const pollIntervalMs = options.pollIntervalMs ?? COLLAB_POLL_INTERVAL_MS;
  const presenceHeartbeatMs = options.presenceHeartbeatMs ?? COLLAB_PRESENCE_HEARTBEAT_MS;
  const auth = useContext(AuthContext);
  const currentUserId = auth?.user?.id;
  const currentUserName = auth?.user?.name ?? auth?.user?.username;
  const token = auth?.token;
  const localize = useCollabLocalize();
  const localizeRef = useRef(localize);
  localizeRef.current = localize;
  const { showToast } = useToastContext();

  const room = useAtomValue(collabRoomAtom);
  const comments = useAtomValue(collabCommentsAtom);
  const presence = useAtomValue(collabPresenceAtom);
  const activity = useAtomValue(collabActivityAtom);
  const lastSeq = useAtomValue(collabLastSeqAtom);
  const loading = useAtomValue(collabLoadingAtom);
  const error = useAtomValue(collabErrorAtom);
  const draftConflict = useAtomValue(collabDraftConflictAtom);

  const setRoom = useSetAtom(collabRoomAtom);
  const setComments = useSetAtom(collabCommentsAtom);
  const setPresenceList = useSetAtom(collabPresenceAtom);
  const setActivity = useSetAtom(collabActivityAtom);
  const setLastSeq = useSetAtom(collabLastSeqAtom);
  const setLoading = useSetAtom(collabLoadingAtom);
  const setError = useSetAtom(collabErrorAtom);
  const setStreamStatusAtom = useSetAtom(collabStreamStatusAtom);
  const setDraftConflict = useSetAtom(collabDraftConflictAtom);

  const roomRef = useRef<CollabRoom | null>(room);
  roomRef.current = room;
  const commentsRef = useRef<CollabComment[]>(comments);
  commentsRef.current = comments;
  const lastSeqRef = useRef<number>(lastSeq);
  lastSeqRef.current = lastSeq;
  const presenceStateRef = useRef<{
    status: CollabPresenceStatus;
    anchor: { messageId?: string; blockId?: string } | null;
  }>({ status: 'active', anchor: null });

  const applyStreamEvent = useCallback(
    (event: CollabStreamEvent) => {
      if (event.seq != null) {
        setLastSeq((previous) => Math.max(previous, event.seq as number));
        setActivity((previous) => {
          if (previous.some((entry) => entry.seq === event.seq)) {
            return previous;
          }
          const next: CollabActivityEvent = {
            id: `event-${event.seq}`,
            roomId: event.roomId,
            seq: event.seq as number,
            type: event.type,
            actor: event.actor,
            payload: event.payload,
            createdAt: event.createdAt,
          };
          return [...previous, next].slice(-200);
        });
      }

      switch (event.type) {
        case 'comment.created': {
          const incoming = readComment(event.payload.comment);
          if (incoming) {
            setComments((previous) => upsertComment(previous, incoming));
          }
          break;
        }
        case 'comment.resolved': {
          const incoming = readComment(event.payload.comment);
          if (incoming) {
            setComments((previous) => upsertComment(previous, incoming));
          }
          break;
        }
        case 'comment.deleted': {
          let deletedIds: string[] = [];
          if (Array.isArray(event.payload.deletedIds)) {
            deletedIds = event.payload.deletedIds.filter(
              (id): id is string => typeof id === 'string',
            );
          } else if (typeof event.payload.commentId === 'string') {
            deletedIds = [event.payload.commentId];
          }
          if (deletedIds.length > 0) {
            const deleted = new Set(deletedIds);
            setComments((previous) => previous.filter((comment) => !deleted.has(comment.id)));
          }
          break;
        }
        case 'draft.updated': {
          const draft = readDraft(event.payload.draft);
          if (draft) {
            setRoom((previous) => (previous ? { ...previous, draft } : previous));
          }
          break;
        }
        case 'presence.updated': {
          const incoming = readPresence(event.payload.presence);
          if (incoming) {
            setPresenceList((previous) => upsertPresence(previous, incoming));
          }
          break;
        }
        case 'presence.left': {
          const userId = event.payload.userId;
          if (typeof userId === 'string') {
            setPresenceList((previous) => previous.filter((entry) => entry.userId !== userId));
          }
          break;
        }
        case 'member.added':
        case 'member.removed': {
          const members = readMembers(event.payload.members);
          if (members) {
            setRoom((previous) => (previous ? { ...previous, members } : previous));
          }
          break;
        }
        default:
          break;
      }
    },
    [setActivity, setComments, setLastSeq, setPresenceList, setRoom],
  );

  const streamStatus = useCollabStream({
    roomId,
    token,
    enabled: Boolean(roomId),
    initialLastEventId: lastSeq > 0 ? lastSeq : null,
    onEvent: applyStreamEvent,
  });

  useEffect(() => {
    setStreamStatusAtom(streamStatus);
  }, [setStreamStatusAtom, streamStatus]);

  const loadAll = useCallback(async () => {
    if (!roomId) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [roomResponse, commentsResponse, activityResponse] = await Promise.all([
        getCollabRoom(roomId),
        listCollabComments(roomId),
        listCollabActivity(roomId, { afterSeq: 0, limit: 200 }),
      ]);
      setRoom(roomResponse.room);
      setPresenceList(roomResponse.presence ?? []);
      setComments(sortComments(commentsResponse.comments ?? []));
      setActivity(activityResponse.events ?? []);
      setLastSeq(Math.max(roomResponse.room.eventSeq ?? 0, activityResponse.lastSeq ?? 0));
      setLoading(false);
    } catch {
      setError(localizeRef.current('com_ui_collab_error_load'));
      setLoading(false);
    }
  }, [
    roomId,
    setActivity,
    setComments,
    setError,
    setLastSeq,
    setLoading,
    setPresenceList,
    setRoom,
  ]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // REST fallback polling while the SSE stream is not healthy.
  useEffect(() => {
    if (!roomId || loading || streamStatus === 'connected') {
      return undefined;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const [roomResponse, commentsResponse, activityResponse] = await Promise.all([
          getCollabRoom(roomId),
          listCollabComments(roomId),
          listCollabActivity(roomId, { afterSeq: lastSeqRef.current, limit: 200 }),
        ]);
        if (cancelled) {
          return;
        }
        setRoom(roomResponse.room);
        setPresenceList(roomResponse.presence ?? []);
        setComments(sortComments(commentsResponse.comments ?? []));
        if (activityResponse.events?.length) {
          setActivity((previous) => {
            const seen = new Set(previous.map((entry) => entry.seq));
            const additions = activityResponse.events.filter((entry) => !seen.has(entry.seq));
            return additions.length > 0 ? [...previous, ...additions].slice(-200) : previous;
          });
        }
        setLastSeq((previous) =>
          Math.max(previous, activityResponse.lastSeq ?? 0, roomResponse.room.eventSeq ?? 0),
        );
      } catch {
        /* transient polling failure: keep the last known state */
      }
    };
    const timer = setInterval(() => void poll(), pollIntervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    loading,
    pollIntervalMs,
    roomId,
    setActivity,
    setComments,
    setLastSeq,
    setPresenceList,
    setRoom,
    streamStatus,
  ]);

  // Presence heartbeat while the room is open; leave on unmount/room change.
  useEffect(() => {
    if (!roomId || !room?.id) {
      return undefined;
    }
    const heartbeat = () => {
      void updateCollabPresence(roomId, {
        displayName: currentUserName,
        status: presenceStateRef.current.status,
        anchor: presenceStateRef.current.anchor,
      }).catch(() => undefined);
    };
    heartbeat();
    const timer = setInterval(heartbeat, presenceHeartbeatMs);
    return () => {
      clearInterval(timer);
      void leaveCollabRoom(roomId).catch(() => undefined);
    };
    // Only re-arm when the room identity or display name changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, room?.id, currentUserName, presenceHeartbeatMs]);

  const canComment = collabRoleAtLeast(room?.role, 'commenter');
  const canEditDraft = collabRoleAtLeast(room?.role, 'editor');
  const canManageMembers = room?.role === 'owner';

  const addComment = useCallback(
    async (input: AddCollabCommentInput): Promise<CollabComment | null> => {
      if (!roomId || !canComment || !input.body.trim()) {
        return null;
      }
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const now = new Date().toISOString();
      const optimistic: CollabComment = {
        id: tempId,
        roomId,
        author: currentUserId ?? '',
        body: input.body.trim(),
        parentId: input.parentId ?? null,
        anchor: input.anchor ?? null,
        resolved: false,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      setComments((previous) => sortComments([...previous, optimistic]));
      try {
        const response = await addCollabCommentRequest(roomId, {
          ...input,
          body: input.body.trim(),
        });
        setComments((previous) => {
          const withoutTemp = previous.filter((comment) => comment.id !== tempId);
          return upsertComment(withoutTemp, response.comment);
        });
        return response.comment;
      } catch {
        setComments((previous) => previous.filter((comment) => comment.id !== tempId));
        showToast({
          message: localizeRef.current('com_ui_collab_comment_error'),
          severity: NotificationSeverity.ERROR,
          showIcon: true,
        });
        return null;
      }
    },
    [canComment, currentUserId, roomId, setComments, showToast],
  );

  const resolveComment = useCallback(
    async (commentId: string, resolved: boolean) => {
      if (!roomId || !canComment) {
        return;
      }
      const previousComments = commentsRef.current;
      const target = previousComments.find((comment) => comment.id === commentId);
      if (!target) {
        return;
      }
      const optimistic: CollabComment = {
        ...target,
        resolved,
        resolvedBy: resolved ? (currentUserId ?? null) : null,
        resolvedAt: resolved ? new Date().toISOString() : null,
      };
      setComments((previous) => upsertComment(previous, optimistic));
      try {
        const response = await resolveCollabCommentRequest(roomId, commentId, resolved);
        setComments((previous) => upsertComment(previous, response.comment));
      } catch {
        setComments(previousComments);
        showToast({
          message: localizeRef.current('com_ui_collab_comment_resolve_error'),
          severity: NotificationSeverity.ERROR,
          showIcon: true,
        });
      }
    },
    [canComment, currentUserId, roomId, setComments, showToast],
  );

  const deleteComment = useCallback(
    async (commentId: string) => {
      if (!roomId) {
        return;
      }
      const previousComments = commentsRef.current;
      const target = previousComments.find((comment) => comment.id === commentId);
      if (!target || !canDeleteCollabComment(room?.role, currentUserId, target.author)) {
        return;
      }
      const deletedIds = collectCommentTreeIds(previousComments, commentId);
      setComments(previousComments.filter((comment) => !deletedIds.has(comment.id)));
      try {
        await deleteCollabCommentRequest(roomId, commentId);
      } catch {
        setComments(previousComments);
        showToast({
          message: localizeRef.current('com_ui_collab_comment_delete_error'),
          severity: NotificationSeverity.ERROR,
          showIcon: true,
        });
      }
    },
    [currentUserId, room?.role, roomId, setComments, showToast],
  );

  const saveDraft = useCallback(
    async (content: string, expectedRevision?: number): Promise<CollabDraftSaveResult> => {
      const currentRoom = roomRef.current;
      if (!roomId || !currentRoom || !canEditDraft) {
        return 'error';
      }
      const previousDraft = currentRoom.draft;
      const baseRevision = expectedRevision ?? previousDraft.revision;
      const optimistic: CollabDraft = {
        content,
        revision: baseRevision + 1,
        updatedBy: currentUserId ?? null,
        updatedAt: new Date().toISOString(),
      };
      setDraftConflict(false);
      setRoom((previous) => (previous ? { ...previous, draft: optimistic } : previous));
      try {
        const response = await updateCollabDraftRequest(roomId, {
          content,
          expectedRevision: baseRevision,
        });
        setRoom((previous) => (previous ? { ...previous, draft: response.draft } : previous));
        return 'saved';
      } catch (caught) {
        const conflictDraft = getCollabConflictDraft(caught);
        if (conflictDraft) {
          setRoom((previous) => (previous ? { ...previous, draft: conflictDraft } : previous));
          setDraftConflict(true);
          showToast({
            message: localizeRef.current('com_ui_collab_draft_conflict'),
            severity: NotificationSeverity.WARNING,
            showIcon: true,
          });
          return 'conflict';
        }
        setRoom((previous) => (previous ? { ...previous, draft: previousDraft } : previous));
        showToast({
          message: localizeRef.current('com_ui_collab_draft_error'),
          severity: NotificationSeverity.ERROR,
          showIcon: true,
        });
        return 'error';
      }
    },
    [canEditDraft, currentUserId, roomId, setDraftConflict, setRoom, showToast],
  );

  const inviteMember = useCallback(
    async (input: InviteCollabMemberInput): Promise<boolean> => {
      if (!roomId || !canManageMembers) {
        return false;
      }
      try {
        const response = await inviteCollabMemberRequest(roomId, input);
        setRoom((previous) =>
          previous ? { ...previous, members: response.members ?? response.room.members } : previous,
        );
        return true;
      } catch {
        showToast({
          message: localizeRef.current('com_ui_collab_invite_error'),
          severity: NotificationSeverity.ERROR,
          showIcon: true,
        });
        return false;
      }
    },
    [canManageMembers, roomId, setRoom, showToast],
  );

  const removeMember = useCallback(
    async (userId: string): Promise<boolean> => {
      if (!roomId || !canManageMembers) {
        return false;
      }
      try {
        const response = await removeCollabMemberRequest(roomId, userId);
        setRoom((previous) =>
          previous ? { ...previous, members: response.members ?? response.room.members } : previous,
        );
        return true;
      } catch {
        showToast({
          message: localizeRef.current('com_ui_collab_remove_error'),
          severity: NotificationSeverity.ERROR,
          showIcon: true,
        });
        return false;
      }
    },
    [canManageMembers, roomId, setRoom, showToast],
  );

  const setPresence = useCallback(
    async (
      status: CollabPresenceStatus,
      anchor: { messageId?: string; blockId?: string } | null = null,
    ) => {
      if (!roomId) {
        return;
      }
      const previous = presenceStateRef.current;
      if (
        previous.status === status &&
        JSON.stringify(previous.anchor ?? null) === JSON.stringify(anchor ?? null)
      ) {
        return;
      }
      presenceStateRef.current = { status, anchor };
      const now = new Date().toISOString();
      setPresenceList((current) =>
        upsertPresence(current, {
          userId: currentUserId ?? '',
          displayName: currentUserName ?? '',
          status,
          anchor,
          lastSeenAt: now,
        }),
      );
      try {
        await updateCollabPresence(roomId, {
          displayName: currentUserName,
          status,
          anchor,
        });
      } catch {
        /* presence is best-effort */
      }
    },
    [currentUserId, currentUserName, roomId, setPresenceList],
  );

  return useMemo<CollabSession>(
    () => ({
      roomId,
      room,
      comments,
      presence,
      activity,
      loading,
      error,
      streamStatus,
      draftConflict,
      currentUserId,
      canComment,
      canEditDraft,
      canManageMembers,
      canDeleteComment: (comment: CollabComment) =>
        canDeleteCollabComment(room?.role, currentUserId, comment.author),
      addComment,
      resolveComment,
      deleteComment,
      saveDraft,
      inviteMember,
      removeMember,
      setPresence,
      refresh: loadAll,
    }),
    [
      activity,
      addComment,
      canComment,
      canEditDraft,
      canManageMembers,
      comments,
      currentUserId,
      deleteComment,
      draftConflict,
      error,
      inviteMember,
      loadAll,
      loading,
      presence,
      removeMember,
      resolveComment,
      room,
      roomId,
      saveDraft,
      setPresence,
      streamStatus,
    ],
  );
}
