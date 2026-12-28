/** Provider ids come from the server catalog; unknown ids fall back to generic UI. */
export type ConnectorProviderId = string;

export type ConnectorCategory =
  | 'storage'
  | 'email'
  | 'calendar'
  | 'messaging'
  | 'docs'
  | 'code'
  | 'tasks'
  | 'crm'
  | 'support'
  | 'payments'
  | 'commerce'
  | 'design'
  | 'analytics'
  | 'marketing'
  | 'finance'
  | 'video'
  | 'project'
  | 'social';

export type ConnectorAuthMode = 'oauth' | 'mock' | 'unavailable';

export type ConnectorConnectionStatus = 'connected' | 'mock' | 'error';

export type ConnectorDisplayStatus = ConnectorConnectionStatus | 'disconnected';

export interface ConnectorConnection {
  provider: ConnectorProviderId;
  status: ConnectorConnectionStatus;
  scopes: string[];
  expiresAt: string | null;
  accountLabel: string | null;
  accountEmail: string | null;
  metadata: Record<string, string>;
  lastUsedAt: string | null;
  lastError: string | null;
  connectedAt: string | null;
  updatedAt: string | null;
  hasRefreshToken: boolean;
}

export interface ConnectorToolParameter {
  type: 'string' | 'integer' | 'number' | 'boolean';
  description?: string;
  enum?: string[];
}

export interface ConnectorTool {
  name: string;
  operation: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, ConnectorToolParameter>;
    required?: string[];
  };
}

export interface ConnectorCatalogEntry {
  id: ConnectorProviderId;
  name: string;
  description: string;
  category: ConnectorCategory;
  mode: ConnectorAuthMode;
  configured: boolean;
  status: ConnectorDisplayStatus;
  connection: ConnectorConnection | null;
  scopes: string[];
  permissions: string[];
  tools: ConnectorTool[];
}

export interface ConnectorCatalogResponse {
  connectors: ConnectorCatalogEntry[];
}

export interface ConnectorOAuthStartResponse {
  provider: ConnectorProviderId;
  mode: 'oauth' | 'mock';
  authorizationUrl: string;
}

export interface ConnectorToolExecutionResponse {
  provider: ConnectorProviderId;
  operation: string;
  mode: 'oauth' | 'mock';
  result: unknown;
}

export interface ConnectorSyncJob {
  id: string;
  userId: string;
  provider: ConnectorProviderId;
  operation: string;
  mode: 'oauth' | 'mock';
  status: 'completed' | 'failed';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  resultCount: number | null;
  error: string | null;
}

export interface ConnectorSyncLogEntry {
  id: string;
  jobId: string | null;
  userId: string;
  provider: ConnectorProviderId;
  operation: string | null;
  level: 'info' | 'error';
  message: string;
  createdAt: string;
}
