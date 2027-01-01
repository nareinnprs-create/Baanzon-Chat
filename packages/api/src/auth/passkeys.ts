import { createHash, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

/**
 * WebAuthn / passkey registration and login (AUTH-02).
 *
 * Verification uses `@simplewebauthn/server`; credentials are stored in Mongo
 * (`passkey_credentials`) through an injectable store and the short-lived
 * challenge is kept in a single-use store (in-memory by default, injectable
 * for Redis/multi-replica). The credential signature counter is checked on
 * every login: a non-zero counter that does not advance is rejected as a
 * cloned authenticator. When the dependency or RP configuration is missing the
 * endpoints fail closed with 501 and the UI reports the honest unavailable
 * state.
 */
export const PASSKEYS_REQUIRED_DEPENDENCY = '@simplewebauthn/server';
export const PASSKEYS_BROWSER_DEPENDENCY = '@simplewebauthn/browser';

export const PASSKEYS_UNAVAILABLE_BODY = {
  error: 'Passkeys are not available on this server',
  code: 'PASSKEYS_UNAVAILABLE',
  requiredDependency: PASSKEYS_REQUIRED_DEPENDENCY,
  browserDependency: PASSKEYS_BROWSER_DEPENDENCY,
} as const;

export type PasskeyUnavailableReason = 'webauthn_dependency_missing' | 'passkeys_not_configured';

export interface PasskeyStatus {
  available: boolean;
  enabled: boolean;
  reason?: PasskeyUnavailableReason;
  requiredDependency: typeof PASSKEYS_REQUIRED_DEPENDENCY;
  browserDependency: typeof PASSKEYS_BROWSER_DEPENDENCY;
}

export interface PasskeyConfig {
  rpId: string;
  rpName: string;
  origin: string;
}

export interface PasskeyCredentialRecord {
  /** Base64url credential id; primary key in the credential store. */
  id: string;
  userId: string;
  publicKey: string;
  counter: number;
  transports?: string[];
  deviceType?: string;
  backedUp?: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

export interface PasskeyCredentialStore {
  listByUser(userId: string): Promise<PasskeyCredentialRecord[]> | PasskeyCredentialRecord[];
  getById(id: string): Promise<PasskeyCredentialRecord | null> | PasskeyCredentialRecord | null;
  insert(record: PasskeyCredentialRecord): Promise<void> | void;
  updateCounter(id: string, counter: number, lastUsedAt: string): Promise<void> | void;
}

export interface PasskeyChallengeStore {
  save(key: string, challenge: string, ttlMs: number): Promise<void> | void;
  consume(key: string): Promise<string | null> | string | null;
}

export interface PasskeyUser {
  id: string;
  email?: string;
  username?: string;
  name?: string;
  twoFactorEnabled?: boolean;
  suspended?: boolean;
}

export interface PasskeyUserLookup {
  findById(userId: string): Promise<PasskeyUser | null> | PasskeyUser | null;
  findByEmail(email: string): Promise<PasskeyUser | null> | PasskeyUser | null;
}

interface WebAuthnVerificationInfo {
  verified: boolean;
  registrationInfo?: {
    credential?: {
      id?: string;
      publicKey?: Uint8Array;
      counter?: number;
      transports?: string[];
    };
    credentialDeviceType?: string;
    credentialBackedUp?: boolean;
  };
  authenticationInfo?: {
    newCounter?: number;
  };
}

export interface PasskeyWebAuthn {
  generateRegistrationOptions(options: Record<string, unknown>): Promise<Record<string, unknown>>;
  verifyRegistrationResponse(options: Record<string, unknown>): Promise<WebAuthnVerificationInfo>;
  generateAuthenticationOptions(options: Record<string, unknown>): Promise<Record<string, unknown>>;
  verifyAuthenticationResponse(options: Record<string, unknown>): Promise<WebAuthnVerificationInfo>;
}

export interface PasskeyHandlerDeps {
  webauthn?: PasskeyWebAuthn | null;
  config?: PasskeyConfig | null;
  store?: PasskeyCredentialStore | null;
  challenges?: PasskeyChallengeStore;
  users?: PasskeyUserLookup;
  now?: () => Date;
  /**
   * Optional session issuer called after a successful passkey login assertion.
   * When omitted the verify endpoint returns the verified user without a
   * session token (the host route must wire token issuance for login).
   */
  onLoginVerified?: (
    req: Request,
    user: PasskeyUser,
    res: Response,
  ) => Promise<Response> | Response;
}

export interface PasskeyHandlers {
  getStatus: (req: Request, res: Response) => Response;
  registerOptions: (req: Request, res: Response) => Promise<Response> | Response;
  registerVerify: (req: Request, res: Response) => Promise<Response> | Response;
  loginOptions: (req: Request, res: Response) => Promise<Response> | Response;
  loginVerify: (req: Request, res: Response) => Promise<Response> | Response;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CREDENTIALS_PER_USER = 20;

function loadWebAuthn(): PasskeyWebAuthn | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(PASSKEYS_REQUIRED_DEPENDENCY) as PasskeyWebAuthn;
  } catch {
    return null;
  }
}

export function resolvePasskeyConfig(env: NodeJS.ProcessEnv = process.env): PasskeyConfig | null {
  const explicitRpId = (env.PASSKEY_RP_ID || env.RP_ID || '').trim();
  const domain = (env.DOMAIN_CLIENT || env.DOMAIN_SERVER || '').trim();
  let domainHost = '';
  let domainOrigin = '';
  if (domain) {
    try {
      const parsed = new URL(domain);
      domainHost = parsed.hostname;
      domainOrigin = parsed.origin;
    } catch {
      // ignore malformed domain env; explicit PASSKEY_* still works
    }
  }
  const rpId = explicitRpId || domainHost;
  if (!rpId) {
    return null;
  }
  const origin = (env.PASSKEY_ORIGIN || env.RP_ORIGIN || domainOrigin || `https://${rpId}`)
    .trim()
    .replace(/\/+$/, '');
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') {
      return null;
    }
  } catch {
    return null;
  }
  const rpName = (env.PASSKEY_RP_NAME || 'Baanzon Chat').trim() || 'Baanzon Chat';
  return { rpId, rpName, origin };
}

