/* eslint-disable no-nested-ternary */
import { isIP } from 'node:net';
import { promises as dns } from 'node:dns';
import { logger } from '@librechat/data-schemas';
import type { DeepResearchPageReadResult, DeepResearchPageReader } from './types';
import type { PinnedAddress } from '../protection/pinnedFetch';
import { fetchWithPinnedDns } from '../protection/pinnedFetch';

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;
type ResolveHost = (hostname: string) => Promise<Array<{ address: string; family?: number }>>;

export interface DeepResearchPageReaderOptions {
  /** fastCRW / Firecrawl-compatible base URL; absent uses direct fetch only. */
  crwApiUrl?: string;
  crwApiKey?: string;
  fetchImpl?: FetchImpl;
  resolveHost?: ResolveHost;
  timeoutMs?: number;
  maxBytes?: number;
  maxChars?: number;
  /** Explicitly allow private/loopback targets (tests/local dev only). */
  allowPrivateHosts?: boolean;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 512 * 1024;
const DEFAULT_MAX_CHARS = 6000;
const MAX_REDIRECTS = 2;

function abortError(): Error {
  const error = new Error('Deep research run aborted');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/** True for loopback, private, link-local and metadata targets (fail-closed). */
export function isPrivatePageAddress(address: string): boolean {
  const normalized = String(address ?? '')
    .trim()
    .toLowerCase();
  if (!normalized) {
    return true;
  }
  const withoutZone = normalized.split('%')[0];
  if (isIP(withoutZone) === 4) {
    return isPrivateIpv4(withoutZone);
  }
  if (isIP(withoutZone) === 6) {
    if (withoutZone === '::1' || withoutZone === '::') return true;
    if (withoutZone.startsWith('fc') || withoutZone.startsWith('fd')) return true;
    if (
      withoutZone.startsWith('fe8') ||
      withoutZone.startsWith('fe9') ||
      withoutZone.startsWith('fea') ||
      withoutZone.startsWith('feb')
    ) {
      return true;
    }
    const mapped = withoutZone.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) {
      return isPrivateIpv4(mapped[1]);
    }
    return false;
  }
  return true;
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === 'metadata.google.internal' || host === 'metadata') return true;
  if (isIP(host) !== 0) {
    return isPrivatePageAddress(host);
  }
  return false;
}

async function defaultResolveHost(
  hostname: string,
): Promise<Array<{ address: string; family?: number }>> {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

async function assertSafeUrl(
  rawUrl: string,
  resolveHost: ResolveHost,
  allowPrivateHosts: boolean,
): Promise<{ url: URL; addresses: PinnedAddress[] }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid page URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Page URL must use http or https');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Page URL must not carry credentials');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  const literalFamily = isIP(host);
  if (allowPrivateHosts) {
    return {
      url: parsed,
      addresses: literalFamily !== 0 ? [{ address: host, family: literalFamily }] : [],
    };
  }
  if (isPrivateHostname(host)) {
    throw new Error('Page URL targets a private address');
  }
  if (literalFamily !== 0) {
    return { url: parsed, addresses: [{ address: host, family: literalFamily }] };
  }
  const addresses = await resolveHost(host);
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new Error('Page host could not be resolved');
  }
  if (addresses.some((entry) => isPrivatePageAddress(entry.address))) {
    throw new Error('Page URL resolves to a private address');
  }
  return {
    url: parsed,
    addresses: addresses.map((entry) => ({
      address: entry.address,
      family: entry.family ?? (isIP(entry.address) === 6 ? 6 : 4),
    })),
  };
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function htmlToReadableText(html: string): { title?: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')).trim()
    : undefined;
  const text = decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?(p|div|br|li|tr|h[1-6]|section|article|header|footer)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
  return { ...(title ? { title } : {}), text };
}

function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const body = (response as Response & { body?: ReadableStream<Uint8Array> | null }).body;
  if (!body || typeof body.getReader !== 'function') {
    return response.text().then((text) => text.slice(0, maxBytes));
  }
  return new Promise((resolve, reject) => {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let received = 0;
    let text = '';
    const pump = async (): Promise<void> => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value) continue;
          received += value.byteLength;
          text += decoder.decode(value, { stream: true });
          if (received >= maxBytes) {
            try {
              await reader.cancel();
            } catch {
              // Stream already closed.
            }
            break;
          }
        }
        text += decoder.decode();
        resolve(text.slice(0, maxBytes));
      } catch (error) {
        reject(error);
      }
    };
    void pump();
  });
}

async function runWithTimeout<T>(
  signal: AbortSignal,
  timeoutMs: number,
  run: (requestSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (signal.aborted) {
    throw abortError();
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Page read timed out'));
      }, timeoutMs);
    });
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

function extractCrwText(payload: unknown): { title?: string; text: string } | null {
  if (payload == null || typeof payload !== 'object') {
    return null;
  }
  const raw = payload as Record<string, unknown>;
  if (raw.success === false) {
    return null;
  }
  const data =
    raw.data != null && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : raw;
  const metadata =
    data.metadata != null && typeof data.metadata === 'object'
      ? (data.metadata as Record<string, unknown>)
      : undefined;
  const markdown =
    typeof data.markdown === 'string'
      ? data.markdown
      : typeof data.content === 'string'
        ? data.content
        : typeof data.plainText === 'string'
          ? data.plainText
          : typeof data.text === 'string'
            ? data.text
            : '';
  const text = markdown.trim();
  if (!text) {
    return null;
  }
  const title =
    typeof metadata?.title === 'string' && metadata.title.trim()
      ? metadata.title.trim()
      : undefined;
  return { ...(title ? { title } : {}), text };
}

