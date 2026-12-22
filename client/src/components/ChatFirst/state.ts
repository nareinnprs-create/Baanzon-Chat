import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import type { ChatFirstRoleId, ChatFirstToolId } from 'librechat-data-provider';
import type { ChatFirstSlashState } from './types';

/** Active role preset (Student, Medical, Engineering, Research, Business, SME). */
export const chatFirstRoleAtom = atomWithStorage<ChatFirstRoleId | null>(
  'baanzon.chatFirst.role',
  null,
);

/** First-run role picker banner dismissed or completed once. */
export const roleOnboardingDismissedAtom = atomWithStorage<boolean>(
  'baanzon.chatFirst.roleOnboardingDismissed',
  false,
);

/** Tools the user pinned in the Tools Hub, newest first. */
export const pinnedToolsAtom = atomWithStorage<ChatFirstToolId[]>('baanzon.toolsHub.pinned', []);

/** Recently opened tools, newest first, capped when recorded. */
export const recentToolsAtom = atomWithStorage<ChatFirstToolId[]>('baanzon.toolsHub.recent', []);

/** Latest deterministic slash execution result per conversation. */
export const chatFirstSlashStateAtom = atom<Record<string, ChatFirstSlashState | null>>({});
