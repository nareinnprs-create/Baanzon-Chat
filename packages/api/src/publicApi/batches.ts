/* eslint-disable no-nested-ternary -- concise fallback expressions in this module */
import { logger } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { PublicApiRequest } from './auth';
import { PublicApiError, sendOpenAIError } from './errors';

export interface BatchRequestRecord {
  custom_id: string;
  method: string;
  url: string;
  body: Record<string, unknown>;
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled';
  response?: {
    status_code: number;
    body: Record<string, unknown>;
  };
  error?: Record<string, unknown> | null;
  startedAt?: Date | string;
  completedAt?: Date | string;
}

export interface BatchRecord {
  _id?: unknown;
  id?: string;
  userId?: unknown;
  tenantId?: string;
  endpoint: string;
  inputFileId?: string;
  outputFileId?: string;
  completionWindow: string;
  status: string;
  requests: BatchRequestRecord[];
  requestCounts: { total: number; completed: number; failed: number };
  metadata?: Record<string, string>;
  error?: string;
  startedAt?: Date | string;
  completedAt?: Date | string;
  cancelledAt?: Date | string;
  expiresAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface BatchStore {
  createBatch(input: {
    userId: string;
    tenantId?: string;
    endpoint?: string;
    inputFileId?: string;
    completionWindow?: string;
    requests: Array<{
      custom_id: string;
      method?: string;
      url?: string;
      body: Record<string, unknown>;
    }>;
    metadata?: Record<string, string>;
    expiresAt?: Date;
  }): Promise<BatchRecord>;
  getBatch(id: string, userId: string): Promise<BatchRecord | null>;
  getBatchById(id: string): Promise<BatchRecord | null>;
  listBatches(params: {
    userId: string;
    tenantId?: string;
    limit?: number;
    after?: string;
  }): Promise<{ data: BatchRecord[]; hasMore: boolean }>;
  updateBatch(
    id: string,
    patch: {
      status?: string;
      outputFileId?: string;
      error?: string;
      startedAt?: Date;
      completedAt?: Date;
      cancelledAt?: Date;
      requestCounts?: { total: number; completed: number; failed: number };
    },
  ): Promise<BatchRecord | null>;
  startBatch(id: string): Promise<BatchRecord | null>;
  updateBatchRequest(
    batchId: string,
    customId: string,
    patch: {
      status?: BatchRequestRecord['status'];
      response?: BatchRequestRecord['response'];
      error?: BatchRequestRecord['error'];
      startedAt?: Date;
      completedAt?: Date;
    },
  ): Promise<BatchRecord | null>;
  cancelBatch(id: string, userId: string): Promise<BatchRecord | null>;
  listPendingBatches(): Promise<BatchRecord[]>;
}

export interface ParsedBatchRequest {
  custom_id: string;
  method: string;
  url: string;
  body: Record<string, unknown>;
}

export interface CompletionResult {
  statusCode: number;
  body: Record<string, unknown>;
}

export type BatchCompletionRunner = (
  request: Record<string, unknown>,
  context: {
    batchId: string;
    customId: string;
    userId: string;
    tenantId?: string;
    signal: AbortSignal;
  },
) => Promise<CompletionResult>;

export const DEFAULT_MAX_BATCH_REQUESTS = 500;

function isObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function parseLineItem(item: unknown, index: number): ParsedBatchRequest {
  if (!isObject(item)) {
    throw new PublicApiError(400, `Request at index ${index} must be an object`);
  }
  const rawCustomId = item.custom_id;
  if (rawCustomId !== undefined && (typeof rawCustomId !== 'string' || rawCustomId.trim() === '')) {
    throw new PublicApiError(400, `Request at index ${index} has an invalid custom_id`);
  }
  const customId = rawCustomId ?? `request-${index + 1}`;
  let body: unknown;
  let method = 'POST';
  let url = '/v1/chat/completions';
  if (item.body !== undefined) {
    body = item.body;
    if (item.method !== undefined) {
      if (typeof item.method !== 'string') {
        throw new PublicApiError(400, `Request ${customId} method must be a string`);
      }
      method = item.method.toUpperCase();
    }
    if (item.url !== undefined) {
      if (typeof item.url !== 'string') {
        throw new PublicApiError(400, `Request ${customId} url must be a string`);
      }
      url = item.url;
    }
  } else {
    body = item;
  }
  if (!isObject(body)) {
    throw new PublicApiError(400, `Request ${customId} body must be an object`);
  }
  if (typeof body.model !== 'string' || body.model.trim() === '') {
    throw new PublicApiError(400, `Request ${customId} is missing model`);
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    throw new PublicApiError(400, `Request ${customId} is missing messages`);
  }
  if (method !== 'POST') {
    throw new PublicApiError(400, `Request ${customId} only supports POST`);
  }
  return { custom_id: customId, method, url, body };
}

export function parseBatchInput(
  input: unknown,
  options: { maxRequests?: number } = {},
): ParsedBatchRequest[] {
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_BATCH_REQUESTS;
  let items: unknown[];
  if (typeof input === 'string') {
    const lines = input
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '');
    if (lines.length === 0) {
      throw new PublicApiError(400, 'Batch input is empty');
    }
    items = lines.map((line, index) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new PublicApiError(400, `Invalid JSON on line ${index + 1}`);
      }
    });
  } else if (Array.isArray(input)) {
    items = input;
  } else if (isObject(input) && typeof input.input === 'string') {
    return parseBatchInput(input.input, options);
  } else if (isObject(input) && Array.isArray(input.requests)) {
    items = input.requests;
  } else if (isObject(input) && typeof input.model === 'string' && Array.isArray(input.messages)) {
    items = [input];
  } else {
    throw new PublicApiError(
      400,
      'Batch input must be a JSONL string, an array of requests, or { requests: [...] }',
    );
  }

  if (items.length === 0) {
    throw new PublicApiError(400, 'Batch must contain at least one request');
  }
  if (items.length > maxRequests) {
    throw new PublicApiError(400, `Batch exceeds the maximum of ${maxRequests} requests`);
  }

  const seen = new Set<string>();
  return items.map((item, index) => {
    const parsed = parseLineItem(item, index);
    if (seen.has(parsed.custom_id)) {
      throw new PublicApiError(400, `Duplicate custom_id: ${parsed.custom_id}`);
    }
    seen.add(parsed.custom_id);
    return parsed;
  });
}

