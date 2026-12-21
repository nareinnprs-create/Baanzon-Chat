import { atom } from 'jotai';
import type { AudioOverview } from './types';

export interface AudioOverviewPlaybackState {
  overviewId: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  rate: number;
  activeSegmentIndex: number;
}

export const audioOverviewsAtom = atom<AudioOverview[]>([]);
export const audioOverviewsLoadingAtom = atom<boolean>(false);
export const audioOverviewsErrorAtom = atom<string | null>(null);
export const selectedAudioOverviewIdAtom = atom<string | null>(null);
export const audioOverviewCreateOpenAtom = atom<boolean>(false);

export const INITIAL_AUDIO_OVERVIEW_PLAYBACK: AudioOverviewPlaybackState = {
  overviewId: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  rate: 1,
  activeSegmentIndex: -1,
};

export const audioOverviewPlaybackAtom = atom<AudioOverviewPlaybackState>(
  INITIAL_AUDIO_OVERVIEW_PLAYBACK,
);
