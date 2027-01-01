import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Model, Types } from 'mongoose';
import type {
  CreateOAuthClientInput,
  IOAuthClientDocument,
  OAuthClientCreateResult,
  OAuthClientListItem,
  VerifiedOAuthClient,
} from '~/types/oauthClient';
import { isValidObjectIdString } from '~/utils/objectId';

const CLIENT_ID_PREFIX = 'bz_oauth_';
const CLIENT_SECRET_PREFIX = 'bz_oauth_secret_';

export function hashOAuthClientSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

function normalizeRedirectUris(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') {
      continue;
    }
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export interface OAuthClientMethods {
  createOAuthClient(input: CreateOAuthClientInput): Promise<OAuthClientCreateResult>;
  listOAuthClients(userId: string | Types.ObjectId): Promise<OAuthClientListItem[]>;
  revokeOAuthClient(
    clientId: string | Types.ObjectId,
    userId: string | Types.ObjectId,
  ): Promise<OAuthClientListItem | null>;
  /** Looks up an active client, optionally verifying its secret hash. */
  verifyOAuthClient(clientId: string, clientSecret?: string): Promise<VerifiedOAuthClient | null>;
}

function toListItem(doc: IOAuthClientDocument): OAuthClientListItem {
  return {
    id: String(doc._id),
    name: doc.name,
    clientId: doc.clientId,
    secretPrefix: doc.secretPrefix,
    scopes: doc.scopes ?? [],
    redirectUris: doc.redirectUris ?? [],
    ...(doc.revokedAt ? { revokedAt: doc.revokedAt } : {}),
    ...(doc.lastUsedAt ? { lastUsedAt: doc.lastUsedAt } : {}),
    createdAt: doc.createdAt ?? new Date(),
  };
}

export function createOAuthClientMethods(mongoose: typeof import('mongoose')): OAuthClientMethods {
  const OAuthClient = (): Model<IOAuthClientDocument> =>
    mongoose.models.OAuthClient as Model<IOAuthClientDocument>;

  async function createOAuthClient(
    input: CreateOAuthClientInput,
  ): Promise<OAuthClientCreateResult> {
    const userId = String(input.userId);
    if (!isValidObjectIdString(userId)) {
      throw new Error('A valid userId is required');
    }
    const clientId = `${CLIENT_ID_PREFIX}${randomBytes(16).toString('hex')}`;
    const clientSecret = `${CLIENT_SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;
    const secretHash = hashOAuthClientSecret(clientSecret);
    const redirectUris = normalizeRedirectUris(input.redirectUris);
    const created = await OAuthClient().create({
      userId,
      name: input.name,
      clientId,
      secretHash,
      secretPrefix: clientSecret.slice(0, CLIENT_SECRET_PREFIX.length + 6),
      scopes: input.scopes,
      redirectUris,
      ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    });
    const doc = created.toObject() as IOAuthClientDocument;
    return {
      id: String(doc._id),
      name: doc.name,
      clientId: doc.clientId,
      clientSecret,
      secretPrefix: doc.secretPrefix,
      scopes: doc.scopes ?? input.scopes,
      redirectUris: doc.redirectUris ?? redirectUris,
      createdAt: doc.createdAt ?? new Date(),
    };
  }

  async function listOAuthClients(userId: string | Types.ObjectId): Promise<OAuthClientListItem[]> {
    const owner = String(userId);
    if (!isValidObjectIdString(owner)) {
      return [];
    }
    const docs = await OAuthClient()
      .find({ userId: owner })
      .select('-secretHash')
      .sort({ createdAt: -1, _id: -1 })
      .lean<IOAuthClientDocument[]>();
    return docs.map(toListItem);
  }

  async function revokeOAuthClient(
    clientId: string | Types.ObjectId,
    userId: string | Types.ObjectId,
  ): Promise<OAuthClientListItem | null> {
    const owner = String(userId);
    const id = String(clientId);
    if (!isValidObjectIdString(id) || !isValidObjectIdString(owner)) {
      return null;
    }
    const existing = await OAuthClient()
      .findOne({ _id: id, userId: owner })
      .select('-secretHash')
      .lean<IOAuthClientDocument>();
    if (!existing) {
      return null;
    }
    if (existing.revokedAt) {
      return toListItem(existing);
    }
    const revoked = await OAuthClient()
      .findOneAndUpdate(
        { _id: id, userId: owner },
        { $set: { revokedAt: new Date() } },
        { new: true },
      )
      .select('-secretHash')
      .lean<IOAuthClientDocument>();
    return revoked ? toListItem(revoked) : null;
  }

  async function verifyOAuthClient(
    clientId: string,
    clientSecret?: string,
  ): Promise<VerifiedOAuthClient | null> {
    if (typeof clientId !== 'string' || !clientId.trim()) {
      return null;
    }
    const doc = await OAuthClient()
      .findOne({ clientId: clientId.trim(), revokedAt: null })
      .select('+secretHash')
      .lean<IOAuthClientDocument>();
    if (!doc) {
      return null;
    }
    if (clientSecret !== undefined) {
      if (typeof clientSecret !== 'string' || !clientSecret) {
        return null;
      }
      const expected = doc.secretHash ?? '';
      const actual = hashOAuthClientSecret(clientSecret);
      if (
        expected.length !== actual.length ||
        !timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(actual, 'utf8'))
      ) {
        return null;
      }
    }
    return {
      id: String(doc._id),
      clientId: doc.clientId,
      userId: String(doc.userId),
      name: doc.name,
      scopes: doc.scopes ?? [],
      redirectUris: doc.redirectUris ?? [],
      ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
    };
  }

  return { createOAuthClient, listOAuthClients, revokeOAuthClient, verifyOAuthClient };
}
