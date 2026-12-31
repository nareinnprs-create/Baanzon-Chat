/**
 * Bhashini (ULCA) adapters for ASR and TTS.
 *
 * The only stack we found that covers exactly the 22 scheduled languages: MMS
 * has no TTS checkpoint for nine of them (ne, sa, kok, ks, sd, doi, mni, brx,
 * sat) and Cloudflare's Nova-3 proxy forces Indic audio into Hindi script.
 *
 * Every Bhashini request is a pair: a pipeline-config call returns the
 * inference endpoint, its key and the serviceId per task; the inference call
 * sends the audio or text to that endpoint. The config is cached per
 * language+task set because it changes only when the platform redeploys.
 *
 * Credentials come from the operator (`BHASHINI_USER_ID`,
 * `BHASHINI_ULCA_API_KEY`, `BHASHINI_PIPELINE_ID`); nothing here reads env.
 */
import { linkAbortSignal, VoiceProviderError } from './liveness';

const ULCA_BASE = 'https://meity-auth.ulcacontrib.org';
const PIPELINE_PATH = '/ulca/apis/v0/model/getModelsPipeline';

/** How long a resolved pipeline config is trusted before re-resolving. */
export const BHASHINI_PIPELINE_TTL_MS = 10 * 60_000;
/** How long a failed pipeline resolve is remembered to avoid hammering ULCA. */
export const BHASHINI_PIPELINE_NEGATIVE_TTL_MS = 30_000;
const PIPELINE_TIMEOUT_MS = 20_000;
const INFERENCE_TIMEOUT_MS = 45_000;

export type BhashiniTask = 'asr' | 'tts';

export interface BhashiniCredentials {
  userId: string;
  ulcaApiKey: string;
  pipelineId: string;
}

export interface BhashiniPipeline {
  callbackUrl: string;
  authName: string;
  authValue: string;
  serviceIds: Partial<Record<BhashiniTask, string>>;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type ErrorObserver = (error: VoiceProviderError) => void;

const ENV_KEYS = ['BHASHINI_USER_ID', 'BHASHINI_ULCA_API_KEY', 'BHASHINI_PIPELINE_ID'] as const;

/** Credentials from the environment, or null when any required key is missing. */
export function getBhashiniCredentials(
  env: NodeJS.ProcessEnv = process.env,
): BhashiniCredentials | null {
  const userId = String(env.BHASHINI_USER_ID ?? '').trim();
  const ulcaApiKey = String(env.BHASHINI_ULCA_API_KEY ?? '').trim();
  const pipelineId = String(env.BHASHINI_PIPELINE_ID ?? '').trim();
  if (!userId || !ulcaApiKey || !pipelineId) {
    return null;
  }
  return { userId, ulcaApiKey, pipelineId };
}

/** Fail-closed configuration status for routes and operators. */
export function getBhashiniStatus(env: NodeJS.ProcessEnv = process.env): {
  configured: boolean;
  missing: string[];
} {
  const missing = ENV_KEYS.filter((key) => !String(env[key] ?? '').trim());
  return { configured: missing.length === 0, missing };
}

export function isBhashiniConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getBhashiniCredentials(env) != null;
}

/** Response parser, exported for specs. */
export function parsePipelineResponse(payload: unknown): BhashiniPipeline | null {
  const body = payload as {
    pipelineInferenceAPIEndPoint?: {
      callbackUrl?: unknown;
      inferenceApiKey?: { name?: unknown; value?: unknown };
    };
    pipelineResponseConfig?: Array<{ taskType?: unknown; config?: Array<{ serviceId?: unknown }> }>;
  };
  const endpoint = body?.pipelineInferenceAPIEndPoint;
  const callbackUrl = typeof endpoint?.callbackUrl === 'string' ? endpoint.callbackUrl : '';
  const authName =
    typeof endpoint?.inferenceApiKey?.name === 'string' ? endpoint.inferenceApiKey.name : '';
  const authValue =
    typeof endpoint?.inferenceApiKey?.value === 'string' ? endpoint.inferenceApiKey.value : '';
  if (!callbackUrl || !authValue) {
    return null;
  }
  const serviceIds: Partial<Record<BhashiniTask, string>> = {};
  for (const entry of body?.pipelineResponseConfig ?? []) {
    const task = entry?.taskType;
    const serviceId = entry?.config?.[0]?.serviceId;
    if ((task === 'asr' || task === 'tts') && typeof serviceId === 'string') {
      serviceIds[task] = serviceId;
    }
  }
  return { callbackUrl, authName: authName || 'Authorization', authValue, serviceIds };
}

