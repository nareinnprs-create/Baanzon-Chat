import { logger } from '@librechat/data-schemas';
import type {
  AudioOverviewScript,
  AudioOverviewScriptSegment,
  AudioOverviewSegment,
  AudioOverviewSynthesizer,
} from './types';

/** Keeps the stored audio inside Mongo's 16 MB document limit. */
export const MAX_AUDIO_OVERVIEW_BYTES = 12 * 1024 * 1024;

export interface AudioOverviewSynthesis {
  buffer: Buffer;
  mime: string;
  durationMs: number;
  engine: string;
  segments: AudioOverviewSegment[];
}

interface WavInfo {
  fmt: Buffer;
  data: Buffer;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  blockAlign: number;
  byteRate: number;
}

function normalizeMime(mime: string | undefined): string {
  return String(mime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

function isWavMime(mime: string): boolean {
  return mime === 'audio/wav' || mime === 'audio/x-wav' || mime === 'audio/wave';
}

function isMp3Mime(mime: string): boolean {
  return mime === 'audio/mpeg' || mime === 'audio/mp3';
}

/** Parses a PCM WAV buffer; returns null for anything not safely concatenable. */
export function parseWav(buffer: Buffer): WavInfo | null {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length < 44 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    return null;
  }
  let offset = 12;
  let fmt: Buffer | null = null;
  let data: Buffer | null = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(bodyStart + size, buffer.length);
    if (id === 'fmt ') {
      fmt = buffer.subarray(bodyStart, bodyEnd);
    } else if (id === 'data') {
      data = buffer.subarray(bodyStart, bodyEnd);
    }
    offset = bodyStart + size + (size % 2);
  }
  if (!fmt || !data || fmt.length < 16) {
    return null;
  }
  const audioFormat = fmt.readUInt16LE(0);
  if (audioFormat !== 1) {
    return null;
  }
  const channels = fmt.readUInt16LE(2);
  const sampleRate = fmt.readUInt32LE(4);
  const byteRate = fmt.readUInt32LE(8);
  const blockAlign = fmt.readUInt16LE(12);
  const bitsPerSample = fmt.readUInt16LE(14);
  if (!channels || !sampleRate || !byteRate || !blockAlign) {
    return null;
  }
  return { fmt, data, sampleRate, channels, bitsPerSample, blockAlign, byteRate };
}

export function buildWav(fmt: Buffer, data: Buffer): Buffer {
  const fmtPad = fmt.length % 2;
  const dataPad = data.length % 2;
  const riffSize = 4 + 8 + fmt.length + fmtPad + 8 + data.length + dataPad;
  const out = Buffer.alloc(8 + riffSize);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(riffSize, 4);
  out.write('WAVE', 8, 'ascii');
  let offset = 12;
  out.write('fmt ', offset, 'ascii');
  out.writeUInt32LE(fmt.length, offset + 4);
  fmt.copy(out, offset + 8);
  offset += 8 + fmt.length + fmtPad;
  out.write('data', offset, 'ascii');
  out.writeUInt32LE(data.length, offset + 4);
  data.copy(out, offset + 8);
  return out;
}

export interface SilentWavOptions {
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
}

/** A valid, tiny PCM WAV of silence used by dev/tests and as a last-resort fallback. */
export function createSilentWav(
  durationMs: number,
  options: SilentWavOptions = {},
): { buffer: Buffer; mime: string; durationMs: number } {
  const sampleRate = options.sampleRate ?? 8000;
  const channels = options.channels ?? 1;
  const bitsPerSample = options.bitsPerSample ?? 16;
  const safeDuration = Math.max(100, Math.min(Math.round(durationMs) || 1000, 600000));
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const sampleCount = Math.max(1, Math.round((sampleRate * safeDuration) / 1000));
  const data = Buffer.alloc(sampleCount * blockAlign);
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(sampleRate, 4);
  fmt.writeUInt32LE(byteRate, 8);
  fmt.writeUInt16LE(blockAlign, 12);
  fmt.writeUInt16LE(bitsPerSample, 14);
  const buffer = buildWav(fmt, data);
  return {
    buffer,
    mime: 'audio/wav',
    durationMs: Math.round((data.length / byteRate) * 1000),
  };
}

