import { atom } from 'jotai';

/** Shared open state for the shell settings dialog (opened from the user menu or palette). */
export const settingsDialogOpenAtom = atom(false);
