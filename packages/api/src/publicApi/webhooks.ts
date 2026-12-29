import { isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import { logger, encodeCursor } from '@librechat/data-schemas';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import type { PublicApiRequest } from './auth';
import { fetchWithPinnedDns } from '../protection/pinnedFetch';
import { sendOpenAIError } from './errors';

export interface HostAddress {
  address: string;
  family?: number;
}

export type HostResolver = (hostname: string) => Promise<HostAddress[]>;

export type WebhookUrlValidationResult =
  | { ok: true; url: string; addresses: HostAddress[] }
  | { ok: false; reason: string };

const defaultResolveHost: HostResolver = async (hostname) => {
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => ({ address: entry.address, family: entry.family }));
};

function isPrivateIPv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && parts[2] === 2) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && parts[2] === 100) ||
    (a === 203 && b === 0 && parts[2] === 113) ||
    a >= 224
  );
}

function expandIPv6(address: string): number[] | null {
  let value = address.toLowerCase().split('%')[0];
  const v4Match = value.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match) {
    const octets = v4Match[1].split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = `${value.slice(0, -v4Match[1].length)}${high}:${low}`;
  }
  const halves = value.split('::');
  if (halves.length > 2) {
    return null;
  }
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - (head.length + tail.length);
    if (missing < 0) {
      return null;
    }
    groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) {
    return null;
  }
  const numbers = groups.map((group) => parseInt(group, 16));
  if (numbers.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) {
    return null;
  }
  return numbers;
}

function ipv4FromGroups(high: number, low: number): string {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
}

function isPrivateIPv6(address: string): boolean {
  const groups = expandIPv6(address);
  if (!groups) {
    return true;
  }
  const allZero = groups.every((group) => group === 0);
  if (allZero) {
    return true;
  }
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) {
    return true;
  }
  /** IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96) forms. */
  if (
    groups.slice(0, 5).every((group) => group === 0) &&
    (groups[5] === 0xffff || groups[5] === 0)
  ) {
    return isPrivateIPv4(ipv4FromGroups(groups[6], groups[7]));
  }
  /** NAT64 well-known prefix 64:ff9b::/96. */
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
    return isPrivateIPv4(ipv4FromGroups(groups[6], groups[7]));
  }
  if ((groups[0] & 0xfe00) === 0xfc00) {
    return true;
  }
  if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0) {
    return true;
  }
  if ((groups[0] & 0xff00) === 0xff00) {
    return true;
  }
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) {
    return true;
  }
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) {
    return true;
  }
  return false;
}

/** True for loopback, private, link-local, metadata, multicast and reserved addresses. */
export function isPrivateAddress(address: string): boolean {
  if (typeof address !== 'string') {
    return true;
  }
  const trimmed = address
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];
  const family = isIP(trimmed);
  if (family === 4) {
    return isPrivateIPv4(trimmed);
  }
  if (family === 6) {
    return isPrivateIPv6(trimmed);
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.replace(/\.$/, '').toLowerCase();
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    host === 'instance-data'
  );
}

/**
 * SSRF guard for webhook destinations: http(s) only, no embedded credentials,
 * and every DNS answer (or literal IP) must be public. Injectable `resolveHost`
 * keeps DNS deterministic in tests.
 */
export async function validateWebhookUrl(
  rawUrl: string,
  options: { resolveHost?: HostResolver } = {},
): Promise<WebhookUrlValidationResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'invalid_url' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'unsupported_protocol' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'credentials_not_allowed' };
  }
  const hostname = parsed.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
  if (!hostname) {
    return { ok: false, reason: 'missing_hostname' };
  }
  if (isBlockedHostname(hostname)) {
    return { ok: false, reason: 'blocked_hostname' };
  }
  const literalFamily = isIP(hostname);
  if (literalFamily !== 0) {
    if (isPrivateAddress(hostname)) {
      return { ok: false, reason: 'private_address' };
    }
    return {
      ok: true,
      url: parsed.toString(),
      addresses: [{ address: hostname, family: literalFamily }],
    };
  }
  const resolveHost = options.resolveHost ?? defaultResolveHost;
  let addresses: HostAddress[];
  try {
    addresses = await resolveHost(hostname);
  } catch {
    return { ok: false, reason: 'dns_resolution_failed' };
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    return { ok: false, reason: 'dns_resolution_failed' };
  }
  for (const entry of addresses) {
    const address = typeof entry === 'string' ? entry : entry?.address;
    if (!address || isIP(address) === 0 || isPrivateAddress(address)) {
      return { ok: false, reason: 'private_address' };
    }
  }
  return { ok: true, url: parsed.toString(), addresses };
}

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
  idempotencyKey?: string;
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
    limit?: number;
    cursor?: string;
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
    idempotencyKey?: string;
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
    options?: { limit?: number; cursor?: string },
  ): Promise<WebhookDeliveryRecord[]>;
}

export interface WebhookDispatcherDeps {
  store: WebhookStore;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  timeoutMs?: number;
  retryDelaysMs?: number[];
  maxRedirects?: number;
  resolveHost?: HostResolver;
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
  /** Injected fetch is for tests/trusted callers; production uses pinned DNS. */
  const injectedFetch = deps.fetchImpl;
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? (() => new Date());
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const retryDelaysMs = deps.retryDelaysMs ?? [0, 1_000, 5_000];
  const maxRedirects = deps.maxRedirects ?? 3;
  const resolveHost = deps.resolveHost;
  const log = deps.logger ?? logger;
  /** In-process idempotency guard for stores without unique-key upserts. */
  const inflightDeliveries = new Map<string, Promise<WebhookDeliveryRecord | null>>();

