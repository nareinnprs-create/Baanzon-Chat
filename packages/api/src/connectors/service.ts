import type {
  ConnectorAuthMode,
  ConnectorCallbackResult,
  ConnectorCatalogEntry,
  ConnectorConnectionSummary,
  ConnectorConnectionWithTokens,
  ConnectorFetch,
  ConnectorOAuthStartResult,
  ConnectorProviderDefinition,
  ConnectorProviderId,
  ConnectorStatusEntry,
  ConnectorStore,
  ConnectorSyncJob,
  ConnectorSyncLogEntry,
  ConnectorToolDefinition,
  ConnectorToolExecutionResult,
  OAuthStatePayload,
} from './types';
import type { ConnectorParams } from './params';
import {
  getConnectorProviderDefinition,
  findConnectorToolByOperation,
  getConnectorOAuthConfig,
  getConnectorStateSecret,
  isConnectorMockModeEnabled,
  listConnectorProviderDefinitions,
} from './providers';
import {
  buildAuthorizeUrl,
  createOAuthState,
  exchangeAuthorizationCode,
  fetchAccountProfile,
  refreshOAuthToken,
  revokeConnectorToken,
  verifyOAuthState,
} from './oauth';
import { createConnectorSyncRegistry, type ConnectorSyncStore } from './sync';
import { executeConnectorOperation } from './client';
import { ConnectorError } from './types';

export interface ConnectorServiceDeps {
  store: ConnectorStore;
  /** Optional durable sync job/log store (Mongo-backed via IndiaRecord). */
  syncStore?: ConnectorSyncStore;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: ConnectorFetch;
  now?: () => Date;
  residencyCheck?: (input: {
    userId: string;
    provider: ConnectorProviderId;
  }) => Promise<{ ok: true } | { ok: false; code: string; reason?: string }>;
}

export interface ConnectorService {
  getCatalog(userId: string): Promise<ConnectorCatalogEntry[]>;
  getConnectorStatus(
    userId: string,
    provider: ConnectorProviderId,
  ): Promise<{ entry: ConnectorCatalogEntry; connection: ConnectorConnectionSummary | null }>;
  listStatuses(userId: string): Promise<ConnectorStatusEntry[]>;
  getTools(provider: ConnectorProviderId): ConnectorToolDefinition[];
  startOAuth(
    userId: string,
    provider: ConnectorProviderId,
    input: { redirectUri: string; returnTo?: string | null },
  ): Promise<ConnectorOAuthStartResult>;
  handleCallback(input: {
    provider: ConnectorProviderId;
    code?: string;
    state?: string;
    error?: string;
    redirectUri: string;
  }): Promise<ConnectorCallbackResult>;
  disconnect(userId: string, provider: ConnectorProviderId): Promise<boolean>;
  executeTool(
    userId: string,
    provider: ConnectorProviderId,
    operation: string,
    params: ConnectorParams,
  ): Promise<ConnectorToolExecutionResult>;
  startSync(
    userId: string,
    provider: ConnectorProviderId,
    input?: { operation?: string; params?: ConnectorParams },
  ): Promise<ConnectorSyncJob>;
  listSyncJobs(userId: string, provider?: ConnectorProviderId): Promise<ConnectorSyncJob[]>;
  listSyncLogs(userId: string, provider?: ConnectorProviderId): Promise<ConnectorSyncLogEntry[]>;
}

const EXPIRY_SKEW_MS = 30_000;

function getFetch(deps: ConnectorServiceDeps): ConnectorFetch {
  return deps.fetchImpl ?? ((input, init) => fetch(input, init));
}

function getNow(deps: ConnectorServiceDeps): Date {
  return (deps.now ?? (() => new Date()))();
}

function isExpired(connection: ConnectorConnectionSummary, now: Date): boolean {
  if (!connection.expiresAt) {
    return false;
  }
  return new Date(connection.expiresAt).getTime() <= now.getTime() + EXPIRY_SKEW_MS;
}