function batchId(batch: BatchRecord): string {
  return batch.id ?? (batch._id != null ? String(batch._id) : '');
}

function serializeBatch(batch: BatchRecord, includeRequests = false) {
  const requests = Array.isArray(batch.requests) ? batch.requests : [];
  return {
    id: batchId(batch),
    object: 'batch' as const,
    endpoint: batch.endpoint ?? '/v1/chat/completions',
    input_file_id: batch.inputFileId ?? null,
    completion_window: batch.completionWindow ?? '24h',
    status: batch.status,
    output_file_id: batch.outputFileId ?? null,
    error_file_id: null,
    errors: batch.error ? { data: [{ message: batch.error }] } : null,
    request_counts: {
      total: batch.requestCounts?.total ?? requests.length,
      completed: batch.requestCounts?.completed ?? 0,
      failed: batch.requestCounts?.failed ?? 0,
    },
    metadata: batch.metadata ?? null,
    created_at: batch.createdAt
      ? Math.floor(new Date(batch.createdAt).getTime() / 1000)
      : undefined,
    started_at: batch.startedAt ? Math.floor(new Date(batch.startedAt).getTime() / 1000) : null,
    completed_at: batch.completedAt
      ? Math.floor(new Date(batch.completedAt).getTime() / 1000)
      : null,
    cancelled_at: batch.cancelledAt
      ? Math.floor(new Date(batch.cancelledAt).getTime() / 1000)
      : null,
    expires_at: batch.expiresAt ? Math.floor(new Date(batch.expiresAt).getTime() / 1000) : null,
    ...(includeRequests
      ? {
          requests: requests.map((request) => ({
            custom_id: request.custom_id,
            method: request.method,
            url: request.url,
            status: request.status,
            error: request.error ?? null,
            started_at: request.startedAt,
            completed_at: request.completedAt,
          })),
        }
      : {}),
  };
}