export function getPasskeyStatus(
  deps: Pick<PasskeyHandlerDeps, 'webauthn' | 'config'> = {},
): PasskeyStatus {
  const webauthn = deps.webauthn === undefined ? loadWebAuthn() : deps.webauthn;
  if (!webauthn) {
    return {
      available: false,
      enabled: false,
      reason: 'webauthn_dependency_missing',
      requiredDependency: PASSKEYS_REQUIRED_DEPENDENCY,
      browserDependency: PASSKEYS_BROWSER_DEPENDENCY,
    };
  }
  const config = deps.config === undefined ? resolvePasskeyConfig() : deps.config;
  if (!config) {
    return {
      available: false,
      enabled: false,
      reason: 'passkeys_not_configured',
      requiredDependency: PASSKEYS_REQUIRED_DEPENDENCY,
      browserDependency: PASSKEYS_BROWSER_DEPENDENCY,
    };
  }
  return {
    available: true,
    enabled: true,
    requiredDependency: PASSKEYS_REQUIRED_DEPENDENCY,
    browserDependency: PASSKEYS_BROWSER_DEPENDENCY,
  };
}

/** In-memory single-use challenge store (default single-process fallback). */
export function createMemoryPasskeyChallengeStore(
  now: () => Date = () => new Date(),
): PasskeyChallengeStore {
  const entries = new Map<string, { challenge: string; expiresAt: number }>();
  return {
    save(key, challenge, ttlMs) {
      entries.set(key, { challenge, expiresAt: now().getTime() + ttlMs });
    },
    consume(key) {
      const entry = entries.get(key);
      if (!entry) return null;
      entries.delete(key);
      return entry.expiresAt > now().getTime() ? entry.challenge : null;
    },
  };
}