function requireProvider(provider: string): ConnectorProviderDefinition {
  return getConnectorProviderDefinition(provider);
}

function buildMockCallbackUrl(
  redirectUri: string,
  provider: ConnectorProviderId,
  state: string,
): string {
  try {
    const url = new URL(redirectUri);
    url.searchParams.set('code', `mock_${provider}`);
    url.searchParams.set('state', state);
    return url.toString();
  } catch {
    const separator = redirectUri.includes('?') ? '&' : '?';
    return `${redirectUri}${separator}code=mock_${provider}&state=${encodeURIComponent(state)}`;
  }
}

function buildEntry(
  definition: ConnectorProviderDefinition,
  mode: ConnectorAuthMode,
  connection: ConnectorConnectionSummary | null,
): ConnectorCatalogEntry {
  return {
    id: definition.id,
    name: definition.name,
    description: definition.description,
    category: definition.category,
    mode,
    configured: mode === 'oauth',
    status: connection?.status ?? 'disconnected',
    connection,
    scopes: definition.scopes,
    permissions: definition.permissions,
    tools: definition.operations,
  };
}

function countResultItems(result: unknown): number | null {
  if (Array.isArray(result)) {
    return result.length;
  }
  if (result == null || typeof result !== 'object') {
    return null;
  }
  const record = result as Record<string, unknown>;
  for (const key of [
    'items',
    'files',
    'messages',
    'issues',
    'results',
    'records',
    'data',
    'value',
  ]) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value.length;
    }
  }
  return null;
}

