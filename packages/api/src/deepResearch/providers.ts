import { logger } from '@librechat/data-schemas';
import type {
  DeepResearchLlmCaller,
  DeepResearchSearchProvider,
  DeepResearchSearchResult,
} from './types';
import { DeepResearchUnsupportedError } from './types';

/** SearXNG results kept per search; the executor applies the same cap. */
export const MAX_SEARXNG_RESULTS = 8;

const DEFAULT_SEARCH_TIMEOUT_MS = 15000;

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export interface SearxngSearchProviderOptions {
  instanceUrl?: string;
  timeoutMs?: number;
  maxResults?: number;
  fetchImpl?: FetchImpl;
}

export interface DeepResearchLlmOptions {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  maxTokens?: number;
  timeoutMs?: number;
  fetchImpl?: FetchImpl;
}

/**
 * Builds a SearXNG JSON search URL from either a `<query>` placeholder URL or
 * a plain base URL. Existing `format=json` is never duplicated.
 */
export function buildSearxngSearchUrl(instanceUrl: string, query: string): string {
  const base = instanceUrl.trim();
  const encodedQuery = encodeURIComponent(query);
  const hasPlaceholder = base.includes('<query>');
  const replaced = hasPlaceholder ? base.split('<query>').join(encodedQuery) : base;
  const hashIndex = replaced.indexOf('#');
  const hash = hashIndex === -1 ? '' : replaced.slice(hashIndex);
  let url = hashIndex === -1 ? replaced : replaced.slice(0, hashIndex);

  if (!hasPlaceholder && !/[?&]q=/.test(url)) {
    url = appendQueryParam(url, `q=${encodedQuery}`);
  }
  if (!/[?&]format=/i.test(url)) {
    url = appendQueryParam(url, 'format=json');
  }
  return `${url}${hash}`;
}

function appendQueryParam(url: string, pair: string): string {
  if (!url.includes('?')) {
    return `${url}?${pair}`;
  }
  if (url.endsWith('?') || url.endsWith('&')) {
    return `${url}${pair}`;
  }
  return `${url}&${pair}`;
}

/**
 * SearXNG-backed search provider for Deep Research. Missing configuration
 * returns no results; transport, status, JSON and timeout failures are logged
 * and degrade to no results so one step can still synthesize what it has.
 * Caller-initiated aborts propagate as AbortError so cancellation stays quiet.
 */
export function createDeepResearchSearchProvider(
  options: SearxngSearchProviderOptions = {},
): DeepResearchSearchProvider {
  const { instanceUrl, fetchImpl, maxResults = MAX_SEARXNG_RESULTS } = options;
  const timeoutMs = options.timeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS;
  const limit = Math.max(0, Math.min(maxResults, MAX_SEARXNG_RESULTS));

  return {
    search: async (query, signal) => {
      if (!instanceUrl || !instanceUrl.trim()) {
        return [];
      }
      const url = buildSearxngSearchUrl(instanceUrl, query);
      let timedOut = false;

      try {
        return await runWithTimeout(
          signal,
          timeoutMs,
          async (requestSignal) => {
            const doFetch = fetchImpl ?? globalThis.fetch;
            const response = await doFetch(url, {
              signal: requestSignal,
              headers: { Accept: 'application/json' },
            });
            if (!response.ok) {
              logger.warn('[deepResearch] SearXNG search failed', { status: response.status });
              return [];
            }
            let payload: unknown;
            try {
              payload = await response.json();
            } catch (error) {
              if (requestSignal.aborted) {
                throw error;
              }
              logger.warn('[deepResearch] SearXNG returned invalid JSON', {
                error: error instanceof Error ? error.message : String(error),
              });
              return [];
            }
            const raw =
              payload != null && typeof payload === 'object'
                ? (payload as { results?: unknown }).results
                : undefined;
            return normalizeSearxngResults(raw, limit);
          },
          () => {
            timedOut = true;
          },
        );
      } catch (error) {
        if (signal.aborted) {
          throw abortError();
        }
        if (timedOut || error instanceof RequestTimeoutError) {
          logger.warn('[deepResearch] SearXNG search timed out', { timeoutMs });
          return [];
        }
        if (isAbortError(error)) {
          logger.warn('[deepResearch] SearXNG search aborted');
          return [];
        }
        logger.warn('[deepResearch] SearXNG search error', {
          error: error instanceof Error ? error.message : String(error),
        });
        return [];
      }
    },
  };
}