  async function fetchWithRedirectChecks(
    rawUrl: string,
    init: { headers: Record<string, string>; body: string; signal: AbortSignal },
  ): Promise<globalThis.Response> {
    let currentUrl = rawUrl;
    let method = 'POST';
    let body: string | undefined = init.body;
    const headers: Record<string, string> = { ...init.headers };
    for (let redirects = 0; ; redirects++) {
      const target = await validateWebhookUrl(currentUrl, { resolveHost });
      if (!target.ok) {
        throw new Error(`Blocked webhook target: ${target.reason}`);
      }
      const response = injectedFetch
        ? await injectedFetch(target.url, {
            method,
            headers,
            body,
            signal: init.signal,
            redirect: 'manual',
          })
        : await fetchWithPinnedDns(
            target.url,
            { method, headers, body, signal: init.signal },
            target.addresses,
          );
      if (![301, 302, 303, 307, 308].includes(response.status)) {
        return response;
      }
      const location = response.headers?.get?.('location');
      if (!location) {
        return response;
      }
      if (redirects >= maxRedirects) {
        throw new Error('Too many webhook redirects');
      }
      const nextUrl = new URL(location, target.url).toString();
      const nextTarget = await validateWebhookUrl(nextUrl, { resolveHost });
      if (!nextTarget.ok) {
        throw new Error(`Blocked webhook redirect: ${nextTarget.reason}`);
      }
      currentUrl = nextTarget.url;
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method === 'POST')
      ) {
        method = 'GET';
        body = undefined;
        delete headers['Content-Type'];
      }
    }
  }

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
      const response = await fetchWithRedirectChecks(params.webhook.url, {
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
    idempotencyKey?: string;
  }): Promise<WebhookDeliveryRecord | null> {
    const webhookId = toId(params.webhook);
    const userId = params.webhook.userId != null ? String(params.webhook.userId) : '';
    const idempotencyKey = params.idempotencyKey ?? params.eventId;
    const dedupeKey = `${webhookId}:${idempotencyKey}`;
    const existing = inflightDeliveries.get(dedupeKey);
    if (existing) {
      return existing;
    }
    const run = (async () => {
      const delivery = await deps.store.createWebhookDelivery({
        webhookId,
        userId,
        tenantId: params.webhook.tenantId,
        event: params.event,
        eventId: params.eventId,
        idempotencyKey,
        requestBody: params.data,
      });
      /** A duplicate emit returns the stored row; never send the same event twice. */
      if (delivery.status === 'delivered' || (delivery.attempts ?? 0) > 0) {
        return delivery;
      }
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
    })();
    inflightDeliveries.set(dedupeKey, run);
    try {
      return await run;
    } finally {
      inflightDeliveries.delete(dedupeKey);
    }
  }

  async function emit(params: {
    userId: string;
    tenantId?: string;
    event: string;
    data?: Record<string, unknown>;
    eventId?: string;
  }): Promise<{ eventId: string; deliveries: WebhookDeliveryRecord[] }> {
    const eventId = params.eventId ?? `evt_${randomUUID()}`;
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
            idempotencyKey: eventId,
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
  validateUrl?: (url: string) => boolean | Promise<boolean>;
  resolveHost?: HostResolver;
}) {
  const validateUrl =
    deps.validateUrl ??
    (async (url: string) => {
      const result = await validateWebhookUrl(url, { resolveHost: deps.resolveHost });
      return result.ok;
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

  function pageParams(req: Request): { limit: number; cursor?: string } {
    const rawLimit = Number(req.query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 200) : 50;
    const rawCursor = req.query.cursor;
    const cursor = typeof rawCursor === 'string' && rawCursor.length > 0 ? rawCursor : undefined;
    return { limit, ...(cursor ? { cursor } : {}) };
  }

  async function list(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const { limit, cursor } = pageParams(req);
      const webhooks = await deps.store.listWebhooks({
        userId: uid,
        tenantId: tenantId(req),
        limit: limit + 1,
        ...(cursor ? { cursor } : {}),
      });
      const hasMore = webhooks.length > limit;
      const page = hasMore ? webhooks.slice(0, limit) : webhooks;
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last != null
          ? encodeCursor(
              (last as { createdAt?: Date | string }).createdAt,
              (last as { _id?: unknown })._id ?? (last as { id?: unknown }).id,
            )
          : null;
      const data = page.map((w) => serializeWebhook(w));
      res.status(200).json({
        object: 'list',
        data,
        items: data,
        has_more: hasMore,
        nextCursor,
      });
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
    if (!url || !(await validateUrl(url))) {
      sendOpenAIError(
        res,
        400,
        'A valid public http(s) url is required',
        'invalid_request_error',
        'invalid_webhook_url',
      );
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
      if (typeof body.url !== 'string' || !(await validateUrl(body.url.trim()))) {
        sendOpenAIError(
          res,
          400,
          'A valid public http(s) url is required',
          'invalid_request_error',
          'invalid_webhook_url',
        );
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
    const { limit, cursor } = pageParams(req);
    try {
      const rows = await deps.store.listWebhookDeliveries(req.params.id, uid, {
        limit: limit + 1,
        ...(cursor ? { cursor } : {}),
      });
      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last != null
          ? encodeCursor(
              (last as { createdAt?: Date | string }).createdAt,
              (last as { _id?: unknown })._id ?? (last as { id?: unknown }).id,
            )
          : null;
      const data = page.map(serializeDelivery);
      res.status(200).json({
        object: 'list',
        data,
        items: data,
        has_more: hasMore,
        nextCursor,
      });
    } catch (error) {
      logger.error('[webhooks] Error listing deliveries:', error);
      sendOpenAIError(res, 500, 'Failed to list deliveries', 'server_error');
    }
  }

  return { list, create, get, update, remove, test, deliveries };
}