interface MongoCollectionLike {
  find(filter: Record<string, unknown>): { toArray(): Promise<Record<string, unknown>[]> };
  findOne(filter: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  insertOne(doc: Record<string, unknown>): Promise<unknown>;
  updateOne(filter: Record<string, unknown>, update: Record<string, unknown>): Promise<unknown>;
}

function mapCredential(doc: Record<string, unknown> | null): PasskeyCredentialRecord | null {
  if (!doc || typeof doc._id !== 'string' || typeof doc.userId !== 'string') return null;
  if (typeof doc.publicKey !== 'string') return null;
  return {
    id: doc._id,
    userId: doc.userId,
    publicKey: doc.publicKey,
    counter: typeof doc.counter === 'number' && Number.isFinite(doc.counter) ? doc.counter : 0,
    ...(Array.isArray(doc.transports)
      ? { transports: doc.transports.filter((t): t is string => typeof t === 'string') }
      : {}),
    ...(typeof doc.deviceType === 'string' ? { deviceType: doc.deviceType } : {}),
    ...(typeof doc.backedUp === 'boolean' ? { backedUp: doc.backedUp } : {}),
    createdAt: String(doc.createdAt ?? ''),
    ...(typeof doc.lastUsedAt === 'string' ? { lastUsedAt: doc.lastUsedAt } : {}),
  };
}

/** Mongo-backed credential store (collection `passkey_credentials`). */
export function createMongoPasskeyCredentialStore(db: {
  collection(name: string): unknown;
}): PasskeyCredentialStore {
  const collection = (): MongoCollectionLike =>
    db.collection('passkey_credentials') as MongoCollectionLike;
  return {
    async listByUser(userId) {
      const rows = await collection().find({ userId }).toArray();
      return rows
        .map((row) => mapCredential(row))
        .filter((row): row is PasskeyCredentialRecord => row != null);
    },
    async getById(id) {
      return mapCredential(await collection().findOne({ _id: id }));
    },
    async insert(record) {
      const { id, ...rest } = record;
      await collection().insertOne({ _id: id, ...rest });
    },
    async updateCounter(id, counter, lastUsedAt) {
      await collection().updateOne({ _id: id }, { $set: { counter, lastUsedAt } });
    },
  };
}

function defaultMongoDb(): { collection(name: string): unknown } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mongoose = require('mongoose') as {
      connection?: { db?: { collection(name: string): unknown } | null };
    };
    return mongoose.connection?.db ?? null;
  } catch {
    return null;
  }
}

function defaultUsers(): PasskeyUserLookup {
  const db = () => defaultMongoDb();
  return {
    async findById(userId) {
      const database = db();
      if (!database) return null;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mongoose = require('mongoose') as {
          Types: { ObjectId: new (value: string) => unknown };
        };
        const doc = await (
          database.collection('users') as {
            findOne(filter: Record<string, unknown>): Promise<Record<string, unknown> | null>;
          }
        ).findOne({ _id: new mongoose.Types.ObjectId(String(userId)) });
        return mapUser(doc);
      } catch {
        return null;
      }
    },
    async findByEmail(email) {
      const database = db();
      if (!database) return null;
      const doc = await (
        database.collection('users') as {
          findOne(filter: Record<string, unknown>): Promise<Record<string, unknown> | null>;
        }
      ).findOne({ email: String(email).trim().toLowerCase() });
      return mapUser(doc);
    },
  };
}

