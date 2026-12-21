import type { FilterQuery } from 'mongoose';
import type {
  CreateDomainVerificationInput,
  DomainVerification,
  IDomainVerification,
  SetDomainVerificationResultInput,
} from '~/types/enterprise';
import { ensureEnterpriseModels } from '~/models/enterprise';
import { tenantStorage } from '~/config/tenantContext';

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export interface DomainVerificationMethods {
  listDomainVerifications: (tenantId?: string) => Promise<DomainVerification[]>;
  getDomainVerification: (
    tenantId: string | undefined,
    id: string,
  ) => Promise<DomainVerification | null>;
  findDomainVerificationByDomain: (
    tenantId: string | undefined,
    domain: string,
  ) => Promise<DomainVerification | null>;
  createDomainVerification: (
    tenantId: string | undefined,
    input: CreateDomainVerificationInput,
  ) => Promise<DomainVerification>;
  setDomainVerificationResult: (
    tenantId: string | undefined,
    id: string,
    result: SetDomainVerificationResultInput,
  ) => Promise<DomainVerification | null>;
  deleteDomainVerification: (
    tenantId: string | undefined,
    id: string,
  ) => Promise<DomainVerification | null>;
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

function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/\.$/, '');
}

function mapDomain(
  doc: IDomainVerification & { _id?: { toString(): string } },
): DomainVerification {
  return {
    id: doc._id?.toString() ?? '',
    ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
    domain: doc.domain,
    verificationToken: doc.verificationToken,
    status: doc.status,
    ...(doc.verifiedAt ? { verifiedAt: doc.verifiedAt } : {}),
    ...(doc.lastCheckedAt ? { lastCheckedAt: doc.lastCheckedAt } : {}),
    ...(doc.lastError ? { lastError: doc.lastError } : {}),
    ...(doc.createdBy ? { createdBy: doc.createdBy } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

export function createDomainVerificationMethods(
  mongoose: typeof import('mongoose'),
): DomainVerificationMethods {
  const models = () => ensureEnterpriseModels(mongoose);

  async function listDomainVerifications(tenantId?: string): Promise<DomainVerification[]> {
    const { DomainVerification: Model } = models();
    return runInTenant(tenantId, async () => {
      const docs = await Model.find(tenantMatch(tenantId)).sort({ domain: 1 }).lean();
      return docs.map((doc) => mapDomain(doc as never));
    });
  }

  async function getDomainVerification(
    tenantId: string | undefined,
    id: string,
  ): Promise<DomainVerification | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { DomainVerification: Model } = models();
    return runInTenant(tenantId, async () => {
      const doc = await Model.findOne({ _id: id, ...tenantMatch(tenantId) }).lean();
      return doc ? mapDomain(doc as never) : null;
    });
  }

  async function findDomainVerificationByDomain(
    tenantId: string | undefined,
    domain: string,
  ): Promise<DomainVerification | null> {
    const normalized = normalizeDomain(domain);
    if (!normalized) return null;
    const { DomainVerification: Model } = models();
    return runInTenant(tenantId, async () => {
      const doc = await Model.findOne({
        domain: normalized,
        ...tenantMatch(tenantId),
      }).lean();
      return doc ? mapDomain(doc as never) : null;
    });
  }

  async function createDomainVerification(
    tenantId: string | undefined,
    input: CreateDomainVerificationInput,
  ): Promise<DomainVerification> {
    const normalized = normalizeDomain(input.domain);
    if (!normalized) throw new Error('domain is required');
    const { DomainVerification: Model } = models();
    return runInTenant(tenantId, async () => {
      const doc = await Model.create({
        ...(tenantId ? { tenantId } : {}),
        domain: normalized,
        verificationToken: input.verificationToken,
        status: 'pending',
        ...(input.createdBy ? { createdBy: input.createdBy } : {}),
      });
      return mapDomain(doc.toObject() as never);
    });
  }

  async function setDomainVerificationResult(
    tenantId: string | undefined,
    id: string,
    result: SetDomainVerificationResultInput,
  ): Promise<DomainVerification | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { DomainVerification: Model } = models();
    const checkedAt = result.checkedAt ?? new Date();
    const update: Record<string, unknown> = {
      lastCheckedAt: checkedAt,
      ...(result.verified
        ? { status: 'verified', verifiedAt: checkedAt }
        : { status: 'pending', lastError: result.error }),
    };
    const updateOperation = result.verified
      ? { $set: update, $unset: { lastError: '' } }
      : { $set: update };
    return runInTenant(tenantId, async () => {
      const doc = await Model.findOneAndUpdate(
        { _id: id, ...tenantMatch(tenantId) },
        updateOperation,
        { new: true, runValidators: true },
      ).lean();
      return doc ? mapDomain(doc as never) : null;
    });
  }

  async function deleteDomainVerification(
    tenantId: string | undefined,
    id: string,
  ): Promise<DomainVerification | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { DomainVerification: Model } = models();
    return runInTenant(tenantId, async () => {
      const doc = await Model.findOneAndDelete({
        _id: id,
        ...tenantMatch(tenantId),
      }).lean();
      return doc ? mapDomain(doc as never) : null;
    });
  }

  return {
    listDomainVerifications,
    getDomainVerification,
    findDomainVerificationByDomain,
    createDomainVerification,
    setDomainVerificationResult,
    deleteDomainVerification,
  };
}
