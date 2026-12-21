import type { Model } from 'mongoose';
import {
  CONNECTOR_PROVIDER_IDS,
  MAX_CONNECTOR_ACCOUNT_EMAIL_LENGTH,
  MAX_CONNECTOR_ACCOUNT_LABEL_LENGTH,
  MAX_CONNECTOR_ERROR_LENGTH,
  type ConnectorConnectionStatus,
  type ConnectorProvider,
  type IConnector,
  type IConnectorDocument,
} from '~/types/connector';
import { createConnectorModel } from '~/models/connector';
import { decryptV2, encryptV2 } from '~/crypto';

export interface ConnectorConnectionSummary {
  provider: ConnectorProvider;
  status: ConnectorConnectionStatus;
  scopes: string[];
  expiresAt: Date | null;
  accountLabel: string | null;
  accountEmail: string | null;
  metadata: Record<string, string>;
  lastUsedAt: Date | null;
  lastError: string | null;
  connectedAt: Date | null;
  updatedAt: Date | null;
  hasRefreshToken: boolean;
}

export interface ConnectorConnectionWithTokens {
  connection: ConnectorConnectionSummary;
  accessToken: string | null;
  refreshToken: string | null;
}

export interface UpsertConnectorConnectionInput {
  user: string;
  provider: ConnectorProvider;
  status: ConnectorConnectionStatus;
  /** Plaintext token. `null` clears the stored token; `undefined` leaves it untouched. */
  accessToken?: string | null;
  /** Plaintext token. `null` clears the stored token; `undefined` leaves it untouched. */
  refreshToken?: string | null;
  tokenType?: string;
  scopes?: string[];
  expiresAt?: Date | null;
  accountLabel?: string | null;
  accountEmail?: string | null;
  metadata?: Record<string, string>;
}

export interface UpdateConnectorTokensInput {
  user: string;
  provider: ConnectorProvider;
  accessToken?: string;
  refreshToken?: string | null;
  tokenType?: string;
  scopes?: string[];
  expiresAt?: Date | null;
}

export interface ConnectorMethods {
  upsertConnectorConnection(
    input: UpsertConnectorConnectionInput,
  ): Promise<ConnectorConnectionSummary>;
  getConnectorConnection(
    user: string,
    provider: ConnectorProvider,
  ): Promise<ConnectorConnectionSummary | null>;
  listConnectorConnections(user: string): Promise<ConnectorConnectionSummary[]>;
  getConnectorConnectionWithTokens(
    user: string,
    provider: ConnectorProvider,
  ): Promise<ConnectorConnectionWithTokens | null>;
  updateConnectorTokens(
    input: UpdateConnectorTokensInput,
  ): Promise<ConnectorConnectionSummary | null>;
  markConnectorUsed(user: string, provider: ConnectorProvider, usedAt?: Date): Promise<void>;
  markConnectorError(user: string, provider: ConnectorProvider, message: string): Promise<void>;
  deleteConnectorConnection(user: string, provider: ConnectorProvider): Promise<boolean>;
  deleteConnectorConnectionsForUser(user: string): Promise<number>;
}

const PROVIDER_SET = new Set<string>(CONNECTOR_PROVIDER_IDS);

function assertProvider(provider: string): ConnectorProvider {
  if (!PROVIDER_SET.has(provider)) {
    throw new Error(`Unknown connector provider: ${provider}`);
  }
  return provider as ConnectorProvider;
}

function normalizeMetadata(value: unknown): Record<string, string> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'string' && raw.length > 0) {
      result[key] = raw.slice(0, 500);
    }
  }
  return result;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && item.trim() !== '') {
      seen.add(item.trim());
    }
  }
  return [...seen];
}

function summarize(record: IConnector): ConnectorConnectionSummary {
  return {
    provider: record.provider,
    status: record.status,
    scopes: normalizeStringArray(record.scopes),
    expiresAt: record.expiresAt ?? null,
    accountLabel: record.accountLabel ?? null,
    accountEmail: record.accountEmail ?? null,
    metadata: normalizeMetadata(record.metadata),
    lastUsedAt: record.lastUsedAt ?? null,
    lastError: record.lastError ?? null,
    connectedAt: record.connectedAt ?? null,
    updatedAt: record.updatedAt ?? null,
    hasRefreshToken:
      typeof record.encryptedRefreshToken === 'string' && record.encryptedRefreshToken.length > 0,
  };
}

function getModel(mongoose: typeof import('mongoose')): Model<IConnectorDocument> {
  return (
    (mongoose.models.Connector as Model<IConnectorDocument> | undefined) ??
    createConnectorModel(mongoose)
  );
}

