import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  ConnectorCatalogEntry,
  ConnectorCatalogResponse,
  ConnectorOAuthStartResponse,
  ConnectorProviderId,
  ConnectorSyncJob,
  ConnectorSyncLogEntry,
  ConnectorToolExecutionResponse,
} from './types';

export class ConnectorRequestError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'ConnectorRequestError';
    this.code = code;
    this.status = status;
  }
}

function baseUrl(): string {
  return `${apiBaseUrl()}/api/connectors`;
}

function toRequestError(error: unknown, fallback: string): ConnectorRequestError {
  const response = (
    error as { response?: { status?: number; data?: { error?: unknown; code?: unknown } } }
  )?.response;
  const message =
    typeof response?.data?.error === 'string' && response.data.error
      ? response.data.error
      : fallback;
  const code = typeof response?.data?.code === 'string' ? response.data.code : undefined;
  return new ConnectorRequestError(message, code, response?.status);
}

export async function listConnectors(): Promise<ConnectorCatalogEntry[]> {
  try {
    const response = (await request.get(baseUrl())) as ConnectorCatalogResponse;
    return Array.isArray(response?.connectors) ? response.connectors : [];
  } catch (error) {
    throw toRequestError(error, 'Could not load connectors');
  }
}

export async function startConnectorOAuth(
  provider: ConnectorProviderId,
  returnTo?: string,
): Promise<ConnectorOAuthStartResponse> {
  try {
    return (await request.post(
      `${baseUrl()}/${encodeURIComponent(provider)}/oauth/start`,
      returnTo ? { returnTo } : {},
    )) as ConnectorOAuthStartResponse;
  } catch (error) {
    throw toRequestError(error, 'Could not start connector authorization');
  }
}

export async function disconnectConnector(provider: ConnectorProviderId): Promise<void> {
  try {
    await request.post(`${baseUrl()}/${encodeURIComponent(provider)}/disconnect`, {});
  } catch (error) {
    throw toRequestError(error, 'Could not disconnect connector');
  }
}

export async function executeConnectorTool(
  provider: ConnectorProviderId,
  operation: string,
  params: Record<string, unknown>,
): Promise<ConnectorToolExecutionResponse> {
  try {
    return (await request.post(
      `${baseUrl()}/${encodeURIComponent(provider)}/tools/${encodeURIComponent(operation)}`,
      { params },
    )) as ConnectorToolExecutionResponse;
  } catch (error) {
    throw toRequestError(error, 'Connector tool failed');
  }
}

export async function startConnectorSync(
  provider: ConnectorProviderId,
  operation?: string,
  params: Record<string, unknown> = {},
): Promise<ConnectorSyncJob> {
  try {
    const response = (await request.post(`${baseUrl()}/${encodeURIComponent(provider)}/sync`, {
      ...(operation ? { operation } : {}),
      params,
    })) as { job?: ConnectorSyncJob };
    if (!response?.job) {
      throw new ConnectorRequestError('Connector sync returned no job');
    }
    return response.job;
  } catch (error) {
    if (error instanceof ConnectorRequestError) {
      throw error;
    }
    throw toRequestError(error, 'Could not sync connector');
  }
}

export async function listConnectorSyncJobs(
  provider?: ConnectorProviderId,
): Promise<ConnectorSyncJob[]> {
  try {
    const path = provider
      ? `${baseUrl()}/${encodeURIComponent(provider)}/sync/jobs`
      : `${baseUrl()}/sync/jobs`;
    const response = (await request.get(path)) as { jobs?: ConnectorSyncJob[] };
    return Array.isArray(response?.jobs) ? response.jobs : [];
  } catch (error) {
    throw toRequestError(error, 'Could not load connector sync jobs');
  }
}

export async function listConnectorSyncLogs(
  provider?: ConnectorProviderId,
): Promise<ConnectorSyncLogEntry[]> {
  try {
    const path = provider
      ? `${baseUrl()}/${encodeURIComponent(provider)}/sync/logs`
      : `${baseUrl()}/sync/logs`;
    const response = (await request.get(path)) as { logs?: ConnectorSyncLogEntry[] };
    return Array.isArray(response?.logs) ? response.logs : [];
  } catch (error) {
    throw toRequestError(error, 'Could not load connector sync logs');
  }
}
