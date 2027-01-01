/**
 * Voice Mode (CF cascade): shared types + wire protocol.
 *
 * Client ⇄ pod is one WebSocket (`/api/voice/realtime`): JSON control frames
 * plus raw binary PCM frames. The pod fans out to streaming providers
 * (flux STT, an OpenAI-compatible LLM, aura TTS) and never exposes their
 * identities to the client.
 */

export type VoiceState = 'listening' | 'thinking' | 'speaking';
export type VoiceTier = 'free' | 'lite' | 'pro' | 'enterprise';
export type VoiceMode = 'hands-free' | 'hold-to-talk';

/** Non-secret WebSocket subprotocol echoed by the server. */
export const VOICE_PROTOCOL = 'baanzon.voice.v1';

/** Single conversation model/sender identity shared by WS and visual voice turns. */
export const VOICE_CONVERSATION_MODEL = 'baanzon-voice';
export const VOICE_ASSISTANT_SENDER = 'baanzon-voice';

/** Mic capture format sent upstream by the browser (linear16 mono LE). */
export const CLIENT_SAMPLE_RATE = 16000;
/** Playback format aura streams downstream (linear16 mono LE). */
export const PLAYBACK_SAMPLE_RATE = 24000;

export interface VoiceTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** Thread snapshot injected into the voice session at start. */
export interface VoiceThreadContext {
  instructions?: string;
  turns: VoiceTurn[];
  parentMessageId?: string | null;
}

export interface VoiceCatalogEntry {
  /** Provider speaker id; not a model identity. */
  id: string;
  label: string;
}

export interface VoiceConfig {
  enabled: boolean;
  sttModel: string;
  ttsModel: string;
  llmModel: string;
  /** Ordered realtime LLM chain; first model is tried first. */
  llmModelChain: string[];
  /** System prompt steering spoken replies. */
  voiceStyle: string;
  voices: VoiceCatalogEntry[];
  defaultMode: VoiceMode;
  captionsDefault: boolean;
  maxContextTurns: number;
  maxTokens: number;
  temperature: number;
  eotThreshold: number;
  eotTimeoutMs: number;
  /** Unset = eager end-of-turn off; operators opt in via yaml (v1.1 lever). */
  eagerEotThreshold?: number;
  /** Unset = whisper decodes every turn; 'en' opts into the flux-only fast path. */
  sttLanguage?: string;
  /** Server-only capability flag; never included in the client payload. */
  bhashiniConfigured?: boolean;
  tierMinutes: Record<VoiceTier, number>;
  /** Provider liveness + session limits (all yaml levers). */
  sttTimeoutMs: number;
  llmTimeoutMs: number;
  ttsTimeoutMs: number;
  idleTimeoutMs: number;
  maxSessionMs: number;
  heartbeatMs: number;
  pongTimeoutMs: number;
  /** Scribe (dictation) daily budget as a multiple of the tier voice minutes. */
  scribeTierMultiple: number;
  /** Provider spend guardrails (USD); 0 disables the ceiling. */
  providerSpendCeilingUsd: number;
  anomalyThresholdUsd: number;
  /** Server-side start-of-turn barge-in while Diya speaks (default true). */
  serverBargeIn: boolean;
}

/** JSON control frames client → pod. Mic audio travels as binary frames. */
export type ClientVoiceMessage =
  | { type: 'start'; conversationId?: string; voice?: string }
  | { type: 'barge-in' }
  | { type: 'mute'; muted: boolean }
  | { type: 'tts-done' }
  | { type: 'stop' }
  | { type: 'ping' }
  | { type: 'resume'; sessionId?: string; lastSeq?: number }
  | { type: 'voice-change'; voice: string }
  | { type: 'mode'; mode: VoiceMode }
  /** Push-to-talk hold state; in hold-to-talk mode the server drops audio unless held. */
  | { type: 'hold'; holding: boolean }
  | { type: 'playback-drained'; turnId?: string }
  /** Explicit confirmation for a pending side-effect tool call. */
  | { type: 'tool-confirm'; callId: string; approved: boolean };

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

/** Per-turn cost ledger entry (V-30). */
export interface VoiceTurnCost {
  userId: string;
  sessionId: string;
  turnId: string;
  conversationId: string;
  model?: string;
  sttProvider: string;
  sttSeconds: number;
  llmTokens: number;
  llmProvider: string;
  ttsProvider: string;
  ttsChars: number;
  ttsSeconds: number;
  estimatedUsd: number;
  startedAt: number;
  completedAt: number;
}

/** JSON control frames pod → client. Reply audio travels as binary frames. */
export type ServerVoiceMessage =
  | {
      type: 'ready';
      sessionId: string;
      protocol: typeof VOICE_PROTOCOL;
      resumed: boolean;
      lastSeq: number;
      voices: VoiceCatalogEntry[];
      mode: VoiceMode;
      captions: boolean;
      remainingSeconds: number;
      seq?: number;
    }
  | { type: 'state'; state: VoiceState; turnId?: string; seq?: number }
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

export interface VoiceUpgradeAuth {
  userId: string;
}
