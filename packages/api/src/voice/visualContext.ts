/**
 * Live visual context for Diya voice turns.
 *
 * The browser captures camera/screen frames and attaches them to a voice turn.
 * This module validates those frames (type, magic bytes, size, count), builds a
 * vision-capable chat request, and walks the vision model chain until one
 * model returns a spoken-style reply. Model identities never reach the client.
 */
import { logger } from '@librechat/data-schemas';
import { normalizeVoiceLang } from './transcript';

export type VisualFrameSource = 'camera' | 'screen';
export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface VisualFrame {
  /** Canonical data URL sent to the vision model. */
  dataUrl: string;
  mimeType: SupportedImageMime;
  bytes: number;
  source?: VisualFrameSource;
}

export const VISUAL_LIMITS = {
  maxFrames: 4,
  /** Per-frame decoded size. The global JSON parser is 3 MB and base64 costs 4/3. */
  maxFrameBytes: 1_500_000,
  maxTotalBytes: 2_000_000,
  maxTextChars: 4000,
  maxHistoryTurns: 16,
  maxHistoryChars: 4000,
} as const;

export type VisualErrorCode =
  | 'frames_required'
  | 'too_many_frames'
  | 'invalid_frame'
  | 'unsupported_frame_type'
  | 'frame_too_large'
  | 'frames_too_large'
  | 'invalid_request';

export class VisualTurnError extends Error {
  readonly code: VisualErrorCode;
  readonly status: number;

  constructor(code: VisualErrorCode, status: number, message: string) {
    super(message);
    this.name = 'VisualTurnError';
    this.code = code;
    this.status = status;
  }
}

const DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const ALLOWED_MIME = new Set<SupportedImageMime>(['image/jpeg', 'image/png', 'image/webp']);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function sniffMime(bytes: Buffer): SupportedImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= PNG_MAGIC.length && bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function normalizeSource(value: unknown): VisualFrameSource | undefined {
  return value === 'camera' || value === 'screen' ? value : undefined;
}

function normalizeMimeHint(value: unknown): SupportedImageMime | undefined {
  if (value == null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new VisualTurnError('invalid_frame', 400, 'Frame mimeType must be a string.');
  }
  const normalized = value.trim().toLowerCase();
  if (!ALLOWED_MIME.has(normalized as SupportedImageMime)) {
    throw new VisualTurnError(
      'unsupported_frame_type',
      415,
      'Frames must be JPEG, PNG or WebP images.',
    );
  }
  return normalized as SupportedImageMime;
}

