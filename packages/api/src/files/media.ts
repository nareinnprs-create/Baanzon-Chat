/* eslint-disable no-nested-ternary */
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { execFile } from 'node:child_process';
import { logger } from '@librechat/data-schemas';

export type MediaKind = 'image' | 'audio' | 'video';

export interface MediaAnalysisSegment {
  text: string;
  startMs?: number;
  endMs?: number;
}

export type VideoFrameAnalysisStatus = 'completed' | 'unavailable' | 'skipped';

export interface MediaAnalysis {
  kind: MediaKind;
  mimeType: string;
  transcript: string;
  summary: string;
  segments: MediaAnalysisSegment[];
  /** Number of video key frames sent to the vision model. */
  frameCount?: number;
  /** Whether video frame extraction contributed to the analysis. */
  frameAnalysis?: VideoFrameAnalysisStatus;
}

export interface MediaFrame {
  dataUrl: string;
  timestampMs: number;
}

export type VideoFrameExtractionResult =
  | { ok: true; frames: MediaFrame[] }
  | {
      ok: false;
      reason: 'ffmpeg_unavailable' | 'extraction_failed' | 'disabled' | 'empty';
      message: string;
    };

export type FfmpegRunner = (
  file: string,
  args: string[],
  options?: { timeout?: number },
) => Promise<{ stdout?: string; stderr?: string }>;

export interface ExtractVideoFramesOptions {
  ffmpegPath?: string;
  maxFrames?: number;
  timeoutMs?: number;
  runCommand?: FfmpegRunner;
}

export const VIDEO_FRAME_LIMITS = {
  defaultFrames: 4,
  maxFrames: 8,
  frameWidth: 640,
  timeoutMs: 20000,
} as const;

const defaultFfmpegRunner: FfmpegRunner = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        timeout: options?.timeout ?? VIDEO_FRAME_LIMITS.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(error);
          return;
        }
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });

function clampFrameCount(value: number | undefined): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return VIDEO_FRAME_LIMITS.defaultFrames;
  }
  return Math.min(VIDEO_FRAME_LIMITS.maxFrames, Math.max(1, Math.floor(parsed)));
}

function videoExtension(mimeType: string): string {
  switch (normalizeMime(mimeType)) {
    case 'video/webm':
      return 'webm';
    case 'video/quicktime':
      return 'mov';
    case 'video/x-matroska':
      return 'mkv';
    default:
      return 'mp4';
  }
}

/**
 * Extracts a bounded number of key frames from a video using ffmpeg when it is
 * installed. Fails explicitly instead of fabricating frames when ffmpeg is
 * missing or the clip cannot be decoded.
 */
