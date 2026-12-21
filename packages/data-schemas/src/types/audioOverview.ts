import type { Document, Types } from 'mongoose';

export type AudioOverviewSourceType = 'chat' | 'project' | 'knowledge' | 'paste';
export type AudioOverviewStyle = 'conversational' | 'educational' | 'news' | 'debate';
export type AudioOverviewLength = 'short' | 'medium' | 'long';
export type AudioOverviewSpeaker = 'host' | 'guest';
export type AudioOverviewStatus = 'ready' | 'failed';
export type AudioOverviewScriptEngine = 'llm' | 'template';

export interface IAudioOverviewSource {
  id: string;
  title: string;
  snippet?: string;
  url?: string;
}

export interface IAudioOverviewSegment {
  speaker: AudioOverviewSpeaker;
  text: string;
  startMs: number;
  endMs: number;
  citations?: string[];
}

/**
 * A generated two-voice audio overview. Metadata and the rendered audio live
 * together so a delete is one row and a stream is one read; `audio` is excluded
 * from ordinary reads and fetched only by the stream/download path.
 */
export interface IAudioOverview {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  title: string;
  description?: string;
  sourceType: AudioOverviewSourceType;
  sourceId?: string | null;
  sourceTitle?: string;
  /** Bounded copy of the source material so regenerate works after the source changes. */
  sourceText?: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
  status: AudioOverviewStatus;
  segments: IAudioOverviewSegment[];
  sources: IAudioOverviewSource[];
  transcript: string;
  audio?: Buffer;
  audioMime: string;
  audioSize: number;
  audioDurationMs: number;
  audioEngine?: string;
  scriptEngine?: AudioOverviewScriptEngine;
  error?: string | null;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IAudioOverviewDocument extends Omit<IAudioOverview, '_id'>, Document {}

export interface CreateAudioOverviewInput {
  user: string;
  title: string;
  description?: string;
  sourceType: AudioOverviewSourceType;
  sourceId?: string | null;
  sourceTitle?: string;
  sourceText?: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
  status?: AudioOverviewStatus;
  segments: IAudioOverviewSegment[];
  sources: IAudioOverviewSource[];
  transcript: string;
  audio: Buffer;
  audioMime: string;
  audioSize: number;
  audioDurationMs: number;
  audioEngine?: string;
  scriptEngine?: AudioOverviewScriptEngine;
  error?: string | null;
}

export type UpdateAudioOverviewInput = Partial<Omit<CreateAudioOverviewInput, 'user'>>;

export type AudioOverviewLean = Omit<IAudioOverview, 'audio'> & { _id: Types.ObjectId };
