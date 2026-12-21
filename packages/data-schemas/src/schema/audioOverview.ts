import { Schema } from 'mongoose';
import type { IAudioOverviewDocument } from '~/types/audioOverview';

const AudioOverviewSourceSchema = new Schema(
  {
    id: { type: String, required: true, maxlength: 64 },
    title: { type: String, required: true, maxlength: 500 },
    snippet: { type: String, maxlength: 1000 },
    url: { type: String, maxlength: 2048 },
  },
  { _id: false },
);

const AudioOverviewSegmentSchema = new Schema(
  {
    speaker: { type: String, enum: ['host', 'guest'], required: true },
    text: { type: String, required: true, maxlength: 4000 },
    startMs: { type: Number, required: true, min: 0 },
    endMs: { type: Number, required: true, min: 0 },
    citations: { type: [{ type: String, maxlength: 64 }], default: undefined },
  },
  { _id: false },
);

const audioOverviewSchema: Schema<IAudioOverviewDocument> = new Schema<IAudioOverviewDocument>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    sourceType: {
      type: String,
      enum: ['chat', 'project', 'knowledge', 'paste'],
      required: true,
    },
    sourceId: {
      type: String,
      default: null,
      maxlength: 200,
    },
    sourceTitle: {
      type: String,
      default: '',
      maxlength: 500,
    },
    sourceText: {
      type: String,
      default: '',
      maxlength: 100000,
    },
    style: {
      type: String,
      enum: ['conversational', 'educational', 'news', 'debate'],
      required: true,
    },
    length: {
      type: String,
      enum: ['short', 'medium', 'long'],
      required: true,
    },
    language: {
      type: String,
      required: true,
      maxlength: 20,
      default: 'en',
    },
    status: {
      type: String,
      enum: ['ready', 'failed'],
      default: 'ready',
    },
    segments: {
      type: [AudioOverviewSegmentSchema],
      default: [],
    },
    sources: {
      type: [AudioOverviewSourceSchema],
      default: [],
    },
    transcript: {
      type: String,
      default: '',
      maxlength: 200000,
    },
    audio: {
      type: Buffer,
      select: false,
    },
    audioMime: {
      type: String,
      default: 'audio/wav',
      maxlength: 100,
    },
    audioSize: {
      type: Number,
      default: 0,
      min: 0,
    },
    audioDurationMs: {
      type: Number,
      default: 0,
      min: 0,
    },
    audioEngine: {
      type: String,
      maxlength: 100,
    },
    scriptEngine: {
      type: String,
      enum: ['llm', 'template'],
    },
    error: {
      type: String,
      default: null,
      maxlength: 2000,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true },
);

/** A user's library, newest first. */
audioOverviewSchema.index({ user: 1, createdAt: -1, _id: -1 });

export default audioOverviewSchema;