/** Rough spoken duration of a line; used for timeline estimates and silence. */
export function estimateSpeechDurationMs(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 600;
  }
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const byWords = words > 0 ? (words / 2.6) * 1000 : 0;
  const byChars = (trimmed.length / 14) * 1000;
  const estimate = Math.max(byWords, byChars);
  return Math.max(600, Math.min(Math.round(estimate), 120000));
}

export interface ConcatPart {
  buffer: Buffer;
  mime: string;
  engine?: string;
}

export interface ConcatResult {
  buffer: Buffer;
  mime: string;
  durationMs?: number;
}

/**
 * Concatenates per-segment audio into one file. WAV is combined at the PCM
 * level with an exact duration; MP3 frames concatenate directly. Anything mixed
 * or unknown throws so the caller can re-synthesize as one voice.
 */
export function concatAudioParts(parts: ConcatPart[]): ConcatResult {
  if (parts.length === 0) {
    throw new Error('No audio parts to combine');
  }
  const mimes = parts.map((part) => normalizeMime(part.mime));
  if (mimes.every(isWavMime)) {
    const parsed = parts.map((part) => parseWav(part.buffer));
    if (parsed.some((info) => info == null)) {
      throw new Error('Invalid WAV segment');
    }
    const infos = parsed as WavInfo[];
    const first = infos[0];
    for (const info of infos) {
      if (
        info.sampleRate !== first.sampleRate ||
        info.channels !== first.channels ||
        info.bitsPerSample !== first.bitsPerSample ||
        info.blockAlign !== first.blockAlign
      ) {
        throw new Error('WAV segments have incompatible formats');
      }
    }
    const data = Buffer.concat(infos.map((info) => info.data));
    return {
      buffer: buildWav(first.fmt, data),
      mime: 'audio/wav',
      durationMs: Math.round((data.length / first.byteRate) * 1000),
    };
  }
  if (mimes.every(isMp3Mime)) {
    return { buffer: Buffer.concat(parts.map((part) => part.buffer)), mime: 'audio/mpeg' };
  }
  throw new Error('Audio segments use incompatible formats');
}

function uniqueEngines(engines: Array<string | undefined>): string {
  const unique = Array.from(new Set(engines.filter((engine): engine is string => !!engine)));
  if (unique.length === 0) {
    return 'tts';
  }
  return unique.join('+');
}

function withTimings(
  scriptSegments: AudioOverviewScriptSegment[],
  durations: number[],
  targetDurationMs?: number,
): AudioOverviewSegment[] {
  const rawTotal = durations.reduce((sum, value) => sum + value, 0);
  const scale =
    targetDurationMs && targetDurationMs > 0 && rawTotal > 0 ? targetDurationMs / rawTotal : 1;
  let cursor = 0;
  return scriptSegments.map((segment, index) => {
    const duration = Math.max(0, Math.round((durations[index] ?? 0) * scale));
    const startMs = cursor;
    const endMs = startMs + duration;
    cursor = endMs;
    return {
      speaker: segment.speaker,
      text: segment.text,
      startMs,
      endMs,
      ...(segment.citations ? { citations: segment.citations } : {}),
    };
  });
}

function segmentDurationFromPart(part: ConcatPart, fallbackMs: number): number {
  const mime = normalizeMime(part.mime);
  if (isWavMime(mime)) {
    const info = parseWav(part.buffer);
    if (info) {
      return Math.round((info.data.length / info.byteRate) * 1000);
    }
  }
  return fallbackMs;
}

export interface SynthesizeAudioOverviewDeps {
  synthesize?: AudioOverviewSynthesizer;
  /** Defaults to true so dev/tests without providers still get a playable file. */
  silentFallback?: boolean;
  signal?: AbortSignal;
}

