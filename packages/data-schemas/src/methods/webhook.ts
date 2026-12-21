import { randomBytes } from 'crypto';
import type { Model } from 'mongoose';
import type { IWebhook, IWebhookDelivery } from '~/schema/webhook';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import { webhookSchema, webhookDeliverySchema } from '~/schema/webhook';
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

export interface WebhookMethods {
  createWebhook(input: WebhookInput): Promise<IWebhook>;
  listWebhooks(params: {
    userId: string;
    tenantId?: string;
    active?: boolean;
  }): Promise<IWebhook[]>;
  getWebhook(id: string, userId: string): Promise<IWebhook | null>;
  updateWebhook(id: string, userId: string, patch: WebhookUpdate): Promise<IWebhook | null>;
  deleteWebhook(id: string, userId: string): Promise<boolean>;
  createWebhookDelivery(input: WebhookDeliveryInput): Promise<IWebhookDelivery>;
  updateWebhookDelivery(id: string, patch: WebhookDeliveryUpdate): Promise<IWebhookDelivery | null>;
  listWebhookDeliveries(
    webhookId: string,
    userId: string,
    options?: { limit?: number },
  ): Promise<IWebhookDelivery[]>;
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

  async function listWebhooks(params: {
    userId: string;
    tenantId?: string;
    active?: boolean;
  }): Promise<IWebhook[]> {
    const filter: Record<string, unknown> = { userId: params.userId };
    if (params.tenantId) {
      filter.tenantId = params.tenantId;
    }
    if (params.active !== undefined) {
      filter.active = params.active;
    }
    return await Webhook().find(filter).sort({ createdAt: -1 }).lean<IWebhook[]>();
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
    options: { limit?: number } = {},
  ): Promise<IWebhookDelivery[]> {
    if (!isValidObjectIdString(webhookId)) {
      return [];
    }
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    return await WebhookDelivery()
      .find({ webhookId, userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<IWebhookDelivery[]>();
  }

  return {
    createWebhook,
    listWebhooks,
    getWebhook,
    updateWebhook,
    deleteWebhook,
    createWebhookDelivery,
    updateWebhookDelivery,
    listWebhookDeliveries,
  };
}

export type WebhookMethodsType = WebhookMethods;