export function batchResultLines(batch: BatchRecord): string[] {
  const requests = Array.isArray(batch.requests) ? batch.requests : [];
  return requests.map((request) => {
    const ok = request.status === 'completed';
    return JSON.stringify({
      id: `batch_req_${batchId(batch)}_${request.custom_id}`,
      custom_id: request.custom_id,
      response: ok
        ? {
            status_code: request.response?.status_code ?? 200,
            body: request.response?.body ?? {},
          }
        : null,
      error: ok
        ? null
        : (request.error ?? {
            code: request.status === 'cancelled' ? 'request_cancelled' : 'request_failed',
            message:
              request.status === 'cancelled' ? 'Request was cancelled' : 'Request did not complete',
          }),
    });
  });
}

export function createBatchProcessor(deps: {
  store: BatchStore;
  runCompletion: BatchCompletionRunner;
  emitEvent?: (event: {
    userId: string;
    tenantId?: string;
    event: string;
    data?: Record<string, unknown>;
  }) => Promise<unknown>;
  concurrency?: number;
  requestTimeoutMs?: number;
}) {
  const concurrency = Math.max(1, deps.concurrency ?? 4);
  const requestTimeoutMs = deps.requestTimeoutMs ?? 120_000;

  async function runWithTimeout(
    request: BatchRequestRecord,
    context: {
      batchId: string;
      customId: string;
      userId: string;
      tenantId?: string;
    },
  ): Promise<CompletionResult> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new PublicApiError(408, 'Request timed out', 'server_error', 'request_timeout'));
        }, requestTimeoutMs);
      });
      return await Promise.race([
        deps.runCompletion(request.body, { ...context, signal: controller.signal }),
        timeout,
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async function processBatch(id: string): Promise<BatchRecord | null> {
    let batch = await deps.store.getBatchById(id);
    if (!batch) {
      return null;
    }
    if (['completed', 'failed', 'cancelled', 'expired'].includes(batch.status)) {
      return batch;
    }
    if (batch.status === 'validating') {
      batch = (await deps.store.startBatch(id)) ?? (await deps.store.getBatchById(id));
      if (!batch) {
        return null;
      }
    }
    if (batch.status !== 'in_progress') {
      return batch;
    }

    const userId = String(batch.userId ?? '');
    const pending = (batch.requests ?? []).filter(
      (request) => request.status === 'pending' || request.status === 'in_progress',
    );
    let completed = (batch.requests ?? []).filter((r) => r.status === 'completed').length;
    let failed = (batch.requests ?? []).filter((r) => r.status === 'failed').length;
    const total = (batch.requests ?? []).length;
    let cursor = 0;
    let infrastructureError: Error | null = null;

    const persistCounts = async () => {
      await deps.store.updateBatch(id, {
        requestCounts: { total, completed, failed },
      });
    };

    const worker = async () => {
      while (true) {
        if (infrastructureError) {
          return;
        }
        const current = await deps.store.getBatchById(id);
        if (!current || current.status !== 'in_progress') {
          return;
        }
        const index = cursor++;
        if (index >= pending.length) {
          return;
        }
        const request = pending[index];
        await deps.store.updateBatchRequest(id, request.custom_id, {
          status: 'in_progress',
          startedAt: new Date(),
        });
        try {
          const result = await runWithTimeout(request, {
            batchId: id,
            customId: request.custom_id,
            userId,
            tenantId: batch?.tenantId,
          });
          if (result.statusCode >= 200 && result.statusCode < 300) {
            completed += 1;
            await deps.store.updateBatchRequest(id, request.custom_id, {
              status: 'completed',
              response: { status_code: result.statusCode, body: result.body },
              completedAt: new Date(),
            });
          } else {
            failed += 1;
            const errorBody = isObject(result.body?.error) ? result.body.error : {};
            await deps.store.updateBatchRequest(id, request.custom_id, {
              status: 'failed',
              response: { status_code: result.statusCode, body: result.body },
              error: {
                code: typeof errorBody.code === 'string' ? errorBody.code : 'request_failed',
                message:
                  typeof errorBody.message === 'string'
                    ? errorBody.message
                    : `Request failed with status ${result.statusCode}`,
              },
              completedAt: new Date(),
            });
          }
        } catch (error) {
          failed += 1;
          const isTimeout = error instanceof PublicApiError && error.code === 'request_timeout';
          await deps.store.updateBatchRequest(id, request.custom_id, {
            status: 'failed',
            error: {
              code: isTimeout ? 'request_timeout' : 'request_failed',
              message: error instanceof Error ? error.message : String(error),
            },
            completedAt: new Date(),
          });
        }
        await persistCounts();
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(concurrency, Math.max(pending.length, 1)) }, () => worker()),
      );
    } catch (error) {
      infrastructureError = error instanceof Error ? error : new Error(String(error));
    }

    const latest = await deps.store.getBatchById(id);
    if (!latest) {
      return null;
    }
    if (latest.status === 'cancelled') {
      return latest;
    }
    const requests = latest.requests ?? [];
    const finalCompleted = requests.filter((r) => r.status === 'completed').length;
    const finalFailed = requests.filter((r) => r.status === 'failed').length;
    const stillPending = requests.some((r) => r.status === 'pending' || r.status === 'in_progress');
    const finalStatus = infrastructureError ? 'failed' : stillPending ? 'cancelled' : 'completed';
    const updated = await deps.store.updateBatch(id, {
      status: finalStatus,
      requestCounts: { total: requests.length, completed: finalCompleted, failed: finalFailed },
      completedAt: new Date(),
      ...(infrastructureError ? { error: infrastructureError.message } : {}),
    });
    if (deps.emitEvent) {
      const eventName =
        finalStatus === 'completed'
          ? 'batch.completed'
          : finalStatus === 'cancelled'
            ? 'batch.cancelled'
            : 'batch.failed';
      void deps
        .emitEvent({
          userId,
          tenantId: latest.tenantId,
          event: eventName,
          data: {
            batch_id: id,
            status: finalStatus,
            request_counts: {
              total: requests.length,
              completed: finalCompleted,
              failed: finalFailed,
            },
          },
        })
        .catch((error) => logger.error('[batches] Failed to emit batch event:', error));
    }
    return updated ?? latest;
  }

  let resumePromise: Promise<BatchRecord[]> | null = null;

  /** Resumes validating/in-progress batches left behind by a restart; single-flight per process. */
  async function resumePendingBatches(): Promise<BatchRecord[]> {
    if (resumePromise) {
      return resumePromise;
    }
    resumePromise = (async () => {
      const pending = await deps.store.listPendingBatches();
      const results: BatchRecord[] = [];
      for (const batch of pending) {
        const id = batchId(batch);
        if (!id) {
          continue;
        }
        const processed = await processBatch(id);
        if (processed) {
          results.push(processed);
        }
      }
      return results;
    })();
    try {
      return await resumePromise;
    } finally {
      resumePromise = null;
    }
  }

  return { processBatch, resumePendingBatches };
}

