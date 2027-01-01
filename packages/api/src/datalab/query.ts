import { logger } from '@librechat/data-schemas';
import type { Response as ExpressResponse } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  DATA_LAB_CHART_KINDS,
  DATA_LAB_MAX_COLUMNS,
  DATA_LAB_QUERY_MODES,
  DATA_LAB_QUERY_OPERATORS,
} from './constants';

const DEFAULT_QUERY_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const DEFAULT_QUERY_TIMEOUT_MS = 20000;
const SYSTEM_PROMPT = 'You output strict JSON only.';

export interface DataLabQueryColumn {
  key: string;
  label?: string;
  type?: string;
}

export interface DataLabQueryFilter {
  column: string;
  operator: (typeof DATA_LAB_QUERY_OPERATORS)[number];
  value: string;
}

export interface DataLabQueryDerived {
  key: string;
  label: string;
  column: string;
  mode: (typeof DATA_LAB_QUERY_MODES)[number];
}

export interface DataLabQueryView {
  filters: DataLabQueryFilter[];
  derived: DataLabQueryDerived[];
  sort: { key: string; direction: 'asc' | 'desc' } | null;
  chartKind: (typeof DATA_LAB_CHART_KINDS)[number] | null;
  explanation: string;
}

export interface DataLabQueryModelConfig {
  modelChain?: string[];
  gateway?: { baseUrl?: string; apiKey?: string };
  cloudflare?: { accountId?: string; apiToken?: string; model?: string };
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<globalThis.Response>;

interface ModelAnswer {
  content: string;
}

function buildPrompt(query: string, columns: DataLabQueryColumn[], sampleRows: unknown[]): string {
  return [
    'You translate a question about a table into a JSON view change.',
    `Available columns: ${JSON.stringify(columns)}`,
    `Sample rows: ${JSON.stringify(sampleRows)}`,
    'Reply with ONLY a JSON object: {"filters":[{"column":"<key>","operator":"contains|equals|greaterThan|lessThan","value":"<text>"}],"derived":[{"column":"<key>","mode":"cumulative|percent"}],"sort":{"column":"<key>","direction":"asc|desc"},"chartKind":"line|bar|pie","explanation":"<one short sentence>"}',
    'Use empty arrays and null when the question does not ask for that. Only use column keys from the list.',
    `Question: ${query.trim().slice(0, 500)}`,
  ].join('\n');
}

function extractContent(payload: unknown): string {
  const content = (payload as { choices?: Array<{ message?: { content?: unknown } }> } | null)
    ?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

async function requestGateway(
  fetchImpl: FetchLike,
  baseUrl: string,
  apiKey: string,
  model: string,
  prompt: string,
  timeoutMs: number,
): Promise<ModelAnswer | null> {
  const endpoint = `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!response.ok) {
    return null;
  }
  return { content: extractContent(await response.json()) };
}

async function requestCloudflare(
  fetchImpl: FetchLike,
  accountId: string,
  apiToken: string,
  model: string,
  prompt: string,
  timeoutMs: number,
): Promise<ModelAnswer | null> {
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
      }),
    },
  );
  if (!response.ok) {
    return null;
  }
  return { content: extractContent(await response.json()) };
}

/**
 * Turns a model answer into a validated view change. Returns null when the
 * answer contains no JSON object; throws on invalid JSON.
 */
export function parseDataLabQueryView(
  raw: string,
  columns: DataLabQueryColumn[],
): DataLabQueryView | 'no_json' | 'invalid_json' {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return 'no_json';
  }
  let spec: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(jsonMatch[0]);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return 'invalid_json';
    }
    spec = parsed as Record<string, unknown>;
  } catch {
    return 'invalid_json';
  }
  const keys = new Set(columns.map((column) => column.key));
  const labels = new Map(columns.map((column) => [column.key, column.label ?? column.key]));
  const numericKeys = new Set(
    columns.filter((column) => column.type === 'number').map((column) => column.key),
  );
  const filters = (Array.isArray(spec.filters) ? spec.filters : [])
    .filter((filter): filter is Record<string, unknown> => {
      if (filter == null || typeof filter !== 'object') {
        return false;
      }
      const candidate = filter as Record<string, unknown>;
      return (
        keys.has(String(candidate.column)) &&
        DATA_LAB_QUERY_OPERATORS.includes(
          candidate.operator as (typeof DATA_LAB_QUERY_OPERATORS)[number],
        ) &&
        candidate.value !== undefined &&
        candidate.value !== null &&
        String(candidate.value).trim() !== ''
      );
    })
    .slice(0, 5)
    .map((filter) => ({
      column: String(filter.column),
      operator: filter.operator as (typeof DATA_LAB_QUERY_OPERATORS)[number],
      value: String(filter.value),
    }));
  const derived = (Array.isArray(spec.derived) ? spec.derived : [])
    .filter((item): item is Record<string, unknown> => {
      if (item == null || typeof item !== 'object') {
        return false;
      }
      const candidate = item as Record<string, unknown>;
      return (
        numericKeys.has(String(candidate.column)) &&
        DATA_LAB_QUERY_MODES.includes(candidate.mode as (typeof DATA_LAB_QUERY_MODES)[number])
      );
    })
    .slice(0, 3)
    .map((item) => {
      const column = String(item.column);
      const mode = item.mode as (typeof DATA_LAB_QUERY_MODES)[number];
      return {
        key: `derived_${column}_${mode}`,
        label: `${labels.get(column) ?? column} (${mode})`,
        column,
        mode,
      };
    });
  const rawSort =
    spec.sort != null && typeof spec.sort === 'object' && !Array.isArray(spec.sort)
      ? (spec.sort as Record<string, unknown>)
      : null;
  const sort =
    rawSort &&
    keys.has(String(rawSort.column)) &&
    ['asc', 'desc'].includes(String(rawSort.direction))
      ? {
          key: String(rawSort.column),
          direction: String(rawSort.direction) as 'asc' | 'desc',
        }
      : null;
  const chartKind = DATA_LAB_CHART_KINDS.includes(
    spec.chartKind as (typeof DATA_LAB_CHART_KINDS)[number],
  )
    ? (spec.chartKind as (typeof DATA_LAB_CHART_KINDS)[number])
    : null;
  const explanation = typeof spec.explanation === 'string' ? spec.explanation.slice(0, 200) : '';
  return { filters, derived, sort, chartKind, explanation };
}

/**
 * Natural-language view change for Data Lab. Tries the configured chat model
 * chain through the Opraiz gateway first, then the direct Cloudflare fallback
 * when credentials exist. Only a deployment with neither configured answers
 * 503. Nothing the model says is trusted: every column/operator is validated
 * against the real table columns before returning.
 */
export function createDataLabQueryHandler(
  options: DataLabQueryModelConfig = {},
): (req: ServerRequest, res: ExpressResponse) => Promise<ExpressResponse> {
  const env = options.env ?? process.env;
  const timeoutMs =
    options.timeoutMs != null && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_QUERY_TIMEOUT_MS;

  async function askModel(prompt: string): Promise<ModelAnswer | null> {
    const fetchImpl = (options.fetchImpl ?? globalThis.fetch) as FetchLike;
    const baseUrl = options.gateway?.baseUrl ?? env.OPRAIZ_BASEURL;
    const apiKey = options.gateway?.apiKey ?? env.OPRAIZ_API_KEY;
    const gatewayConfigured = Boolean(baseUrl?.trim() && apiKey?.trim());
    const chain = Array.from(
      new Set(
        [...(options.modelChain ?? []), env.DATALAB_QUERY_MODEL, DEFAULT_QUERY_MODEL].filter(
          (model): model is string => typeof model === 'string' && model.trim() !== '',
        ),
      ),
    );
    if (gatewayConfigured) {
      for (const model of chain) {
        try {
          const answer = await requestGateway(
            fetchImpl,
            baseUrl as string,
            apiKey as string,
            model,
            prompt,
            timeoutMs,
          );
          if (answer) {
            return answer;
          }
        } catch (error) {
          logger.warn('[DataLab] Gateway query model failed', {
            model,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
    const accountId = options.cloudflare?.accountId ?? env.CF_ACCOUNT_ID;
    const apiToken = options.cloudflare?.apiToken ?? env.CF_API_TOKEN;
    if (accountId?.trim() && apiToken?.trim()) {
      const cfModel = options.cloudflare?.model ?? env.DATALAB_QUERY_MODEL ?? DEFAULT_QUERY_MODEL;
      try {
        return await requestCloudflare(fetchImpl, accountId, apiToken, cfModel, prompt, timeoutMs);
      } catch (error) {
        logger.warn('[DataLab] Cloudflare query model failed', {
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      }
    }
    return null;
  }

  function isConfigured(): boolean {
    const baseUrl = options.gateway?.baseUrl ?? env.OPRAIZ_BASEURL;
    const apiKey = options.gateway?.apiKey ?? env.OPRAIZ_API_KEY;
    const accountId = options.cloudflare?.accountId ?? env.CF_ACCOUNT_ID;
    const apiToken = options.cloudflare?.apiToken ?? env.CF_API_TOKEN;
    return Boolean((baseUrl?.trim() && apiKey?.trim()) || (accountId?.trim() && apiToken?.trim()));
  }

  return async function queryDataLab(
    req: ServerRequest,
    res: ExpressResponse,
  ): Promise<ExpressResponse> {
    const { query, columns, sampleRows } = (req.body ?? {}) as {
      query?: unknown;
      columns?: unknown;
      sampleRows?: unknown;
    };
    if (
      typeof query !== 'string' ||
      query.trim() === '' ||
      !Array.isArray(columns) ||
      columns.length === 0
    ) {
      return res.status(400).json({ error: 'query and columns are required' });
    }
    if (!isConfigured()) {
      return res.status(503).json({ error: 'Data Lab query is not configured' });
    }
    const colSummary: DataLabQueryColumn[] = columns
      .slice(0, DATA_LAB_MAX_COLUMNS)
      .map((column) => ({
        key: String((column as DataLabQueryColumn)?.key),
        label: String((column as DataLabQueryColumn)?.label ?? (column as DataLabQueryColumn)?.key),
        type: String((column as DataLabQueryColumn)?.type ?? 'string'),
      }));
    const rowsSample = Array.isArray(sampleRows) ? sampleRows.slice(0, 20) : [];
    const prompt = buildPrompt(query, colSummary, rowsSample);
    let answer: ModelAnswer | null;
    try {
      answer = await askModel(prompt);
    } catch {
      return res.status(502).json({ error: 'The query model did not answer' });
    }
    if (answer == null) {
      return res.status(502).json({ error: 'The query model is unavailable' });
    }
    const view = parseDataLabQueryView(answer.content, colSummary);
    if (view === 'no_json') {
      return res.status(422).json({ error: 'The model did not return a view' });
    }
    if (view === 'invalid_json') {
      return res.status(422).json({ error: 'The model returned invalid JSON' });
    }
    return res.json(view);
  };
}
