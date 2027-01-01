import type { LiveVisualAttachment, LiveVisualSource } from './live/types';
import type { VadOptions } from '~/utils/voice/vad';

/** Live camera/screen frames attached to one voice turn. */
export type VoiceTurnAttachment = LiveVisualAttachment;

/** Lifecycle of a voice session. */
export type VoiceStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'muted'
  | 'error'
  | 'unsupported'
  | 'offline'
  | 'interrupted';

/** How the server expects the user to drive the session. */
export type VoiceMode = 'hands-free' | 'hold-to-talk';

/** Who produced a transcript line. */
export type VoiceTranscriptRole = 'user' | 'assistant';

/** One line of the running transcript. `final` distinguishes interim from settled text. */
export interface VoiceTranscript {
  id: string;
  role: VoiceTranscriptRole;
  text: string;
  final: boolean;
  at: number;
  /** Set when a streamed assistant reply was cut short by barge-in. */
  interrupted?: boolean;
  /** Camera/screen context attached when this turn was sent. */
  visual?: { sources: LiveVisualSource[]; frames: number; thumbnail?: string };
  /** HITL/handoff prompt line; excluded from model conversation history. */
  hitlPrompt?: boolean;
}

/** One prior turn sent to the backend so replies keep their context. */
export interface VoiceHistoryTurn {
  role: VoiceTranscriptRole;
  content: string;
}

/**
 * The conversation seam. Receives the user's finalized text plus the settled
 * history so far, resolves the assistant's reply text. Rejecting fails the
 * turn; the hook surfaces the failure and returns to listening.
 */
export type VoiceTurnFn = (
  text: string,
  history: VoiceHistoryTurn[],
  signal: AbortSignal,
  /** Language of the utterance, when the STT leg detected a supported one. */
  language?: string,
  /** Live camera/screen frames captured for this turn, when sharing is on. */
  attachment?: VoiceTurnAttachment,
) => Promise<string>;

/** Incremental assistant text source for the active voice turn (chat path). */
export interface VoiceTextStream {
  /** Subscribes to assistant deltas; returns an unsubscribe function. */
  subscribe: (listener: (delta: string) => void) => () => void;
}

/** Options accepted by {@link useDiyaVoice} and `VoicePanel`. */
export interface VoiceOptions {
  /** The conversation seam; the panel supplies the authenticated default. */
  turn?: VoiceTurnFn;
  /** Streaming assistant text for the turn; enables first-sentence speech. */
  stream?: VoiceTextStream;
  /**
   * A language the user pinned for this session. Empty/undefined means
   * automatic detection; when set it is the STT hint and the seed for the
   * reply voice.
   */
  language?: string;
  /** VAD tuning; see {@link VadOptions}. */
  vad?: VadOptions;
  /** Level-sampling interval for the meter and VAD, in milliseconds. Default `100`. */
  tickMs?: number;
  /** Starts the session as soon as a supported environment is detected. */
  autoStart?: boolean;
  /** Called for each transcript line the session produces. */
  onTranscript?: (transcript: VoiceTranscript) => void;
  /** Access token for the server STT/TTS endpoints. */
  token?: string | null;
  /** Returns the latest live camera/screen frames to attach to a turn. */
  captureTurnAttachment?: () => VoiceTurnAttachment | null;
  /** Preferred microphone device id from the picker. */
  audioDeviceId?: string;
}

/* -- Realtime voice (server cascade) -------------------------------------
 * One WebSocket to `/api/voice/realtime`: JSON control frames plus raw
 * binary PCM frames (16 kHz up, 24 kHz down). The server never exposes
 * provider identities - voices arrive as generic catalog entries.
 */

/** A selectable server voice. Ids are generic catalog vocabulary. */
export interface VoiceCatalogEntry {
  id: string;
  label: string;
}

/** Non-secret WebSocket subprotocol echoed by the server. */
export const VOICE_PROTOCOL = 'baanzon.voice.v1';

export type VoiceErrorCode =
  | 'cap'
  | 'auth'
  | 'server'
  | 'timeout'
  | 'provider'
  | 'expired'
  | 'evicted'
  | 'session'
  | 'rate';

/** Lifecycle of one server-side tool call streamed over the voice socket. */
export type VoiceToolCallStatus =
  | 'pending-approval'
  | 'running'
  | 'completed'
  | 'denied'
  | 'error'
  | 'cancelled';

export interface VoiceToolApprovalInfo {
  category: string;
  reason: string;
  allowedDecisions?: string[];
}

/** Client-side snapshot of the latest tool-call frame for one callId. */
export interface VoiceToolCallState {
  callId: string;
  toolName: string;
  status: VoiceToolCallStatus;
  approval?: VoiceToolApprovalInfo;
  error?: string;
  turnId?: string;
  updatedAt: number;
}

export interface VoicePendingToolApproval {
  callId: string;
  toolName: string;
  approval: VoiceToolApprovalInfo;
  turnId?: string;
}

/** Server -> client control frames (protocol v1); reply audio is binary PCM. */
export type RealtimeServerMessage =
  | {
      type: 'ready';
      sessionId: string;
      protocol: string;
      resumed: boolean;
      lastSeq: number;
      voices: VoiceCatalogEntry[];
      mode: VoiceMode;
      captions: boolean;
      remainingSeconds: number;
      seq?: number;
    }
  | { type: 'state'; state: 'listening' | 'thinking' | 'speaking'; turnId?: string; seq?: number }
  | { type: 'user-transcript'; text: string; final: boolean; turnId?: string; seq?: number }
  | {
      type: 'assistant-transcript';
      text: string;
      final?: boolean;
      delta?: boolean;
      turnId?: string;
      seq?: number;
    }
  | { type: 'interrupted'; text: string; turnId?: string; seq?: number }
  | { type: 'audio-clear'; turnId?: string; seq?: number }
  | { type: 'playback-drained'; turnId?: string; seq?: number }
  | { type: 'voice-change'; voice: VoiceCatalogEntry; seq?: number }
  | { type: 'mode'; mode: VoiceMode; seq?: number }
  | {
      type: 'tool-call';
      callId: string;
      toolName: string;
      status: VoiceToolCallStatus;
      approval?: VoiceToolApprovalInfo;
      error?: string;
      turnId?: string;
      seq?: number;
    }
  | { type: 'error'; code: VoiceErrorCode; message: string; turnId?: string; seq?: number }
  | { type: 'pong'; seq?: number };

/** Client -> server control frames; mic audio travels as binary frames. */
export type RealtimeClientMessage =
  | { type: 'start'; voice?: string; muted?: boolean }
  | { type: 'barge-in' }
  | { type: 'mute'; muted: boolean }
  | { type: 'tts-done' }
  | { type: 'stop' }
  | { type: 'ping' }
  | { type: 'resume'; sessionId?: string; lastSeq?: number }
  | { type: 'voice-change'; voice: string }
  | { type: 'mode'; mode: VoiceMode }
  | { type: 'hold'; holding: boolean }
  | { type: 'playback-drained'; turnId?: string }
  | { type: 'tool-confirm'; callId: string; approved: boolean };