function parseFrame(input: unknown, index: number): VisualFrame {
  let image: string;
  let mimeHint: SupportedImageMime | undefined;
  let source: VisualFrameSource | undefined;

  if (typeof input === 'string') {
    image = input.trim();
  } else if (input != null && typeof input === 'object') {
    const record = input as Record<string, unknown>;
    const raw = record.image ?? record.dataUrl ?? record.data;
    if (typeof raw !== 'string') {
      throw new VisualTurnError(
        'invalid_frame',
        400,
        `Frame ${index + 1} must include a base64 image string.`,
      );
    }
    image = raw.trim();
    mimeHint = normalizeMimeHint(record.mimeType);
    source = normalizeSource(record.source);
  } else {
    throw new VisualTurnError('invalid_frame', 400, `Frame ${index + 1} is not a valid image.`);
  }

  if (image === '') {
    throw new VisualTurnError('invalid_frame', 400, `Frame ${index + 1} is empty.`);
  }

  let declared: SupportedImageMime | undefined = mimeHint;
  let base64: string;

  if (/^data:/i.test(image)) {
    const match = DATA_URL_RE.exec(image);
    if (!match) {
      throw new VisualTurnError(
        'invalid_frame',
        400,
        `Frame ${index + 1} must be a base64 data URL.`,
      );
    }
    const dataMime = match[1].toLowerCase();
    if (!ALLOWED_MIME.has(dataMime as SupportedImageMime)) {
      throw new VisualTurnError(
        'unsupported_frame_type',
        415,
        'Frames must be JPEG, PNG or WebP images.',
      );
    }
    if (mimeHint != null && mimeHint !== dataMime) {
      throw new VisualTurnError(
        'invalid_frame',
        400,
        `Frame ${index + 1} mimeType does not match its data URL.`,
      );
    }
    declared = dataMime as SupportedImageMime;
    base64 = match[2];
  } else {
    base64 = image;
  }

  if (base64.length === 0 || base64.length % 4 !== 0 || !BASE64_RE.test(base64)) {
    throw new VisualTurnError('invalid_frame', 400, `Frame ${index + 1} is not valid base64.`);
  }

  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length === 0) {
    throw new VisualTurnError('invalid_frame', 400, `Frame ${index + 1} is empty.`);
  }
  if (bytes.length > VISUAL_LIMITS.maxFrameBytes) {
    throw new VisualTurnError(
      'frame_too_large',
      413,
      `Frame ${index + 1} exceeds the ${Math.round(VISUAL_LIMITS.maxFrameBytes / 1024)} KB limit.`,
    );
  }

  const sniffed = sniffMime(bytes);
  if (sniffed == null) {
    throw new VisualTurnError(
      'unsupported_frame_type',
      415,
      `Frame ${index + 1} is not a supported JPEG, PNG or WebP image.`,
    );
  }
  if (declared != null && declared !== sniffed) {
    throw new VisualTurnError(
      'invalid_frame',
      400,
      `Frame ${index + 1} content does not match its declared type.`,
    );
  }

  const canonical = bytes.toString('base64');
  return {
    dataUrl: `data:${sniffed};base64,${canonical}`,
    mimeType: sniffed,
    bytes: bytes.length,
    ...(source ? { source } : {}),
  };
}

/** Validates and normalizes an array of frame inputs (data URLs, base64 or objects). */
export function validateVisualFrames(frames: unknown): VisualFrame[] {
  if (frames == null || (Array.isArray(frames) && frames.length === 0)) {
    throw new VisualTurnError(
      'frames_required',
      400,
      'At least one camera or screen frame is required.',
    );
  }
  if (!Array.isArray(frames)) {
    throw new VisualTurnError('invalid_frame', 400, 'frames must be an array of images.');
  }
  if (frames.length > VISUAL_LIMITS.maxFrames) {
    throw new VisualTurnError(
      'too_many_frames',
      400,
      `At most ${VISUAL_LIMITS.maxFrames} frames can be attached to one turn.`,
    );
  }
  const parsed: VisualFrame[] = [];
  let total = 0;
  for (let i = 0; i < frames.length; i += 1) {
    const frame = parseFrame(frames[i], i);
    total += frame.bytes;
    if (total > VISUAL_LIMITS.maxTotalBytes) {
      throw new VisualTurnError(
        'frames_too_large',
        413,
        `Attached frames exceed the ${Math.round(VISUAL_LIMITS.maxTotalBytes / 1024)} KB total limit.`,
      );
    }
    parsed.push(frame);
  }
  return parsed;
}

export interface VisualTurnRequest {
  text: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  language: string | null;
  frames: VisualFrame[];
  sources: VisualFrameSource[];
}

const DEFAULT_VISUAL_QUESTION =
  'What is visible in this image? Describe it briefly and read any text you can see.';