export async function extractVideoFrames(
  buffer: Buffer,
  mimeType: string,
  options: ExtractVideoFramesOptions = {},
): Promise<VideoFrameExtractionResult> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, reason: 'empty', message: 'The video file is empty.' };
  }
  const maxFrames = clampFrameCount(options.maxFrames);
  const timeoutMs =
    Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
      ? Math.min(Number(options.timeoutMs), 60000)
      : VIDEO_FRAME_LIMITS.timeoutMs;
  const ffmpegPath = options.ffmpegPath?.trim() || 'ffmpeg';
  const runCommand = options.runCommand ?? defaultFfmpegRunner;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baanzon-media-'));
  const inputPath = path.join(tempDir, `input.${videoExtension(mimeType)}`);
  const outputPattern = path.join(tempDir, 'frame_%03d.jpg');
  try {
    await fs.writeFile(inputPath, buffer);
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      inputPath,
      '-vf',
      `fps=1,scale='min(${VIDEO_FRAME_LIMITS.frameWidth},iw)':-2`,
      '-frames:v',
      String(maxFrames),
      '-q:v',
      '5',
      outputPattern,
    ];
    try {
      await runCommand(ffmpegPath, args, { timeout: timeoutMs });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      const message = error instanceof Error ? error.message : String(error);
      if (code === 'ENOENT' || /ENOENT|not recognized|not found/i.test(message)) {
        return {
          ok: false,
          reason: 'ffmpeg_unavailable',
          message: 'Video frame extraction is not available (ffmpeg is not installed).',
        };
      }
      logger.warn(`[media] ffmpeg frame extraction failed: ${message}`);
      return {
        ok: false,
        reason: 'extraction_failed',
        message: 'Video frames could not be extracted from this file.',
      };
    }
    const entries = (await fs.readdir(tempDir))
      .filter((name) => /^frame_\d+\.jpg$/.test(name))
      .sort();
    const frames: MediaFrame[] = [];
    for (let index = 0; index < entries.length && frames.length < maxFrames; index += 1) {
      const bytes = await fs.readFile(path.join(tempDir, entries[index]));
      if (bytes.length === 0) {
        continue;
      }
      frames.push({
        dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}`,
        timestampMs: frames.length * 1000,
      });
    }
    if (frames.length === 0) {
      return {
        ok: false,
        reason: 'empty',
        message: 'No video frames could be extracted from this file.',
      };
    }
    return { ok: true, frames };
  } catch (error) {
    logger.warn(`[media] video frame extraction error: ${(error as Error).message}`);
    return {
      ok: false,
      reason: 'extraction_failed',
      message: 'Video frames could not be extracted from this file.',
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export const MEDIA_ANALYSIS_LIMITS = {
  maxBytes: 25 * 1024 * 1024,
  maxTextChars: 20000,
  maxSegments: 500,
  maxModels: 3,
  timeoutMs: 45000,
} as const;

/** Existing Cloudflare/Opraiz transcription model used by voice STT. */
export const DEFAULT_AUDIO_MODELS = ['@cf/openai/whisper-large-v3-turbo'] as const;

export type AnalyzeMediaErrorCode =
  | 'NOT_CONFIGURED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'MEDIA_EMPTY'
  | 'MEDIA_TOO_LARGE'
  | 'UPSTREAM_ERROR';

export interface AnalyzeMediaInput {
  buffer: Buffer;
  mimeType?: string | null;
  filename?: string | null;
  baseUrl?: string | null;
  apiKey?: string | null;
  /** Workers AI credentials for the direct audio model chain used by voice STT. */
  cfAccountId?: string | null;
  cfToken?: string | null;
  visionModels?: string[];
  audioModels?: string[];
  /** Optional chat models used to summarize a transcript; extractive fallback otherwise. */
  summaryModels?: string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  /** ffmpeg binary override for video frame extraction. */
  ffmpegPath?: string;
  /** Bounded key-frame count for video analysis (1-8, default 4). */
  maxVideoFrames?: number;
  /** Set false to keep video analysis transcript-only. */
  videoFrameExtraction?: boolean;
  /** Test seam for the ffmpeg process runner. */
  ffmpegRunner?: FfmpegRunner;
  /** Test seam for frame extraction. */
  extractVideoFramesImpl?: typeof extractVideoFrames;
}

export type AnalyzeMediaResult =
  | { ok: true; status: 200; analysis: MediaAnalysis }
  | { ok: false; status: number; error: AnalyzeMediaErrorCode; message: string };

const IMAGE_SYSTEM_PROMPT =
  'You analyse uploaded images. Return only a JSON object with keys "summary", "transcript" and "segments". ' +
  '"transcript" is any text visible in the image, transcribed verbatim in its original script, or an empty string. ' +
  '"summary" is a concise description of what the image shows. "segments" is an empty array for images. ' +
  'Never invent text, objects or UI that are not visible.';

const IMAGE_USER_PROMPT = 'Analyze this image and return the JSON object.';

const SUMMARY_SYSTEM_PROMPT =
  'Summarize the transcript concisely in the same language as the transcript. Return plain text only.';

const EXTENSION_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  webm: 'video/webm',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
};

function normalizeMime(value: unknown): string {
  return String(value || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

function kindFromMime(mime: string): MediaKind | null {
  if (mime.startsWith('image/')) {
    return 'image';
  }
  if (mime.startsWith('audio/')) {
    return 'audio';
  }
  if (mime.startsWith('video/')) {
    return 'video';
  }
  return null;
}

function mimeFromFilename(filename?: string | null): string | null {
  const name = String(filename || '')
    .trim()
    .toLowerCase();
  const dot = name.lastIndexOf('.');
  if (dot < 0) {
    return null;
  }
  return EXTENSION_MIME[name.slice(dot + 1)] ?? null;
}

/** Magic-byte sniff for the media containers the gateway accepts. */
export function sniffMediaMime(bytes: Buffer): string | null {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    return null;
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'audio/ogg';
  }
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'fLaC') {
    return 'audio/flac';
  }
  if (bytes.length >= 3 && bytes.subarray(0, 3).toString('ascii') === 'ID3') {
    return 'audio/mpeg';
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    return 'audio/mpeg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'video/webm';
  }
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = bytes.subarray(8, 12).toString('ascii').toLowerCase();
    return brand.startsWith('m4a') ? 'audio/mp4' : 'video/mp4';
  }
  return null;
}

export interface ResolvedMediaType {
  kind: MediaKind;
  mimeType: string;
}

/**
 * Resolves the media type from magic bytes first, then declared MIME, then
 * filename extension. Same-family declared hints win so audio/webm vs video/webm
 * and audio/mp4 vs video/mp4 keep their kind.
 */
export function resolveMediaType(
  buffer: Buffer,
  mimeType?: string | null,
  filename?: string | null,
): ResolvedMediaType | null {
  const declared = normalizeMime(mimeType);
  const sniffed = sniffMediaMime(buffer);
  const declaredKind = kindFromMime(declared);

  if (sniffed) {
    const sniffedKind = kindFromMime(sniffed);
    const containerCarriesAudio =
      declaredKind === 'audio' && (sniffed === 'video/webm' || sniffed === 'video/mp4');
    if (declaredKind && (sniffedKind === declaredKind || containerCarriesAudio)) {
      // Magic bytes win inside the image family (a mislabeled PNG is still a PNG);
      // audio/webm and audio/mp4 keep their declared kind over the generic container sniff.
      return {
        kind: declaredKind,
        mimeType: declaredKind === 'image' ? sniffed : declared,
      };
    }
    if (sniffedKind) {
      return { kind: sniffedKind, mimeType: sniffed };
    }
  }
  if (declaredKind) {
    return { kind: declaredKind, mimeType: declared };
  }
  const fromName = mimeFromFilename(filename);
  const nameKind = fromName ? kindFromMime(fromName) : null;
  if (fromName && nameKind) {
    return { kind: nameKind, mimeType: fromName };
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function cleanModels(models: string[] | undefined): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of models ?? []) {
    const model = typeof raw === 'string' ? raw.trim() : '';
    if (!model || seen.has(model)) {
      continue;
    }
    seen.add(model);
    cleaned.push(model);
    if (cleaned.length >= MEDIA_ANALYSIS_LIMITS.maxModels) {
      break;
    }
  }
  return cleaned;
}

function toMs(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.round(value);
}

function parseSegments(raw: unknown): MediaAnalysisSegment[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const segments: MediaAnalysisSegment[] = [];
  for (const entry of raw) {
    if (segments.length >= MEDIA_ANALYSIS_LIMITS.maxSegments) {
      break;
    }
    if (!isRecord(entry)) {
      continue;
    }
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    if (!text) {
      continue;
    }
    let startMs: number | undefined;
    if (entry.startMs !== undefined) {
      startMs = toMs(entry.startMs);
    } else if (typeof entry.start === 'number') {
      startMs = toMs(entry.start * 1000);
    }
    let endMs: number | undefined;
    if (entry.endMs !== undefined) {
      endMs = toMs(entry.endMs);
    } else if (typeof entry.end === 'number') {
      endMs = toMs(entry.end * 1000);
    }
    segments.push({
      text: text.slice(0, MEDIA_ANALYSIS_LIMITS.maxTextChars),
      ...(startMs !== undefined ? { startMs } : {}),
      ...(endMs !== undefined ? { endMs } : {}),
    });
  }
  return segments;
}

/** Deterministic extractive summary: leading sentences up to maxChars. */
export function summarizeTranscript(transcript: string, maxChars = 280): string {
  const normalized = String(transcript || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) {
    return '';
  }
  if (normalized.length <= maxChars) {
    return normalized;
  }
  const sentences = normalized.match(/[^.!?।]+[.!?।]?/g) ?? [normalized];
  let summary = '';
  for (const sentence of sentences) {
    const next = summary ? `${summary} ${sentence.trim()}` : sentence.trim();
    if (next.length > maxChars) {
      break;
    }
    summary = next;
  }
  if (summary) {
    return summary;
  }
  return `${normalized.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

function extractReply(payload: unknown): string {
  if (!isRecord(payload)) {
    return '';
  }
  const result = isRecord(payload.result) ? payload.result : undefined;
  const candidates = [
    (payload.choices as Array<{ message?: { content?: unknown } }> | undefined)?.[0]?.message
      ?.content,
    payload.response,
    (result?.choices as Array<{ message?: { content?: unknown } }> | undefined)?.[0]?.message
      ?.content,
    result?.response,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      return candidate.trim();
    }
    if (Array.isArray(candidate)) {
      const text = candidate
        .map((part) => {
          if (typeof part === 'string') {
            return part;
          }
          return isRecord(part) && typeof part.text === 'string' ? part.text : '';
        })
        .join('')
        .trim();
      if (text !== '') {
        return text;
      }
    }
  }
  return '';
}

export function parseAnalysisReply(reply: string): Omit<MediaAnalysis, 'kind' | 'mimeType'> {
  const raw = String(reply || '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(raw);
  const candidate = (fenced ? fenced[1] : raw).trim();
  if (candidate.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isRecord(parsed)) {
        const transcript =
          typeof parsed.transcript === 'string'
            ? parsed.transcript.trim().slice(0, MEDIA_ANALYSIS_LIMITS.maxTextChars)
            : '';
        const segments = parseSegments(parsed.segments);
        const summary =
          typeof parsed.summary === 'string' && parsed.summary.trim() !== ''
            ? parsed.summary.trim().slice(0, MEDIA_ANALYSIS_LIMITS.maxTextChars)
            : summarizeTranscript(transcript) || segments.map((segment) => segment.text).join(' ');
        if (summary || transcript || segments.length > 0) {
          return { summary, transcript, segments };
        }
      }
    } catch {
      // Plain-text reply below is still a real model answer.
    }
  }
  const summary = raw.slice(0, MEDIA_ANALYSIS_LIMITS.maxTextChars);
  return { summary, transcript: '', segments: [] };
}

function parseTranscriptionPayload(payload: unknown): {
  transcript: string;
  segments: MediaAnalysisSegment[];
} {
  if (!isRecord(payload)) {
    return { transcript: '', segments: [] };
  }
  const root = isRecord(payload.result) ? payload.result : payload;
  let text = '';
  if (typeof root.text === 'string') {
    text = root.text.trim();
  } else if (typeof payload.text === 'string') {
    text = payload.text.trim();
  }
  let rawSegments: unknown[] = [];
  if (Array.isArray(root.segments)) {
    rawSegments = root.segments;
  } else if (Array.isArray(payload.segments)) {
    rawSegments = payload.segments;
  }
  return {
    transcript: text.slice(0, MEDIA_ANALYSIS_LIMITS.maxTextChars),
    segments: parseSegments(rawSegments),
  };
}

async function requestChat(
  fetchImpl: typeof fetch,
  baseUrl: string,
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<string> {
  const upstream = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!upstream.ok) {
    return '';
  }
  return extractReply(await upstream.json());
}

async function analyzeImage(
  input: AnalyzeMediaInput,
  baseUrl: string,
  apiKey: string,
  mimeType: string,
  models: string[],
): Promise<AnalyzeMediaResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? MEDIA_ANALYSIS_LIMITS.timeoutMs;
  const dataUrl = `data:${mimeType};base64,${input.buffer.toString('base64')}`;
  const messages = [
    { role: 'system', content: IMAGE_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: IMAGE_USER_PROMPT },
        { type: 'image_url', image_url: { url: dataUrl, detail: 'auto' } },
      ],
    },
  ];
  for (const model of models) {
    try {
      const reply = await requestChat(
        fetchImpl,
        baseUrl,
        apiKey,
        { model, max_tokens: 1200, temperature: 0, messages },
        timeoutMs,
      );
      if (!reply) {
        continue;
      }
      const parsed = parseAnalysisReply(reply);
      if (!parsed.summary && !parsed.transcript && parsed.segments.length === 0) {
        continue;
      }
      return {
        ok: true,
        status: 200,
        analysis: { kind: 'image', mimeType, ...parsed },
      };
    } catch (error) {
      logger.warn(`[media] image analysis failed: ${(error as Error).message}`);
    }
  }
  return {
    ok: false,
    status: 502,
    error: 'UPSTREAM_ERROR',
    message: 'Could not analyze the image right now. Please try again.',
  };
}

