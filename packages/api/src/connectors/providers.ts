import type {
  ConnectorAuthMode,
  ConnectorJsonSchema,
  ConnectorOAuthConfig,
  ConnectorProviderDefinition,
  ConnectorProviderId,
  ConnectorToolDefinition,
} from './types';
import { CONNECTOR_PROVIDERS, ConnectorError } from './types';

const objectSchema = (
  properties: ConnectorJsonSchema['properties'],
  required?: string[],
): ConnectorJsonSchema => ({
  type: 'object',
  properties,
  ...(required && required.length > 0 ? { required } : {}),
});

const tool = (
  providerPrefix: string,
  operation: string,
  description: string,
  parameters: ConnectorJsonSchema,
): ConnectorToolDefinition => ({
  name: `${providerPrefix}_${operation}`,
  operation,
  description,
  parameters,
});

const PROVIDER_DEFINITIONS: Record<ConnectorProviderId, ConnectorProviderDefinition> = {
  'google-drive': {
    id: 'google-drive',
    name: 'Google Drive',
    description: 'Search, browse and read files stored in your Google Drive.',
    category: 'storage',
    envPrefix: 'GOOGLE',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
    scopes: [
      'https://www.googleapis.com/auth/drive.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ],
    scopeSeparator: ' ',
    extraAuthParams: {
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
    },
    tokenAuthStyle: 'body',
    permissions: [
      'View file names, metadata and folders in your Google Drive',
      'Read the contents of files you can access',
      'See your basic Google profile and email address',
    ],
    operations: [
      tool(
        'connector_google_drive',
        'search_files',
        'Search Google Drive files by name or content.',
        objectSchema({
          query: { type: 'string', description: 'Text to search for in file names or contents.' },
          limit: { type: 'integer', description: 'Maximum number of files to return (1-50).' },
        }),
      ),
      tool(
        'connector_google_drive',
        'read_file',
        'Read the metadata and text content of a Google Drive file.',
        objectSchema(
          {
            fileId: { type: 'string', description: 'The Google Drive file id to read.' },
          },
          ['fileId'],
        ),
      ),
    ],
  },
  gmail: {
    id: 'gmail',
    name: 'Gmail',
    description: 'Search and read messages from your Gmail inbox.',
    category: 'email',
    envPrefix: 'GOOGLE',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
    scopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ],
    scopeSeparator: ' ',
    extraAuthParams: {
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
    },
    tokenAuthStyle: 'body',
    permissions: [
      'List and search messages in your Gmail mailbox',
      'Read message headers, snippets and bodies',
      'See your basic Google profile and email address',
    ],
    operations: [
      tool(
        'connector_gmail',
        'list_mail',
        'List or search Gmail messages, returning sender, subject, date and snippet.',
        objectSchema({
          query: {
            type: 'string',
            description: 'Gmail search query, for example "from:alice is:unread".',
          },
          limit: { type: 'integer', description: 'Maximum number of messages to return (1-25).' },
        }),
      ),
      tool(
        'connector_gmail',
        'read_mail',
        'Read a Gmail message including headers and plain-text body.',
        objectSchema(
          {
            messageId: { type: 'string', description: 'The Gmail message id to read.' },
          },
          ['messageId'],
        ),
      ),
    ],
  },
  'google-calendar': {
    id: 'google-calendar',
    name: 'Google Calendar',
    description: 'List upcoming events and create events on your Google Calendar.',
    category: 'calendar',
    envPrefix: 'GOOGLE',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
    scopes: [
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/userinfo.email',
    ],
    scopeSeparator: ' ',
    extraAuthParams: {
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
    },
    tokenAuthStyle: 'body',
    permissions: [
      'View events on your primary Google Calendar',
      'Create new events on your primary Google Calendar',
      'See your basic Google profile and email address',
    ],
    operations: [
      tool(
        'connector_google_calendar',
        'list_events',
        'List events from the primary Google Calendar.',
        objectSchema({
          timeMin: {
            type: 'string',
            description: 'RFC3339 lower bound for event start time.',
          },
          timeMax: {
            type: 'string',
            description: 'RFC3339 upper bound for event start time.',
          },
          query: { type: 'string', description: 'Free-text search across event fields.' },
          limit: { type: 'integer', description: 'Maximum number of events to return (1-50).' },
        }),
      ),
      tool(
        'connector_google_calendar',
        'create_event',
        'Create an event on the primary Google Calendar.',
        objectSchema(
          {
            summary: { type: 'string', description: 'Event title.' },
            start: { type: 'string', description: 'Event start as RFC3339 date-time.' },
            end: { type: 'string', description: 'Event end as RFC3339 date-time.' },
            description: { type: 'string', description: 'Optional event description.' },
            location: { type: 'string', description: 'Optional event location.' },
            attendees: {
              type: 'string',
              description: 'Optional comma-separated attendee email addresses.',
            },
          },
          ['summary', 'start', 'end'],
        ),
      ),
    ],
  },
  slack: {
    id: 'slack',
    name: 'Slack',
    description: 'Browse channels and read recent messages in your Slack workspace.',
    category: 'messaging',
    envPrefix: 'SLACK',
    authUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    userInfoUrl: 'https://slack.com/api/auth.test',
    scopes: ['channels:read', 'channels:history', 'groups:read', 'groups:history', 'users:read'],
    scopeSeparator: ',',
    tokenAuthStyle: 'body',
    permissions: [
      'View the list of public and private channels',
      'Read message history in channels the app can access',
      'See basic workspace profile information',
    ],
    operations: [
      tool(
        'connector_slack',
        'list_channels',
        'List Slack channels in the connected workspace.',
        objectSchema({
          limit: { type: 'integer', description: 'Maximum number of channels to return (1-200).' },
        }),
      ),
      tool(
        'connector_slack',
        'list_messages',
        'Read recent messages from a Slack channel.',
        objectSchema(
          {
            channel: { type: 'string', description: 'Slack channel id.' },
            limit: {
              type: 'integer',
              description: 'Maximum number of messages to return (1-100).',
            },
          },
          ['channel'],
        ),
      ),
    ],
  },
  notion: {
    id: 'notion',
    name: 'Notion',
    description: 'Search pages and read page content from your Notion workspace.',
    category: 'docs',
    envPrefix: 'NOTION',
    authUrl: 'https://api.notion.com/v1/oauth/authorize',
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    userInfoUrl: 'https://api.notion.com/v1/users/me',
    scopes: [],
    scopeSeparator: ' ',
    extraAuthParams: { owner: 'user' },
    tokenAuthStyle: 'basic',
    permissions: [
      'Search pages shared with the Notion integration',
      'Read page properties and block content',
      'See the workspace name and integration profile',
    ],
    operations: [
      tool(
        'connector_notion',
        'search_pages',
        'Search Notion pages shared with the integration.',
        objectSchema({
          query: { type: 'string', description: 'Text to match in page titles.' },
          limit: { type: 'integer', description: 'Maximum number of pages to return (1-50).' },
        }),
      ),
      tool(
        'connector_notion',
        'read_page',
        'Read a Notion page title and text content.',
        objectSchema(
          {
            pageId: { type: 'string', description: 'The Notion page id to read.' },
          },
          ['pageId'],
        ),
      ),
    ],
  },
  github: {
    id: 'github',
    name: 'GitHub',
    description: 'Browse repositories and list issues from your GitHub account.',
    category: 'code',
    envPrefix: 'GITHUB',
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    userInfoUrl: 'https://api.github.com/user',
    scopes: ['repo', 'read:user'],
    scopeSeparator: ',',
    tokenAuthStyle: 'body',
    permissions: [
      'List repositories you can access',
      'Read issues and pull requests in your repositories',
      'See your GitHub profile and email address',
    ],
    operations: [
      tool(
        'connector_github',
        'list_repos',
        'List GitHub repositories for the authenticated user.',
        objectSchema({
          limit: { type: 'integer', description: 'Maximum number of repositories (1-100).' },
          visibility: {
            type: 'string',
            enum: ['all', 'public', 'private'],
            description: 'Repository visibility filter.',
          },
        }),
      ),
      tool(
        'connector_github',
        'list_issues',
        'List issues for a GitHub repository.',
        objectSchema(
          {
            owner: { type: 'string', description: 'Repository owner login.' },
            repo: { type: 'string', description: 'Repository name.' },
            state: {
              type: 'string',
              enum: ['open', 'closed', 'all'],
              description: 'Issue state filter.',
            },
            limit: { type: 'integer', description: 'Maximum number of issues (1-100).' },
          },
          ['owner', 'repo'],
        ),
      ),
    ],
  },
  dropbox: {
    id: 'dropbox',
    name: 'Dropbox',
    description: 'List, search and read files stored in your Dropbox.',
    category: 'storage',
    envPrefix: 'DROPBOX',
    authUrl: 'https://www.dropbox.com/oauth2/authorize',
    tokenUrl: 'https://api.dropboxapi.com/oauth2/token',
    userInfoUrl: 'https://api.dropboxapi.com/2/users/get_current_account',
    scopes: ['account_info.read', 'files.metadata.read', 'files.content.read'],
    scopeSeparator: ' ',
    extraAuthParams: { token_access_type: 'offline' },
    tokenAuthStyle: 'body',
    permissions: [
      'View file and folder metadata in your Dropbox',
      'Search your Dropbox files by name',
      'Read the contents of files you can access',
      'See your basic Dropbox profile and email address',
    ],
    operations: [
      tool(
        'connector_dropbox',
        'list_files',
        'List files and folders in a Dropbox folder.',
        objectSchema({
          path: {
            type: 'string',
            description: 'Dropbox folder path; leave empty for the root folder.',
          },
          limit: { type: 'integer', description: 'Maximum number of entries (1-200).' },
        }),
      ),
      tool(
        'connector_dropbox',
        'search_files',
        'Search Dropbox files by name.',
        objectSchema(
          {
            query: { type: 'string', description: 'File name text to search for.' },
            limit: { type: 'integer', description: 'Maximum number of matches (1-100).' },
          },
          ['query'],
        ),
      ),
      tool(
        'connector_dropbox',
        'read_file',
        'Read the text content of a Dropbox file.',
        objectSchema(
          {
            path: { type: 'string', description: 'Dropbox file path.' },
          },
          ['path'],
        ),
      ),
    ],
  },
  linear: {
    id: 'linear',
    name: 'Linear',
    description: 'List and search issues in your Linear workspace.',
    category: 'tasks',
    envPrefix: 'LINEAR',
    authUrl: 'https://linear.app/oauth/authorize',
    tokenUrl: 'https://api.linear.app/oauth/token',
    userInfoUrl: 'https://api.linear.app/graphql',
    scopes: ['read'],
    scopeSeparator: ',',
    extraAuthParams: { prompt: 'consent' },
    tokenAuthStyle: 'body',
    permissions: [
      'Read issues, states and assignees in your Linear workspace',
      'Search issues by title or description',
      'See your Linear profile name and email address',
    ],
    operations: [
      tool(
        'connector_linear',
        'list_issues',
        'List issues from Linear, optionally filtered by team.',
        objectSchema({
          teamId: { type: 'string', description: 'Optional Linear team id filter.' },
          limit: { type: 'integer', description: 'Maximum number of issues (1-50).' },
        }),
      ),
      tool(
        'connector_linear',
        'search_issues',
        'Search Linear issues by title or description.',
        objectSchema(
          {
            query: { type: 'string', description: 'Search term.' },
            limit: { type: 'integer', description: 'Maximum number of issues (1-50).' },
          },
          ['query'],
        ),
      ),
    ],
  },
};