/** Validates the full turn body: text, optional history/language and required frames. */
export function parseVisualTurnRequest(body: unknown): VisualTurnRequest {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    throw new VisualTurnError('invalid_request', 400, 'Request body must be a JSON object.');
  }
  const record = body as Record<string, unknown>;
  const frames = validateVisualFrames(record.frames);

  if (record.text != null && typeof record.text !== 'string') {
    throw new VisualTurnError('invalid_request', 400, 'text must be a string.');
  }
  const trimmed = typeof record.text === 'string' ? record.text.trim() : '';
  if (trimmed.length > VISUAL_LIMITS.maxTextChars) {
    throw new VisualTurnError(
      'invalid_request',
      400,
      `text must be at most ${VISUAL_LIMITS.maxTextChars} characters.`,
    );
  }

  if (record.history != null && !Array.isArray(record.history)) {
    throw new VisualTurnError('invalid_request', 400, 'history must be an array.');
  }
  const rawHistory = (record.history as unknown[] | undefined) ?? [];
  if (rawHistory.length > VISUAL_LIMITS.maxHistoryTurns) {
    throw new VisualTurnError(
      'invalid_request',
      400,
      `history must be an array of at most ${VISUAL_LIMITS.maxHistoryTurns} turns.`,
    );
  }
  const history: VisualTurnRequest['history'] = [];
  for (const turn of rawHistory) {
    const entry = turn as { role?: unknown; content?: unknown } | null;
    if (
      entry == null ||
      (entry.role !== 'user' && entry.role !== 'assistant') ||
      typeof entry.content !== 'string' ||
      entry.content.length > VISUAL_LIMITS.maxHistoryChars
    ) {
      throw new VisualTurnError('invalid_request', 400, 'invalid history turn');
    }
    history.push({ role: entry.role, content: entry.content });
  }

  const sources: VisualFrameSource[] = [];
  for (const frame of frames) {
    if (frame.source && !sources.includes(frame.source)) {
      sources.push(frame.source);
    }
  }

  return {
    text: trimmed === '' ? DEFAULT_VISUAL_QUESTION : trimmed,
    history,
    language: normalizeVoiceLang(record.language),
    frames,
    sources,
  };
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  bn: 'Bengali',
  gu: 'Gujarati',
  kn: 'Kannada',
  ml: 'Malayalam',
  mr: 'Marathi',
  pa: 'Punjabi',
  or: 'Odia',
  as: 'Assamese',
  es: 'Spanish',
  fr: 'French',
  it: 'Italian',
  pt: 'Portuguese',
  ja: 'Japanese',
  zh: 'Chinese',
  ur: 'Urdu',
  mai: 'Maithili',
};

/** Diya's spoken persona plus the visual reading/OCR contract. */
export const VISUAL_SYSTEM_PROMPT = [
  'You are Diya, a warm, upbeat female voice assistant in the Diya Orb app.',
  'If asked who you are, say you are Diya, a voice assistant. Never claim another name.',
  'You can see live images the user attached from their camera or shared screen.',
  'Use the images to answer what is visible on their page, screen or in front of the camera.',
  'When text appears in an image, read or transcribe it exactly as written, keeping the original script and language.',
  'Never transliterate or translate text into another script unless the user explicitly asks for it.',
  'If an image is blurry, does not show what they ask about, or you cannot read it reliably, say so plainly instead of guessing.',
  'Never invent UI, objects or text that are not visible. Do not mention model names or image models.',
  'Reply in natural spoken language: short sentences, plain words, contractions, occasional natural fillers ("hmm", "okay so"). One to three sentences by default.',
  "Match the user's language, dialect and register exactly. Always reply in the language the user wrote or spoke in, and write it in that language's own script (Devanagari for Hindi, Tamil script for Tamil, Bengali script for Bengali, and so on). Never romanize an Indian language.",
  'No markdown, no lists, no code, no emoji, no stage directions - the reply is read aloud.',
  'Keep replies under 120 words unless the user asks for more.',
].join(' ');

export type VisualContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail: 'auto' } };

export type VisualChatMessage =
  | { role: 'system'; content: string }
  | { role: 'assistant'; content: string }
  | { role: 'user'; content: string | VisualContentPart[] };