async function summarizeWithModels(
  fetchImpl: typeof fetch,
  baseUrl: string,
  apiKey: string,
  transcript: string,
  models: string[],
  timeoutMs: number,
): Promise<string> {
  if (!transcript || models.length === 0) {
    return '';
  }
  for (const model of models) {
    try {
      const reply = await requestChat(
        fetchImpl,
        baseUrl,
        apiKey,
        {
          model,
          max_tokens: 400,
          temperature: 0,
          messages: [
            { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
            { role: 'user', content: transcript },
          ],
        },
        timeoutMs,
      );
      if (reply) {
        return reply.slice(0, MEDIA_ANALYSIS_LIMITS.maxTextChars);
      }
    } catch (error) {
      logger.warn(`[media] summary failed: ${(error as Error).message}`);
    }
  }
  return '';
}

async function analyzeTranscribable(
  input: AnalyzeMediaInput,
  kind: 'audio' | 'video',
  gateway: { baseUrl: string; apiKey: string; cfAccountId: string; cfToken: string },
  mimeType: string,
  models: string[],
  summaryModels: string[],
): Promise<AnalyzeMediaResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? MEDIA_ANALYSIS_LIMITS.timeoutMs;
  const extension = mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';
  const filename = input.filename || `${kind}.${extension}`;
  const cfDirect = Boolean(gateway.cfAccountId && gateway.cfToken);
  for (const model of models) {
    try {
      let upstream: Response;
      if (cfDirect) {
        // Existing voice STT chain: Workers AI run endpoint with base64 audio.
        upstream = await fetchImpl(
          `https://api.cloudflare.com/client/v4/accounts/${gateway.cfAccountId}/ai/run/${model}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${gateway.cfToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ audio: input.buffer.toString('base64') }),
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
      } else {
        const form = new FormData();
        form.append('file', new Blob([new Uint8Array(input.buffer)], { type: mimeType }), filename);
        form.append('model', model);
        form.append('response_format', 'verbose_json');
        upstream = await fetchImpl(`${gateway.baseUrl}/audio/transcriptions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${gateway.apiKey}` },
          body: form,
          signal: AbortSignal.timeout(timeoutMs),
        });
      }
      if (!upstream.ok) {
        logger.warn(`[media] transcription model rejected the file status=${upstream.status}`);
        continue;
      }
      const parsed = parseTranscriptionPayload(await upstream.json());
      if (!parsed.transcript && parsed.segments.length === 0) {
        continue;
      }
      const transcript =
        parsed.transcript || parsed.segments.map((segment) => segment.text).join(' ');
      const generatedSummary =
        gateway.baseUrl && gateway.apiKey
          ? await summarizeWithModels(
              fetchImpl,
              gateway.baseUrl,
              gateway.apiKey,
              transcript,
              summaryModels,
              timeoutMs,
            )
          : '';
      const summary = generatedSummary || summarizeTranscript(transcript);
      return {
        ok: true,
        status: 200,
        analysis: {
          kind,
          mimeType,
          transcript,
          summary,
          segments: parsed.segments,
        },
      };
    } catch (error) {
      logger.warn(`[media] ${kind} analysis failed: ${(error as Error).message}`);
    }
  }
  return {
    ok: false,
    status: 502,
    error: 'UPSTREAM_ERROR',
    message: `Could not analyze the ${kind} file right now. Please try again.`,
  };
}

const VIDEO_FRAME_SYSTEM_PROMPT =
  'You analyse key frames extracted from a video. Return only a JSON object with keys "summary", "transcript" and "segments". ' +
  '"summary" is a concise description of what happens in the video. "transcript" is any on-screen text visible in the frames, or an empty string. ' +
  '"segments" is an empty array unless the frames clearly show distinct timed moments. Never invent events not visible in the frames.';

async function analyzeVideoFrames(
  input: AnalyzeMediaInput,
  frames: MediaFrame[],
  baseUrl: string,
  apiKey: string,
  models: string[],
  timeoutMs: number,
): Promise<{ summary: string; transcript: string; segments: MediaAnalysisSegment[] } | null> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const messages = [
    { role: 'system', content: VIDEO_FRAME_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `Analyze these ${frames.length} video key frames and return the JSON object.`,
        },
        ...frames.map((frame) => ({
          type: 'image_url',
          image_url: { url: frame.dataUrl, detail: 'auto' },
        })),
      ],
    },
  ];
  for (const model of models) {
    try {
      const reply = await requestChat(
        fetchImpl,
        baseUrl,
        apiKey,
        { model, max_tokens: 1200, temperature: 0, messages },
        timeoutMs,
      );
      if (!reply) {
        continue;
      }
      const parsed = parseAnalysisReply(reply);
      if (!parsed.summary && !parsed.transcript && parsed.segments.length === 0) {
        continue;
      }
      return parsed;
    } catch (error) {
      logger.warn(`[media] video frame analysis failed: ${(error as Error).message}`);
    }
  }
  return null;
}

async function analyzeVideo(
  input: AnalyzeMediaInput,
  mimeType: string,
  gateway: { baseUrl: string; apiKey: string; cfAccountId: string; cfToken: string },
  visionModels: string[],
  audioModels: string[],
  summaryModels: string[],
): Promise<AnalyzeMediaResult> {
  const timeoutMs = input.timeoutMs ?? MEDIA_ANALYSIS_LIMITS.timeoutMs;
  const visionReady = Boolean(gateway.baseUrl && gateway.apiKey && visionModels.length > 0);
  const transcriptionReady = Boolean(
    ((gateway.baseUrl && gateway.apiKey) || (gateway.cfAccountId && gateway.cfToken)) &&
      audioModels.length > 0,
  );
  if (!visionReady && !transcriptionReady) {
    return {
      ok: false,
      status: 503,
      error: 'NOT_CONFIGURED',
      message: 'Media analysis is not configured right now.',
    };
  }

  let extraction: VideoFrameExtractionResult | null = null;
  if (visionReady && input.videoFrameExtraction !== false) {
    const extractor = input.extractVideoFramesImpl ?? extractVideoFrames;
    extraction = await extractor(input.buffer, mimeType, {
      ffmpegPath: input.ffmpegPath,
      maxFrames: input.maxVideoFrames,
      timeoutMs: Math.min(timeoutMs, VIDEO_FRAME_LIMITS.timeoutMs),
      runCommand: input.ffmpegRunner,
    });
  }
  const frameAnalysis: VideoFrameAnalysisStatus = extraction
    ? extraction.ok
      ? 'completed'
      : 'unavailable'
    : 'skipped';

  let transcript = '';
  let segments: MediaAnalysisSegment[] = [];
  let transcriptionFailure: AnalyzeMediaResult | null = null;
  let generatedSummary = '';
  if (transcriptionReady) {
    const transcribed = await analyzeTranscribable(
      input,
      'video',
      gateway,
      mimeType,
      audioModels,
      summaryModels,
    );
    if (transcribed.ok) {
      transcript = transcribed.analysis.transcript;
      segments = transcribed.analysis.segments;
      generatedSummary = transcribed.analysis.summary;
    } else {
      transcriptionFailure = transcribed;
    }
  }

  if (extraction?.ok && extraction.frames.length > 0 && visionReady) {
    const visual = await analyzeVideoFrames(
      input,
      extraction.frames,
      gateway.baseUrl,
      gateway.apiKey,
      visionModels,
      timeoutMs,
    );
    if (visual) {
      const finalTranscript = transcript || visual.transcript;
      const summary =
        visual.summary ||
        generatedSummary ||
        summarizeTranscript(finalTranscript) ||
        visual.segments.map((segment) => segment.text).join(' ');
      return {
        ok: true,
        status: 200,
        analysis: {
          kind: 'video',
          mimeType,
          transcript: finalTranscript,
          summary,
          segments: segments.length > 0 ? segments : visual.segments,
          frameCount: extraction.frames.length,
          frameAnalysis: 'completed',
        },
      };
    }
  }

  if (transcriptionReady) {
    if (transcriptionFailure) {
      return transcriptionFailure;
    }
    return {
      ok: true,
      status: 200,
      analysis: {
        kind: 'video',
        mimeType,
        transcript,
        summary: generatedSummary || summarizeTranscript(transcript),
        segments,
        frameCount: 0,
        frameAnalysis,
      },
    };
  }

  // Vision-only configuration: extraction is the only path, so surface why it
  // did not produce an analysis instead of fabricating one.
  if (extraction && !extraction.ok) {
    return {
      ok: false,
      status: 503,
      error: 'NOT_CONFIGURED',
      message:
        extraction.reason === 'ffmpeg_unavailable'
          ? 'Video frame extraction is not available on this server (ffmpeg is missing) and audio transcription is not configured.'
          : extraction.message,
    };
  }
  return {
    ok: false,
    status: 502,
    error: 'UPSTREAM_ERROR',
    message: 'Could not analyze the video file right now. Please try again.',
  };
}

/**
 * Deterministic media understanding helper for uploaded image/audio/video files.
 * Uses the configured Opraiz gateway (OPRAIZ_BASEURL/OPRAIZ_API_KEY):
 * - images: vision chat-completions chain -> summary + OCR transcript
 * - audio/video: `/audio/transcriptions` chain -> transcript + timed segments,
 *   then an optional chat-model summary (extractive fallback).
 * - video with a vision model also extracts bounded key frames with ffmpeg and
 *   includes them in the vision request; without ffmpeg it stays transcript-only
 *   (or returns explicit NOT_CONFIGURED when transcription is absent).
 * Returns explicit 503 NOT_CONFIGURED when credentials or models are absent and
 * never fabricates transcript/summary content on upstream failure.
 */
export async function analyzeMedia(input: AnalyzeMediaInput): Promise<AnalyzeMediaResult> {
  const buffer = Buffer.isBuffer(input.buffer) ? input.buffer : Buffer.alloc(0);
  if (buffer.length === 0) {
    return { ok: false, status: 400, error: 'MEDIA_EMPTY', message: 'The file is empty.' };
  }
  const maxBytes = input.maxBytes ?? MEDIA_ANALYSIS_LIMITS.maxBytes;
  if (buffer.length > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: 'MEDIA_TOO_LARGE',
      message: `The file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB analysis limit.`,
    };
  }
  const resolved = resolveMediaType(buffer, input.mimeType, input.filename);
  if (!resolved) {
    return {
      ok: false,
      status: 415,
      error: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Only image, audio and video files can be analyzed.',
    };
  }
  const baseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim().replace(/\/+$/, '') : '';
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const cfAccountId = typeof input.cfAccountId === 'string' ? input.cfAccountId.trim() : '';
  const cfToken = typeof input.cfToken === 'string' ? input.cfToken.trim() : '';
  const visionModels = cleanModels(input.visionModels);
  const audioModels = cleanModels(input.audioModels);
  const summaryModels = cleanModels(input.summaryModels);

  if (resolved.kind === 'image') {
    if (!baseUrl || !apiKey) {
      return {
        ok: false,
        status: 503,
        error: 'NOT_CONFIGURED',
        message: 'Media analysis is not configured right now.',
      };
    }
    if (visionModels.length === 0) {
      return {
        ok: false,
        status: 503,
        error: 'NOT_CONFIGURED',
        message: 'No vision model is available right now.',
      };
    }
    return analyzeImage(input, baseUrl, apiKey, resolved.mimeType, visionModels);
  }

  const transcriptionModels =
    audioModels.length > 0 ? audioModels : cleanModels([...DEFAULT_AUDIO_MODELS]);
  if (resolved.kind === 'video') {
    if (transcriptionModels.length === 0 && visionModels.length === 0) {
      return {
        ok: false,
        status: 503,
        error: 'NOT_CONFIGURED',
        message: 'No audio transcription or vision model is available right now.',
      };
    }
    return analyzeVideo(
      input,
      resolved.mimeType,
      { baseUrl, apiKey, cfAccountId, cfToken },
      visionModels,
      transcriptionModels,
      summaryModels,
    );
  }
  if ((!baseUrl || !apiKey) && (!cfAccountId || !cfToken)) {
    return {
      ok: false,
      status: 503,
      error: 'NOT_CONFIGURED',
      message: 'Media analysis is not configured right now.',
    };
  }
  if (transcriptionModels.length === 0) {
    return {
      ok: false,
      status: 503,
      error: 'NOT_CONFIGURED',
      message: 'No audio transcription model is available right now.',
    };
  }
  return analyzeTranscribable(
    input,
    resolved.kind,
    { baseUrl, apiKey, cfAccountId, cfToken },
    resolved.mimeType,
    transcriptionModels,
    summaryModels,
  );
}
