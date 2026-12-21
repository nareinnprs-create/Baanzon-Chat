import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type {
  AudioOverviewCreateRecord,
  AudioOverviewDoc,
  AudioOverviewHandlersDeps,
  AudioOverviewLength,
  AudioOverviewScript,
  AudioOverviewSourceInput,
  AudioOverviewSourceType,
  AudioOverviewStyle,
  AudioOverviewUpdateRecord,
  AudioOverviewView,
} from './types';
import type { ServerRequest } from '~/types/http';
import {
  generateAudioOverviewScript,
  normalizeAudioOverviewLanguage,
  normalizeAudioOverviewSource,
  sanitizeAudioOverviewTitle,
  AUDIO_OVERVIEW_MAX_SOURCE_CHARS,
} from './script';
import {
  AUDIO_OVERVIEW_LENGTHS,
  AUDIO_OVERVIEW_SOURCE_TYPES,
  AUDIO_OVERVIEW_STYLES,
} from './types';
import { synthesizeAudioOverview } from './audio';

const MAX_TITLE_CHARS = 200;
const MAX_SOURCE_ID_CHARS = 200;
const MAX_PASTE_CHARS = AUDIO_OVERVIEW_MAX_SOURCE_CHARS;
const MAX_LIMIT = 100;

type Body = Record<string, unknown>;

function getUserId(req: ServerRequest): string | null {
  const user = req.user as { id?: string; _id?: string | { toString(): string } } | undefined;
  const id = user?._id?.toString?.() ?? user?.id;
  return typeof id === 'string' && id ? id : null;
}

function getParams(req: ServerRequest): Record<string, string | undefined> {
  return (req.params ?? {}) as Record<string, string | undefined>;
}

function getBody(req: ServerRequest): Body {
  return req.body != null && typeof req.body === 'object' ? (req.body as Body) : {};
}

function isSourceType(value: unknown): value is AudioOverviewSourceType {
  return (
    typeof value === 'string' && (AUDIO_OVERVIEW_SOURCE_TYPES as readonly string[]).includes(value)
  );
}

function isStyle(value: unknown): value is AudioOverviewStyle {
  return typeof value === 'string' && (AUDIO_OVERVIEW_STYLES as readonly string[]).includes(value);
}

function isLength(value: unknown): value is AudioOverviewLength {
  return typeof value === 'string' && (AUDIO_OVERVIEW_LENGTHS as readonly string[]).includes(value);
}

function toIso(value: Date | string | undefined, fallback: string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string' && value) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return fallback;
}

function docId(doc: AudioOverviewDoc): string {
  if (typeof doc._id === 'string') {
    return doc._id;
  }
  return doc._id?.toString() ?? '';
}

export function toAudioOverviewView(doc: AudioOverviewDoc): AudioOverviewView {
  const id = docId(doc);
  const now = new Date().toISOString();
  return {
    id,
    title: doc.title,
    description: doc.description ?? '',
    sourceType: doc.sourceType,
    sourceId: doc.sourceId ?? null,
    sourceTitle: doc.sourceTitle ?? '',
    style: doc.style,
    length: doc.length,
    language: doc.language,
    status: doc.status,
    segments: (doc.segments ?? []).map((segment) => ({
      speaker: segment.speaker,
      text: segment.text,
      startMs: segment.startMs,
      endMs: segment.endMs,
      ...(segment.citations && segment.citations.length > 0
        ? { citations: segment.citations }
        : {}),
    })),
    sources: doc.sources ?? [],
    transcript: doc.transcript ?? '',
    audioMime: doc.audioMime || 'audio/wav',
    audioSize: doc.audioSize ?? 0,
    audioDurationMs: doc.audioDurationMs ?? 0,
    ...(doc.audioEngine ? { audioEngine: doc.audioEngine } : {}),
    ...(doc.scriptEngine ? { scriptEngine: doc.scriptEngine } : {}),
    error: doc.error ?? null,
    createdAt: toIso(doc.createdAt, now),
    updatedAt: toIso(doc.updatedAt, doc.createdAt ? toIso(doc.createdAt, now) : now),
    audioUrl: `/api/audio-overviews/${id}/stream`,
    downloadUrl: `/api/audio-overviews/${id}/download`,
  };
}

