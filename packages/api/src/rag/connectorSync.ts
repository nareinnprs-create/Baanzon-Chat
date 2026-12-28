/* eslint-disable no-nested-ternary */
import type { ConnectorSyncItem } from './types';
import { RagError } from './errors';

/** The injected connector execution seam (matches ConnectorService.executeTool). */
export type ConnectorToolExecutor = (
  userId: string,
  provider: string,
  operation: string,
  params: Record<string, unknown>,
) => Promise<{ result?: unknown } | unknown>;

export interface ConnectorSyncFetchResult {
  items: ConnectorSyncItem[];
  skipped: number;
}

export interface KnowledgeConnectorSyncOptions {
  executeTool: ConnectorToolExecutor;
}

const RESULT_ARRAY_KEYS = [
  'items',
  'files',
  'messages',
  'issues',
  'results',
  'records',
  'data',
  'value',
];
const TEXT_KEYS = [
  'content',
  'markdown',
  'plainText',
  'text',
  'body',
  'snippet',
  'description',
  'summary',
  'value',
];
const URL_KEYS = ['url', 'link', 'webUrl', 'webViewLink', 'htmlLink', 'html_url'];
const MAX_CONTENT_CHARS = 50_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function findItemArray(result: unknown): unknown[] {
  if (Array.isArray(result)) {
    return result;
  }
  const record = asRecord(result);
  if (!record) {
    return [];
  }
  if ('result' in record && record.result !== result) {
    const nested = findItemArray(record.result);
    if (nested.length > 0) {
      return nested;
    }
  }
  for (const key of RESULT_ARRAY_KEYS) {
    if (Array.isArray(record[key])) {
      return record[key] as unknown[];
    }
  }
  return [];
}

function firstString(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return value.trim();
    }
  }
  return '';
}

/**
 * Flattens a connector tool result into ingestible documents. Anything without
 * extractable text is counted as skipped rather than stored as an empty chunk.
 */
export function extractConnectorItems(result: unknown, limit: number): ConnectorSyncFetchResult {
  const cap = Math.max(1, Math.min(Math.floor(limit) || 20, 50));
  const rawItems = findItemArray(result);
  const items: ConnectorSyncItem[] = [];
  let skipped = 0;

  if (rawItems.length === 0) {
    const record = asRecord(result);
    const text = record ? firstString(record, TEXT_KEYS) : typeof result === 'string' ? result : '';
    if (!text.trim()) {
      return { items: [], skipped: record ? 1 : 0 };
    }
    const url = record ? firstString(record, URL_KEYS) : '';
    const title = record ? firstString(record, ['title', 'name', 'subject']) : '';
    const source = title || url || 'connector';
    return {
      items: [
        {
          content: text.slice(0, MAX_CONTENT_CHARS),
          source,
          metadata: {
            ...(title ? { title } : {}),
            ...(url ? { url } : {}),
          },
        },
      ],
      skipped: 0,
    };
  }

  for (const raw of rawItems) {
    if (items.length >= cap) {
      skipped += 1;
      continue;
    }
    if (typeof raw === 'string') {
      const text = raw.trim();
      if (!text) {
        skipped += 1;
        continue;
      }
      items.push({ content: text.slice(0, MAX_CONTENT_CHARS), source: 'connector' });
      continue;
    }
    const record = asRecord(raw);
    if (!record) {
      skipped += 1;
      continue;
    }
    const text = firstString(record, TEXT_KEYS);
    if (!text) {
      skipped += 1;
      continue;
    }
    const url = firstString(record, URL_KEYS);
    const title = firstString(record, ['title', 'name', 'subject', 'id']);
    const source = title || url || 'connector';
    const id =
      typeof record.id === 'string'
        ? record.id
        : typeof record.id === 'number'
          ? String(record.id)
          : undefined;
    items.push({
      content: text.slice(0, MAX_CONTENT_CHARS),
      source,
      metadata: {
        ...(id ? { connectorItemId: id } : {}),
        ...(title ? { title } : {}),
        ...(url ? { url } : {}),
      },
    });
  }
  return { items, skipped };
}

/**
 * Builds the `RagServiceDeps.connectorSync` seam over an injected connector
 * executor. Connector errors keep their caller-facing status where it maps to
 * a RAG error status; everything else is a 400 so a failed sync is actionable.
 */
export function createKnowledgeConnectorSync(options: KnowledgeConnectorSyncOptions) {
  return async (params: {
    userId: string;
    provider: string;
    operation: string;
    params: Record<string, unknown>;
    limit: number;
  }): Promise<ConnectorSyncFetchResult> => {
    try {
      const executed = await options.executeTool(
        params.userId,
        params.provider,
        params.operation,
        params.params,
      );
      const record = asRecord(executed);
      const result = record && 'result' in record ? record.result : executed;
      return extractConnectorItems(result, params.limit);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connector sync failed';
      const rawStatus = (error as { status?: unknown } | null)?.status;
      const status =
        rawStatus === 400 || rawStatus === 403 || rawStatus === 404 || rawStatus === 409
          ? rawStatus
          : 400;
      throw new RagError(message, status);
    }
  };
}
