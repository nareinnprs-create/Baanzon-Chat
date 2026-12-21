import type { FilterQuery, Model } from 'mongoose';
import type {
  CreateScimTokenInput,
  ScimFilter,
  ScimGroupInput,
  ScimGroupRecord,
  ScimListOptions,
  ScimToken,
  ScimTokenRecord,
  ScimUserInput,
  ScimUserRecord,
} from '~/types/enterprise';
import type { IGroup } from '~/types';
import type { IUser } from '~/types';
import { ensureEnterpriseModels } from '~/models/enterprise';
import { isValidObjectIdString } from '~/utils/objectId';
import { tenantStorage } from '~/config/tenantContext';

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export interface ScimMethods {
  createScimToken: (input: CreateScimTokenInput) => Promise<ScimToken>;
  listScimTokens: (tenantId?: string) => Promise<ScimToken[]>;
  revokeScimToken: (tenantId: string | undefined, id: string) => Promise<ScimToken | null>;
  findScimTokenByHash: (hash: string) => Promise<ScimTokenRecord | null>;
  touchScimToken: (id: string, at?: Date) => Promise<void>;
  scimListUsers: (
    tenantId: string | undefined,
    options: ScimListOptions,
  ) => Promise<{ users: ScimUserRecord[]; total: number }>;
  scimGetUser: (tenantId: string | undefined, id: string) => Promise<ScimUserRecord | null>;
  scimCreateUser: (tenantId: string | undefined, input: ScimUserInput) => Promise<ScimUserRecord>;
  scimUpdateUser: (
    tenantId: string | undefined,
    id: string,
    input: Partial<ScimUserInput>,
  ) => Promise<ScimUserRecord | null>;
  scimDeleteUser: (tenantId: string | undefined, id: string) => Promise<boolean>;
  scimListGroups: (
    tenantId: string | undefined,
    options: ScimListOptions,
  ) => Promise<{ groups: ScimGroupRecord[]; total: number }>;
  scimGetGroup: (tenantId: string | undefined, id: string) => Promise<ScimGroupRecord | null>;
  scimCreateGroup: (
    tenantId: string | undefined,
    input: ScimGroupInput,
  ) => Promise<ScimGroupRecord>;
  scimUpdateGroup: (
    tenantId: string | undefined,
    id: string,
    input: Partial<ScimGroupInput>,
  ) => Promise<ScimGroupRecord | null>;
  scimDeleteGroup: (tenantId: string | undefined, id: string) => Promise<boolean>;
  scimResolveGroupMembers: (
    tenantId: string | undefined,
    memberIds: string[],
  ) => Promise<ScimUserRecord[]>;
  scimResolveUsersByIds: (tenantId: string | undefined, ids: string[]) => Promise<ScimUserRecord[]>;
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function regex(value: string): { $regex: string; $options: string } {
  return { $regex: escapeRegex(value), $options: 'i' };
}

function mapUser(user: IUser & { _id?: { toString(): string } }): ScimUserRecord {
  const id = user._id?.toString() ?? user.id ?? '';
  return {
    id,
    ...(user.idOnTheSource ? { externalId: user.idOnTheSource } : {}),
    userName: user.email ?? user.username ?? id,
    ...(user.email ? { email: user.email } : {}),
    ...(user.username ? { username: user.username } : {}),
    ...(user.name ? { name: user.name } : {}),
    ...(user.role ? { role: user.role } : {}),
    ...(user.provider ? { provider: user.provider } : {}),
    active: user.scimActive !== false,
    ...(user.createdAt ? { createdAt: user.createdAt.toISOString() } : {}),
    ...(user.updatedAt ? { updatedAt: user.updatedAt.toISOString() } : {}),
  };
}

function mapGroup(group: IGroup & { _id?: { toString(): string } }): ScimGroupRecord {
  return {
    id: group._id?.toString() ?? '',
    ...(group.idOnTheSource ? { externalId: group.idOnTheSource } : {}),
    displayName: group.name,
    ...(group.description ? { description: group.description } : {}),
    memberIds: Array.isArray(group.memberIds) ? [...group.memberIds] : [],
    ...(group.createdAt ? { createdAt: group.createdAt.toISOString() } : {}),
    ...(group.updatedAt ? { updatedAt: group.updatedAt.toISOString() } : {}),
  };
}

function mapToken(doc: {
  _id?: { toString(): string };
  name: string;
  tokenPrefix: string;
  tenantId?: string;
  createdBy?: string;
  createdAt?: Date;
  lastUsedAt?: Date;
  revokedAt?: Date;
  expiresAt?: Date;
}): ScimToken {
  return {
    id: doc._id?.toString() ?? '',
    name: doc.name,
    tokenPrefix: doc.tokenPrefix,
    ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
    ...(doc.createdBy ? { createdBy: doc.createdBy } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.lastUsedAt ? { lastUsedAt: doc.lastUsedAt } : {}),
    ...(doc.revokedAt ? { revokedAt: doc.revokedAt } : {}),
    ...(doc.expiresAt ? { expiresAt: doc.expiresAt } : {}),
  };
}

function buildUserFilter(tenantId: string | undefined, filter?: ScimFilter): FilterQuery<IUser> {
  const query: FilterQuery<IUser> = { ...tenantMatch(tenantId) };
  if (!filter) return query;
  const { attribute, operator, value } = filter;
  switch (attribute.toLowerCase()) {
    case 'id':
      query._id = value;
      break;
    case 'username':
    case 'emails':
    case 'email':
      query.$or =
        operator === 'eq'
          ? [{ email: value.toLowerCase() }, { username: value.toLowerCase() }]
          : [{ email: regex(value) }, { username: regex(value) }];
      break;
    case 'displayname':
    case 'name':
      query.name = operator === 'eq' ? value : regex(value);
      break;
    case 'externalid':
      query.idOnTheSource = operator === 'eq' ? value : regex(value);
      break;
    case 'active':
      query.scimActive = value.toLowerCase() === 'true';
      break;
    default:
      query.$and = [...((query.$and as FilterQuery<IUser>[]) ?? []), { _id: { $in: [] } }];
      break;
  }
  return query;
}

function buildGroupFilter(tenantId: string | undefined, filter?: ScimFilter): FilterQuery<IGroup> {
  const query: FilterQuery<IGroup> = { ...tenantMatch(tenantId) };
  if (!filter) return query;
  const { attribute, operator, value } = filter;
  switch (attribute.toLowerCase()) {
    case 'id':
      query._id = value;
      break;
    case 'displayname':
      query.name = operator === 'eq' ? value : regex(value);
      break;
    case 'externalid':
      query.idOnTheSource = operator === 'eq' ? value : regex(value);
      break;
    default:
      query.$and = [...((query.$and as FilterQuery<IGroup>[]) ?? []), { _id: { $in: [] } }];
      break;
  }
  return query;
}

export function createScimMethods(mongoose: typeof import('mongoose')): ScimMethods {
  const models = () => ensureEnterpriseModels(mongoose);
  const User = () => mongoose.models.User as Model<IUser>;
  const Group = () => mongoose.models.Group as Model<IGroup>;

  async function createScimToken(input: CreateScimTokenInput): Promise<ScimToken> {
    const { ScimToken: ScimTokenModel } = models();
    return runInTenant(input.tenantId, async () => {
      const doc = await ScimTokenModel.create({
        name: input.name,
        tokenHash: input.tokenHash,
        tokenPrefix: input.tokenPrefix,
        ...(input.tenantId ? { tenantId: input.tenantId } : {}),
        ...(input.createdBy ? { createdBy: input.createdBy } : {}),
        ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      });
      return mapToken(doc.toObject());
    });
  }

  async function listScimTokens(tenantId?: string): Promise<ScimToken[]> {
    const { ScimToken: ScimTokenModel } = models();
    return runInTenant(tenantId, async () => {
      const docs = await ScimTokenModel.find(tenantMatch(tenantId))
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      return docs.map((doc) => mapToken(doc as never));
    });
  }

  async function revokeScimToken(
    tenantId: string | undefined,
    id: string,
  ): Promise<ScimToken | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { ScimToken: ScimTokenModel } = models();
    return runInTenant(tenantId, async () => {
      const doc = await ScimTokenModel.findOneAndUpdate(
        { _id: id, ...tenantMatch(tenantId), revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { new: true },
      ).lean();
      return doc ? mapToken(doc as never) : null;
    });
  }

  async function findScimTokenByHash(hash: string): Promise<ScimTokenRecord | null> {
    if (!hash) return null;
    const { ScimToken: ScimTokenModel } = models();
    const now = new Date();
    const doc = await ScimTokenModel.findOne({
      tokenHash: hash,
      revokedAt: null,
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }],
    }).lean();
    if (!doc) return null;
    const mapped = mapToken(doc as never);
    return { ...mapped, tokenHash: (doc as { tokenHash: string }).tokenHash };
  }

  async function touchScimToken(id: string, at: Date = new Date()): Promise<void> {
    if (!isValidObjectIdString(id)) return;
    const { ScimToken: ScimTokenModel } = models();
    await ScimTokenModel.updateOne({ _id: id }, { $set: { lastUsedAt: at } });
  }

  async function scimListUsers(
    tenantId: string | undefined,
    options: ScimListOptions,
  ): Promise<{ users: ScimUserRecord[]; total: number }> {
    const query = buildUserFilter(tenantId, options.filter);
    const skip = Math.max(0, options.startIndex - 1);
    return runInTenant(tenantId, async () => {
      const [users, total] = await Promise.all([
        User()
          .find(query)
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(options.count)
          .lean<IUser[]>(),
        User().countDocuments(query),
      ]);
      return { users: users.map((u) => mapUser(u as never)), total };
    });
  }

  async function scimGetUser(
    tenantId: string | undefined,
    id: string,
  ): Promise<ScimUserRecord | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    return runInTenant(tenantId, async () => {
      const user = await User()
        .findOne({ _id: id, ...tenantMatch(tenantId) })
        .lean<IUser>();
      return user ? mapUser(user as never) : null;
    });
  }

  async function scimCreateUser(
    tenantId: string | undefined,
    input: ScimUserInput,
  ): Promise<ScimUserRecord> {
    return runInTenant(tenantId, async () => {
      const userName = input.userName.trim();
      const email = (input.email ?? (userName.includes('@') ? userName : '')).trim().toLowerCase();
      if (!email) {
        throw new Error('SCIM user requires an email userName or emails value');
      }
      const username = input.username?.trim().toLowerCase() || undefined;
      const doc = await User().create({
        email,
        name: input.name?.trim() || userName,
        ...(username ? { username } : {}),
        role: input.role,
        provider: 'scim',
        emailVerified: true,
        scimActive: input.active !== false,
        ...(input.externalId ? { idOnTheSource: input.externalId } : {}),
        ...(tenantId ? { tenantId } : {}),
      });
      return mapUser(doc.toObject() as never);
    });
  }

  async function scimUpdateUser(
    tenantId: string | undefined,
    id: string,
    input: Partial<ScimUserInput>,
  ): Promise<ScimUserRecord | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    return runInTenant(tenantId, async () => {
      const update: Record<string, unknown> = {};
      if (input.userName !== undefined) {
        const userName = input.userName.trim();
        const email = (input.email ?? (userName.includes('@') ? userName : ''))
          .trim()
          .toLowerCase();
        if (email) update.email = email;
        else update.username = userName.toLowerCase();
      }
      if (input.email !== undefined) update.email = input.email.trim().toLowerCase();
      if (input.username !== undefined) update.username = input.username.trim().toLowerCase();
      if (input.name !== undefined) update.name = input.name;
      if (input.role !== undefined) update.role = input.role;
      if (input.active !== undefined) update.scimActive = input.active;
      if (input.externalId !== undefined) update.idOnTheSource = input.externalId;
      if (Object.keys(update).length === 0) {
        return scimGetUser(tenantId, id);
      }
      const doc = await User()
        .findOneAndUpdate(
          { _id: id, ...tenantMatch(tenantId) },
          { $set: update },
          { new: true, runValidators: true },
        )
        .lean<IUser>();
      return doc ? mapUser(doc as never) : null;
    });
  }

  async function scimDeleteUser(tenantId: string | undefined, id: string): Promise<boolean> {
    if (!OBJECT_ID_RE.test(id)) return false;
    return runInTenant(tenantId, async () => {
      const user = await User()
        .findOne({ _id: id, ...tenantMatch(tenantId) })
        .select('_id idOnTheSource')
        .lean<{ _id: { toString(): string }; idOnTheSource?: string }>();
      if (!user) return false;
      const refs = [user._id.toString(), ...(user.idOnTheSource ? [user.idOnTheSource] : [])];
      await Group().updateMany(
        { ...tenantMatch(tenantId), memberIds: { $in: refs } },
        { $pull: { memberIds: { $in: refs } } },
      );
      const result = await User().deleteOne({ _id: id, ...tenantMatch(tenantId) });
      return result.deletedCount === 1;
    });
  }

  async function scimListGroups(
    tenantId: string | undefined,
    options: ScimListOptions,
  ): Promise<{ groups: ScimGroupRecord[]; total: number }> {
    const query = buildGroupFilter(tenantId, options.filter);
    const skip = Math.max(0, options.startIndex - 1);
    return runInTenant(tenantId, async () => {
      const [groups, total] = await Promise.all([
        Group()
          .find(query)
          .sort({ name: 1, _id: 1 })
          .skip(skip)
          .limit(options.count)
          .lean<IGroup[]>(),
        Group().countDocuments(query),
      ]);
      return { groups: groups.map((g) => mapGroup(g as never)), total };
    });
  }

  async function scimGetGroup(
    tenantId: string | undefined,
    id: string,
  ): Promise<ScimGroupRecord | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    return runInTenant(tenantId, async () => {
      const group = await Group()
        .findOne({ _id: id, ...tenantMatch(tenantId) })
        .lean<IGroup>();
      return group ? mapGroup(group as never) : null;
    });
  }

  async function scimResolveUsersByIds(
    tenantId: string | undefined,
    ids: string[],
  ): Promise<ScimUserRecord[]> {
    const unique = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.length > 0)));
    if (unique.length === 0) return [];
    const objectIds = unique.filter((id) => OBJECT_ID_RE.test(id));
    return runInTenant(tenantId, async () => {
      const users = await User()
        .find({
          ...tenantMatch(tenantId),
          $or: [
            ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
            { idOnTheSource: { $in: unique } },
          ],
        })
        .lean<IUser[]>();
      return users.map((u) => mapUser(u as never));
    });
  }

  async function scimCreateGroup(
    tenantId: string | undefined,
    input: ScimGroupInput,
  ): Promise<ScimGroupRecord> {
    return runInTenant(tenantId, async () => {
      const members = input.memberIds?.length
        ? await scimResolveUsersByIds(tenantId, input.memberIds)
        : [];
      const memberIds = members.map((m) => m.externalId ?? m.id);
      const doc = await Group().create({
        name: input.displayName.trim(),
        description: input.description,
        source: 'local',
        ...(input.externalId ? { idOnTheSource: input.externalId } : {}),
        memberIds,
        ...(tenantId ? { tenantId } : {}),
      });
      return mapGroup(doc.toObject() as never);
    });
  }

  async function scimUpdateGroup(
    tenantId: string | undefined,
    id: string,
    input: Partial<ScimGroupInput>,
  ): Promise<ScimGroupRecord | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    return runInTenant(tenantId, async () => {
      const update: Record<string, unknown> = {};
      if (input.displayName !== undefined) update.name = input.displayName.trim();
      if (input.description !== undefined) update.description = input.description;
      if (input.externalId !== undefined) update.idOnTheSource = input.externalId;
      if (input.memberIds !== undefined) {
        const members = await scimResolveUsersByIds(tenantId, input.memberIds);
        update.memberIds = members.map((m) => m.externalId ?? m.id);
      }
      if (Object.keys(update).length === 0) {
        return scimGetGroup(tenantId, id);
      }
      const doc = await Group()
        .findOneAndUpdate(
          { _id: id, ...tenantMatch(tenantId) },
          { $set: update },
          { new: true, runValidators: true },
        )
        .lean<IGroup>();
      return doc ? mapGroup(doc as never) : null;
    });
  }

  async function scimDeleteGroup(tenantId: string | undefined, id: string): Promise<boolean> {
    if (!OBJECT_ID_RE.test(id)) return false;
    return runInTenant(tenantId, async () => {
      const result = await Group().deleteOne({ _id: id, ...tenantMatch(tenantId) });
      return result.deletedCount === 1;
    });
  }

  async function scimResolveGroupMembers(
    tenantId: string | undefined,
    memberIds: string[],
  ): Promise<ScimUserRecord[]> {
    if (!memberIds || memberIds.length === 0) return [];
    const unique = Array.from(new Set(memberIds));
    const objectIds = unique.filter((id) => OBJECT_ID_RE.test(id));
    return runInTenant(tenantId, async () => {
      const users = await User()
        .find({
          ...tenantMatch(tenantId),
          $or: [
            ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
            { idOnTheSource: { $in: unique } },
          ],
        })
        .lean<IUser[]>();
      return users.map((u) => mapUser(u as never));
    });
  }

  return {
    createScimToken,
    listScimTokens,
    revokeScimToken,
    findScimTokenByHash,
    touchScimToken,
    scimListUsers,
    scimGetUser,
    scimCreateUser,
    scimUpdateUser,
    scimDeleteUser,
    scimListGroups,
    scimGetGroup,
    scimCreateGroup,
    scimUpdateGroup,
    scimDeleteGroup,
    scimResolveGroupMembers,
    scimResolveUsersByIds,
  };
}
