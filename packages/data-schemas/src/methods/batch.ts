import type { Model } from 'mongoose';
import type { IBatch, IBatchRequest, BatchStatus } from '~/schema/batch';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import { isValidObjectIdString } from '~/utils/objectId';
import { batchSchema } from '~/schema/batch';

export interface BatchRequestInput {
  custom_id: string;
  method?: string;
  url?: string;
  body: Record<string, unknown>;
}

export interface BatchCreateInput {
  userId: string;
  tenantId?: string;
  endpoint?: string;
  inputFileId?: string;
  completionWindow?: string;
  requests: BatchRequestInput[];
  metadata?: Record<string, string>;
  expiresAt?: Date;
}

export interface BatchRequestPatch {
  status?: IBatchRequest['status'];
  response?: IBatchRequest['response'];
  error?: IBatchRequest['error'];
  startedAt?: Date;
  completedAt?: Date;
}

export interface BatchPatch {
  status?: BatchStatus;
  outputFileId?: string;
  error?: string;
  startedAt?: Date;
  completedAt?: Date;
  cancelledAt?: Date;
  requestCounts?: IBatch['requestCounts'];
  requests?: IBatchRequest[];
}

export interface BatchMethods {
  createBatch(input: BatchCreateInput): Promise<IBatch>;
  getBatch(id: string, userId: string): Promise<IBatch | null>;
  getBatchById(id: string): Promise<IBatch | null>;
  listBatches(params: {
    userId: string;
    tenantId?: string;
    limit?: number;
    after?: string;
  }): Promise<{ data: IBatch[]; hasMore: boolean }>;
  updateBatch(id: string, patch: BatchPatch): Promise<IBatch | null>;
  startBatch(id: string): Promise<IBatch | null>;
  updateBatchRequest(
    batchId: string,
    customId: string,
    patch: BatchRequestPatch,
  ): Promise<IBatch | null>;
  cancelBatch(id: string, userId: string): Promise<IBatch | null>;
  listPendingBatches(): Promise<IBatch[]>;
}

export function createBatchMethods(mongoose: typeof import('mongoose')): BatchMethods {
  applyTenantIsolation(batchSchema);

  const Batch = (): Model<IBatch> =>
    (mongoose.models.Batch as Model<IBatch>) ?? mongoose.model<IBatch>('Batch', batchSchema);

  async function createBatch(input: BatchCreateInput): Promise<IBatch> {
    const requests: IBatchRequest[] = input.requests.map((request) => ({
      custom_id: request.custom_id,
      method: request.method ?? 'POST',
      url: request.url ?? '/v1/chat/completions',
      body: request.body,
      status: 'pending',
    }));
    const created = await Batch().create({
      userId: input.userId,
      tenantId: input.tenantId,
      endpoint: input.endpoint ?? '/v1/chat/completions',
      inputFileId: input.inputFileId,
      completionWindow: input.completionWindow ?? '24h',
      status: 'validating',
      requests,
      requestCounts: { total: requests.length, completed: 0, failed: 0 },
      metadata: input.metadata,
      expiresAt: input.expiresAt,
    });
    return created.toObject() as IBatch;
  }

  async function getBatch(id: string, userId: string): Promise<IBatch | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    return await Batch().findOne({ _id: id, userId }).lean<IBatch>();
  }

  async function getBatchById(id: string): Promise<IBatch | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    return await Batch().findById(id).lean<IBatch>();
  }

  async function listBatches(params: {
    userId: string;
    tenantId?: string;
    limit?: number;
    after?: string;
  }): Promise<{ data: IBatch[]; hasMore: boolean }> {
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
    const filter: Record<string, unknown> = { userId: params.userId };
    if (params.tenantId) {
      filter.tenantId = params.tenantId;
    }
    if (params.after && isValidObjectIdString(params.after)) {
      filter._id = { $lt: params.after };
    }
    const rows = await Batch()
      .find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean<IBatch[]>();
    const hasMore = rows.length > limit;
    return { data: hasMore ? rows.slice(0, limit) : rows, hasMore };
  }

  async function updateBatch(id: string, patch: BatchPatch): Promise<IBatch | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    for (const key of [
      'status',
      'outputFileId',
      'error',
      'startedAt',
      'completedAt',
      'cancelledAt',
      'requestCounts',
      'requests',
    ] as const) {
      if (patch[key] !== undefined) {
        update[key] = patch[key];
      }
    }
    return await Batch()
      .findByIdAndUpdate(id, { $set: update }, { new: true, runValidators: true })
      .lean<IBatch>();
  }

  async function startBatch(id: string): Promise<IBatch | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    return await Batch()
      .findOneAndUpdate(
        { _id: id, status: 'validating' },
        { $set: { status: 'in_progress', startedAt: new Date() } },
        { new: true },
      )
      .lean<IBatch>();
  }

  async function updateBatchRequest(
    batchId: string,
    customId: string,
    patch: BatchRequestPatch,
  ): Promise<IBatch | null> {
    if (!isValidObjectIdString(batchId)) {
      return null;
    }
    const set: Record<string, unknown> = {};
    for (const key of ['status', 'response', 'error', 'startedAt', 'completedAt'] as const) {
      if (patch[key] !== undefined) {
        set[`requests.$[request].${key}`] = patch[key];
      }
    }
    return await Batch()
      .findOneAndUpdate(
        { _id: batchId },
        { $set: set },
        { arrayFilters: [{ 'request.custom_id': customId }], new: true },
      )
      .lean<IBatch>();
  }

  async function cancelBatch(id: string, userId: string): Promise<IBatch | null> {
    if (!isValidObjectIdString(id)) {
      return null;
    }
    return await Batch()
      .findOneAndUpdate(
        { _id: id, userId, status: { $in: ['validating', 'in_progress', 'finalizing'] } },
        {
          $set: {
            status: 'cancelled',
            cancelledAt: new Date(),
            completedAt: new Date(),
            'requests.$[pending].status': 'cancelled',
          },
        },
        {
          arrayFilters: [{ 'pending.status': { $in: ['pending', 'in_progress'] } }],
          new: true,
        },
      )
      .lean<IBatch>();
  }

  async function listPendingBatches(): Promise<IBatch[]> {
    return await Batch()
      .find({ status: { $in: ['validating', 'in_progress', 'finalizing'] } })
      .sort({ createdAt: 1 })
      .limit(50)
      .lean<IBatch[]>();
  }

  return {
    createBatch,
    getBatch,
    getBatchById,
    listBatches,
    updateBatch,
    startBatch,
    updateBatchRequest,
    cancelBatch,
    listPendingBatches,
  };
}

export type BatchMethodsType = BatchMethods;
