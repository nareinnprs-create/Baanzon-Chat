import type { Document, Types } from 'mongoose';

export const CONNECTOR_PROVIDER_IDS = [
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

export type ConnectorProvider = (typeof CONNECTOR_PROVIDER_IDS)[number];

export const CONNECTOR_CONNECTION_STATUSES = ['connected', 'mock', 'error'] as const;

export type ConnectorConnectionStatus = (typeof CONNECTOR_CONNECTION_STATUSES)[number];

export const MAX_CONNECTOR_ACCOUNT_LABEL_LENGTH = 200;
export const MAX_CONNECTOR_ACCOUNT_EMAIL_LENGTH = 320;
export const MAX_CONNECTOR_ERROR_LENGTH = 500;

export interface IConnector {
  _id?: Types.ObjectId;
  user: string;
  provider: ConnectorProvider;
  status: ConnectorConnectionStatus;
  /** AES-CBC (encryptV2) ciphertext; never selected by default. */
  encryptedAccessToken?: string | null;
  /** AES-CBC (encryptV2) ciphertext; never selected by default. */
  encryptedRefreshToken?: string | null;
  tokenType?: string;
  scopes?: string[];
  expiresAt?: Date | null;
  accountLabel?: string | null;
  accountEmail?: string | null;
  metadata?: Record<string, string>;
  lastUsedAt?: Date | null;
  lastError?: string | null;
  connectedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
  tenantId?: string;
}

export interface IConnectorDocument extends Omit<IConnector, '_id'>, Document {}