const PROVIDER_SET = new Set<string>(CONNECTOR_PROVIDERS);

export function isConnectorProvider(value: string): value is ConnectorProviderId {
  return PROVIDER_SET.has(value);
}

export function getConnectorProviderDefinition(provider: string): ConnectorProviderDefinition {
  if (!isConnectorProvider(provider)) {
    throw new ConnectorError('unknown_provider', `Unknown connector provider: ${provider}`, 404);
  }
  return PROVIDER_DEFINITIONS[provider];
}

export function listConnectorProviderDefinitions(): ConnectorProviderDefinition[] {
  return CONNECTOR_PROVIDERS.map((id) => PROVIDER_DEFINITIONS[id]);
}

export function getConnectorToolDefinitions(): ConnectorToolDefinition[] {
  return listConnectorProviderDefinitions().flatMap((definition) => definition.operations);
}

export function findConnectorToolByOperation(
  provider: ConnectorProviderId,
  operation: string,
): ConnectorToolDefinition | null {
  const definition = PROVIDER_DEFINITIONS[provider];
  return definition?.operations.find((entry) => entry.operation === operation) ?? null;
}

export function findConnectorToolByName(
  toolName: string,
): { provider: ConnectorProviderId; tool: ConnectorToolDefinition } | null {
  for (const definition of listConnectorProviderDefinitions()) {
    const tool = definition.operations.find((entry) => entry.name === toolName);
    if (tool) {
      return { provider: definition.id, tool };
    }
  }
  return null;
}

