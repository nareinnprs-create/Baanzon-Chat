import { logger } from '@librechat/data-schemas';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import type { PublicApiRequest } from './auth';
import { sendOpenAIError } from './errors';

export const WEBHOOK_EVENTS = [
  '*',
  'chat.completion.completed',
  'chat.completion.failed',
  'batch.created',
  'batch.completed',
  'batch.failed',
  'batch.cancelled',
  'webhook.test',
  'agent.run.completed',
] as const;

export interface WebhookRecord {
  _id?: unknown;
  id?: string;
  userId?: unknown;
  tenantId?: string;
  name?: string;
  url: string;
  events: string[];
  secret?: string;
  active: boolean;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface WebhookDeliveryRecord {
  _id?: unknown;
  id?: string;
  webhookId?: unknown;
  userId?: unknown;
  event: string;
  eventId: string;
  status: string;
  attempts: number;
  responseStatus?: number;
  error?: string;
  requestBody?: Record<string, unknown>;
  responseBody?: string;
  deliveredAt?: Date | string;
  nextAttemptAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface WebhookStore {
  createWebhook(input: {
    userId: string;
    tenantId?: string;
    name?: string;
    url: string;
    events: string[];
    secret?: string;
    active?: boolean;
  }): Promise<WebhookRecord>;
  listWebhooks(params: {
    userId: string;
    tenantId?: string;
    active?: boolean;
  }): Promise<WebhookRecord[]>;
  getWebhook(id: string, userId: string): Promise<WebhookRecord | null>;
  updateWebhook(
    id: string,
    userId: string,
    patch: {
      name?: string;
      url?: string;
      events?: string[];
      active?: boolean;
      secret?: string;
    },
  ): Promise<WebhookRecord | null>;
  deleteWebhook(id: string, userId: string): Promise<boolean>;
  createWebhookDelivery(input: {
    webhookId: string;
    userId: string;
    tenantId?: string;
    event: string;
    eventId: string;
    requestBody?: Record<string, unknown>;
  }): Promise<WebhookDeliveryRecord>;
  updateWebhookDelivery(
    id: string,
    patch: {
      status?: 'pending' | 'delivered' | 'failed';
      attempts?: number;
      responseStatus?: number;
      error?: string;
      responseBody?: string;
      deliveredAt?: Date;
      nextAttemptAt?: Date | null;
    },
  ): Promise<WebhookDeliveryRecord | null>;
  listWebhookDeliveries(
    webhookId: string,
    userId: string,
    options?: { limit?: number },
  ): Promise<WebhookDeliveryRecord[]>;
}

export interface WebhookDispatcherDeps {
  store: WebhookStore;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  timeoutMs?: number;
  retryDelaysMs?: number[];
  logger?: Pick<typeof logger, 'error' | 'warn'>;
}

export function signWebhookPayload(
  secret: string,
  timestamp: string | number,
  payload: string,
): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex')}`;
}

export function verifyWebhookSignature(params: {
  secret: string;
  timestamp: string | number;
  payload: string;
  signature: string;
  toleranceSeconds?: number;
  now?: () => number;
}): boolean {
  const nowSeconds = Math.floor((params.now?.() ?? Date.now()) / 1000);
  const timestamp = Number(params.timestamp);
  if (!Number.isFinite(timestamp)) {
    return false;
  }
  const tolerance = params.toleranceSeconds ?? 300;
  if (Math.abs(nowSeconds - timestamp) > tolerance) {
    return false;
  }
  const expected = signWebhookPayload(params.secret, params.timestamp, params.payload);
  const a = Buffer.from(expected);
  const b = Buffer.from(params.signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

function toId(record: { _id?: unknown; id?: string }): string {
  return record.id ?? (record._id != null ? String(record._id) : '');
}

function serializeWebhook(webhook: WebhookRecord, includeSecret = false) {
  return {
    id: toId(webhook),
    object: 'webhook' as const,
    name: webhook.name,
    url: webhook.url,
    events: webhook.events,
    active: webhook.active,
    ...(includeSecret ? { secret: webhook.secret } : {}),
    created_at: webhook.createdAt,
    updated_at: webhook.updatedAt,
  };
}

function serializeDelivery(delivery: WebhookDeliveryRecord) {
  return {
    id: toId(delivery),
    object: 'webhook.delivery' as const,
    webhook_id: delivery.webhookId != null ? String(delivery.webhookId) : undefined,
    event: delivery.event,
    event_id: delivery.eventId,
    status: delivery.status,
    attempts: delivery.attempts,
    response_status: delivery.responseStatus,
    error: delivery.error,
    request_body: delivery.requestBody,
    response_body: delivery.responseBody,
    delivered_at: delivery.deliveredAt,
    created_at: delivery.createdAt,
  };
}

export function createWebhookDispatcher(deps: WebhookDispatcherDeps) {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? (() => new Date());
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const retryDelaysMs = deps.retryDelaysMs ?? [0, 1_000, 5_000];
  const log = deps.logger ?? logger;

  async function attemptDelivery(params: {
    webhook: WebhookRecord;
    deliveryId: string;
    event: string;
    eventId: string;
    payload: Record<string, unknown>;
    attempt: number;
  }): Promise<WebhookDeliveryRecord | null> {
    const timestamp = Math.floor(now().getTime() / 1000);
    const body = JSON.stringify({
      id: params.eventId,
      event: params.event,
      created: timestamp,
      data: params.payload,
    });
    const signature = signWebhookPayload(params.webhook.secret ?? '', timestamp, body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(params.webhook.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Baanzon-Webhooks/1.0',
          'X-Baanzon-Signature': signature,
          'X-Baanzon-Timestamp': String(timestamp),
          'X-Baanzon-Event': params.event,
          'X-Baanzon-Delivery': params.eventId,
        },
        body,
        signal: controller.signal,
      });
      const responseBody = await response.text().catch(() => '');
      const delivered = response.status >= 200 && response.status < 300;
      return await deps.store.updateWebhookDelivery(params.deliveryId, {
        status: delivered ? 'delivered' : 'failed',
        attempts: params.attempt,
        responseStatus: response.status,
        responseBody: responseBody.slice(0, 2000),
        error: delivered ? undefined : `HTTP ${response.status}`,
        deliveredAt: delivered ? now() : undefined,
        nextAttemptAt: null,
      });
    } catch (error) {
      return await deps.store.updateWebhookDelivery(params.deliveryId, {
        status: 'failed',
        attempts: params.attempt,
        error: error instanceof Error ? error.message : String(error),
        nextAttemptAt: null,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function deliver(params: {
    webhook: WebhookRecord;
    event: string;
    eventId: string;
    data: Record<string, unknown>;
  }): Promise<WebhookDeliveryRecord | null> {
    const webhookId = toId(params.webhook);
    const userId = params.webhook.userId != null ? String(params.webhook.userId) : '';
    const delivery = await deps.store.createWebhookDelivery({
      webhookId,
      userId,
      tenantId: params.webhook.tenantId,
      event: params.event,
      eventId: params.eventId,
      requestBody: params.data,
    });
    const deliveryId = toId(delivery);
    let latest: WebhookDeliveryRecord | null = delivery;
    for (let i = 0; i < retryDelaysMs.length; i++) {
      if (retryDelaysMs[i] > 0) {
        await sleep(retryDelaysMs[i]);
      }
      latest = await attemptDelivery({
        webhook: params.webhook,
        deliveryId,
        event: params.event,
        eventId: params.eventId,
        payload: params.data,
        attempt: i + 1,
      });
      if (latest?.status === 'delivered') {
        break;
      }
    }
    return latest;
  }

  async function emit(params: {
    userId: string;
    tenantId?: string;
    event: string;
    data?: Record<string, unknown>;
  }): Promise<{ eventId: string; deliveries: WebhookDeliveryRecord[] }> {
    const eventId = `evt_${randomUUID()}`;
    const webhooks = await deps.store.listWebhooks({
      userId: params.userId,
      tenantId: params.tenantId,
      active: true,
    });
    const matching = webhooks.filter(
      (webhook) =>
        Array.isArray(webhook.events) &&
        (webhook.events.includes('*') || webhook.events.includes(params.event)),
    );
    const results = await Promise.all(
      matching.map(async (webhook) => {
        try {
          const delivery = await deliver({
            webhook,
            event: params.event,
            eventId,
            data: params.data ?? {},
          });
          return delivery;
        } catch (error) {
          log.error('[webhooks] Failed to deliver event:', error);
          return null;
        }
      }),
    );
    return { eventId, deliveries: results.filter((d): d is WebhookDeliveryRecord => d != null) };
  }

  async function sendTest(
    webhook: WebhookRecord,
    userId: string,
  ): Promise<WebhookDeliveryRecord | null> {
    const eventId = `evt_${randomUUID()}`;
    return await deliver({
      webhook: { ...webhook, userId: webhook.userId ?? userId },
      event: 'webhook.test',
      eventId,
      data: { message: 'This is a test event from Baanzon Chat', webhook_id: toId(webhook) },
    });
  }

  return { emit, deliver, sendTest };
}

export type WebhookDispatcher = ReturnType<typeof createWebhookDispatcher>;

/**
 * One-shot helper for call sites that only need to emit an event. Prefer a
 * shared `createWebhookDispatcher` instance when emitting frequently.
 */
export async function emitWebhookEvent(
  deps: WebhookDispatcherDeps,
  event: {
    userId: string;
    tenantId?: string;
    event: string;
    data?: Record<string, unknown>;
  },
): Promise<{ eventId: string; deliveries: WebhookDeliveryRecord[] }> {
  return createWebhookDispatcher(deps).emit(event);
}

export function createWebhookHandlers(deps: {
  store: WebhookStore;
  dispatcher: WebhookDispatcher;
  validateUrl?: (url: string) => boolean;
}) {
  const validateUrl =
    deps.validateUrl ??
    ((url: string) => {
      try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    });

  function userId(req: Request): string | null {
    return (req as PublicApiRequest).user?.id ?? null;
  }

  function tenantId(req: Request): string | undefined {
    const publicReq = req as PublicApiRequest;
    return publicReq.user?.tenantId ?? (req as Request & { tenantId?: string }).tenantId;
  }

  function parseEvents(input: unknown): string[] | null {
    if (!Array.isArray(input) || input.length === 0) {
      return null;
    }
    const events = input.filter(
      (value): value is string => typeof value === 'string' && value.trim() !== '',
    );
    return events.length === input.length ? [...new Set(events)] : null;
  }

  async function list(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const webhooks = await deps.store.listWebhooks({ userId: uid, tenantId: tenantId(req) });
      res.status(200).json({ object: 'list', data: webhooks.map((w) => serializeWebhook(w)) });
    } catch (error) {
      logger.error('[webhooks] Error listing webhooks:', error);
      sendOpenAIError(res, 500, 'Failed to list webhooks', 'server_error');
    }
  }

  async function create(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url || !validateUrl(url)) {
      sendOpenAIError(res, 400, 'A valid http(s) url is required');
      return;
    }
    const events = parseEvents(body.events);
    if (!events) {
      sendOpenAIError(res, 400, 'events must be a non-empty array of event names');
      return;
    }
    const name =
      typeof body.name === 'string' && body.name.trim() !== '' ? body.name.trim() : undefined;
    const secret =
      typeof body.secret === 'string' && body.secret.length >= 16 ? body.secret : undefined;
    if (body.secret !== undefined && !secret) {
      sendOpenAIError(res, 400, 'secret must be at least 16 characters');
      return;
    }
    try {
      const created = await deps.store.createWebhook({
        userId: uid,
        tenantId: tenantId(req),
        name,
        url,
        events,
        secret,
        active: body.active !== false,
      });
      res.status(201).json(serializeWebhook(created, true));
    } catch (error) {
      logger.error('[webhooks] Error creating webhook:', error);
      sendOpenAIError(res, 500, 'Failed to create webhook', 'server_error');
    }
  }

  async function get(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const webhook = await deps.store.getWebhook(req.params.id, uid);
      if (!webhook) {
        sendOpenAIError(res, 404, 'Webhook not found', 'invalid_request_error', 'not_found');
        return;
      }
      res.status(200).json(serializeWebhook(webhook, true));
    } catch (error) {
      logger.error('[webhooks] Error getting webhook:', error);
      sendOpenAIError(res, 500, 'Failed to get webhook', 'server_error');
    }
  }

  async function update(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: {
      name?: string;
      url?: string;
      events?: string[];
      active?: boolean;
      secret?: string;
    } = {};
    if (body.name !== undefined) {
      if (typeof body.name !== 'string') {
        sendOpenAIError(res, 400, 'name must be a string');
        return;
      }
      patch.name = body.name.trim();
    }
    if (body.url !== undefined) {
      if (typeof body.url !== 'string' || !validateUrl(body.url.trim())) {
        sendOpenAIError(res, 400, 'A valid http(s) url is required');
        return;
      }
      patch.url = body.url.trim();
    }
    if (body.events !== undefined) {
      const events = parseEvents(body.events);
      if (!events) {
        sendOpenAIError(res, 400, 'events must be a non-empty array of event names');
        return;
      }
      patch.events = events;
    }
    if (body.active !== undefined) {
      if (typeof body.active !== 'boolean') {
        sendOpenAIError(res, 400, 'active must be a boolean');
        return;
      }
      patch.active = body.active;
    }
    if (body.secret !== undefined) {
      if (typeof body.secret !== 'string' || body.secret.length < 16) {
        sendOpenAIError(res, 400, 'secret must be at least 16 characters');
        return;
      }
      patch.secret = body.secret;
    }
    try {
      const updated = await deps.store.updateWebhook(req.params.id, uid, patch);
      if (!updated) {
        sendOpenAIError(res, 404, 'Webhook not found', 'invalid_request_error', 'not_found');
        return;
      }
      res.status(200).json(serializeWebhook(updated, true));
    } catch (error) {
      logger.error('[webhooks] Error updating webhook:', error);
      sendOpenAIError(res, 500, 'Failed to update webhook', 'server_error');
    }
  }

  async function remove(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const deleted = await deps.store.deleteWebhook(req.params.id, uid);
      if (!deleted) {
        sendOpenAIError(res, 404, 'Webhook not found', 'invalid_request_error', 'not_found');
        return;
      }
      res.status(204).send();
    } catch (error) {
      logger.error('[webhooks] Error deleting webhook:', error);
      sendOpenAIError(res, 500, 'Failed to delete webhook', 'server_error');
    }
  }

  async function test(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const webhook = await deps.store.getWebhook(req.params.id, uid);
      if (!webhook) {
        sendOpenAIError(res, 404, 'Webhook not found', 'invalid_request_error', 'not_found');
        return;
      }
      const delivery = await deps.dispatcher.sendTest(webhook, uid);
      res.status(200).json({
        object: 'webhook.test',
        delivered: delivery?.status === 'delivered',
        delivery: delivery ? serializeDelivery(delivery) : null,
      });
    } catch (error) {
      logger.error('[webhooks] Error testing webhook:', error);
      sendOpenAIError(res, 500, 'Failed to test webhook', 'server_error');
    }
  }

  async function deliveries(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    const webhook = await deps.store.getWebhook(req.params.id, uid);
    if (!webhook) {
      sendOpenAIError(res, 404, 'Webhook not found', 'invalid_request_error', 'not_found');
      return;
    }
    const limit = Number(req.query.limit);
    try {
      const rows = await deps.store.listWebhookDeliveries(req.params.id, uid, {
        limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
      });
      res.status(200).json({ object: 'list', data: rows.map(serializeDelivery) });
    } catch (error) {
      logger.error('[webhooks] Error listing deliveries:', error);
      sendOpenAIError(res, 500, 'Failed to list deliveries', 'server_error');
    }
  }

  return { list, create, get, update, remove, test, deliveries };
}
