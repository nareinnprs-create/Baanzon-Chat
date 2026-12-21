import { atom } from 'jotai';
import type { BrowserAction, BrowserAgentStatus, BrowserRunRecord } from './types';

export type BrowserAgentBusy =
  | 'idle'
  | 'creating'
  | 'approving'
  | 'rejecting'
  | 'executing'
  | 'cancelling'
  | 'loading';

export type BrowserAgentTab = 'workspace' | 'history';

export interface BrowserAgentState {
  status: BrowserAgentStatus | null;
  statusLoading: boolean;
  statusError: string | null;
  run: BrowserRunRecord | null;
  runs: BrowserRunRecord[];
  runsLoading: boolean;
  goal: string;
  startUrl: string;
  actions: BrowserAction[];
  busy: BrowserAgentBusy;
  error: string | null;
  activeTab: BrowserAgentTab;
  selectedScreenshotUrl: string | null;
  announcement: string;
}

export function createInitialBrowserAgentState(): BrowserAgentState {
  return {
    status: null,
    statusLoading: false,
    statusError: null,
    run: null,
    runs: [],
    runsLoading: false,
    goal: '',
    startUrl: '',
    actions: [],
    busy: 'idle',
    error: null,
    activeTab: 'workspace',
    selectedScreenshotUrl: null,
    announcement: '',
  };
}

/**
 * Feature-owned Jotai state for the Browser Agent workspace. The view builds a
 * fresh store per mount, so runs and drafts never leak into the app store.
 */
export const browserAgentStateAtom = atom<BrowserAgentState>(createInitialBrowserAgentState());

export const browserAgentStatusAtom = atom((get) => get(browserAgentStateAtom).status);
export const browserAgentRunAtom = atom((get) => get(browserAgentStateAtom).run);
export const browserAgentRunsAtom = atom((get) => get(browserAgentStateAtom).runs);
export const browserAgentBusyAtom = atom((get) => get(browserAgentStateAtom).busy);
export const browserAgentErrorAtom = atom((get) => get(browserAgentStateAtom).error);

type StateUpdate =
  | Partial<BrowserAgentState>
  | ((state: BrowserAgentState) => Partial<BrowserAgentState>);

export const updateBrowserAgentAtom = atom(null, (get, set, update: StateUpdate) => {
  const current = get(browserAgentStateAtom);
  const patch = typeof update === 'function' ? update(current) : update;
  set(browserAgentStateAtom, { ...current, ...patch });
});

export const resetBrowserAgentRunAtom = atom(null, (get, set) => {
  const current = get(browserAgentStateAtom);
  set(browserAgentStateAtom, {
    ...current,
    run: null,
    goal: '',
    startUrl: '',
    actions: [],
    busy: 'idle',
    error: null,
    selectedScreenshotUrl: null,
    activeTab: 'workspace',
    announcement: '',
  });
});