function mapUser(doc: Record<string, unknown> | null): PasskeyUser | null {
  if (!doc) return null;
  const rawId = doc._id;
  let id = '';
  if (typeof rawId === 'string') {
    id = rawId;
  } else if (rawId != null && typeof (rawId as { toString?: unknown }).toString === 'function') {
    id = String(rawId);
  }
  if (!id) return null;
  return {
    id,
    ...(typeof doc.email === 'string' ? { email: doc.email } : {}),
    ...(typeof doc.username === 'string' ? { username: doc.username } : {}),
    ...(typeof doc.name === 'string' ? { name: doc.name } : {}),
    ...(typeof doc.twoFactorEnabled === 'boolean'
      ? { twoFactorEnabled: doc.twoFactorEnabled }
      : {}),
    ...(typeof doc.suspended === 'boolean' ? { suspended: doc.suspended } : {}),
  };
}

function requestUserId(req: Request): string {
  const user = req.user as { id?: string; _id?: { toString(): string } } | undefined;
  return user?.id ?? user?._id?.toString() ?? '';
}

function requestBody(req: Request): Record<string, unknown> {
  return (req.body ?? {}) as Record<string, unknown>;
}

function passkeyUnavailableReason(status: PasskeyStatus): PasskeyUnavailableReason {
  return status.reason ?? 'passkeys_not_configured';
}