interface ParsedCreateInput {
  sourceType: AudioOverviewSourceType;
  sourceId: string | null;
  text: string;
  title?: string;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

function parseCreateInput(body: Body): ParseResult<ParsedCreateInput> {
  if (!isSourceType(body.sourceType)) {
    return {
      ok: false,
      message: `sourceType must be one of: ${AUDIO_OVERVIEW_SOURCE_TYPES.join(', ')}`,
    };
  }
  const sourceType = body.sourceType;
  let sourceId: string | null = null;
  let text = '';
  if (sourceType === 'paste') {
    if (typeof body.text !== 'string' || body.text.trim().length === 0) {
      return { ok: false, message: 'text is required when sourceType is paste' };
    }
    if (body.text.length > MAX_PASTE_CHARS) {
      return { ok: false, message: `text must be at most ${MAX_PASTE_CHARS} characters` };
    }
    text = body.text.trim();
  } else {
    if (typeof body.sourceId !== 'string' || body.sourceId.trim().length === 0) {
      return { ok: false, message: 'sourceId is required for this sourceType' };
    }
    const trimmed = body.sourceId.trim();
    if (trimmed.length > MAX_SOURCE_ID_CHARS) {
      return { ok: false, message: `sourceId must be at most ${MAX_SOURCE_ID_CHARS} characters` };
    }
    sourceId = trimmed;
  }

  let title: string | undefined;
  if (body.title !== undefined && body.title !== null && body.title !== '') {
    if (typeof body.title !== 'string') {
      return { ok: false, message: 'title must be a string' };
    }
    const trimmed = body.title.trim();
    if (trimmed.length > MAX_TITLE_CHARS) {
      return { ok: false, message: `title must be at most ${MAX_TITLE_CHARS} characters` };
    }
    if (trimmed) {
      title = trimmed;
    }
  }

  const style = body.style === undefined ? 'conversational' : body.style;
  if (!isStyle(style)) {
    return { ok: false, message: `style must be one of: ${AUDIO_OVERVIEW_STYLES.join(', ')}` };
  }
  const length = body.length === undefined ? 'medium' : body.length;
  if (!isLength(length)) {
    return { ok: false, message: `length must be one of: ${AUDIO_OVERVIEW_LENGTHS.join(', ')}` };
  }
  let language = 'en';
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    const normalized = normalizeAudioOverviewLanguage(body.language);
    if (!normalized) {
      return { ok: false, message: 'language is not supported by the speech stack' };
    }
    language = normalized;
  }

  return {
    ok: true,
    value: { sourceType, sourceId, text, title, style, length, language },
  };
}

interface ParsedRegenerateInput {
  title?: string;
  style?: AudioOverviewStyle;
  length?: AudioOverviewLength;
  language?: string;
  text?: string;
}

function parseRegenerateInput(body: Body): ParseResult<ParsedRegenerateInput> {
  const value: ParsedRegenerateInput = {};
  if (body.title !== undefined && body.title !== null) {
    if (typeof body.title !== 'string') {
      return { ok: false, message: 'title must be a string' };
    }
    const trimmed = body.title.trim();
    if (trimmed.length > MAX_TITLE_CHARS) {
      return { ok: false, message: `title must be at most ${MAX_TITLE_CHARS} characters` };
    }
    if (trimmed) {
      value.title = trimmed;
    }
  }
  if (body.style !== undefined) {
    if (!isStyle(body.style)) {
      return { ok: false, message: `style must be one of: ${AUDIO_OVERVIEW_STYLES.join(', ')}` };
    }
    value.style = body.style;
  }
  if (body.length !== undefined) {
    if (!isLength(body.length)) {
      return { ok: false, message: `length must be one of: ${AUDIO_OVERVIEW_LENGTHS.join(', ')}` };
    }
    value.length = body.length;
  }
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    const normalized = normalizeAudioOverviewLanguage(body.language);
    if (!normalized) {
      return { ok: false, message: 'language is not supported by the speech stack' };
    }
    value.language = normalized;
  }
  if (typeof body.text === 'string' && body.text.trim()) {
    if (body.text.length > MAX_PASTE_CHARS) {
      return { ok: false, message: `text must be at most ${MAX_PASTE_CHARS} characters` };
    }
    value.text = body.text.trim();
  }
  return { ok: true, value };
}

function derivePasteTitle(text: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return sanitizeAudioOverviewTitle(firstLine, 'Pasted text').slice(0, 120);
}

function transcriptFromSegments(script: AudioOverviewScript): string {
  return script.segments
    .map((segment) => `${segment.speaker === 'host' ? 'Host' : 'Guest'}: ${segment.text}`)
    .join('\n');
}

function combinedSourceText(source: AudioOverviewSourceInput): string {
  const normalized = normalizeAudioOverviewSource(source);
  const combined = normalized.documents.map((doc) => doc.text).join('\n\n');
  return combined.length > MAX_PASTE_CHARS ? combined.slice(0, MAX_PASTE_CHARS) : combined;
}

