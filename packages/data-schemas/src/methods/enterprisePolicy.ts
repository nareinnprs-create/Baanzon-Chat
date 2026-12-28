import type { FilterQuery, Model } from 'mongoose';
import type {
  EnterprisePolicy,
  EnterprisePolicyKind,
  IEnterprisePolicy,
  UpsertEnterprisePolicyInput,
} from '~/types/enterprise';
import { ensureEnterpriseModels } from '~/models/enterprise';
import { tenantStorage } from '~/config/tenantContext';

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export interface EnterprisePolicyMethods {
  listEnterprisePolicies: (
    kind: EnterprisePolicyKind,
    tenantId?: string,
  ) => Promise<EnterprisePolicy[]>;
  upsertEnterprisePolicy: (
    tenantId: string | undefined,
    input: UpsertEnterprisePolicyInput,
  ) => Promise<EnterprisePolicy>;
  deleteEnterprisePolicy: (
    tenantId: string | undefined,
    kind: EnterprisePolicyKind,
    id: string,
  ) => Promise<EnterprisePolicy | null>;
}

function runInTenant<T>(tenantId: string | undefined, fn: () => Promise<T>): Promise<T> {
  if (typeof tenantId === 'string' && tenantId.trim().length > 0) {
    return tenantStorage.run({ tenantId }, fn);
  }
  return fn();
}

function tenantMatch(tenantId?: string): FilterQuery<unknown> {
  if (typeof tenantId === 'string' && tenantId.trim().length > 0) {
    return { tenantId };
  }
  return { $or: [{ tenantId: { $exists: false } }, { tenantId: null }, { tenantId: '' }] };
}

function mapPolicy(doc: IEnterprisePolicy & { _id?: { toString(): string } }): EnterprisePolicy {
  return {
    id: doc._id?.toString() ?? '',
    ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
    kind: doc.kind,
    scope: doc.scope,
    targetId: doc.targetId,
    enabled: doc.enabled !== false,
    ...(Array.isArray(doc.cidrs) ? { cidrs: [...doc.cidrs] } : {}),
    ...(doc.residency
      ? {
          residency: {
            region: doc.residency.region,
            ...(doc.residency.storageRegion != null
              ? { storageRegion: doc.residency.storageRegion }
              : {}),
            ...(Array.isArray(doc.residency.allowedProviders)
              ? { allowedProviders: [...doc.residency.allowedProviders] }
              : {}),
          },
        }
      : {}),
    ...(doc.updatedBy ? { updatedBy: doc.updatedBy } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

export function createEnterprisePolicyMethods(
  mongoose: typeof import('mongoose'),
): EnterprisePolicyMethods {
  const model = (): Model<IEnterprisePolicy> =>
    ensureEnterpriseModels(mongoose).EnterprisePolicy as Model<IEnterprisePolicy>;

  async function listEnterprisePolicies(
    kind: EnterprisePolicyKind,
    tenantId?: string,
  ): Promise<EnterprisePolicy[]> {
    return runInTenant(tenantId, async () => {
      const docs = await model()
        .find({ kind, ...tenantMatch(tenantId) })
        .sort({ scope: 1, targetId: 1 })
        .lean();
      return docs.map((doc) => mapPolicy(doc as never));
    });
  }

  async function upsertEnterprisePolicy(
    tenantId: string | undefined,
    input: UpsertEnterprisePolicyInput,
  ): Promise<EnterprisePolicy> {
    return runInTenant(tenantId, async () => {
      const set: Record<string, unknown> = {
        enabled: input.enabled !== false,
        ...(input.updatedBy ? { updatedBy: input.updatedBy } : {}),
      };
      const unset: Record<string, 1> = {};
      if (input.kind === 'ip_allowlist') {
        set.cidrs = Array.isArray(input.cidrs) ? input.cidrs : [];
        unset.residency = 1;
      } else {
        set.residency = input.residency;
        unset.cidrs = 1;
      }
      const update: Record<string, unknown> = { $set: set };
      if (Object.keys(unset).length > 0) update.$unset = unset;
      if (tenantId) update.$setOnInsert = { tenantId };
      const doc = await model().findOneAndUpdate(
        {
          kind: input.kind,
          scope: input.scope,
          targetId: input.targetId,
          ...tenantMatch(tenantId),
        },
        update,
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
      );
      return mapPolicy(doc as never);
    });
  }

  async function deleteEnterprisePolicy(
    tenantId: string | undefined,
    kind: EnterprisePolicyKind,
    id: string,
  ): Promise<EnterprisePolicy | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    return runInTenant(tenantId, async () => {
      const doc = await model()
        .findOneAndDelete({ _id: id, kind, ...tenantMatch(tenantId) })
        .lean();
      return doc ? mapPolicy(doc as never) : null;
    });
  }

  return { listEnterprisePolicies, upsertEnterprisePolicy, deleteEnterprisePolicy };
}
