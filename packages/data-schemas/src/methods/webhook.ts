import { randomBytes } from 'crypto';
import type { Model } from 'mongoose';
import type { IWebhook, IWebhookDelivery } from '~/schema/webhook';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import { webhookSchema, webhookDeliverySchema } from '~/schema/webhook';
import { decodeCursor, encodeCursor } from '~/utils/cursor';
import { isValidObjectIdString } from '~/utils/objectId';

export interface WebhookInput {
  userId: string;
  tenantId?: string;
  name?: string;
  url: string;
  events: string[];
  secret?: string;
  active?: boolean;
}

export interface WebhookUpdate {
  name?: string;
  url?: string;
  events?: string[];
  active?: boolean;
  secret?: string;
}

export interface WebhookDeliveryInput {
  webhookId: string;
  userId: string;
  tenantId?: string;
  event: string;
  eventId: string;
  idempotencyKey?: string;
  requestBody?: Record<string, unknown>;
}

export interface WebhookDeliveryUpdate {
  status?: 'pending' | 'delivered' | 'failed';
  attempts?: number;
  responseStatus?: number;
  error?: string;
  responseBody?: string;
  deliveredAt?: Date;
  nextAttemptAt?: Date | null;
}

export interface WebhookListParams {
  userId: string;
  tenantId?: string;
  active?: boolean;
  /** Page size; omit to return every matching webhook (internal dispatcher use). */
  limit?: number;
  /** Opaque cursor from a previous page's `nextCursor`. */
  cursor?: string;
}

export interface WebhookPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface WebhookMethods {
  createWebhook(input: WebhookInput): Promise<IWebhook>;
  listWebhooks(params: WebhookListParams): Promise<IWebhook[]>;
  listWebhooksPage(params: WebhookListParams): Promise<WebhookPage<IWebhook>>;
  getWebhook(id: string, userId: string): Promise<IWebhook | null>;
  updateWebhook(id: string, userId: string, patch: WebhookUpdate): Promise<IWebhook | null>;
  deleteWebhook(id: string, userId: string): Promise<boolean>;
  createWebhookDelivery(input: WebhookDeliveryInput): Promise<IWebhookDelivery>;
  updateWebhookDelivery(id: string, patch: WebhookDeliveryUpdate): Promise<IWebhookDelivery | null>;
  listWebhookDeliveries(
    webhookId: string,
    userId: string,
    options?: { limit?: number; cursor?: string },
  ): Promise<IWebhookDelivery[]>;
  listWebhookDeliveriesPage(
    webhookId: string,
    userId: string,
    options?: { limit?: number; cursor?: string },
  ): Promise<WebhookPage<IWebhookDelivery>>;
}

function normalizePageLimit(limit: number | undefined, fallback = 50): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(limit), 200);
}

function cursorFilter(cursor: string | undefined): Record<string, unknown> | null {
  const decoded = decodeCursor(cursor);
  if (!decoded) {
    return null;
  }
  return {
    $or: [
      { createdAt: { $lt: decoded.createdAt } },
      { createdAt: decoded.createdAt, _id: { $lt: decoded.id } },
    ],
  };
}

