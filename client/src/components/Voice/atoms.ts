import { atom } from 'jotai';
import type {
  VoiceCatalogEntry,
  VoiceErrorCode,
  VoiceMode,
  VoicePendingToolApproval,
  VoiceStatus,
  VoiceToolCallState,
  VoiceTranscript,
} from './types';

/**
 * Feature-owned Jotai state for Diya voice.
 *
 * The session both writes and reads this state, so it lives with the feature
 * and never in `~/store`. Mount the feature under a fresh
 * `<Provider store={createStore()}>` for isolated state per session.
 */

/** The lifecycle status of the current session. */
export const voiceStatusAtom = atom<VoiceStatus>('idle');

/** Whether the microphone is muted. */
export const voiceMutedAtom = atom<boolean>(false);

/** Whether the user has just interrupted the assistant. */
export const voiceBargeInAtom = atom<boolean>(false);

/** Latest normalised microphone amplitude in 0..1, for the level meter. */
export const voiceMicLevelAtom = atom<number>(0);

/** Latest normalised playback amplitude in 0..1 (output-reactive orb). */
export const voiceOutputLevelAtom = atom<number>(0);

/** The running transcript, oldest first. */
export const voiceTranscriptsAtom = atom<VoiceTranscript[]>([]);

/** The last failure message, or `null`. */
export const voiceErrorAtom = atom<string | null>(null);

/** Protocol error code for the surfaced error, when the server supplied one. */
export const voiceErrorCodeAtom = atom<VoiceErrorCode | null>(null);

/** Derived: `true` while a session occupies the microphone. */
export const voiceActiveAtom = atom<boolean>((get) => {
  const status = get(voiceStatusAtom);
  return (
    status === 'connecting' ||
    status === 'listening' ||
    status === 'thinking' ||
    status === 'speaking' ||
    status === 'muted'
  );
});

/** Appends one transcript line. */
export const appendVoiceTranscriptAtom = atom(null, (get, set, transcript: VoiceTranscript) => {
  set(voiceTranscriptsAtom, [...get(voiceTranscriptsAtom), transcript]);
});

/** Inserts or updates one transcript line by id (interim lines mutate in place). */
export const upsertVoiceTranscriptAtom = atom(null, (get, set, transcript: VoiceTranscript) => {
  const existing = get(voiceTranscriptsAtom);
  const index = existing.findIndex((line) => line.id === transcript.id);
  if (index === -1) {
    set(voiceTranscriptsAtom, [...existing, transcript]);
    return;
  }
  const next = existing.slice();
  next[index] = transcript;
  set(voiceTranscriptsAtom, next);
});

/** Returns every atom above to its initial value, e.g. when a session ends. */
export const resetVoiceSessionAtom = atom(null, (_get, set) => {
  set(voiceStatusAtom, 'idle');
  set(voiceMutedAtom, false);
  set(voiceBargeInAtom, false);
  set(voiceMicLevelAtom, 0);
  set(voiceOutputLevelAtom, 0);
  set(voiceTranscriptsAtom, []);
  set(voiceErrorAtom, null);
  set(voiceErrorCodeAtom, null);
  set(voiceToolCallsAtom, []);
  set(voicePendingToolApprovalAtom, null);
});

/* -- Realtime voice (server cascade) ------------------------------------- */

/** Whether the unified Diya voice overlay is open. Read in the app's default store. */
export const voiceRealtimeOpenAtom = atom<boolean>(false);

/** The server's voice catalog, as delivered by the `ready` frame. */
export const voiceVoicesAtom = atom<VoiceCatalogEntry[]>([]);

/** The user's remaining voice seconds today, as delivered by the `ready` frame. */
export const voiceRemainingSecondsAtom = atom<number>(0);

/** Captions toggle, seeded from the server's `captionsDefault`. */
export const voiceCaptionsAtom = atom<boolean>(false);

/** The selected voice catalog id, or `null` for the server default. */
export const voiceSelectedVoiceAtom = atom<string | null>(null);

/** Server-selected interaction mode from the `ready` frame. */
export const voiceModeAtom = atom<VoiceMode>('hands-free');

/** Tool calls streamed during the current session, newest state per callId. */
export const voiceToolCallsAtom = atom<VoiceToolCallState[]>([]);

/** The side-effect tool call awaiting explicit user confirmation, if any. */
export const voicePendingToolApprovalAtom = atom<VoicePendingToolApproval | null>(null);
