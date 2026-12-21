import { atom } from 'jotai';
import type {
  CollabActivityEvent,
  CollabComment,
  CollabPresence,
  CollabRoom,
  CollabStreamStatus,
} from './types';

/** Feature-owned Jotai state. Each CollabRoomProvider mounts a fresh store. */
export const collabRoomAtom = atom<CollabRoom | null>(null);
export const collabCommentsAtom = atom<CollabComment[]>([]);
export const collabPresenceAtom = atom<CollabPresence[]>([]);
export const collabActivityAtom = atom<CollabActivityEvent[]>([]);
export const collabLastSeqAtom = atom<number>(0);
export const collabLoadingAtom = atom<boolean>(false);
export const collabErrorAtom = atom<string | null>(null);
export const collabStreamStatusAtom = atom<CollabStreamStatus>('idle');
export const collabDraftConflictAtom = atom<boolean>(false);
