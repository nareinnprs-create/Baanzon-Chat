export const AUDIO_OVERVIEW_SOURCE_TYPES = ['chat', 'project', 'knowledge', 'paste'] as const;
export const AUDIO_OVERVIEW_STYLES = ['conversational', 'educational', 'news', 'debate'] as const;
export const AUDIO_OVERVIEW_LENGTHS = ['short', 'medium', 'long'] as const;

export type AudioOverviewSourceType = (typeof AUDIO_OVERVIEW_SOURCE_TYPES)[number];
export type AudioOverviewStyle = (typeof AUDIO_OVERVIEW_STYLES)[number];
export type AudioOverviewLength = (typeof AUDIO_OVERVIEW_LENGTHS)[number];
export type AudioOverviewSpeaker = 'host' | 'guest';
export type AudioOverviewStatus = 'ready' | 'failed';
export type AudioOverviewScriptEngine = 'llm' | 'template';

/** One piece of source material: a message, project note, knowledge chunk or paste. */
export interface AudioOverviewSourceDocument {
  title: string;
  text: string;
  url?: string;
}

/** Resolved source passed into script generation. */
export interface AudioOverviewSourceInput {
  title: string;
  documents: AudioOverviewSourceDocument[];
}

/** Citation entry surfaced in the API and rendered under the transcript. */
export interface AudioOverviewSource {
  id: string;
  title: string;
  snippet?: string;
  url?: string;
}

export interface AudioOverviewScriptSegment {
  speaker: AudioOverviewSpeaker;
  text: string;
  citations?: string[];
}

export interface AudioOverviewSegment extends AudioOverviewScriptSegment {
  startMs: number;
  endMs: number;
}

export interface AudioOverviewScript {
  title: string;
  description: string;
  segments: AudioOverviewScriptSegment[];
  sources: AudioOverviewSource[];
  engine: AudioOverviewScriptEngine;
  language: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
}

export interface AudioOverviewLlmCaller {
  complete(prompt: string, signal?: AbortSignal): Promise<string>;
}

export interface AudioOverviewSynthesizeInput {
  text: string;
  language: string;
  speaker: AudioOverviewSpeaker;
  signal?: AbortSignal;
}

export interface AudioOverviewSynthesisResult {
  buffer: Buffer;
  mime: string;
  engine?: string;
}

export type AudioOverviewSynthesizer = (
  input: AudioOverviewSynthesizeInput,
) => Promise<AudioOverviewSynthesisResult>;

/** Structural shape the persistence layer hands back (lean document). */
export interface AudioOverviewDoc {
  _id?: string | { toString(): string };
  title: string;
  description?: string;
  sourceType: AudioOverviewSourceType;
  sourceId?: string | null;
  sourceTitle?: string;
  sourceText?: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
  status: AudioOverviewStatus;
  segments: AudioOverviewSegment[];
  sources: AudioOverviewSource[];
  transcript: string;
  audioMime: string;
  audioSize: number;
  audioDurationMs: number;
  audioEngine?: string;
  scriptEngine?: AudioOverviewScriptEngine;
  error?: string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface AudioOverviewView {
  id: string;
  title: string;
  description: string;
  sourceType: AudioOverviewSourceType;
  sourceId: string | null;
  sourceTitle: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
  status: AudioOverviewStatus;
  segments: AudioOverviewSegment[];
  sources: AudioOverviewSource[];
  transcript: string;
  audioMime: string;
  audioSize: number;
  audioDurationMs: number;
  audioEngine?: string;
  scriptEngine?: AudioOverviewScriptEngine;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  audioUrl: string;
  downloadUrl: string;
}

export interface AudioOverviewCreateRecord {
  user: string;
  title: string;
  description: string;
  sourceType: AudioOverviewSourceType;
  sourceId: string | null;
  sourceTitle: string;
  sourceText: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
  status: AudioOverviewStatus;
  segments: AudioOverviewSegment[];
  sources: AudioOverviewSource[];
  transcript: string;
  audio: Buffer;
  audioMime: string;
  audioSize: number;
  audioDurationMs: number;
  audioEngine?: string;
  scriptEngine?: AudioOverviewScriptEngine;
  error?: string | null;
}

export type AudioOverviewUpdateRecord = Partial<Omit<AudioOverviewCreateRecord, 'user'>>;

export interface AudioOverviewAudio {
  buffer: Buffer;
  mime: string;
  title: string;
}

export interface AudioOverviewHandlersDeps {
  listAudioOverviews: (userId: string, options?: { limit?: number }) => Promise<AudioOverviewDoc[]>;
  getAudioOverview: (userId: string, overviewId: string) => Promise<AudioOverviewDoc | null>;
  getAudioOverviewAudio: (userId: string, overviewId: string) => Promise<AudioOverviewAudio | null>;
  createAudioOverview: (input: AudioOverviewCreateRecord) => Promise<AudioOverviewDoc>;
  updateAudioOverview: (
    userId: string,
    overviewId: string,
    patch: AudioOverviewUpdateRecord,
  ) => Promise<AudioOverviewDoc | null>;
  deleteAudioOverview: (userId: string, overviewId: string) => Promise<boolean>;
  resolveConversation?: (
    userId: string,
    conversationId: string,
  ) => Promise<AudioOverviewSourceInput | null>;
  resolveProject?: (userId: string, projectId: string) => Promise<AudioOverviewSourceInput | null>;
  resolveKnowledge?: (
    userId: string,
    collectionId: string,
  ) => Promise<AudioOverviewSourceInput | null>;
  llm?: AudioOverviewLlmCaller;
  synthesize?: AudioOverviewSynthesizer;
  /** Dev/test switch: render silence when no TTS provider can speak. */
  silentFallback?: boolean;
  llmTimeoutMs?: number;
  now?: () => Date;
}
