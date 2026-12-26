/**
 * External research provider adapters (E6).
 *
 * Every adapter is opt-in through environment configuration and fails closed:
 * when credentials/endpoints are missing it returns an explicit
 * `NOT_CONFIGURED` result instead of throwing or fabricating data. Network
 * failures return `UNAVAILABLE` with a deterministic DOI fallback link.
 */

export type CitationLookupStatus = 'OK' | 'NOT_CONFIGURED' | 'INVALID_DOI' | 'UNAVAILABLE';

export interface CitationRecord {
  doi: string;
  title: string;
  authors: string[];
  year: number | null;
  journal: string;
  url: string;
  provider: string;
}

export interface CitationLookupResult {
  status: CitationLookupStatus;
  provider: string;
  doi: string;
  citation?: CitationRecord;
  fallback?: { doi: string; url: string };
  reason?: string;
}

export interface CitationLookupAdapter {
  provider: string;
  configured: boolean;
  lookup(doi: string): Promise<CitationLookupResult>;
}

export interface CitationAdapterConfig {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const CITATION_PROVIDERS = ['crossref', 'openalex'] as const;

export function normalizeDoi(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  return raw
    .replace(/^doi:\s*/i, '')
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .trim();
}

export function isValidDoi(doi: string): boolean {
  return /^10\.\d{4,9}\/\S+$/.test(doi);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseAuthors(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((entry) => {
      if (!entry || typeof entry !== 'object') {
        return '';
      }
      const record = entry as Record<string, unknown>;
      if (record.author && typeof record.author === 'object') {
        return text((record.author as Record<string, unknown>).display_name);
      }
      const given = text(record.given);
      const family = text(record.family);
      return [given, family].filter(Boolean).join(' ') || text(record.name);
    })
    .filter(Boolean);
}

function parseYear(value: unknown): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

function parseCrossref(data: unknown, doi: string, provider: string): CitationRecord {
  const root = (data ?? {}) as Record<string, unknown>;
  const message = (root.message ?? {}) as Record<string, unknown>;
  const titles = Array.isArray(message.title) ? message.title : [];
  const containers = Array.isArray(message['container-title']) ? message['container-title'] : [];
  const issued = (message.issued ?? message.published ?? {}) as Record<string, unknown>;
  const dateParts = Array.isArray(issued['date-parts']) ? issued['date-parts'] : [];
  const firstParts = Array.isArray(dateParts[0]) ? (dateParts[0] as unknown[]) : [];
  return {
    doi: text(message.DOI) || doi,
    title: text(titles[0]),
    authors: parseAuthors(message.author),
    year: parseYear(firstParts[0]),
    journal: text(containers[0]),
    url: text(message.URL) || `https://doi.org/${doi}`,
    provider,
  };
}

function parseOpenAlex(data: unknown, doi: string, provider: string): CitationRecord {
  const root = (data ?? {}) as Record<string, unknown>;
  const primary = (root.primary_location ?? {}) as Record<string, unknown>;
  const source = (primary.source ?? {}) as Record<string, unknown>;
  return {
    doi: normalizeDoi(text(root.doi)) || doi,
    title: text(root.title) || text(root.display_name),
    authors: parseAuthors(root.authorships),
    year: parseYear(root.publication_year),
    journal: text(source.display_name),
    url: text(root.doi) || `https://doi.org/${doi}`,
    provider,
  };
}

export function createCitationLookupAdapter(
  config: CitationAdapterConfig = {},
): CitationLookupAdapter {
  const env = config.env ?? process.env;
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1000, config.timeoutMs ?? 10000);
  const requested = text(env.RESEARCH_CITATION_PROVIDER).toLowerCase();
  const isProvider = (CITATION_PROVIDERS as readonly string[]).includes(requested);
  const provider: string = isProvider ? requested : requested || 'none';
  const configured = isProvider;

  async function lookup(inputDoi: string): Promise<CitationLookupResult> {
    const doi = normalizeDoi(inputDoi);
    const base: Pick<CitationLookupResult, 'provider' | 'doi'> = { provider, doi };
    if (!configured) {
      return {
        ...base,
        status: 'NOT_CONFIGURED',
        reason:
          'Set RESEARCH_CITATION_PROVIDER=crossref or openalex to enable DOI metadata lookup.',
      };
    }
    if (!isValidDoi(doi)) {
      return { ...base, status: 'INVALID_DOI', reason: 'Provide a DOI such as 10.1000/xyz123.' };
    }
    const fallback = { doi, url: `https://doi.org/${doi}` };
    const mailto = text(env.RESEARCH_CITATION_MAILTO);
    let url: string;
    if (provider === 'openalex') {
      const baseUrl = (text(env.OPENALEX_API_URL) || 'https://api.openalex.org').replace(
        /\/+$/,
        '',
      );
      const params = mailto ? `?mailto=${encodeURIComponent(mailto)}` : '';
      url = `${baseUrl}/works/https://doi.org/${doi}${params}`;
    } else {
      const baseUrl = (text(env.CROSSREF_API_URL) || 'https://api.crossref.org').replace(
        /\/+$/,
        '',
      );
      const params = mailto ? `?mailto=${encodeURIComponent(mailto)}` : '';
      url = `${baseUrl}/works/${encodeURIComponent(doi)}${params}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        return {
          ...base,
          status: 'UNAVAILABLE',
          fallback,
          reason: `Citation provider returned HTTP ${response.status}.`,
        };
      }
      const data = await response.json();
      const citation: CitationRecord =
        provider === 'openalex'
          ? parseOpenAlex(data, doi, provider)
          : parseCrossref(data, doi, provider);
      return { ...base, status: 'OK', citation, fallback };
    } catch (error) {
      return {
        ...base,
        status: 'UNAVAILABLE',
        fallback,
        reason: error instanceof Error ? error.message : 'Citation lookup failed.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { provider, configured, lookup };
}

/* ------------------------------------------------------------------ */
/* Originality / plagiarism provider adapter                            */
/* ------------------------------------------------------------------ */

export type OriginalityProviderStatus = 'OK' | 'NOT_CONFIGURED' | 'UNAVAILABLE';

export interface OriginalityProviderResult {
  status: OriginalityProviderStatus;
  provider: string;
  similarityPercent?: number | null;
  score?: number | null;
  reportUrl?: string;
  raw?: unknown;
  reason?: string;
  disclaimer: string;
}

export interface OriginalityProviderAdapter {
  provider: string;
  configured: boolean;
  check(text: string): Promise<OriginalityProviderResult>;
}

export interface OriginalityAdapterConfig {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export const ORIGINALITY_PROVIDER_DISCLAIMER =
  'External originality provider result; it is advisory and does not by itself constitute a plagiarism determination. Compare with your institution guidelines and human review.';

const ORIGINALITY_NOT_CONFIGURED_DISCLAIMER =
  'No external plagiarism/originality provider is configured. Only the local heuristic self-check is available; it does not query any plagiarism database or make a plagiarism determination.';

function optionalNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function createOriginalityProviderAdapter(
  config: OriginalityAdapterConfig = {},
): OriginalityProviderAdapter {
  const env = config.env ?? process.env;
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1000, config.timeoutMs ?? 15000);
  const endpoint = text(env.ORIGINALITY_API_URL);
  const apiKey = text(env.ORIGINALITY_API_KEY);
  const provider = text(env.ORIGINALITY_PROVIDER) || (endpoint || apiKey ? 'external' : 'none');
  const configured = Boolean(endpoint && apiKey && provider !== 'none');

  async function check(inputText: string): Promise<OriginalityProviderResult> {
    if (!configured) {
      return {
        status: 'NOT_CONFIGURED',
        provider,
        disclaimer: ORIGINALITY_NOT_CONFIGURED_DISCLAIMER,
        reason:
          'Set ORIGINALITY_PROVIDER, ORIGINALITY_API_URL and ORIGINALITY_API_KEY to enable an external originality check.',
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ provider, text: inputText }),
        signal: controller.signal,
      });
      if (!response.ok) {
        return {
          status: 'UNAVAILABLE',
          provider,
          reason: `Originality provider returned HTTP ${response.status}.`,
          disclaimer: ORIGINALITY_PROVIDER_DISCLAIMER,
        };
      }
      const data = (await response.json()) as Record<string, unknown>;
      const similarityPercent = optionalNumber(
        data?.similarityPercent ?? data?.similarity ?? data?.similarity_percent,
      );
      const score = optionalNumber(data?.score);
      const reportUrl = text(data?.reportUrl ?? data?.report_url);
      return {
        status: 'OK',
        provider,
        similarityPercent,
        score,
        ...(reportUrl ? { reportUrl } : {}),
        raw: data,
        disclaimer: ORIGINALITY_PROVIDER_DISCLAIMER,
      };
    } catch (error) {
      return {
        status: 'UNAVAILABLE',
        provider,
        reason: error instanceof Error ? error.message : 'Originality provider check failed.',
        disclaimer: ORIGINALITY_PROVIDER_DISCLAIMER,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { provider, configured, check };
}
