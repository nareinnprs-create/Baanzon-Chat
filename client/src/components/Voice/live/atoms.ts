import { atom } from 'jotai';
import type { LiveVisualSourceState } from './types';

/** Feature-owned Jotai state for live camera/screen visual context. */
export const EMPTY_LIVE_VISUAL_STATE: LiveVisualSourceState = {
  status: 'off',
  error: null,
  frame: null,
};

export const liveCameraStateAtom = atom<LiveVisualSourceState>(EMPTY_LIVE_VISUAL_STATE);

export const liveScreenStateAtom = atom<LiveVisualSourceState>(EMPTY_LIVE_VISUAL_STATE);

export const liveVisualActiveAtom = atom<boolean>((get) => {
  return get(liveCameraStateAtom).status === 'live' || get(liveScreenStateAtom).status === 'live';
});

export const resetLiveVisualAtom = atom(null, (_get, set) => {
  set(liveCameraStateAtom, EMPTY_LIVE_VISUAL_STATE);
  set(liveScreenStateAtom, EMPTY_LIVE_VISUAL_STATE);
});