function providerEnvKey(provider: ConnectorProviderId, suffix: string): string[] {
  const definition = PROVIDER_DEFINITIONS[provider];
  const normalizedId = provider.toUpperCase().replace(/-/g, '_');
  const keys = [
    `CONNECTORS_${normalizedId}_${suffix}`,
    `CONNECTORS_${definition.envPrefix}_${suffix}`,
  ];
  return [...new Set(keys)];
}

function readEnv(env: NodeJS.ProcessEnv, keys: string[]): string | null {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) {
      return value;
    }
  }
  return null;
}

/**
 * Mock mode lets the UI, OAuth state flow and tool calls work without external
 * credentials. It is on by default outside production and can be forced on/off
 * with CONNECTORS_MOCK_MODE.
 */
export function isConnectorMockModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.CONNECTORS_MOCK_MODE?.trim().toLowerCase();
  if (flag === 'true' || flag === '1') {
    return true;
  }
  if (flag === 'false' || flag === '0') {
    return false;
  }
  return env.NODE_ENV !== 'production';
}

export function getConnectorOAuthConfig(
  provider: ConnectorProviderId,
  env: NodeJS.ProcessEnv = process.env,
): ConnectorOAuthConfig {
  const clientId = readEnv(env, providerEnvKey(provider, 'CLIENT_ID'));
  const clientSecret = readEnv(env, providerEnvKey(provider, 'CLIENT_SECRET'));
  const configured = Boolean(clientId && clientSecret);
  let mode: ConnectorAuthMode = 'unavailable';
  if (configured) {
    mode = 'oauth';
  } else if (isConnectorMockModeEnabled(env)) {
    mode = 'mock';
  }
  return {
    provider,
    clientId,
    clientSecret,
    configured,
    mode,
  };
}

export function getConnectorStateSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret =
    env.CONNECTORS_STATE_SECRET?.trim() || env.JWT_SECRET?.trim() || env.CREDS_KEY?.trim() || '';
  if (!secret) {
    throw new ConnectorError(
      'unavailable',
      'Connector OAuth state secret is not configured (set CONNECTORS_STATE_SECRET or JWT_SECRET)',
      503,
    );
  }
  return secret;
}