export function createWebhookMethods(mongoose: typeof import('mongoose')): WebhookMethods {
  applyTenantIsolation(webhookSchema);
  applyTenantIsolation(webhookDeliverySchema);

  const Webhook = (): Model<IWebhook> =>
    (mongoose.models.Webhook as Model<IWebhook>) ??
    mongoose.model<IWebhook>('Webhook', webhookSchema);
  const WebhookDelivery = (): Model<IWebhookDelivery> =>
    (mongoose.models.WebhookDelivery as Model<IWebhookDelivery>) ??
    mongoose.model<IWebhookDelivery>('WebhookDelivery', webhookDeliverySchema);

  async function createWebhook(input: WebhookInput): Promise<IWebhook> {
    const created = await Webhook().create({
      userId: input.userId,
      tenantId: input.tenantId,
      name: input.name,
      url: input.url,
      events: input.events,
      secret: input.secret ?? `whsec_${randomBytes(24).toString('hex')}`,
      active: input.active ?? true,
    });
    return created.toObject() as IWebhook;
  }

  async function listWebhooks(params: WebhookListParams): Promise<IWebhook[]> {
    const filter: Record<string, unknown> = { userId: params.userId };
    if (params.tenantId) {
      filter.tenantId = params.tenantId;
    }
    if (params.active !== undefined) {
      filter.active = params.active;
    }
    const resumed = cursorFilter(params.cursor);
    if (resumed) {
      Object.assign(filter, resumed);
    }
    const query = Webhook().find(filter).sort({ createdAt: -1, _id: -1 });
    if (params.limit != null) {
      query.limit(normalizePageLimit(params.limit));
    }
    return await query.lean<IWebhook[]>();
  }

  async function listWebhooksPage(params: WebhookListParams): Promise<WebhookPage<IWebhook>> {
    const limit = normalizePageLimit(params.limit);
    const rows = await listWebhooks({ ...params, limit: limit + 1 });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last._id) : null,
    };
  }

  async function getWebhook(id: string, userId: string): Promise<IWebhook | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    return await Webhook().findOne({ _id: id, userId }).lean<IWebhook>();
  }

  async function updateWebhook(
    id: string,
    userId: string,
    patch: WebhookUpdate,
  ): Promise<IWebhook | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    for (const key of ['name', 'url', 'events', 'active', 'secret'] as const) {
      if (patch[key] !== undefined) {
        update[key] = patch[key];
      }
    }
    if (Object.keys(update).length === 0) {
      return await getWebhook(id, userId);
    }
    return await Webhook()
      .findOneAndUpdate({ _id: id, userId }, { $set: update }, { new: true, runValidators: true })
      .lean<IWebhook>();
  }

  async function deleteWebhook(id: string, userId: string): Promise<boolean> {
    if (!isValidObjectIdString(id)) {
      return false;
    }
    const result = await Webhook().deleteOne({ _id: id, userId });
    if (result.deletedCount > 0) {
      await WebhookDelivery().deleteMany({ webhookId: id, userId });
      return true;
    }
    return false;
  }

  async function createWebhookDelivery(input: WebhookDeliveryInput): Promise<IWebhookDelivery> {
    if (input.idempotencyKey) {
      const existing = await WebhookDelivery()
        .findOne({ webhookId: input.webhookId, idempotencyKey: input.idempotencyKey })
        .lean<IWebhookDelivery>();
      if (existing) {
        return existing;
      }
      try {
        const created = await WebhookDelivery().create({
          webhookId: input.webhookId,
          userId: input.userId,
          tenantId: input.tenantId,
          event: input.event,
          eventId: input.eventId,
          idempotencyKey: input.idempotencyKey,
          requestBody: input.requestBody,
          status: 'pending',
          attempts: 0,
        });
        return created.toObject() as IWebhookDelivery;
      } catch (error) {
        /** Concurrent emit for the same key: return the row the winner inserted. */
        if ((error as { code?: number })?.code === 11000) {
          const winner = await WebhookDelivery()
            .findOne({ webhookId: input.webhookId, idempotencyKey: input.idempotencyKey })
            .lean<IWebhookDelivery>();
          if (winner) {
            return winner;
          }
        }
        throw error;
      }
    }
    const created = await WebhookDelivery().create({
      webhookId: input.webhookId,
      userId: input.userId,
      tenantId: input.tenantId,
      event: input.event,
      eventId: input.eventId,
      requestBody: input.requestBody,
      status: 'pending',
      attempts: 0,
    });
    return created.toObject() as IWebhookDelivery;
  }

  async function updateWebhookDelivery(
    id: string,
    patch: WebhookDeliveryUpdate,
  ): Promise<IWebhookDelivery | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    for (const key of [
      'status',
      'attempts',
      'responseStatus',
      'error',
      'responseBody',
      'deliveredAt',
      'nextAttemptAt',
    ] as const) {
      if (patch[key] !== undefined) {
        update[key] = patch[key];
      }
    }
    return await WebhookDelivery()
      .findByIdAndUpdate(id, { $set: update }, { new: true })
      .lean<IWebhookDelivery>();
  }

  async function listWebhookDeliveries(
    webhookId: string,
    userId: string,
    options: { limit?: number; cursor?: string } = {},
  ): Promise<IWebhookDelivery[]> {
    if (!isValidObjectIdString(webhookId)) {
      return [];
    }
    const limit = normalizePageLimit(options.limit);
    const filter: Record<string, unknown> = { webhookId, userId };
    const resumed = cursorFilter(options.cursor);
    if (resumed) {
      Object.assign(filter, resumed);
    }
    return await WebhookDelivery()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean<IWebhookDelivery[]>();
  }

  async function listWebhookDeliveriesPage(
    webhookId: string,
    userId: string,
    options: { limit?: number; cursor?: string } = {},
  ): Promise<WebhookPage<IWebhookDelivery>> {
    if (!isValidObjectIdString(webhookId)) {
      return { items: [], nextCursor: null };
    }
    const limit = normalizePageLimit(options.limit);
    const rows = await listWebhookDeliveries(webhookId, userId, {
      ...options,
      limit: limit + 1,
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last._id) : null,
    };
  }

  return {
    createWebhook,
    listWebhooks,
    listWebhooksPage,
    getWebhook,
    updateWebhook,
    deleteWebhook,
    createWebhookDelivery,
    updateWebhookDelivery,
    listWebhookDeliveries,
    listWebhookDeliveriesPage,
  };
}

export type WebhookMethodsType = WebhookMethods;
