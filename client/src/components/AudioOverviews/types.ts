export type AudioOverviewSourceType = 'chat' | 'project' | 'knowledge' | 'paste';
export type AudioOverviewStyle = 'conversational' | 'educational' | 'news' | 'debate';
export type AudioOverviewLength = 'short' | 'medium' | 'long';
export type AudioOverviewSpeaker = 'host' | 'guest';
export type AudioOverviewStatus = 'ready' | 'failed';
export type AudioOverviewScriptEngine = 'llm' | 'template';

export interface AudioOverviewSegment {
  speaker: AudioOverviewSpeaker;
  text: string;
  startMs: number;
  endMs: number;
  citations?: string[];
}

export interface AudioOverviewSource {
  id: string;
  title: string;
  snippet?: string;
  url?: string;
}

export interface AudioOverview {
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

export interface CreateAudioOverviewInput {
  sourceType: AudioOverviewSourceType;
  sourceId?: string;
  text?: string;
  title?: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
}

export interface RegenerateAudioOverviewInput {
  title?: string;
  style?: AudioOverviewStyle;
  length?: AudioOverviewLength;
  language?: string;
  text?: string;
}

export const AUDIO_OVERVIEW_SOURCE_TYPES: readonly AudioOverviewSourceType[] = [
  'chat',
  'project',
  'knowledge',
  'paste',
];

export const AUDIO_OVERVIEW_STYLES: readonly AudioOverviewStyle[] = [
  'conversational',
  'educational',
  'news',
  'debate',
];

export const AUDIO_OVERVIEW_LENGTHS: readonly AudioOverviewLength[] = ['short', 'medium', 'long'];

export const AUDIO_OVERVIEW_PLAYBACK_RATES: readonly number[] = [0.75, 1, 1.25, 1.5, 2];