function normalizeSearxngResults(raw: unknown, limit: number): DeepResearchSearchResult[] {
  if (!Array.isArray(raw) || limit === 0) {
    return [];
  }
  const results: DeepResearchSearchResult[] = [];
  for (const entry of raw) {
    if (results.length >= limit) {
      break;
    }
    if (entry == null || typeof entry !== 'object') {
      continue;
    }
    const item = entry as Record<string, unknown>;
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    const rawTitle = typeof item.title === 'string' ? item.title.trim() : '';
    const title = rawTitle || url;
    if (!title) {
      continue;
    }
    let rawSnippet = '';
    if (typeof item.content === 'string') {
      rawSnippet = item.content;
    } else if (typeof item.snippet === 'string') {
      rawSnippet = item.snippet;
    }
    const snippet = rawSnippet.trim();
    results.push({
      title,
      ...(url ? { url } : {}),
      ...(snippet ? { snippet } : {}),
    });
  }
  return results;
}

/**
 * Opraiz-gateway-backed LLM caller for Deep Research. Missing configuration
 * throws a typed unsupported error so the executor/handlers can degrade or
 * report a clear message instead of crashing.
 */
export function createDeepResearchLlm(options: DeepResearchLlmOptions = {}): DeepResearchLlmCaller {
  const { baseUrl, apiKey, model, fetchImpl } = options;
  const maxTokens = options.maxTokens ?? 4000;
  const timeoutMs = options.timeoutMs ?? 0;

  return {
    complete: async (prompt, signal) => {
      if (!baseUrl || !baseUrl.trim() || !apiKey || !apiKey.trim() || !model) {
        throw new DeepResearchUnsupportedError('Deep Research model is not configured');
      }
      const endpoint = `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;
      let timedOut = false;
      try {
        return await runWithTimeout(
          signal,
          timeoutMs,
          async (requestSignal) => {
            const doFetch = fetchImpl ?? globalThis.fetch;
            const response = await doFetch(endpoint, {
              method: 'POST',
              signal: requestSignal,
              headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                model,
                messages: [{ role: 'user', content: prompt }],
                max_tokens: maxTokens,
              }),
            });
            if (!response.ok) {
              throw new Error(`Deep research LLM request failed (${response.status})`);
            }
            let payload: unknown;
            try {
              payload = await response.json();
            } catch {
              throw new Error('Deep research LLM returned invalid JSON');
            }
            const content = (
              payload as { choices?: Array<{ message?: { content?: unknown } }> } | null
            )?.choices?.[0]?.message?.content;
            return typeof content === 'string' ? content : '';
          },
          () => {
            timedOut = true;
          },
        );
      } catch (error) {
        if (signal.aborted) {
          throw abortError();
        }
        if (timedOut || error instanceof RequestTimeoutError) {
          throw new Error('Deep research LLM request timed out');
        }
        throw error;
      }
    },
  };
}

class RequestTimeoutError extends Error {
  constructor() {
    super('Request timed out');
    this.name = 'TimeoutError';
  }
}

/**
 * Runs `run` with a combined signal that aborts on the caller signal or the
 * timeout, racing the promise so a fetch implementation that ignores signals
 * still cannot hang the request.
 */
async function runWithTimeout<T>(
  externalSignal: AbortSignal,
  timeoutMs: number,
  run: (requestSignal: AbortSignal) => Promise<T>,
  onTimeout?: () => void,
): Promise<T> {
  if (externalSignal.aborted) {
    throw abortError();
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onExternalAbort: (() => void) | undefined;

  const abortPromise = new Promise<never>((_resolve, reject) => {
    onExternalAbort = () => {
      controller.abort();
      reject(abortError());
    };
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  });

  const timeoutPromise =
    timeoutMs > 0
      ? new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            onTimeout?.();
            reject(new RequestTimeoutError());
            controller.abort();
          }, timeoutMs);
        })
      : null;

  try {
    return await Promise.race([
      run(controller.signal),
      abortPromise,
      ...(timeoutPromise ? [timeoutPromise] : []),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function abortError(): Error {
  const error = new Error('Deep research run aborted');
  error.name = 'AbortError';
  return error;
}