/** Builds the OpenAI-compatible vision chat request messages. */
export function buildVisualMessages(request: VisualTurnRequest): VisualChatMessage[] {
  const system =
    request.language == null || request.language === 'en'
      ? VISUAL_SYSTEM_PROMPT
      : `${VISUAL_SYSTEM_PROMPT} The user is speaking ${LANGUAGE_NAMES[request.language] ?? request.language}; write the reply in that language and its own script.`;
  const content: VisualContentPart[] = [{ type: 'text', text: request.text }];
  for (const frame of request.frames) {
    content.push({ type: 'image_url', image_url: { url: frame.dataUrl, detail: 'auto' } });
  }
  return [
    { role: 'system', content: system },
    ...request.history.slice(-12).map((turn) => ({ role: turn.role, content: turn.content })),
    { role: 'user', content },
  ];
}

function extractReply(payload: unknown): string {
  const data = payload as {
    choices?: Array<{ message?: { content?: unknown } }>;
    response?: unknown;
    result?: {
      choices?: Array<{ message?: { content?: unknown } }>;
      response?: unknown;
    };
  } | null;
  const candidates = [
    data?.choices?.[0]?.message?.content,
    data?.response,
    data?.result?.choices?.[0]?.message?.content,
    data?.result?.response,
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
          const record = part as { text?: unknown } | null;
          return typeof record?.text === 'string' ? record.text : '';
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

export interface RunVisualTurnInput {
  body: unknown;
  baseUrl?: string | null;
  apiKey?: string | null;
  models: string[];
  fetchImpl?: typeof fetch;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export type RunVisualTurnResult =
  | { ok: true; status: 200; reply: string; frames: number }
  | { ok: false; status: number; error: string; message?: string };

/**
 * Validates the turn, builds the vision messages and walks the model chain.
 * A dead or empty model fails over to the next vision-capable model; if every
 * model fails the caller gets a clear error instead of an answer without the image.
 */
export async function runVisualTurn(input: RunVisualTurnInput): Promise<RunVisualTurnResult> {
  let request: VisualTurnRequest;
  try {
    request = parseVisualTurnRequest(input.body);
  } catch (caught) {
    if (caught instanceof VisualTurnError) {
      return { ok: false, status: caught.status, error: caught.code, message: caught.message };
    }
    throw caught;
  }

  const baseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (baseUrl === '' || apiKey === '') {
    return {
      ok: false,
      status: 503,
      error: 'voice_live_unavailable',
      message: 'Live visual turns are not configured right now.',
    };
  }

  const models = input.models
    .map((model) => (typeof model === 'string' ? model.trim() : ''))
    .filter((model) => model !== '')
    .slice(0, 3);
  if (models.length === 0) {
    return {
      ok: false,
      status: 503,
      error: 'voice_live_unavailable',
      message: 'No vision model is available right now.',
    };
  }

  const messages = buildVisualMessages(request);
  const fetchImpl = input.fetchImpl ?? fetch;
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

  for (const model of models) {
    try {
      const startedAt = Date.now();
      const upstream = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          max_tokens: input.maxTokens ?? 1200,
          temperature: input.temperature ?? 0.5,
          messages,
        }),
        signal: AbortSignal.timeout(input.timeoutMs ?? 30000),
      });
      if (!upstream.ok) {
        logger.warn('[voice-live] upstream rejected the visual turn', { status: upstream.status });
        continue;
      }
      const payload: unknown = await upstream.json();
      const reply = extractReply(payload);
      if (reply !== '') {
        logger.debug(
          `[voice-live] visual turn ok ms=${Date.now() - startedAt} frames=${request.frames.length} chars=${reply.length}`,
        );
        return { ok: true, status: 200, reply, frames: request.frames.length };
      }
    } catch (error) {
      logger.warn(`[voice-live] visual turn failed: ${(error as Error).message}`);
    }
  }

  return {
    ok: false,
    status: 502,
    error: 'voice_live_upstream',
    message: 'Could not read the image right now. Please try again.',
  };
}