function safeDownloadFilename(title: string, mime: string): string {
  const base =
    title
      .replace(/[^\w\s.-]+/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 80) || 'audio-overview';
  const normalized = String(mime || '').toLowerCase();
  let ext = 'bin';
  if (normalized.includes('mpeg') || normalized.includes('mp3')) {
    ext = 'mp3';
  } else if (normalized.includes('wav')) {
    ext = 'wav';
  } else if (normalized.includes('ogg')) {
    ext = 'ogg';
  } else if (normalized.includes('webm')) {
    ext = 'webm';
  }
  return `${base}.${ext}`;
}

function selectSourceLoader(
  deps: AudioOverviewHandlersDeps,
  sourceType: AudioOverviewSourceType,
): ((userId: string, sourceId: string) => Promise<AudioOverviewSourceInput | null>) | undefined {
  if (sourceType === 'chat') {
    return deps.resolveConversation;
  }
  if (sourceType === 'project') {
    return deps.resolveProject;
  }
  if (sourceType === 'knowledge') {
    return deps.resolveKnowledge;
  }
  return undefined;
}

function sourceErrorStatus(message: string): number {
  if (message === 'Source resolution is not configured') {
    return 503;
  }
  if (message === 'Source not found') {
    return 404;
  }
  return 500;
}

function parseRangeHeader(
  header: string | undefined,
  size: number,
): { start: number; end: number } | 'invalid' | null {
  if (!header) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) {
    return 'invalid';
  }
  let start: number;
  let end: number;
  if (match[1] === '') {
    const suffix = Number.parseInt(match[2], 10);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return 'invalid';
    }
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number.parseInt(match[1], 10);
    end = match[2] === '' ? size - 1 : Number.parseInt(match[2], 10);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= size ||
      end < start
    ) {
      return 'invalid';
    }
    end = Math.min(end, size - 1);
  }
  return { start, end };
}

function isSynthesisError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /tts|speech|synthes/i.test(message);
}

function isAudioTooLargeError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /size limit/i.test(message);
}

export interface AudioOverviewHandlers {
  list: (req: ServerRequest, res: Response) => Promise<Response>;
  get: (req: ServerRequest, res: Response) => Promise<Response>;
  create: (req: ServerRequest, res: Response) => Promise<Response>;
  remove: (req: ServerRequest, res: Response) => Promise<Response>;
  regenerate: (req: ServerRequest, res: Response) => Promise<Response>;
  stream: (req: ServerRequest, res: Response) => Promise<Response>;
  download: (req: ServerRequest, res: Response) => Promise<Response>;
}

/**
 * Express handlers for Audio Overviews: list/get/create/delete/regenerate plus
 * range-aware stream and download. All generation runs through injected LLM and
 * TTS collaborators; persistence is delegated to the data-schema methods.
 */
