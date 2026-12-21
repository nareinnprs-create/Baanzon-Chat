import { atomWithStorage } from 'jotai/utils';
import type { ChatFirstRoleId, ChatFirstToolId } from 'librechat-data-provider';

/** Active role preset (Student, Medical, Engineering, Research, Business, SME). */
export const chatFirstRoleAtom = atomWithStorage<ChatFirstRoleId | null>(
  'baanzon.chatFirst.role',
  null,
);

/** Tools the user pinned in the Tools Hub, newest first. */
export const pinnedToolsAtom = atomWithStorage<ChatFirstToolId[]>('baanzon.toolsHub.pinned', []);

/** Recently opened tools, newest first, capped when recorded. */
export const recentToolsAtom = atomWithStorage<ChatFirstToolId[]>('baanzon.toolsHub.recent', []);
