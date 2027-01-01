import type { VoiceCatalogEntry, VoiceConfig, VoiceMode, VoiceTier } from './types';
import { isBhashiniConfigured } from './providers/bhashini';
import { VOICE_TIER_MINUTES } from './caps';

/**
 * Voice defaults and the client-facing config payload. Model identities
 * never leave the server: the client gets voice labels and remaining time,
 * nothing else.
 */

/** System prompt steering spoken replies; aligned with the Diya visual persona. */
export const VOICE_STYLE =
  'You are Diya, a warm, upbeat female voice assistant in the Diya Orb app. ' +
  'If asked who you are, say you are Diya, a voice assistant, and never claim ' +
  'another name. Reply in 1-3 short conversational sentences. No markdown, no ' +
  'lists, no emoji. Spell out numbers, symbols and URLs the way a person would ' +
  'say them aloud. Always reply in the same language and script the user used.';

/**
 * Curated aura-1 speakers. Speaker ids are provider vocabulary, not model
 * identities; labels stay generic ("Voice 1..6") so the UI leaks nothing.
 * Speaker param acceptance on the aura WS is unverified — v1 sends it and
 * falls back to the default voice if CF ignores it.
 */
export const VOICE_SPEAKERS: VoiceCatalogEntry[] = [
  { id: 'asteria', label: 'Voice 1' },
  { id: 'luna', label: 'Voice 2' },
  { id: 'stella', label: 'Voice 3' },
  { id: 'orion', label: 'Voice 4' },
  { id: 'arcas', label: 'Voice 5' },
  { id: 'hermes', label: 'Voice 6' },
];

export const DEFAULT_LLM_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const DEFAULT_LLM_MODEL_CHAIN = [DEFAULT_LLM_MODEL, '@cf/meta/llama-3.1-8b-instruct-fast'];

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  enabled: true,
  sttModel: '@cf/deepgram/flux',
  ttsModel: '@cf/deepgram/aura-1',
  llmModel: DEFAULT_LLM_MODEL,
  llmModelChain: DEFAULT_LLM_MODEL_CHAIN,
  /** Whisper decodes every turn; 'en' opts into the flux-only fast path. */
  sttLanguage: 'auto',
  voiceStyle: VOICE_STYLE,
  voices: VOICE_SPEAKERS,
  defaultMode: 'hands-free',
  captionsDefault: true,
  maxContextTurns: 12,
  maxTokens: 300,
  temperature: 0.7,
  eotThreshold: 0.7,
  eotTimeoutMs: 2500,
  tierMinutes: VOICE_TIER_MINUTES,
  sttTimeoutMs: 30000,
  llmTimeoutMs: 30000,
  ttsTimeoutMs: 30000,
  idleTimeoutMs: 120000,
  maxSessionMs: 30 * 60 * 1000,
  heartbeatMs: 5000,
  pongTimeoutMs: 60000,
  scribeTierMultiple: 3,
  providerSpendCeilingUsd: 50,
  anomalyThresholdUsd: 5,
  serverBargeIn: true,
};

/** Operator overrides from the `voice:` section of baanzon.yaml. */
export interface VoiceYamlConfig {
  enabled?: boolean;
  sttModel?: string;
  ttsModel?: string;
  llmModel?: string;
  llmModelChain?: string[];
  defaultMode?: VoiceMode;
  captionsDefault?: boolean;
  maxContextTurns?: number;
  maxTokens?: number;
  temperature?: number;
  voiceStyle?: string;
  voices?: VoiceCatalogEntry[];
  tierMinutes?: Partial<Record<VoiceTier, number>>;
  eotThreshold?: number;
  eotTimeoutMs?: number;
  eagerEotThreshold?: number;
  /** 'en' = flux-only fast path for English-only traffic; default decodes every turn with whisper. */
  sttLanguage?: string;
  sttTimeoutMs?: number;
  llmTimeoutMs?: number;
  ttsTimeoutMs?: number;
  idleTimeoutMs?: number;
  maxSessionMs?: number;
  heartbeatMs?: number;
  pongTimeoutMs?: number;
  scribeTierMultiple?: number;
  providerSpendCeilingUsd?: number;
  anomalyThresholdUsd?: number;
  /** Server-side start-of-turn barge-in while Diya speaks (default true). */
  serverBargeIn?: boolean;
}