export function createAudioOverviewHandlers(
  deps: AudioOverviewHandlersDeps,
): AudioOverviewHandlers {
  async function resolveSource(
    userId: string,
    sourceType: AudioOverviewSourceType,
    sourceId: string | null,
    text: string,
    title: string | undefined,
  ): Promise<ParseResult<AudioOverviewSourceInput>> {
    if (sourceType === 'paste') {
      const sourceTitle = title || derivePasteTitle(text);
      return {
        ok: true,
        value: {
          title: sourceTitle,
          documents: [{ title: 'Pasted text', text }],
        },
      };
    }
    const loader = selectSourceLoader(deps, sourceType);
    if (!loader) {
      return { ok: false, message: 'Source resolution is not configured' };
    }
    try {
      const source = await loader(userId, sourceId as string);
      if (!source) {
        return { ok: false, message: 'Source not found' };
      }
      return { ok: true, value: source };
    } catch (error) {
      logger.error('[audioOverview] source resolution failed:', error);
      return { ok: false, message: 'Failed to resolve source' };
    }
  }

  async function buildOverview(
    input: {
      userId: string;
      source: AudioOverviewSourceInput;
      sourceType: AudioOverviewSourceType;
      sourceId: string | null;
      style: AudioOverviewStyle;
      length: AudioOverviewLength;
      language: string;
      title?: string;
    },
    signal?: AbortSignal,
  ): Promise<{
    script: AudioOverviewScript;
    audio: Awaited<ReturnType<typeof synthesizeAudioOverview>>;
    sourceText: string;
  }> {
    const normalized = normalizeAudioOverviewSource(input.source);
    if (normalized.documents.length === 0) {
      throw new EmptySourceError();
    }
    const script = await generateAudioOverviewScript(
      {
        source: input.source,
        style: input.style,
        length: input.length,
        language: input.language,
        title: input.title,
      },
      {
        llm: deps.llm,
        llmTimeoutMs: deps.llmTimeoutMs,
        signal,
      },
    );
    const audio = await synthesizeAudioOverview(script, {
      synthesize: deps.synthesize,
      silentFallback: deps.silentFallback ?? true,
      signal,
    });
    return { script, audio, sourceText: combinedSourceText(input.source) };
  }

  async function list(req: ServerRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const query = (req.query ?? {}) as Record<string, unknown>;
    const rawLimit = Number(query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : undefined;
    try {
      const docs = await deps.listAudioOverviews(userId, { limit });
      return res.status(200).json({ overviews: docs.map(toAudioOverviewView) });
    } catch (error) {
      logger.error('[audioOverview] list failed:', error);
      return res.status(500).json({ error: 'Failed to list audio overviews' });
    }
  }

  async function get(req: ServerRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { overviewId } = getParams(req);
    if (!overviewId) {
      return res.status(404).json({ error: 'Audio overview not found' });
    }
    try {
      const doc = await deps.getAudioOverview(userId, overviewId);
      if (!doc) {
        return res.status(404).json({ error: 'Audio overview not found' });
      }
      return res.status(200).json(toAudioOverviewView(doc));
    } catch (error) {
      logger.error('[audioOverview] get failed:', error);
      return res.status(500).json({ error: 'Failed to read audio overview' });
    }
  }

  async function create(req: ServerRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const parsed = parseCreateInput(getBody(req));
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.message });
    }
    const input = parsed.value;
    const sourceResult = await resolveSource(
      userId,
      input.sourceType,
      input.sourceId,
      input.text,
      input.title,
    );
    if (!sourceResult.ok) {
      return res
        .status(sourceErrorStatus(sourceResult.message))
        .json({ error: sourceResult.message });
    }

    try {
      const { script, audio, sourceText } = await buildOverview({
        userId,
        source: sourceResult.value,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        style: input.style,
        length: input.length,
        language: input.language,
        title: input.title,
      });
      const record: AudioOverviewCreateRecord = {
        user: userId,
        title: script.title,
        description: script.description,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceTitle: sourceResult.value.title,
        sourceText,
        style: input.style,
        length: input.length,
        language: script.language,
        status: 'ready',
        segments: audio.segments,
        sources: script.sources,
        transcript: transcriptFromSegments(script),
        audio: audio.buffer,
        audioMime: audio.mime,
        audioSize: audio.buffer.length,
        audioDurationMs: audio.durationMs,
        audioEngine: audio.engine,
        scriptEngine: script.engine,
        error: null,
      };
      const created = await deps.createAudioOverview(record);
      return res.status(201).json(toAudioOverviewView(created));
    } catch (error) {
      if (error instanceof EmptySourceError) {
        return res.status(400).json({ error: 'Source has no readable text' });
      }
      logger.error('[audioOverview] create failed:', error);
      if (isAudioTooLargeError(error)) {
        return res.status(413).json({ error: 'Audio overview is too large' });
      }
      if (isSynthesisError(error)) {
        return res.status(502).json({ error: 'Speech synthesis failed' });
      }
      return res.status(500).json({ error: 'Failed to create audio overview' });
    }
  }

  async function remove(req: ServerRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { overviewId } = getParams(req);
    if (!overviewId) {
      return res.status(404).json({ error: 'Audio overview not found' });
    }
    try {
      const deleted = await deps.deleteAudioOverview(userId, overviewId);
      if (!deleted) {
        return res.status(404).json({ error: 'Audio overview not found' });
      }
      return res.status(200).json({ deleted: true });
    } catch (error) {
      logger.error('[audioOverview] delete failed:', error);
      return res.status(500).json({ error: 'Failed to delete audio overview' });
    }
  }

  async function regenerate(req: ServerRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { overviewId } = getParams(req);
    if (!overviewId) {
      return res.status(404).json({ error: 'Audio overview not found' });
    }
    const parsed = parseRegenerateInput(getBody(req));
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.message });
    }
    const options = parsed.value;
    try {
      const existing = await deps.getAudioOverview(userId, overviewId);
      if (!existing) {
        return res.status(404).json({ error: 'Audio overview not found' });
      }

      let source: AudioOverviewSourceInput | null = null;
      if (existing.sourceType === 'paste') {
        const text = options.text || existing.sourceText || '';
        if (text.trim()) {
          source = {
            title: existing.sourceTitle || existing.title,
            documents: [{ title: 'Pasted text', text }],
          };
        }
      } else if (existing.sourceId) {
        const loader = selectSourceLoader(deps, existing.sourceType);
        if (loader) {
          try {
            source = await loader(userId, existing.sourceId);
          } catch (error) {
            logger.warn('[audioOverview] regenerate source refresh failed:', error);
          }
        }
      }
      if (!source && existing.sourceText && existing.sourceText.trim()) {
        source = {
          title: existing.sourceTitle || existing.title,
          documents: [{ title: existing.sourceTitle || 'Source', text: existing.sourceText }],
        };
      }
      if (!source) {
        return res.status(400).json({ error: 'Original source is no longer available' });
      }

      const style = options.style ?? existing.style;
      const length = options.length ?? existing.length;
      const language = options.language ?? existing.language;
      const { script, audio, sourceText } = await buildOverview({
        userId,
        source,
        sourceType: existing.sourceType,
        sourceId: existing.sourceId ?? null,
        style,
        length,
        language,
        title: options.title,
      });
      const patch: AudioOverviewUpdateRecord = {
        title: script.title,
        description: script.description,
        sourceTitle: source.title,
        sourceText,
        style,
        length,
        language: script.language,
        status: 'ready',
        segments: audio.segments,
        sources: script.sources,
        transcript: transcriptFromSegments(script),
        audio: audio.buffer,
        audioMime: audio.mime,
        audioSize: audio.buffer.length,
        audioDurationMs: audio.durationMs,
        audioEngine: audio.engine,
        scriptEngine: script.engine,
        error: null,
      };
      const updated = await deps.updateAudioOverview(userId, overviewId, patch);
      if (!updated) {
        return res.status(404).json({ error: 'Audio overview not found' });
      }
      return res.status(200).json(toAudioOverviewView(updated));
    } catch (error) {
      if (error instanceof EmptySourceError) {
        return res.status(400).json({ error: 'Source has no readable text' });
      }
      logger.error('[audioOverview] regenerate failed:', error);
      if (isAudioTooLargeError(error)) {
        return res.status(413).json({ error: 'Audio overview is too large' });
      }
      if (isSynthesisError(error)) {
        return res.status(502).json({ error: 'Speech synthesis failed' });
      }
      return res.status(500).json({ error: 'Failed to regenerate audio overview' });
    }
  }

  async function stream(req: ServerRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { overviewId } = getParams(req);
    if (!overviewId) {
      return res.status(404).json({ error: 'Audio overview not found' });
    }
    try {
      const audio = await deps.getAudioOverviewAudio(userId, overviewId);
      if (!audio) {
        return res.status(404).json({ error: 'Audio overview not found' });
      }
      const buffer = audio.buffer;
      const size = buffer.length;
      const headers = req.headers ?? {};
      const rangeHeader = typeof headers.range === 'string' ? headers.range : undefined;
      res.setHeader('Content-Type', audio.mime || 'audio/wav');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, no-store');
      const parsedRange = parseRangeHeader(rangeHeader, size);
      if (parsedRange === 'invalid') {
        res.setHeader('Content-Range', `bytes */${size}`);
        return res.status(416).end();
      }
      if (parsedRange) {
        const chunk = buffer.subarray(parsedRange.start, parsedRange.end + 1);
        res.setHeader('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${size}`);
        res.setHeader('Content-Length', String(chunk.length));
        return res.status(206).end(chunk);
      }
      res.setHeader('Content-Length', String(size));
      return res.status(200).end(buffer);
    } catch (error) {
      logger.error('[audioOverview] stream failed:', error);
      return res.status(500).json({ error: 'Failed to read audio overview' });
    }
  }

  async function download(req: ServerRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { overviewId } = getParams(req);
    if (!overviewId) {
      return res.status(404).json({ error: 'Audio overview not found' });
    }
    try {
      const audio = await deps.getAudioOverviewAudio(userId, overviewId);
      if (!audio) {
        return res.status(404).json({ error: 'Audio overview not found' });
      }
      const filename = safeDownloadFilename(audio.title, audio.mime);
      res.setHeader('Content-Type', audio.mime || 'audio/wav');
      res.setHeader('Content-Length', String(audio.buffer.length));
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).end(audio.buffer);
    } catch (error) {
      logger.error('[audioOverview] download failed:', error);
      return res.status(500).json({ error: 'Failed to download audio overview' });
    }
  }

  return { list, get, create, remove, regenerate, stream, download };
}

class EmptySourceError extends Error {
  constructor() {
    super('Source material is empty');
    this.name = 'EmptySourceError';
  }
}