/**
 * Turns a script into one audio file. Each segment is voiced with the injected
 * TTS provider stack (host/guest passed through for providers that support
 * voices), combined into one buffer, and timed for transcript sync. Failures
 * degrade to silence only when `silentFallback` is enabled.
 */
export async function synthesizeAudioOverview(
  script: AudioOverviewScript,
  deps: SynthesizeAudioOverviewDeps = {},
): Promise<AudioOverviewSynthesis> {
  const silentFallback = deps.silentFallback ?? true;
  const parts: ConcatPart[] = [];
  const durations: number[] = [];

  for (const segment of script.segments) {
    const estimate = estimateSpeechDurationMs(segment.text);
    let part: ConcatPart | null = null;
    if (deps.synthesize) {
      try {
        const result = await deps.synthesize({
          text: segment.text,
          language: script.language,
          speaker: segment.speaker,
          signal: deps.signal,
        });
        if (result?.buffer && result.buffer.length > 0) {
          part = {
            buffer: result.buffer,
            mime: normalizeMime(result.mime) || 'audio/mpeg',
            engine: result.engine || 'tts',
          };
        }
      } catch (error) {
        logger.warn(
          `[audioOverview] TTS failed for ${segment.speaker}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        if (!silentFallback) {
          throw error;
        }
      }
    } else if (!silentFallback) {
      throw new Error('No TTS provider is configured');
    }

    if (!part) {
      const silent = createSilentWav(estimate);
      part = { buffer: silent.buffer, mime: silent.mime, engine: 'silent' };
    }
    parts.push(part);
    durations.push(segmentDurationFromPart(part, estimate));
  }

  let combined: ConcatResult | null = null;
  try {
    combined = concatAudioParts(parts);
  } catch (error) {
    // Mixed formats or a malformed provider clip: re-voice the whole transcript
    // once so the listener gets one consistent file.
    if (deps.synthesize) {
      try {
        const fullText = script.segments.map((segment) => segment.text).join(' ');
        const result = await deps.synthesize({
          text: fullText,
          language: script.language,
          speaker: 'host',
          signal: deps.signal,
        });
        if (result?.buffer && result.buffer.length > 0) {
          const mime = normalizeMime(result.mime) || 'audio/mpeg';
          combined = { buffer: result.buffer, mime };
          parts.length = 0;
          parts.push({
            buffer: result.buffer,
            mime,
            engine: result.engine || 'tts',
          });
          durations.length = 0;
          durations.push(
            ...script.segments.map((segment) => estimateSpeechDurationMs(segment.text)),
          );
        }
      } catch (retryError) {
        logger.warn(
          `[audioOverview] single-voice fallback failed: ${
            retryError instanceof Error ? retryError.message : String(retryError)
          }`,
        );
      }
    }
    if (combined == null) {
      if (!silentFallback) {
        throw error;
      }
      const totalEstimate = durations.reduce((sum, value) => sum + value, 0);
      const silent = createSilentWav(totalEstimate);
      combined = { buffer: silent.buffer, mime: silent.mime, durationMs: silent.durationMs };
      parts.length = 0;
      parts.push({ buffer: silent.buffer, mime: silent.mime, engine: 'silent' });
    }
  }

  if (combined == null) {
    throw new Error('Audio synthesis produced no output');
  }
  if (combined.buffer.length > MAX_AUDIO_OVERVIEW_BYTES) {
    throw new Error('Audio overview exceeds the size limit');
  }
  const totalEstimate = durations.reduce((sum, value) => sum + value, 0);
  const durationMs = combined.durationMs ?? totalEstimate;
  return {
    buffer: combined.buffer,
    mime: combined.mime,
    durationMs,
    engine: uniqueEngines(parts.map((part) => part.engine)),
    segments: withTimings(script.segments, durations, combined.durationMs),
  };
}