export function createConnectorService(deps: ConnectorServiceDeps): ConnectorService {
  const env = deps.env ?? process.env;
  const fetchImpl = getFetch(deps);
  const syncRegistry = createConnectorSyncRegistry(() => getNow(deps), deps.syncStore);

  function configFor(provider: ConnectorProviderId) {
    return getConnectorOAuthConfig(provider, env);
  }

  async function getCatalog(userId: string): Promise<ConnectorCatalogEntry[]> {
    const connections = await deps.store.listConnectorConnections(userId);
    const byProvider = new Map(connections.map((connection) => [connection.provider, connection]));
    return listConnectorProviderDefinitions().map((definition) => {
      const config = configFor(definition.id);
      return buildEntry(definition, config.mode, byProvider.get(definition.id) ?? null);
    });
  }

  async function getConnectorStatus(
    userId: string,
    provider: ConnectorProviderId,
  ): Promise<{ entry: ConnectorCatalogEntry; connection: ConnectorConnectionSummary | null }> {
    const definition = requireProvider(provider);
    const connection = await deps.store.getConnectorConnection(userId, definition.id);
    const config = configFor(definition.id);
    return {
      entry: buildEntry(definition, config.mode, connection),
      connection,
    };
  }

  async function listStatuses(userId: string): Promise<ConnectorStatusEntry[]> {
    const catalog = await getCatalog(userId);
    return catalog.map((entry) => ({
      provider: entry.id,
      mode: entry.mode,
      configured: entry.configured,
      status: entry.status,
      connected: entry.status === 'connected' || entry.status === 'mock',
    }));
  }

  function getTools(provider: ConnectorProviderId): ConnectorToolDefinition[] {
    return requireProvider(provider).operations;
  }

  async function startOAuth(
    userId: string,
    provider: ConnectorProviderId,
    input: { redirectUri: string; returnTo?: string | null },
  ): Promise<ConnectorOAuthStartResult> {
    const definition = requireProvider(provider);
    if (!input.redirectUri) {
      throw new ConnectorError('invalid_params', 'A redirect URI is required', 400);
    }
    const config = configFor(definition.id);
    if (config.mode === 'unavailable') {
      throw new ConnectorError(
        'unavailable',
        `${definition.name} is not configured on this server`,
        503,
      );
    }
    const secret = getConnectorStateSecret(env);
    const state = createOAuthState(
      { userId, provider: definition.id, returnTo: input.returnTo },
      secret,
      getNow(deps).getTime(),
    );
    if (config.mode === 'mock') {
      return {
        provider: definition.id,
        mode: 'mock',
        authorizationUrl: buildMockCallbackUrl(input.redirectUri, definition.id, state),
      };
    }
    if (!config.clientId || !config.clientSecret) {
      throw new ConnectorError(
        'unavailable',
        `${definition.name} is not configured on this server`,
        503,
      );
    }
    return {
      provider: definition.id,
      mode: 'oauth',
      authorizationUrl: buildAuthorizeUrl(definition, {
        clientId: config.clientId,
        redirectUri: input.redirectUri,
        state,
      }),
    };
  }

  async function handleCallback(input: {
    provider: ConnectorProviderId;
    code?: string;
    state?: string;
    error?: string;
    redirectUri: string;
  }): Promise<ConnectorCallbackResult> {
    const definition = requireProvider(input.provider);
    const secret = getConnectorStateSecret(env);
    const state: OAuthStatePayload = verifyOAuthState(input.state ?? '', secret, {
      expectedProvider: definition.id,
      now: getNow(deps).getTime(),
    });

    if (input.error) {
      const code = input.error === 'access_denied' ? 'oauth_denied' : 'oauth_failed';
      throw new ConnectorError(code, `Authorization was not completed: ${input.error}`, 400);
    }
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    if (!code) {
      throw new ConnectorError('oauth_failed', 'Authorization code is missing', 400);
    }

    const config = configFor(definition.id);
    const now = getNow(deps);
    if (config.mode === 'mock') {
      const connection = await deps.store.upsertConnectorConnection({
        user: state.userId,
        provider: definition.id,
        status: 'mock',
        accessToken: null,
        refreshToken: null,
        tokenType: 'Bearer',
        scopes: definition.scopes,
        expiresAt: null,
        accountLabel: `${definition.name} (Demo)`,
        accountEmail: null,
        metadata: { mode: 'mock' },
      });
      return { provider: definition.id, connection, returnTo: state.returnTo };
    }
    if (config.mode === 'unavailable') {
      throw new ConnectorError(
        'unavailable',
        `${definition.name} is not configured on this server`,
        503,
      );
    }
    if (!config.clientId || !config.clientSecret) {
      throw new ConnectorError(
        'unavailable',
        `${definition.name} is not configured on this server`,
        503,
      );
    }

    const tokens = await exchangeAuthorizationCode({
      definition,
      config,
      code,
      redirectUri: input.redirectUri,
      fetchImpl,
      now: () => now,
    });
    const profile = await fetchAccountProfile(definition, tokens.accessToken, fetchImpl);
    const connection = await deps.store.upsertConnectorConnection({
      user: state.userId,
      provider: definition.id,
      status: 'connected',
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenType: tokens.tokenType,
      scopes: tokens.scopes.length > 0 ? tokens.scopes : definition.scopes,
      expiresAt: tokens.expiresAt,
      accountLabel: profile?.accountLabel ?? null,
      accountEmail: profile?.accountEmail ?? null,
      metadata: profile?.metadata ?? {},
    });
    return { provider: definition.id, connection, returnTo: state.returnTo };
  }

  async function disconnect(userId: string, provider: ConnectorProviderId): Promise<boolean> {
    const definition = requireProvider(provider);
    const existing = await deps.store.getConnectorConnectionWithTokens(userId, definition.id);
    if (existing && existing.connection.status !== 'mock' && existing.accessToken) {
      await revokeConnectorToken(
        definition,
        configFor(definition.id),
        existing.accessToken,
        fetchImpl,
      );
    }
    return deps.store.deleteConnectorConnection(userId, definition.id);
  }

  async function refreshConnection(
    userId: string,
    definition: ConnectorProviderDefinition,
    refreshToken: string,
  ): Promise<string> {
    const config = configFor(definition.id);
    try {
      const refreshed = await refreshOAuthToken({
        definition,
        config,
        refreshToken,
        fetchImpl,
        now: deps.now,
      });
      const updated = await deps.store.updateConnectorTokens({
        user: userId,
        provider: definition.id,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken ?? undefined,
        tokenType: refreshed.tokenType,
        scopes: refreshed.scopes.length > 0 ? refreshed.scopes : undefined,
        expiresAt: refreshed.expiresAt,
      });
      if (!updated) {
        throw new ConnectorError('not_connected', 'Connector connection no longer exists', 404);
      }
      return refreshed.accessToken;
    } catch (error) {
      if (error instanceof ConnectorError && error.code === 'not_connected') {
        throw error;
      }
      const message = error instanceof Error ? error.message : 'Token refresh failed';
      await deps.store.markConnectorError(userId, definition.id, message);
      throw new ConnectorError(
        'reauth_required',
        `${definition.name} authorization expired. Please reconnect the connector.`,
        401,
      );
    }
  }

  async function resolveAccessToken(
    userId: string,
    definition: ConnectorProviderDefinition,
    record: ConnectorConnectionWithTokens,
    options: { forceRefresh?: boolean } = {},
  ): Promise<string> {
    const now = getNow(deps);
    const { connection, accessToken, refreshToken } = record;
    const needsRefresh =
      options.forceRefresh === true || !accessToken || isExpired(connection, now);
    if (!needsRefresh) {
      return accessToken!;
    }
    if (!refreshToken) {
      await deps.store.markConnectorError(
        userId,
        definition.id,
        'Access token expired and no refresh token is available',
      );
      throw new ConnectorError(
        'reauth_required',
        `${definition.name} authorization expired. Please reconnect the connector.`,
        401,
      );
    }
    return refreshConnection(userId, definition, refreshToken);
  }

  async function executeTool(
    userId: string,
    provider: ConnectorProviderId,
    operation: string,
    params: ConnectorParams,
  ): Promise<ConnectorToolExecutionResult> {
    const definition = requireProvider(provider);
    if (!findConnectorToolByOperation(definition.id, operation)) {
      throw new ConnectorError(
        'unknown_operation',
        `Unknown operation: ${provider}/${operation}`,
        404,
      );
    }
    if (params == null || typeof params !== 'object' || Array.isArray(params)) {
      throw new ConnectorError('invalid_params', 'Tool parameters must be an object', 400);
    }
    if (deps.residencyCheck) {
      const decision = await deps.residencyCheck({ userId, provider: definition.id });
      if (!decision.ok) {
        throw new ConnectorError(
          'residency_unavailable',
          `Data residency policy blocks connector provider ${definition.id}`,
          451,
        );
      }
    }
    const record = await deps.store.getConnectorConnectionWithTokens(userId, definition.id);
    if (!record) {
      throw new ConnectorError(
        'not_connected',
        `${definition.name} is not connected. Connect it from the Connectors workspace first.`,
        404,
      );
    }

    if (record.connection.status === 'mock') {
      const result = await executeConnectorOperation({
        provider: definition,
        operation,
        params,
        mode: 'mock',
        fetchImpl,
      });
      await deps.store.markConnectorUsed(userId, definition.id, getNow(deps));
      return { provider: definition.id, operation, mode: 'mock', result };
    }

    let accessToken = await resolveAccessToken(userId, definition, record);
    let result: unknown;
    try {
      result = await executeConnectorOperation({
        provider: definition,
        operation,
        params,
        accessToken,
        mode: 'oauth',
        fetchImpl,
      });
    } catch (error) {
      if (error instanceof ConnectorError && error.providerStatus === 401) {
        if (!record.refreshToken) {
          await deps.store.markConnectorError(
            userId,
            definition.id,
            'Provider rejected the access token',
          );
          throw new ConnectorError(
            'reauth_required',
            `${definition.name} authorization expired. Please reconnect the connector.`,
            401,
          );
        }
        accessToken = await refreshConnection(userId, definition, record.refreshToken);
        try {
          result = await executeConnectorOperation({
            provider: definition,
            operation,
            params,
            accessToken,
            mode: 'oauth',
            fetchImpl,
          });
        } catch (retryError) {
          if (retryError instanceof ConnectorError && retryError.providerStatus === 401) {
            await deps.store.markConnectorError(
              userId,
              definition.id,
              'Provider rejected the refreshed access token',
            );
            throw new ConnectorError(
              'reauth_required',
              `${definition.name} authorization expired. Please reconnect the connector.`,
              401,
            );
          }
          throw retryError;
        }
      } else {
        throw error;
      }
    }
    await deps.store.markConnectorUsed(userId, definition.id, getNow(deps));
    return { provider: definition.id, operation, mode: 'oauth', result };
  }

  async function startSync(
    userId: string,
    provider: ConnectorProviderId,
    input: { operation?: string; params?: ConnectorParams } = {},
  ): Promise<ConnectorSyncJob> {
    const definition = requireProvider(provider);
    const operation =
      typeof input.operation === 'string' && input.operation.trim() !== ''
        ? input.operation.trim()
        : definition.operations[0]?.operation;
    if (!operation || !findConnectorToolByOperation(definition.id, operation)) {
      throw new ConnectorError(
        'unknown_operation',
        `Unknown operation: ${provider}/${String(input.operation ?? '')}`,
        404,
      );
    }
    const params = input.params ?? {};
    if (params == null || typeof params !== 'object' || Array.isArray(params)) {
      throw new ConnectorError('invalid_params', 'Tool parameters must be an object', 400);
    }
    const startedAt = getNow(deps);
    const startedMs = Date.now();
    try {
      const executed = await executeTool(userId, definition.id, operation, params);
      const finishedAt = getNow(deps);
      const job = await syncRegistry.recordJob({
        userId,
        provider: definition.id,
        operation,
        mode: executed.mode,
        status: 'completed',
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: Math.max(0, Date.now() - startedMs),
        resultCount: countResultItems(executed.result),
        error: null,
      });
      await syncRegistry.recordLog({
        jobId: job.id,
        userId,
        provider: definition.id,
        operation,
        level: 'info',
        message: `${definition.name} sync completed (${operation})`,
      });
      return job;
    } catch (error) {
      const finishedAt = getNow(deps);
      const message = error instanceof Error ? error.message : 'Connector sync failed';
      const job = await syncRegistry.recordJob({
        userId,
        provider: definition.id,
        operation,
        mode: configFor(definition.id).mode === 'oauth' ? 'oauth' : 'mock',
        status: 'failed',
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: Math.max(0, Date.now() - startedMs),
        resultCount: null,
        error: message,
        deadLettered: true,
      });
      await syncRegistry.recordLog({
        jobId: job.id,
        userId,
        provider: definition.id,
        operation,
        level: 'error',
        message: `${definition.name} sync failed (${operation}): ${message}`,
      });
      throw error;
    }
  }

  function resolveProviderFilter(provider?: ConnectorProviderId): ConnectorProviderId | undefined {
    if (provider == null || String(provider).trim() === '') {
      return undefined;
    }
    return requireProvider(String(provider)).id;
  }

  async function listSyncJobs(
    userId: string,
    provider?: ConnectorProviderId,
  ): Promise<ConnectorSyncJob[]> {
    return await syncRegistry.listJobs(userId, resolveProviderFilter(provider));
  }

  async function listSyncLogs(
    userId: string,
    provider?: ConnectorProviderId,
  ): Promise<ConnectorSyncLogEntry[]> {
    return await syncRegistry.listLogs(userId, resolveProviderFilter(provider));
  }

  return {
    getCatalog,
    getConnectorStatus,
    listStatuses,
    getTools,
    startOAuth,
    handleCallback,
    disconnect,
    executeTool,
    startSync,
    listSyncJobs,
    listSyncLogs,
  };
}

export function isConnectorMockMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return isConnectorMockModeEnabled(env);
}
