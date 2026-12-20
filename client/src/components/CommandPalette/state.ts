import { atom } from 'jotai';
import type { CommandPaletteTab } from './types';

/**
 * Open/close state for the command palette. The palette both writes it (⌘K,
 * Escape, item activation) and reads it, so it is feature-owned Jotai state.
 */
export const commandPaletteOpenAtom = atom(false);

/** Active tab; openers like the header overflow can preselect `ask`. */
export const commandPaletteTabAtom = atom<CommandPaletteTab>('all');