export function createPasskeyHandlers(deps: PasskeyHandlerDeps = {}): PasskeyHandlers {
  const now = deps.now ?? (() => new Date());
  const challenges = deps.challenges ?? createMemoryPasskeyChallengeStore(now);

  const resolveStore = (): PasskeyCredentialStore | null => {
    if (deps.store !== undefined) return deps.store;
    const db = defaultMongoDb();
    return db ? createMongoPasskeyCredentialStore(db) : null;
  };
  const resolveWebAuthn = (): PasskeyWebAuthn | null =>
    deps.webauthn === undefined ? loadWebAuthn() : deps.webauthn;
  const resolveConfig = (): PasskeyConfig | null =>
    deps.config === undefined ? resolvePasskeyConfig() : deps.config;
  const users = deps.users ?? defaultUsers();

  function unavailable(res: Response): Response {
    return res.status(501).json(PASSKEYS_UNAVAILABLE_BODY);
  }

  function storageUnavailable(res: Response): Response {
    return res.status(503).json({
      error: 'Passkey storage is not available yet',
      code: 'PASSKEY_STORAGE_UNAVAILABLE',
    });
  }

  return {
    getStatus: (_req, res) => {
      const status = getPasskeyStatus({
        webauthn: resolveWebAuthn(),
        config: resolveConfig(),
      });
      return res.status(200).json(status);
    },

    registerOptions: async (req, res) => {
      const status = getPasskeyStatus({ webauthn: resolveWebAuthn(), config: resolveConfig() });
      if (!status.available) return unavailable(res);
      const webauthn = resolveWebAuthn() as PasskeyWebAuthn;
      const config = resolveConfig() as PasskeyConfig;
      const store = resolveStore();
      if (!store) return storageUnavailable(res);
      const userId = requestUserId(req);
      if (!userId) return res.status(401).json({ message: 'Unauthorized' });
      try {
        const existing = await store.listByUser(userId);
        if (existing.length >= MAX_CREDENTIALS_PER_USER) {
          return res.status(409).json({
            error: 'Passkey limit reached; remove a passkey before registering another',
            code: 'PASSKEY_LIMIT_REACHED',
          });
        }
        const user = (req.user ?? {}) as {
          email?: string;
          username?: string;
          name?: string;
        };
        const userName = user.email || user.username || userId;
        const options = await webauthn.generateRegistrationOptions({
          rpName: config.rpName,
          rpID: config.rpId,
          userName,
          userDisplayName: user.name || userName,
          userID: Buffer.from(userId, 'utf8'),
          attestationType: 'none',
          authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'preferred',
          },
          excludeCredentials: existing.map((credential) => ({
            id: credential.id,
            ...(credential.transports ? { transports: credential.transports } : {}),
          })),
        });
        const challenge = options.challenge;
        if (typeof challenge !== 'string' || !challenge) {
          return res.status(500).json({ error: 'Failed to create passkey challenge' });
        }
        await challenges.save(`reg:${userId}`, challenge, CHALLENGE_TTL_MS);
        return res.status(200).json(options);
      } catch {
        return res.status(500).json({ error: 'Failed to create passkey registration options' });
      }
    },

    registerVerify: async (req, res) => {
      const status = getPasskeyStatus({ webauthn: resolveWebAuthn(), config: resolveConfig() });
      if (!status.available) return unavailable(res);
      const webauthn = resolveWebAuthn() as PasskeyWebAuthn;
      const config = resolveConfig() as PasskeyConfig;
      const store = resolveStore();
      if (!store) return storageUnavailable(res);
      const userId = requestUserId(req);
      if (!userId) return res.status(401).json({ message: 'Unauthorized' });
      const body = requestBody(req);
      const credential = (body.credential ?? body) as Record<string, unknown>;
      if (typeof credential?.id !== 'string' || !credential.id) {
        return res.status(400).json({ error: 'Passkey credential is required' });
      }
      const expectedChallenge = await challenges.consume(`reg:${userId}`);
      if (!expectedChallenge) {
        return res.status(400).json({
          error: 'Passkey challenge expired or missing; request new options',
          code: 'PASSKEY_CHALLENGE_MISSING',
        });
      }
      try {
        const verification = await webauthn.verifyRegistrationResponse({
          response: credential,
          expectedChallenge,
          expectedOrigin: config.origin,
          expectedRPID: config.rpId,
          requireUserVerification: true,
        });
        const info = verification.registrationInfo;
        const registered = info?.credential;
        if (!verification.verified || !registered?.id || !registered.publicKey) {
          return res.status(400).json({
            error: 'Passkey registration could not be verified',
            code: 'PASSKEY_REGISTRATION_FAILED',
          });
        }
        if (await store.getById(registered.id)) {
          return res.status(409).json({
            error: 'This passkey is already registered',
            code: 'PASSKEY_ALREADY_REGISTERED',
          });
        }
        await store.insert({
          id: registered.id,
          userId,
          publicKey: Buffer.from(registered.publicKey).toString('base64url'),
          counter: typeof registered.counter === 'number' ? registered.counter : 0,
          ...(Array.isArray(registered.transports) ? { transports: registered.transports } : {}),
          ...(typeof info?.credentialDeviceType === 'string'
            ? { deviceType: info.credentialDeviceType }
            : {}),
          ...(typeof info?.credentialBackedUp === 'boolean'
            ? { backedUp: info.credentialBackedUp }
            : {}),
          createdAt: now().toISOString(),
        });
        return res.status(200).json({ verified: true, credentialId: registered.id });
      } catch {
        return res.status(400).json({
          error: 'Passkey registration could not be verified',
          code: 'PASSKEY_REGISTRATION_FAILED',
        });
      }
    },

    loginOptions: async (req, res) => {
      const status = getPasskeyStatus({ webauthn: resolveWebAuthn(), config: resolveConfig() });
      if (!status.available) return unavailable(res);
      const webauthn = resolveWebAuthn() as PasskeyWebAuthn;
      const config = resolveConfig() as PasskeyConfig;
      const store = resolveStore();
      if (!store) return storageUnavailable(res);
      const body = requestBody(req);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      try {
        let userId: string | undefined;
        let allowCredentials: Array<Record<string, unknown>> = [];
        if (email) {
          const user = await users.findByEmail(email);
          if (user) {
            userId = user.id;
            const credentials = await store.listByUser(user.id);
            allowCredentials = credentials.map((credential) => ({
              id: credential.id,
              ...(credential.transports ? { transports: credential.transports } : {}),
            }));
          }
        }
        const options = await webauthn.generateAuthenticationOptions({
          rpID: config.rpId,
          allowCredentials,
          userVerification: 'preferred',
        });
        const challenge = options.challenge;
        if (typeof challenge !== 'string' || !challenge) {
          return res.status(500).json({ error: 'Failed to create passkey challenge' });
        }
        await challenges.save(`login:${userId ?? 'discoverable'}`, challenge, CHALLENGE_TTL_MS);
        return res.status(200).json(options);
      } catch {
        return res.status(500).json({ error: 'Failed to create passkey login options' });
      }
    },

    loginVerify: async (req, res) => {
      const status = getPasskeyStatus({ webauthn: resolveWebAuthn(), config: resolveConfig() });
      if (!status.available) return unavailable(res);
      const webauthn = resolveWebAuthn() as PasskeyWebAuthn;
      const config = resolveConfig() as PasskeyConfig;
      const store = resolveStore();
      if (!store) return storageUnavailable(res);
      const body = requestBody(req);
      const credential = (body.credential ?? body) as Record<string, unknown>;
      const credentialId = typeof credential?.id === 'string' ? credential.id : '';
      if (!credentialId) {
        return res.status(400).json({ error: 'Passkey credential is required' });
      }
      const record = await store.getById(credentialId);
      if (!record) {
        return res.status(401).json({
          error: 'Passkey is not registered',
          code: 'PASSKEY_NOT_FOUND',
        });
      }
      const expectedChallenge =
        (await challenges.consume(`login:${record.userId}`)) ??
        (await challenges.consume('login:discoverable'));
      if (!expectedChallenge) {
        return res.status(400).json({
          error: 'Passkey challenge expired or missing; request new options',
          code: 'PASSKEY_CHALLENGE_MISSING',
        });
      }
      try {
        const verification = await webauthn.verifyAuthenticationResponse({
          response: credential,
          expectedChallenge,
          expectedOrigin: config.origin,
          expectedRPID: config.rpId,
          requireUserVerification: true,
          credential: {
            id: record.id,
            publicKey: Buffer.from(record.publicKey, 'base64url'),
            counter: record.counter,
            ...(record.transports ? { transports: record.transports } : {}),
          },
        });
        if (!verification.verified) {
          return res.status(401).json({
            error: 'Passkey assertion could not be verified',
            code: 'PASSKEY_VERIFICATION_FAILED',
          });
        }
        const newCounter = verification.authenticationInfo?.newCounter ?? record.counter;
        // Signature counter regression (non-zero counter did not advance) means a
        // cloned authenticator; fail closed. Zero counters are valid for synced
        // passkeys (multi-device credentials).
        if (newCounter > 0 && newCounter <= record.counter) {
          return res.status(401).json({
            error: 'Passkey counter did not advance; credential may be cloned',
            code: 'PASSKEY_COUNTER_REGRESSION',
          });
        }
        if (newCounter !== record.counter) {
          await store.updateCounter(record.id, newCounter, now().toISOString());
        }
        const user = await users.findById(record.userId);
        if (!user) {
          return res.status(401).json({ error: 'Passkey user no longer exists' });
        }
        if (user.suspended === true) {
          return res.status(403).json({ error: 'This account has been suspended.' });
        }
        if (deps.onLoginVerified) {
          return await deps.onLoginVerified(req, user, res);
        }
        return res.status(200).json({
          verified: true,
          user: {
            id: user.id,
            ...(user.email ? { email: user.email } : {}),
            ...(user.username ? { username: user.username } : {}),
            ...(user.name ? { name: user.name } : {}),
          },
        });
      } catch {
        return res.status(401).json({
          error: 'Passkey assertion could not be verified',
          code: 'PASSKEY_VERIFICATION_FAILED',
        });
      }
    },
  };
}

/** Deterministic base64url helper used by tests and callers that hash credential ids. */
export function passkeyCredentialDigest(credentialId: string): string {
  return createHash('sha256').update(credentialId).digest('base64url');
}

/** Generates a random challenge id for callers that need an opaque key. */
export function newPasskeyChallengeId(): string {
  return randomUUID();
}

export { passkeyUnavailableReason };