/**
 * Bounded, SSRF-safe page reader for Deep Research. Uses a configured fastCRW
 * scraper when present, otherwise a direct fetch + readable-text extraction.
 * Every URL (including redirects and CRW targets) is preflighted against
 * private/loopback/link-local addresses; failures return null so a step keeps
 * its search snippets instead of failing.
 */
export function createDeepResearchPageReader(
  options: DeepResearchPageReaderOptions = {},
): DeepResearchPageReader {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  const allowPrivateHosts = options.allowPrivateHosts === true;
  const resolveHost = options.resolveHost ?? defaultResolveHost;
  /** Injected fetch is for tests/trusted callers; production uses pinned DNS. */
  const injectedFetch = options.fetchImpl;
  const doFetch: FetchImpl = injectedFetch ?? ((input, init) => fetch(input, init));
  const crwBase = (options.crwApiUrl ?? '').trim().replace(/\/+$/, '');
  const crwKey = (options.crwApiKey ?? '').trim();

  const readViaCrw = async (
    url: URL,
    signal: AbortSignal,
  ): Promise<DeepResearchPageReadResult | null> => {
    if (!crwBase) {
      return null;
    }
    const endpoint = crwBase.endsWith('/v1/scrape') ? crwBase : `${crwBase}/v1/scrape`;
    const response = await doFetch(endpoint, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(crwKey ? { Authorization: `Bearer ${crwKey}` } : {}),
      },
      body: JSON.stringify({
        url: url.toString(),
        formats: ['markdown'],
        onlyMainContent: true,
        timeout: timeoutMs,
      }),
    });
    if (!response.ok) {
      return null;
    }
    const payload = await response.json().catch(() => null);
    const extracted = extractCrwText(payload);
    if (!extracted) {
      return null;
    }
    return {
      ...(extracted.title ? { title: extracted.title } : {}),
      text: extracted.text.slice(0, maxChars),
    };
  };

  const readDirect = async (
    initialUrl: URL,
    initialAddresses: PinnedAddress[],
    signal: AbortSignal,
  ): Promise<DeepResearchPageReadResult | null> => {
    let current = initialUrl;
    let currentAddresses = initialAddresses;
    const headers = {
      Accept: 'text/html, text/plain;q=0.9, text/markdown;q=0.8',
      'User-Agent': 'BaanzonDeepResearch/1.0 (+https://baanzon.com)',
    };
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = injectedFetch
        ? await injectedFetch(current.toString(), {
            method: 'GET',
            redirect: 'manual',
            signal,
            headers,
          })
        : currentAddresses.length > 0
          ? await fetchWithPinnedDns(
              current.toString(),
              { method: 'GET', signal, headers },
              currentAddresses,
            )
          : await doFetch(current.toString(), {
              method: 'GET',
              redirect: 'manual',
              signal,
              headers,
            });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          return null;
        }
        const next = new URL(location, current);
        const safe = await assertSafeUrl(next.toString(), resolveHost, allowPrivateHosts);
        current = safe.url;
        currentAddresses = safe.addresses;
        continue;
      }
      if (!response.ok) {
        return null;
      }
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('text/plain') &&
        !contentType.includes('text/markdown') &&
        !contentType.includes('application/xhtml')
      ) {
        return null;
      }
      const raw = await readBoundedText(response, maxBytes);
      if (!raw.trim()) {
        return null;
      }
      const isHtml =
        contentType.includes('html') || /<html[\s>]/i.test(raw) || /<body[\s>]/i.test(raw);
      const parsed = isHtml ? htmlToReadableText(raw) : { text: raw.trim() };
      if (!parsed.text) {
        return null;
      }
      return {
        ...(parsed.title ? { title: parsed.title } : {}),
        text: parsed.text.slice(0, maxChars),
      };
    }
    return null;
  };

  return {
    async read(rawUrl: string, signal: AbortSignal): Promise<DeepResearchPageReadResult | null> {
      if (signal.aborted) {
        throw abortError();
      }
      let url: URL;
      let addresses: PinnedAddress[];
      try {
        const safe = await assertSafeUrl(String(rawUrl ?? ''), resolveHost, allowPrivateHosts);
        url = safe.url;
        addresses = safe.addresses;
      } catch (error) {
        logger.debug('[deepResearch] page read blocked', {
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      }
      try {
        return await runWithTimeout(signal, timeoutMs, async (requestSignal) => {
          if (crwBase) {
            try {
              const viaCrw = await readViaCrw(url, requestSignal);
              if (viaCrw) {
                return viaCrw;
              }
            } catch (error) {
              if (isAbortError(error) && signal.aborted) {
                throw error;
              }
              logger.debug('[deepResearch] CRW scrape failed; falling back to direct fetch', {
                error: error instanceof Error ? error.message : String(error),
              });
            }
          }
          return readDirect(url, addresses, requestSignal);
        });
      } catch (error) {
        if (signal.aborted || isAbortError(error)) {
          if (signal.aborted) {
            throw abortError();
          }
        }
        logger.debug('[deepResearch] page read failed', {
          url: url.toString(),
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      }
    },
  };
}