export type BatchProcessor = ReturnType<typeof createBatchProcessor>;

export function createBatchHandlers(deps: {
  store: BatchStore;
  processor: BatchProcessor;
  emitEvent?: (event: {
    userId: string;
    tenantId?: string;
    event: string;
    data?: Record<string, unknown>;
  }) => Promise<unknown>;
  enqueue?: (batchId: string) => void;
  maxRequests?: number;
}) {
  const enqueue =
    deps.enqueue ??
    ((batchId: string) => {
      void deps.processor.processBatch(batchId).catch((error) => {
        logger.error('[batches] Background batch processing failed:', error);
      });
    });

  function userId(req: Request): string | null {
    return (req as PublicApiRequest).user?.id ?? null;
  }

  function tenantId(req: Request): string | undefined {
    const publicReq = req as PublicApiRequest;
    return publicReq.user?.tenantId ?? (req as Request & { tenantId?: string }).tenantId;
  }

  async function create(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    const body = req.body;
    let parsed: ParsedBatchRequest[];
    try {
      const source =
        isObject(body) && typeof body.input === 'string'
          ? body.input
          : isObject(body) && Array.isArray(body.requests)
            ? body.requests
            : body;
      parsed = parseBatchInput(source, { maxRequests: deps.maxRequests });
    } catch (error) {
      if (error instanceof PublicApiError) {
        sendOpenAIError(res, error.status, error.message, error.type, error.code);
        return;
      }
      sendOpenAIError(res, 400, error instanceof Error ? error.message : 'Invalid batch input');
      return;
    }
    const metadata =
      isObject(body) && isObject(body.metadata)
        ? Object.fromEntries(
            Object.entries(body.metadata)
              .filter(([, value]) => typeof value === 'string')
              .map(([key, value]) => [key, value as string]),
          )
        : undefined;
    const completionWindow =
      isObject(body) && typeof body.completion_window === 'string' ? body.completion_window : '24h';
    try {
      const created = await deps.store.createBatch({
        userId: uid,
        tenantId: tenantId(req),
        requests: parsed,
        metadata,
        completionWindow,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const id = batchId(created);
      if (deps.emitEvent) {
        void deps
          .emitEvent({
            userId: uid,
            tenantId: tenantId(req),
            event: 'batch.created',
            data: { batch_id: id, status: created.status, request_counts: created.requestCounts },
          })
          .catch((error) => logger.error('[batches] Failed to emit batch.created:', error));
      }
      enqueue(id);
      res.status(201).json(serializeBatch(created, true));
    } catch (error) {
      logger.error('[batches] Error creating batch:', error);
      sendOpenAIError(res, 500, 'Failed to create batch', 'server_error');
    }
  }

  async function list(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    const limit = Number(req.query.limit);
    const after = typeof req.query.after === 'string' ? req.query.after : undefined;
    try {
      const result = await deps.store.listBatches({
        userId: uid,
        tenantId: tenantId(req),
        limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
        after,
      });
      res.status(200).json({
        object: 'list',
        data: result.data.map((batch) => serializeBatch(batch)),
        has_more: result.hasMore,
      });
    } catch (error) {
      logger.error('[batches] Error listing batches:', error);
      sendOpenAIError(res, 500, 'Failed to list batches', 'server_error');
    }
  }

  async function get(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const batch = await deps.store.getBatch(req.params.id, uid);
      if (!batch) {
        sendOpenAIError(res, 404, 'Batch not found', 'invalid_request_error', 'not_found');
        return;
      }
      res.status(200).json(serializeBatch(batch, true));
    } catch (error) {
      logger.error('[batches] Error getting batch:', error);
      sendOpenAIError(res, 500, 'Failed to get batch', 'server_error');
    }
  }

  async function cancel(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const existing = await deps.store.getBatch(req.params.id, uid);
      if (!existing) {
        sendOpenAIError(res, 404, 'Batch not found', 'invalid_request_error', 'not_found');
        return;
      }
      if (!['validating', 'in_progress', 'finalizing'].includes(existing.status)) {
        sendOpenAIError(
          res,
          409,
          `Batch cannot be cancelled in status: ${existing.status}`,
          'invalid_request_error',
          'batch_not_cancellable',
        );
        return;
      }
      const cancelled = await deps.store.cancelBatch(req.params.id, uid);
      if (!cancelled) {
        sendOpenAIError(res, 409, 'Batch could not be cancelled', 'invalid_request_error');
        return;
      }
      if (deps.emitEvent) {
        void deps
          .emitEvent({
            userId: uid,
            tenantId: tenantId(req),
            event: 'batch.cancelled',
            data: { batch_id: req.params.id, status: cancelled.status },
          })
          .catch((error) => logger.error('[batches] Failed to emit batch.cancelled:', error));
      }
      res.status(200).json(serializeBatch(cancelled, true));
    } catch (error) {
      logger.error('[batches] Error cancelling batch:', error);
      sendOpenAIError(res, 500, 'Failed to cancel batch', 'server_error');
    }
  }

  async function results(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const batch = await deps.store.getBatch(req.params.id, uid);
      if (!batch) {
        sendOpenAIError(res, 404, 'Batch not found', 'invalid_request_error', 'not_found');
        return;
      }
      if (!['completed', 'failed', 'cancelled', 'expired'].includes(batch.status)) {
        sendOpenAIError(
          res,
          409,
          'Batch results are not available until the batch is finished',
          'invalid_request_error',
          'batch_not_completed',
        );
        return;
      }
      const lines = batchResultLines(batch);
      if (req.query.format === 'json') {
        res.status(200).json({
          object: 'list',
          data: lines.map((line) => JSON.parse(line)),
        });
        return;
      }
      res.status(200);
      res.setHeader('Content-Type', 'application/jsonl; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="batch_${batchId(batch)}_results.jsonl"`,
      );
      res.send(lines.join('\n') + (lines.length > 0 ? '\n' : ''));
    } catch (error) {
      logger.error('[batches] Error getting batch results:', error);
      sendOpenAIError(res, 500, 'Failed to get batch results', 'server_error');
    }
  }

  return { create, list, get, cancel, results };
}
