import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { MediaAnalysis, MediaAnalysisSegment, MediaKind } from './media';
import type { ServerRequest } from '~/types/http';
import { analyzeMedia, resolveMediaType, DEFAULT_AUDIO_MODELS } from './media';

export interface AnalyzeMediaFileRecord {
  file_id?: string;
  filename?: string;
  type?: string;
  mimetype?: string;
  source?: string;
  path?: string;
  filepath?: string;
  metadata?: {
    mediaAnalysis?: unknown;
    [key: string]: unknown;
  };
}

export interface AnalyzeMediaHandlerDeps {
  /** Loads the authorized file bytes from local or strategy storage. */
  readFile: (file: AnalyzeMediaFileRecord) => Promise<Buffer | null>;
  /** Persists a successful analysis onto the file record. */
  saveAnalysis?: (fileId: string, analysis: MediaAnalysis) => Promise<void> | void;
  /** Resolves the vision model chain for the user's tier. */
  resolveVisionModels?: (tier: string, text: string) => string[];
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function readCachedAnalysis(raw: unknown): MediaAnalysis | null {
  if (!isRecord(raw)) {
    return null;
  }
  const kind = raw.kind;
  if (kind !== 'image' && kind !== 'audio' && kind !== 'video') {
    return null;
  }
  if (typeof raw.mimeType !== 'string' || typeof raw.summary !== 'string') {
    return null;
  }
  if (typeof raw.transcript !== 'string') {
    return null;
  }
  const segments: MediaAnalysisSegment[] = [];
  if (Array.isArray(raw.segments)) {
    for (const entry of raw.segments) {
      if (!isRecord(entry) || typeof entry.text !== 'string') {
        continue;
      }
      const segment: MediaAnalysisSegment = { text: entry.text };
      if (typeof entry.startMs === 'number' && Number.isFinite(entry.startMs)) {
        segment.startMs = entry.startMs;
      }
      if (typeof entry.endMs === 'number' && Number.isFinite(entry.endMs)) {
        segment.endMs = entry.endMs;
      }
      segments.push(segment);
    }
  }
  return {
    kind: kind as MediaKind,
    mimeType: raw.mimeType,
    transcript: raw.transcript,
    summary: raw.summary,
    segments,
  };
}

function wantsForce(req: ServerRequest): boolean {
  const body = isRecord(req.body) ? req.body : {};
  const query = isRecord(req.query) ? req.query : {};
  const values = [body.force, query.force];
  return values.some((value) => value === true || value === 1 || value === 'true' || value === '1');
}

function parseModelList(raw: string | undefined): string[] {
  return String(raw || '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
}

function parseTimeoutMs(raw: string | undefined): number | undefined {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parsePositiveInt(raw: string | undefined): number | undefined {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

function frameExtractionEnabled(raw: string | undefined): boolean {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase();
  return value !== 'false' && value !== '0' && value !== 'off';
}

/**
 * POST /api/files/:file_id/analyze
 * Reads an authorized file's bytes and runs the deterministic media analysis
 * helper against the configured Opraiz gateway. Media detection, validation,
 * model failover and response shaping live in `analyzeMedia`; this handler only
 * resolves config/models and maps the result onto HTTP.
 */
export async function handleAnalyzeMediaFileRequest(
  req: ServerRequest,
  res: Response,
  deps: AnalyzeMediaHandlerDeps,
): Promise<Response> {
  const file = (req as ServerRequest & { fileAccess?: { file?: AnalyzeMediaFileRecord } })
    .fileAccess?.file;
  if (!file) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'File not found' });
  }
  const force = wantsForce(req);
  if (!force) {
    const cached = readCachedAnalysis(file.metadata?.mediaAnalysis);
    if (cached) {
      res.setHeader('X-Media-Analysis-Cached', 'true');
      return res.status(200).json(cached);
    }
  }
  const env = deps.env ?? process.env;
  const baseUrl = env.OPRAIZ_BASEURL;
  const apiKey = env.OPRAIZ_API_KEY;
  const cfAccountId = env.CF_ACCOUNT_ID;
  const cfToken = env.CF_API_TOKEN;

  let buffer: Buffer | null;
  try {
    buffer = await deps.readFile(file);
  } catch {
    buffer = null;
  }
  if (!buffer || buffer.length === 0) {
    return res.status(404).json({
      error: 'FILE_CONTENT_UNAVAILABLE',
      message: 'The file content is not available for analysis.',
    });
  }

  const mimeHint = file.type || file.mimetype;
  const resolved = resolveMediaType(buffer, mimeHint, file.filename);
  if (!resolved) {
    return res.status(415).json({
      error: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Only image, audio and video files can be analyzed.',
    });
  }

  const gatewayReady = Boolean(baseUrl && apiKey);
  const cfReady = Boolean(cfAccountId && cfToken);
  if (resolved.kind === 'image' ? !gatewayReady : !gatewayReady && !cfReady) {
    return res.status(503).json({
      error: 'NOT_CONFIGURED',
      message: 'Media analysis is not configured right now.',
    });
  }

  const user = req.user as (typeof req.user & { subscriptionTier?: string }) | undefined;
  const tier = String(user?.subscriptionTier || 'free').toLowerCase();
  const configuredVisionModels = parseModelList(env.MEDIA_VISION_MODELS);
  let visionModels = deps.resolveVisionModels?.(tier, file.filename || '') ?? [];
  if (configuredVisionModels.length > 0) {
    visionModels = configuredVisionModels;
  }
  const configuredAudioModels = parseModelList(env.MEDIA_AUDIO_MODELS);
  let audioModels: string[] = [...DEFAULT_AUDIO_MODELS];
  if (configuredAudioModels.length > 0) {
    audioModels = configuredAudioModels;
  } else if (env.MEDIA_AUDIO_MODEL) {
    audioModels = [env.MEDIA_AUDIO_MODEL];
  }
  const summaryModels = parseModelList(env.MEDIA_SUMMARY_MODELS);

  const result = await analyzeMedia({
    buffer,
    mimeType: resolved.mimeType,
    filename: file.filename,
    baseUrl,
    apiKey,
    cfAccountId,
    cfToken,
    visionModels,
    audioModels,
    summaryModels,
    fetchImpl: deps.fetchImpl,
    timeoutMs: parseTimeoutMs(env.MEDIA_ANALYZE_TIMEOUT_MS),
    ffmpegPath: env.FFMPEG_PATH,
    maxVideoFrames: parsePositiveInt(env.MEDIA_VIDEO_MAX_FRAMES),
    videoFrameExtraction: frameExtractionEnabled(env.MEDIA_VIDEO_FRAME_EXTRACTION),
  });

  if (!result.ok) {
    return res.status(result.status).json({ error: result.error, message: result.message });
  }
  if (deps.saveAnalysis && file.file_id) {
    try {
      await deps.saveAnalysis(file.file_id, result.analysis);
    } catch (error) {
      logger.warn('[media] Failed to persist media analysis:', error);
    }
  }
  res.setHeader('X-Media-Analysis-Cached', 'false');
  return res.status(200).json(result.analysis);
}