function providerError(
  err: unknown,
  link: ReturnType<typeof linkAbortSignal>,
  timeoutMs: number,
  label: string,
  parent?: AbortSignal,
): VoiceProviderError {
  if (link.timedOut()) {
    return new VoiceProviderError('timeout', `${label} timed out after ${timeoutMs}ms`);
  }
  if (parent?.aborted) {
    return new VoiceProviderError('aborted', `${label} aborted`);
  }
  return new VoiceProviderError('network', (err as Error)?.message || `${label} failed`);
}

/** Resolves the inference endpoint and service ids for one language. */
export async function resolveBhashiniPipeline(opts: {
  credentials: BhashiniCredentials;
  tasks: BhashiniTask[];
  language: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
  onError?: ErrorObserver;
}): Promise<BhashiniPipeline | null> {
  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? PIPELINE_TIMEOUT_MS;
  const link = linkAbortSignal(timeoutMs, opts.signal);
  const body = {
    pipelineTasks: opts.tasks.map((taskType) => ({
      taskType,
      config: { language: { sourceLanguage: opts.language } },
    })),
    pipelineRequestConfig: { pipelineId: opts.credentials.pipelineId },
  };
  try {
    const response = await doFetch(`${ULCA_BASE}${PIPELINE_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        userID: opts.credentials.userId,
        ulcaApiKey: opts.credentials.ulcaApiKey,
      },
      body: JSON.stringify(body),
      signal: link.signal,
    });
    if (!response.ok) {
      opts.onError?.(
        new VoiceProviderError('http', `Bhashini pipeline failed: ${response.status}`, {
          status: response.status,
        }),
      );
      return null;
    }
    return parsePipelineResponse(await response.json());
  } catch (err) {
    opts.onError?.(providerError(err, link, timeoutMs, 'Bhashini pipeline', opts.signal));
    return null;
  } finally {
    link.cleanup();
  }
}

/** Transcript from an inference response, exported for specs. */
export function parseAsrResponse(payload: unknown): string | null {
  const body = payload as {
    pipelineResponse?: Array<{ taskType?: unknown; output?: Array<{ source?: unknown }> }>;
  };
  for (const entry of body?.pipelineResponse ?? []) {
    if (entry?.taskType !== 'asr') {
      continue;
    }
    const source = entry.output?.[0]?.source;
    if (typeof source === 'string') {
      return source.trim();
    }
  }
  return null;
}

/** WAV bytes from an inference response, exported for specs. */
export function parseTtsResponse(payload: unknown): Buffer | null {
  const body = payload as {
    pipelineResponse?: Array<{ taskType?: unknown; audio?: Array<{ audioContent?: unknown }> }>;
  };
  for (const entry of body?.pipelineResponse ?? []) {
    if (entry?.taskType !== 'tts') {
      continue;
    }
    const encoded = entry.audio?.[0]?.audioContent;
    if (typeof encoded === 'string' && encoded.length > 0) {
      return Buffer.from(encoded, 'base64');
    }
  }
  return null;
}

/** Speech in: WAV bytes -> transcript in the requested language. */
export async function bhashiniAsr(opts: {
  pipeline: BhashiniPipeline;
  audio: Buffer;
  language: string;
  sampleRate?: number;
  audioFormat?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
  onError?: ErrorObserver;
}): Promise<string | null> {
  const serviceId = opts.pipeline.serviceIds.asr;
  if (!serviceId) {
    return null;
  }
  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? INFERENCE_TIMEOUT_MS;
  const link = linkAbortSignal(timeoutMs, opts.signal);
  try {
    const response = await doFetch(opts.pipeline.callbackUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [opts.pipeline.authName]: opts.pipeline.authValue,
      },
      body: JSON.stringify({
        pipelineTasks: [
          {
            taskType: 'asr',
            config: {
              language: { sourceLanguage: opts.language },
              serviceId,
              audioFormat: opts.audioFormat ?? 'wav',
              samplingRate: opts.sampleRate ?? 16000,
            },
          },
        ],
        inputData: { audio: [{ audioContent: opts.audio.toString('base64') }] },
      }),
      signal: link.signal,
    });
    if (!response.ok) {
      opts.onError?.(
        new VoiceProviderError('http', `Bhashini speech recognition failed: ${response.status}`, {
          status: response.status,
        }),
      );
      return null;
    }
    return parseAsrResponse(await response.json());
  } catch (err) {
    opts.onError?.(providerError(err, link, timeoutMs, 'Bhashini speech recognition', opts.signal));
    return null;
  } finally {
    link.cleanup();
  }
}

/** Speech out: text -> WAV bytes in the requested language. */
export async function bhashiniTts(opts: {
  pipeline: BhashiniPipeline;
  text: string;
  language: string;
  gender?: 'female' | 'male';
  sampleRate?: number;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
  onError?: ErrorObserver;
}): Promise<Buffer | null> {
  const serviceId = opts.pipeline.serviceIds.tts;
  if (!serviceId) {
    return null;
  }
  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? INFERENCE_TIMEOUT_MS;
  const link = linkAbortSignal(timeoutMs, opts.signal);
  try {
    const response = await doFetch(opts.pipeline.callbackUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [opts.pipeline.authName]: opts.pipeline.authValue,
      },
      body: JSON.stringify({
        pipelineTasks: [
          {
            taskType: 'tts',
            config: {
              language: { sourceLanguage: opts.language },
              serviceId,
              gender: opts.gender ?? 'female',
              samplingRate: opts.sampleRate ?? 22050,
            },
          },
        ],
        inputData: { input: [{ source: opts.text }] },
      }),
      signal: link.signal,
    });
    if (!response.ok) {
      opts.onError?.(
        new VoiceProviderError('http', `Bhashini speech synthesis failed: ${response.status}`, {
          status: response.status,
        }),
      );
      return null;
    }
    return parseTtsResponse(await response.json());
  } catch (err) {
    opts.onError?.(providerError(err, link, timeoutMs, 'Bhashini speech synthesis', opts.signal));
    return null;
  } finally {
    link.cleanup();
  }
}

/* ------------------------------------------------------------------ */
/* Env-gated high-level adapters with per-language pipeline caching     */
/* ------------------------------------------------------------------ */

interface PipelineCacheEntry {
  pipeline: BhashiniPipeline;
  expiresAt: number;
}
interface NegativeCacheEntry {
  expiresAt: number;
}

const pipelineCache = new Map<string, PipelineCacheEntry>();
const pipelineNegativeCache = new Map<string, NegativeCacheEntry>();
const pipelineInFlight = new Map<string, Promise<BhashiniPipeline | null>>();

/** Test helper: clears the process-local pipeline cache (positive, negative and in-flight). */
export function resetBhashiniPipelineCache(): void {
  pipelineCache.clear();
  pipelineNegativeCache.clear();
  pipelineInFlight.clear();
}

function cacheKey(
  credentials: BhashiniCredentials,
  tasks: BhashiniTask[],
  language: string,
): string {
  return [
    credentials.userId,
    credentials.ulcaApiKey,
    credentials.pipelineId,
    language,
    [...tasks].sort().join(','),
  ].join('|');
}

async function resolveCachedPipeline(opts: {
  credentials: BhashiniCredentials;
  tasks: BhashiniTask[];
  language: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
  onError?: ErrorObserver;
}): Promise<BhashiniPipeline | null> {
  const key = cacheKey(opts.credentials, opts.tasks, opts.language);
  const now = Date.now();
  const cached = pipelineCache.get(key);
  if (cached) {
    if (cached.expiresAt > now) {
      return cached.pipeline;
    }
    pipelineCache.delete(key);
  }
  const negative = pipelineNegativeCache.get(key);
  if (negative) {
    if (negative.expiresAt > now) {
      return null;
    }
    pipelineNegativeCache.delete(key);
  }
  const inFlight = pipelineInFlight.get(key);
  if (inFlight) {
    return inFlight;
  }
  const pending = resolveBhashiniPipeline(opts)
    .then((resolved) => {
      const at = Date.now();
      if (resolved) {
        pipelineCache.set(key, { pipeline: resolved, expiresAt: at + BHASHINI_PIPELINE_TTL_MS });
        pipelineNegativeCache.delete(key);
      } else {
        pipelineNegativeCache.set(key, {
          expiresAt: at + BHASHINI_PIPELINE_NEGATIVE_TTL_MS,
        });
      }
      return resolved;
    })
    .finally(() => {
      pipelineInFlight.delete(key);
    });
  pipelineInFlight.set(key, pending);
  return pending;
}

function normalizeLanguage(value: string): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
}

export type BhashiniFailureCode = 'unconfigured' | 'provider_failed' | 'timeout';

export type BhashiniSttResult =
  | { ok: true; text: string; language: string }
  | { ok: false; code: BhashiniFailureCode; message: string };

/**
 * Speech in through Bhashini ULCA. Fails closed with `unconfigured` when the
 * three Bhashini env vars are missing; never falls back to another provider.
 */
export async function transcribeWithBhashini(opts: {
  audio: Buffer;
  language: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
  audioFormat?: string;
  sampleRate?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<BhashiniSttResult> {
  const env = opts.env ?? process.env;
  const credentials = getBhashiniCredentials(env);
  if (!credentials) {
    const status = getBhashiniStatus(env);
    return {
      ok: false,
      code: 'unconfigured',
      message: `Bhashini speech recognition is not configured. Set ${status.missing.join(', ')}.`,
    };
  }
  const language = normalizeLanguage(opts.language);
  if (!language) {
    return {
      ok: false,
      code: 'provider_failed',
      message: 'A language is required for speech recognition.',
    };
  }
  if (!Buffer.isBuffer(opts.audio) || opts.audio.length === 0) {
    return { ok: false, code: 'provider_failed', message: 'Audio is empty.' };
  }
  let timedOut = false;
  let lastError: VoiceProviderError | null = null;
  const observe: ErrorObserver = (error) => {
    lastError = error;
    if (error.code === 'timeout') {
      timedOut = true;
    }
  };
  const pipeline = await resolveCachedPipeline({
    credentials,
    tasks: ['asr'],
    language,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    onError: observe,
  });
  if (!pipeline || !pipeline.serviceIds.asr) {
    if (timedOut) {
      return {
        ok: false,
        code: 'timeout',
        message: `Bhashini speech recognition timed out for language ${language}.`,
      };
    }
    return {
      ok: false,
      code: 'provider_failed',
      message: `Bhashini pipeline is unavailable for language ${language}.`,
    };
  }
  const text = await bhashiniAsr({
    pipeline,
    audio: opts.audio,
    language,
    sampleRate: opts.sampleRate,
    audioFormat: opts.audioFormat,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    onError: observe,
  });
  if (text == null) {
    if (timedOut) {
      return {
        ok: false,
        code: 'timeout',
        message: `Bhashini speech recognition timed out for language ${language}.`,
      };
    }
    const detail = lastError ? ` ${(lastError as VoiceProviderError).message}.` : '';
    return {
      ok: false,
      code: 'provider_failed',
      message: `Bhashini speech recognition failed.${detail}`,
    };
  }
  return { ok: true, text, language };
}

export type BhashiniTtsResult =
  | { ok: true; buffer: Buffer; mime: 'audio/wav'; engine: 'bhashini' }
  | { ok: false; code: BhashiniFailureCode; message: string };

/**
 * Speech out through Bhashini ULCA. Fails closed with `unconfigured` when the
 * env vars are missing so the TTS ladder can report a clear configuration error.
 */
export async function synthesizeWithBhashini(opts: {
  text: string;
  language: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
  gender?: 'female' | 'male';
  sampleRate?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<BhashiniTtsResult> {
  const env = opts.env ?? process.env;
  const credentials = getBhashiniCredentials(env);
  if (!credentials) {
    const status = getBhashiniStatus(env);
    return {
      ok: false,
      code: 'unconfigured',
      message: `Bhashini speech synthesis is not configured. Set ${status.missing.join(', ')}.`,
    };
  }
  const language = normalizeLanguage(opts.language);
  if (!language) {
    return {
      ok: false,
      code: 'provider_failed',
      message: 'A language is required for speech synthesis.',
    };
  }
  if (!opts.text || !opts.text.trim()) {
    return { ok: false, code: 'provider_failed', message: 'Text is empty.' };
  }
  let timedOut = false;
  let lastError: VoiceProviderError | null = null;
  const observe: ErrorObserver = (error) => {
    lastError = error;
    if (error.code === 'timeout') {
      timedOut = true;
    }
  };
  const pipeline = await resolveCachedPipeline({
    credentials,
    tasks: ['tts'],
    language,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    onError: observe,
  });
  if (!pipeline || !pipeline.serviceIds.tts) {
    if (timedOut) {
      return {
        ok: false,
        code: 'timeout',
        message: `Bhashini speech synthesis timed out for language ${language}.`,
      };
    }
    return {
      ok: false,
      code: 'provider_failed',
      message: `Bhashini pipeline is unavailable for language ${language}.`,
    };
  }
  const audio = await bhashiniTts({
    pipeline,
    text: opts.text,
    language,
    gender: opts.gender,
    sampleRate: opts.sampleRate,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    onError: observe,
  });
  if (!audio || audio.length === 0) {
    if (timedOut) {
      return {
        ok: false,
        code: 'timeout',
        message: `Bhashini speech synthesis timed out for language ${language}.`,
      };
    }
    const detail = lastError ? ` ${(lastError as VoiceProviderError).message}.` : '';
    return {
      ok: false,
      code: 'provider_failed',
      message: `Bhashini speech synthesis failed.${detail}`,
    };
  }
  return { ok: true, buffer: audio, mime: 'audio/wav', engine: 'bhashini' };
}
