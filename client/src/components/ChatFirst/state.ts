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

export interface RoleOnboardingCompletion {
  role: ChatFirstRoleId | null;
  skipped: boolean;
  completedAt: string;
}

/** Structured onboarding completion persisted alongside the legacy boolean flag. */
export const roleOnboardingCompletedAtom = atomWithStorage<RoleOnboardingCompletion | null>(
  'baanzon.chatFirst.roleOnboardingCompleted',
  null,
);

/** Marks onboarding complete (role chosen or skipped) and records when. */
export const completeRoleOnboardingAtom = atom(
  null,
  (get, set, outcome: { role?: ChatFirstRoleId | null; skipped?: boolean }) => {
    const skipped = outcome.skipped === true;
    const role = skipped ? null : (outcome.role ?? get(chatFirstRoleAtom));
    set(roleOnboardingDismissedAtom, true);
    set(roleOnboardingCompletedAtom, {
      role,
      skipped,
      completedAt: new Date().toISOString(),
    });
  },
);

/** Tools the user pinned in the Tools Hub, newest first. */
export const pinnedToolsAtom = atomWithStorage<ChatFirstToolId[]>('baanzon.toolsHub.pinned', []);

/** Recently opened tools, newest first, capped when recorded. */
export const recentToolsAtom = atomWithStorage<ChatFirstToolId[]>('baanzon.toolsHub.recent', []);

/** Latest deterministic slash execution result per conversation. */
export const chatFirstSlashStateAtom = atom<Record<string, ChatFirstSlashState | null>>({});