/** Client-safe feature toggles resolved from the closed feature-flag registry. */
export interface VoiceClientFeatures {
  visual: boolean;
  realtime: boolean;
  tools: boolean;
  webrtc: boolean;
}

export function voiceFeaturesFromFlags(
  flags?: Record<string, unknown> | null,
): VoiceClientFeatures {
  const on = (key: string, fallback: boolean): boolean =>
    typeof flags?.[key] === 'boolean' ? (flags[key] as boolean) : fallback;
  return {
    visual: on('voice.visual', true),
    realtime: on('voice.realtime', true),
    tools: on('voice.tools', false),
    webrtc: on('voice.webrtc', false),
  };
}

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function buildVoiceConfig(
  yaml?: VoiceYamlConfig | null,
  env: NodeJS.ProcessEnv = process.env,
): VoiceConfig {
  const input = yaml ?? {};
  let llmModelChain = DEFAULT_LLM_MODEL_CHAIN;
  if (Array.isArray(input.llmModelChain) && input.llmModelChain.filter(Boolean).length > 0) {
    llmModelChain = input.llmModelChain.filter(Boolean);
  } else if (input.llmModel) {
    llmModelChain = [
      input.llmModel,
      ...DEFAULT_LLM_MODEL_CHAIN.filter((m) => m !== input.llmModel),
    ];
  }
  const merged: VoiceConfig = {
    ...DEFAULT_VOICE_CONFIG,
    ...input,
    voices: Array.isArray(input.voices) && input.voices.length > 0 ? input.voices : VOICE_SPEAKERS,
    tierMinutes: { ...VOICE_TIER_MINUTES, ...(input.tierMinutes ?? {}) },
    llmModelChain,
    bhashiniConfigured: isBhashiniConfigured(env),
  };
  return {
    ...merged,
    maxTokens: positiveNumber(merged.maxTokens, DEFAULT_VOICE_CONFIG.maxTokens),
    maxContextTurns: positiveNumber(merged.maxContextTurns, DEFAULT_VOICE_CONFIG.maxContextTurns),
    sttTimeoutMs: positiveNumber(merged.sttTimeoutMs, DEFAULT_VOICE_CONFIG.sttTimeoutMs),
    llmTimeoutMs: positiveNumber(merged.llmTimeoutMs, DEFAULT_VOICE_CONFIG.llmTimeoutMs),
    ttsTimeoutMs: positiveNumber(merged.ttsTimeoutMs, DEFAULT_VOICE_CONFIG.ttsTimeoutMs),
    idleTimeoutMs: positiveNumber(merged.idleTimeoutMs, DEFAULT_VOICE_CONFIG.idleTimeoutMs),
    maxSessionMs: positiveNumber(merged.maxSessionMs, DEFAULT_VOICE_CONFIG.maxSessionMs),
    heartbeatMs: positiveNumber(merged.heartbeatMs, DEFAULT_VOICE_CONFIG.heartbeatMs),
    pongTimeoutMs: positiveNumber(merged.pongTimeoutMs, DEFAULT_VOICE_CONFIG.pongTimeoutMs),
    scribeTierMultiple: positiveNumber(
      merged.scribeTierMultiple,
      DEFAULT_VOICE_CONFIG.scribeTierMultiple,
    ),
    providerSpendCeilingUsd: Math.max(0, Number(merged.providerSpendCeilingUsd) || 0),
    anomalyThresholdUsd: Math.max(0, Number(merged.anomalyThresholdUsd) || 0),
    serverBargeIn: merged.serverBargeIn !== false,
  };
}

/** Client payload: capability + quota only. No provider or model ids. */
export function voiceClientConfig(
  config: VoiceConfig,
  remaining: number | null,
  features?: Partial<VoiceClientFeatures>,
) {
  return {
    enabled: config.enabled,
    voices: config.voices,
    defaultMode: config.defaultMode,
    captionsDefault: config.captionsDefault,
    remainingSeconds: remaining,
    features: voiceFeaturesFromFlags({
      'voice.visual': features?.visual,
      'voice.realtime': features?.realtime,
      'voice.tools': features?.tools,
      'voice.webrtc': features?.webrtc,
    }),
  };
}
