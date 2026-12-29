export const CONNECTOR_PROVIDERS = [
  'google-drive',
  'gmail',
  'google-calendar',
  'slack',
  'notion',
  'github',
  'dropbox',
  'linear',
  'google-docs',
  'google-sheets',
  'google-slides',
  'google-forms',
  'google-meet',
  'google-tasks',
  'google-contacts',
  'google-analytics',
  'google-ads',
  'youtube',
  'microsoft-365',
  'outlook',
  'microsoft-teams',
  'onedrive',
  'sharepoint',
  'microsoft-excel',
  'microsoft-todo',
  'jira',
  'confluence',
  'asana',
  'trello',
  'clickup',
  'monday',
  'airtable',
  'basecamp',
  'wrike',
  'smartsheet',
  'coda',
  'todoist',
  'evernote',
  'hubspot',
  'salesforce',
  'zendesk',
  'intercom',
  'freshdesk',
  'pipedrive',
  'zoho-crm',
  'mailchimp',
  'activecampaign',
  'helpscout',
  'servicenow',
  'stripe',
  'shopify',
  'paypal',
  'square',
  'quickbooks',
  'xero',
  'woocommerce',
  'bigcommerce',
  'figma',
  'miro',
  'canva',
  'box',
  'zoom',
  'discord',
  'twilio',
  'webex',
  'gitlab',
  'bitbucket',
  'azure-devops',
  'sentry',
  'datadog',
  'pagerduty',
  'circleci',
  'vercel',
  'netlify',
  'npm',
  'dockerhub',
  'calendly',
  'typeform',
  'survey-monkey',
  'docusign',
  'amazon-s3',
  'cloudflare',
  'posthog',
  'mixpanel',
  'amplitude',
  'klaviyo',
  'telegram',
  'linkedin',
  'twitter-x',
  'facebook',
  'instagram',
] as const;

export type ConnectorProviderId = (typeof CONNECTOR_PROVIDERS)[number];

export type ConnectorAuthMode = 'oauth' | 'mock' | 'unavailable';

export type ConnectorConnectionStatus = 'connected' | 'mock' | 'error';

export type ConnectorErrorCode =
  | 'unknown_provider'
  | 'unknown_operation'
  | 'invalid_params'
  | 'not_connected'
  | 'reauth_required'
  | 'oauth_state_invalid'
  | 'oauth_denied'
  | 'oauth_failed'
  | 'provider_error'
  | 'unavailable'
  | 'mock_disabled'
  | 'residency_unavailable';

export class ConnectorError extends Error {
  readonly code: ConnectorErrorCode;
  readonly status: number;
  readonly providerStatus?: number;

  constructor(
    code: ConnectorErrorCode,
    message: string,
    status = 400,
    options: { providerStatus?: number } = {},
  ) {
    super(message);
    this.name = 'ConnectorError';
    this.code = code;
    this.status = status;
    this.providerStatus = options.providerStatus;
  }
}

export interface ConnectorJsonSchemaProperty {
  type: 'string' | 'integer' | 'number' | 'boolean';
  description?: string;
  enum?: string[];
}

export interface ConnectorJsonSchema {
  type: 'object';
  properties: Record<string, ConnectorJsonSchemaProperty>;
  required?: string[];
}

export interface ConnectorToolDefinition {
  name: string;
  operation: string;
  description: string;
  parameters: ConnectorJsonSchema;
}

export type ConnectorProviderCategory =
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

export interface ConnectorRestOperationSpec {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Relative path on the provider base URL; `{param}` placeholders are filled from params. */
  path: string;
  /** Map of path placeholder -> tool param name. */
  pathParams?: Record<string, string>;
  /** Map of tool param name -> query string key. */
  query?: Record<string, string>;
  /** `'params'` sends the tool params object as the JSON body. */
  body?: 'params';
}

export interface ConnectorRestConfig {
  baseUrl: string;
  operations: Record<string, ConnectorRestOperationSpec>;
}

export interface ConnectorProviderDefinition {
  id: ConnectorProviderId;
  name: string;
  description: string;
  category: ConnectorProviderCategory;
  envPrefix: string;
  authUrl: string;
  tokenUrl: string;
  revokeUrl?: string;
  userInfoUrl?: string;
  scopes: string[];
  scopeSeparator: string;
  extraAuthParams?: Record<string, string>;
  tokenAuthStyle: 'body' | 'basic';
  permissions: string[];
  operations: ConnectorToolDefinition[];
  /** Generic REST adapter metadata for providers without a bespoke client. */
  rest?: ConnectorRestConfig;
}

export interface ConnectorOAuthConfig {
  provider: ConnectorProviderId;
  clientId: string | null;
  clientSecret: string | null;
  configured: boolean;
  mode: ConnectorAuthMode;
}

export interface ConnectorConnectionSummary {
  provider: ConnectorProviderId;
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
  provider: ConnectorProviderId;
  status: ConnectorConnectionStatus;
  accessToken?: string | null;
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
  provider: ConnectorProviderId;
  accessToken?: string;
  refreshToken?: string | null;
  tokenType?: string;
  scopes?: string[];
  expiresAt?: Date | null;
}

export interface ConnectorStore {
  upsertConnectorConnection(
    input: UpsertConnectorConnectionInput,
  ): Promise<ConnectorConnectionSummary>;
  getConnectorConnection(
    user: string,
    provider: ConnectorProviderId,
  ): Promise<ConnectorConnectionSummary | null>;
  listConnectorConnections(user: string): Promise<ConnectorConnectionSummary[]>;
  getConnectorConnectionWithTokens(
    user: string,
    provider: ConnectorProviderId,
  ): Promise<ConnectorConnectionWithTokens | null>;
  updateConnectorTokens(
    input: UpdateConnectorTokensInput,
  ): Promise<ConnectorConnectionSummary | null>;
  markConnectorUsed(user: string, provider: ConnectorProviderId, usedAt?: Date): Promise<void>;
  markConnectorError(user: string, provider: ConnectorProviderId, message: string): Promise<void>;
  deleteConnectorConnection(user: string, provider: ConnectorProviderId): Promise<boolean>;
  deleteConnectorConnectionsForUser?(user: string): Promise<number>;
}

export interface ConnectorCatalogEntry {
  id: ConnectorProviderId;
  name: string;
  description: string;
  category: ConnectorProviderDefinition['category'];
  mode: ConnectorAuthMode;
  configured: boolean;
  status: ConnectorConnectionStatus | 'disconnected';
  connection: ConnectorConnectionSummary | null;
  scopes: string[];
  permissions: string[];
  tools: ConnectorToolDefinition[];
}

export interface ConnectorStatusEntry {
  provider: ConnectorProviderId;
  mode: ConnectorAuthMode;
  configured: boolean;
  status: ConnectorConnectionStatus | 'disconnected';
  connected: boolean;
}

export interface ConnectorOAuthStartResult {
  provider: ConnectorProviderId;
  mode: Exclude<ConnectorAuthMode, 'unavailable'>;
  authorizationUrl: string;
}

export interface ConnectorCallbackResult {
  provider: ConnectorProviderId;
  connection: ConnectorConnectionSummary;
  returnTo: string | null;
}

export interface ConnectorToolExecutionResult {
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
  /** Failed jobs are flagged for operator DLQ triage/retry. */
  deadLettered?: boolean;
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

export interface OAuthStatePayload {
  userId: string;
  provider: ConnectorProviderId;
  returnTo: string | null;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

export type ConnectorFetch = (input: string, init?: RequestInit) => Promise<Response>;