export function createConnectorMethods(mongoose: typeof import('mongoose')): ConnectorMethods {
  async function upsertConnectorConnection(
    input: UpsertConnectorConnectionInput,
  ): Promise<ConnectorConnectionSummary> {
    const Connector = getModel(mongoose);
    const provider = assertProvider(input.provider);
    const set: Partial<IConnector> = {
      status: input.status,
      scopes: normalizeStringArray(input.scopes),
      expiresAt: input.expiresAt ?? null,
      lastError: null,
      connectedAt: new Date(),
    };
    if (input.tokenType != null) {
      set.tokenType = input.tokenType.slice(0, 32);
    }
    if (input.accountLabel !== undefined) {
      set.accountLabel =
        input.accountLabel == null
          ? null
          : input.accountLabel.trim().slice(0, MAX_CONNECTOR_ACCOUNT_LABEL_LENGTH) || null;
    }
    if (input.accountEmail !== undefined) {
      set.accountEmail =
        input.accountEmail == null
          ? null
          : input.accountEmail.trim().slice(0, MAX_CONNECTOR_ACCOUNT_EMAIL_LENGTH) || null;
    }
    if (input.metadata !== undefined) {
      set.metadata = normalizeMetadata(input.metadata);
    }

    const unset: Record<string, 1> = {};
    if (input.accessToken === null) {
      unset.encryptedAccessToken = 1;
    } else if (typeof input.accessToken === 'string') {
      set.encryptedAccessToken = await encryptV2(input.accessToken);
    }
    if (input.refreshToken === null) {
      unset.encryptedRefreshToken = 1;
    } else if (typeof input.refreshToken === 'string') {
      set.encryptedRefreshToken = await encryptV2(input.refreshToken);
    }

    const update: Record<string, unknown> = {
      $set: set,
      $setOnInsert: { user: input.user, provider },
    };
    if (Object.keys(unset).length > 0) {
      update.$unset = unset;
    }

    const saved = await Connector.findOneAndUpdate({ user: input.user, provider }, update, {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
      runValidators: true,
    })
      .select('+encryptedRefreshToken')
      .lean<IConnector>();
    if (!saved) {
      throw new Error('Failed to save connector connection');
    }
    return summarize(saved);
  }

  async function getConnectorConnection(
    user: string,
    provider: ConnectorProvider,
  ): Promise<ConnectorConnectionSummary | null> {
    const Connector = getModel(mongoose);
    const record = await Connector.findOne({
      user,
      provider: assertProvider(provider),
    })
      .select('+encryptedRefreshToken')
      .lean<IConnector>();
    return record ? summarize(record) : null;
  }

  async function listConnectorConnections(user: string): Promise<ConnectorConnectionSummary[]> {
    const Connector = getModel(mongoose);
    const records = await Connector.find({ user })
      .select('+encryptedRefreshToken')
      .sort({ provider: 1 })
      .lean<IConnector[]>();
    return records.map(summarize);
  }

  async function getConnectorConnectionWithTokens(
    user: string,
    provider: ConnectorProvider,
  ): Promise<ConnectorConnectionWithTokens | null> {
    const Connector = getModel(mongoose);
    const record = await Connector.findOne({
      user,
      provider: assertProvider(provider),
    })
      .select('+encryptedAccessToken +encryptedRefreshToken')
      .lean<IConnector>();
    if (!record) {
      return null;
    }
    const accessToken =
      typeof record.encryptedAccessToken === 'string' && record.encryptedAccessToken.length > 0
        ? await decryptV2(record.encryptedAccessToken)
        : null;
    const refreshToken =
      typeof record.encryptedRefreshToken === 'string' && record.encryptedRefreshToken.length > 0
        ? await decryptV2(record.encryptedRefreshToken)
        : null;
    return {
      connection: summarize(record),
      accessToken,
      refreshToken,
    };
  }

  async function updateConnectorTokens(
    input: UpdateConnectorTokensInput,
  ): Promise<ConnectorConnectionSummary | null> {
    const Connector = getModel(mongoose);
    const set: Partial<IConnector> = {
      status: 'connected',
      lastError: null,
    };
    if (input.expiresAt !== undefined) {
      set.expiresAt = input.expiresAt;
    }
    if (input.tokenType != null) {
      set.tokenType = input.tokenType.slice(0, 32);
    }
    if (input.scopes !== undefined) {
      set.scopes = normalizeStringArray(input.scopes);
    }
    if (typeof input.accessToken === 'string') {
      set.encryptedAccessToken = await encryptV2(input.accessToken);
    }
    const unset: Record<string, 1> = {};
    if (input.refreshToken === null) {
      unset.encryptedRefreshToken = 1;
    } else if (typeof input.refreshToken === 'string') {
      set.encryptedRefreshToken = await encryptV2(input.refreshToken);
    }

    const update: Record<string, unknown> = { $set: set };
    if (Object.keys(unset).length > 0) {
      update.$unset = unset;
    }
    const saved = await Connector.findOneAndUpdate(
      { user: input.user, provider: assertProvider(input.provider) },
      update,
      { new: true, runValidators: true },
    )
      .select('+encryptedRefreshToken')
      .lean<IConnector>();
    return saved ? summarize(saved) : null;
  }

  async function markConnectorUsed(
    user: string,
    provider: ConnectorProvider,
    usedAt: Date = new Date(),
  ): Promise<void> {
    const Connector = getModel(mongoose);
    await Connector.updateOne(
      { user, provider: assertProvider(provider) },
      { $set: { lastUsedAt: usedAt, lastError: null } },
    );
  }

  async function markConnectorError(
    user: string,
    provider: ConnectorProvider,
    message: string,
  ): Promise<void> {
    const Connector = getModel(mongoose);
    await Connector.updateOne(
      { user, provider: assertProvider(provider) },
      {
        $set: {
          status: 'error',
          lastError: (typeof message === 'string' ? message : 'Connector error').slice(
            0,
            MAX_CONNECTOR_ERROR_LENGTH,
          ),
        },
      },
    );
  }

  async function deleteConnectorConnection(
    user: string,
    provider: ConnectorProvider,
  ): Promise<boolean> {
    const Connector = getModel(mongoose);
    const result = await Connector.deleteOne({ user, provider: assertProvider(provider) });
    return (result.deletedCount ?? 0) > 0;
  }

  async function deleteConnectorConnectionsForUser(user: string): Promise<number> {
    const Connector = getModel(mongoose);
    const result = await Connector.deleteMany({ user });
    return result.deletedCount ?? 0;
  }

  return {
    upsertConnectorConnection,
    getConnectorConnection,
    listConnectorConnections,
    getConnectorConnectionWithTokens,
    updateConnectorTokens,
    markConnectorUsed,
    markConnectorError,
    deleteConnectorConnection,
    deleteConnectorConnectionsForUser,
  };
}
