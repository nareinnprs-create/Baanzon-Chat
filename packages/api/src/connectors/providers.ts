import type {
  ConnectorAuthMode,
  ConnectorJsonSchema,
  ConnectorOAuthConfig,
  ConnectorProviderCategory,
  ConnectorProviderDefinition,
  ConnectorProviderId,
  ConnectorRestConfig,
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

const LEGACY_DEFINITIONS: Record<string, ConnectorProviderDefinition> = {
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

interface GenericProviderSeed {
  id: ConnectorProviderId;
  name: string;
  description: string;
  category: ConnectorProviderCategory;
  envPrefix: string;
  authUrl: string;
  tokenUrl: string;
  userInfoUrl?: string;
  revokeUrl?: string;
  scopes: string[];
  scopeSeparator?: string;
  tokenAuthStyle?: 'body' | 'basic';
  extraAuthParams?: Record<string, string>;
  permissions?: string[];
  /** API base URL used by the generic REST adapter. */
  baseUrl: string;
  /** Resource path appended to `baseUrl`, e.g. `/files` or `/me/messages`. */
  resourcePath: string;
}

function genericRest(baseUrl: string, resourcePath: string): ConnectorRestConfig {
  const path = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`;
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    operations: {
      list_items: {
        method: 'GET',
        path,
        query: { limit: 'limit' },
      },
      search_items: {
        method: 'GET',
        path,
        query: { query: 'q', limit: 'limit' },
      },
      get_item: {
        method: 'GET',
        path: `${path}/{id}`,
        pathParams: { id: 'id' },
      },
      create_item: {
        method: 'POST',
        path,
        body: 'params',
      },
    },
  };
}

function buildGenericDefinition(seed: GenericProviderSeed): ConnectorProviderDefinition {
  const prefix = `connector_${seed.id.replace(/-/g, '_')}`;
  const rest = genericRest(seed.baseUrl, seed.resourcePath);
  return {
    id: seed.id,
    name: seed.name,
    description: seed.description,
    category: seed.category,
    envPrefix: seed.envPrefix,
    authUrl: seed.authUrl,
    tokenUrl: seed.tokenUrl,
    ...(seed.revokeUrl ? { revokeUrl: seed.revokeUrl } : {}),
    ...(seed.userInfoUrl ? { userInfoUrl: seed.userInfoUrl } : {}),
    scopes: seed.scopes,
    scopeSeparator: seed.scopeSeparator ?? ' ',
    ...(seed.extraAuthParams ? { extraAuthParams: seed.extraAuthParams } : {}),
    tokenAuthStyle: seed.tokenAuthStyle ?? 'body',
    permissions: seed.permissions ?? [
      `Read ${seed.name} records you can access`,
      `Create or update ${seed.name} records on your behalf`,
      `See your basic ${seed.name} profile`,
    ],
    operations: [
      tool(
        prefix,
        'list_items',
        `List records from ${seed.name}.`,
        objectSchema({
          limit: { type: 'integer', description: 'Maximum number of records to return (1-100).' },
        }),
      ),
      tool(
        prefix,
        'search_items',
        `Search ${seed.name} records.`,
        objectSchema(
          {
            query: { type: 'string', description: 'Text to search for.' },
            limit: { type: 'integer', description: 'Maximum number of records to return (1-100).' },
          },
          ['query'],
        ),
      ),
      tool(
        prefix,
        'get_item',
        `Read one record from ${seed.name}.`,
        objectSchema(
          {
            id: { type: 'string', description: 'The record id to read.' },
          },
          ['id'],
        ),
      ),
      tool(
        prefix,
        'create_item',
        `Create a record in ${seed.name}.`,
        objectSchema({
          title: { type: 'string', description: 'Record title or name.' },
          name: { type: 'string', description: 'Record name.' },
          description: { type: 'string', description: 'Record description.' },
          body: { type: 'string', description: 'Record body or content.' },
          parentId: { type: 'string', description: 'Optional parent record or folder id.' },
        }),
      ),
    ],
    rest,
  };
}

const GOOGLE_OAUTH = {
  authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
  extraAuthParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
  envPrefix: 'GOOGLE',
};

const MICROSOFT_OAUTH = {
  authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  userInfoUrl: 'https://graph.microsoft.com/v1.0/me',
  scopeSeparator: ' ',
  envPrefix: 'MICROSOFT',
};

const GENERIC_SEEDS: GenericProviderSeed[] = [
  // Google Workspace extras
  {
    ...GOOGLE_OAUTH,
    id: 'google-docs',
    name: 'Google Docs',
    description: 'Search, read and create documents in Google Docs.',
    category: 'docs',
    scopes: [
      'https://www.googleapis.com/auth/documents',
      'https://www.googleapis.com/auth/drive.readonly',
    ],
    baseUrl: 'https://docs.googleapis.com/v1',
    resourcePath: '/documents',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-sheets',
    name: 'Google Sheets',
    description: 'Read and update spreadsheets in Google Sheets.',
    category: 'docs',
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive.readonly',
    ],
    baseUrl: 'https://sheets.googleapis.com/v4/spreadsheets',
    resourcePath: '',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-slides',
    name: 'Google Slides',
    description: 'Read and create presentations in Google Slides.',
    category: 'docs',
    scopes: [
      'https://www.googleapis.com/auth/presentations',
      'https://www.googleapis.com/auth/drive.readonly',
    ],
    baseUrl: 'https://slides.googleapis.com/v1',
    resourcePath: '/presentations',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-forms',
    name: 'Google Forms',
    description: 'Read forms and responses from Google Forms.',
    category: 'docs',
    scopes: [
      'https://www.googleapis.com/auth/forms.body.readonly',
      'https://www.googleapis.com/auth/forms.responses.readonly',
    ],
    baseUrl: 'https://forms.googleapis.com/v1',
    resourcePath: '/forms',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-meet',
    name: 'Google Meet',
    description: 'Inspect meetings and recordings from Google Meet.',
    category: 'video',
    scopes: ['https://www.googleapis.com/auth/meetings.space.readonly'],
    baseUrl: 'https://meet.googleapis.com/v2',
    resourcePath: '/spaces',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-tasks',
    name: 'Google Tasks',
    description: 'List and create tasks in Google Tasks.',
    category: 'tasks',
    scopes: ['https://www.googleapis.com/auth/tasks'],
    baseUrl: 'https://tasks.googleapis.com/tasks/v1',
    resourcePath: '/lists',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-contacts',
    name: 'Google Contacts',
    description: 'Search and read contacts from Google Contacts.',
    category: 'messaging',
    scopes: ['https://www.googleapis.com/auth/contacts.readonly'],
    baseUrl: 'https://people.googleapis.com/v1',
    resourcePath: '/people/me/connections',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-analytics',
    name: 'Google Analytics',
    description: 'Query analytics reports from Google Analytics.',
    category: 'analytics',
    scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
    baseUrl: 'https://analyticsdata.googleapis.com/v1beta',
    resourcePath: '/properties',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'google-ads',
    name: 'Google Ads',
    description: 'Query campaigns and performance data from Google Ads.',
    category: 'marketing',
    scopes: ['https://www.googleapis.com/auth/adwords'],
    baseUrl: 'https://googleads.googleapis.com/v16',
    resourcePath: '/customers',
  },
  {
    ...GOOGLE_OAUTH,
    id: 'youtube',
    name: 'YouTube',
    description: 'Search channels, videos and playlists on YouTube.',
    category: 'video',
    scopes: ['https://www.googleapis.com/auth/youtube.readonly'],
    baseUrl: 'https://www.googleapis.com/youtube/v3',
    resourcePath: '/search',
  },

  // Microsoft 365
  {
    ...MICROSOFT_OAUTH,
    id: 'microsoft-365',
    name: 'Microsoft 365',
    description: 'Access Microsoft 365 mail, files, calendar and teams through Graph.',
    category: 'docs',
    scopes: ['offline_access', 'User.Read', 'Mail.Read', 'Files.Read.All', 'Calendars.Read'],
    baseUrl: 'https://graph.microsoft.com/v1.0',
    resourcePath: '/me',
  },
  {
    ...MICROSOFT_OAUTH,
    id: 'outlook',
    name: 'Outlook',
    description: 'Search and read mail and calendar events from Outlook.',
    category: 'email',
    scopes: ['offline_access', 'User.Read', 'Mail.Read', 'Calendars.Read'],
    baseUrl: 'https://graph.microsoft.com/v1.0',
    resourcePath: '/me/messages',
  },
  {
    ...MICROSOFT_OAUTH,
    id: 'microsoft-teams',
    name: 'Microsoft Teams',
    description: 'List teams, channels and messages in Microsoft Teams.',
    category: 'messaging',
    scopes: [
      'offline_access',
      'User.Read',
      'Team.ReadBasic.All',
      'Channel.ReadBasic.All',
      'ChannelMessage.Read.All',
    ],
    baseUrl: 'https://graph.microsoft.com/v1.0',
    resourcePath: '/me/joinedTeams',
  },
  {
    ...MICROSOFT_OAUTH,
    id: 'onedrive',
    name: 'OneDrive',
    description: 'Browse, search and read files stored in OneDrive.',
    category: 'storage',
    scopes: ['offline_access', 'User.Read', 'Files.Read.All'],
    baseUrl: 'https://graph.microsoft.com/v1.0',
    resourcePath: '/me/drive/root/children',
  },
  {
    ...MICROSOFT_OAUTH,
    id: 'sharepoint',
    name: 'SharePoint',
    description: 'Search sites, lists and documents in SharePoint.',
    category: 'docs',
    scopes: ['offline_access', 'User.Read', 'Sites.Read.All'],
    baseUrl: 'https://graph.microsoft.com/v1.0',
    resourcePath: '/sites',
  },
  {
    ...MICROSOFT_OAUTH,
    id: 'microsoft-excel',
    name: 'Microsoft Excel',
    description: 'Read worksheets and ranges from Excel workbooks in Microsoft 365.',
    category: 'docs',
    scopes: ['offline_access', 'User.Read', 'Files.Read.All'],
    baseUrl: 'https://graph.microsoft.com/v1.0',
    resourcePath: '/me/drive/root/workbook/worksheets',
  },
  {
    ...MICROSOFT_OAUTH,
    id: 'microsoft-todo',
    name: 'Microsoft To Do',
    description: 'List and create tasks in Microsoft To Do.',
    category: 'tasks',
    scopes: ['offline_access', 'User.Read', 'Tasks.ReadWrite'],
    baseUrl: 'https://graph.microsoft.com/v1.0',
    resourcePath: '/me/todo/lists',
  },

  // Atlassian / project management
  {
    id: 'jira',
    name: 'Jira',
    description: 'Search issues and create tickets in Jira.',
    category: 'project',
    envPrefix: 'JIRA',
    authUrl: 'https://auth.atlassian.com/authorize',
    tokenUrl: 'https://auth.atlassian.com/oauth/token',
    userInfoUrl: 'https://api.atlassian.com/me',
    scopes: ['read:jira-work', 'write:jira-work', 'read:jira-user', 'offline_access'],
    extraAuthParams: { audience: 'api.atlassian.com', prompt: 'consent' },
    baseUrl: 'https://api.atlassian.com/ex/jira',
    resourcePath: '/rest/api/3/search',
  },
  {
    id: 'confluence',
    name: 'Confluence',
    description: 'Search pages and spaces in Confluence.',
    category: 'docs',
    envPrefix: 'CONFLUENCE',
    authUrl: 'https://auth.atlassian.com/authorize',
    tokenUrl: 'https://auth.atlassian.com/oauth/token',
    userInfoUrl: 'https://api.atlassian.com/me',
    scopes: ['read:confluence-content.all', 'search:confluence', 'offline_access'],
    extraAuthParams: { audience: 'api.atlassian.com', prompt: 'consent' },
    baseUrl: 'https://api.atlassian.com/ex/confluence',
    resourcePath: '/wiki/rest/api/content',
  },
  {
    id: 'asana',
    name: 'Asana',
    description: 'List projects and tasks in Asana.',
    category: 'project',
    envPrefix: 'ASANA',
    authUrl: 'https://app.asana.com/-/oauth_authorize',
    tokenUrl: 'https://app.asana.com/-/oauth_token',
    userInfoUrl: 'https://app.asana.com/api/1.0/users/me',
    scopes: ['default'],
    baseUrl: 'https://app.asana.com/api/1.0',
    resourcePath: '/tasks',
  },
  {
    id: 'trello',
    name: 'Trello',
    description: 'Browse boards, lists and cards in Trello.',
    category: 'project',
    envPrefix: 'TRELLO',
    authUrl: 'https://trello.com/1/authorize',
    tokenUrl: 'https://trello.com/1/OAuthGetAccessToken',
    userInfoUrl: 'https://api.trello.com/1/members/me',
    scopes: ['read', 'write'],
    scopeSeparator: ',',
    extraAuthParams: { expiration: 'never', name: 'Baanzon Chat' },
    baseUrl: 'https://api.trello.com/1',
    resourcePath: '/members/me/boards',
  },
  {
    id: 'clickup',
    name: 'ClickUp',
    description: 'Search tasks and spaces in ClickUp.',
    category: 'project',
    envPrefix: 'CLICKUP',
    authUrl: 'https://app.clickup.com/api',
    tokenUrl: 'https://api.clickup.com/api/v2/oauth/token',
    userInfoUrl: 'https://api.clickup.com/api/v2/user',
    scopes: ['task:read', 'task:write'],
    baseUrl: 'https://api.clickup.com/api/v2',
    resourcePath: '/team',
  },
  {
    id: 'monday',
    name: 'monday.com',
    description: 'Read boards and items from monday.com.',
    category: 'project',
    envPrefix: 'MONDAY',
    authUrl: 'https://auth.monday.com/oauth2/authorize',
    tokenUrl: 'https://auth.monday.com/oauth2/token',
    userInfoUrl: 'https://api.monday.com/v2/me',
    scopes: ['boards:read', 'workspaces:read'],
    baseUrl: 'https://api.monday.com/v2',
    resourcePath: '/boards',
  },
  {
    id: 'airtable',
    name: 'Airtable',
    description: 'List and create records in Airtable bases.',
    category: 'project',
    envPrefix: 'AIRTABLE',
    authUrl: 'https://airtable.com/oauth2/v1/authorize',
    tokenUrl: 'https://airtable.com/oauth2/v1/token',
    userInfoUrl: 'https://api.airtable.com/v0/meta/whoami',
    scopes: ['data.records:read', 'data.records:write', 'schema.bases:read'],
    baseUrl: 'https://api.airtable.com/v0',
    resourcePath: '/meta/bases',
  },
  {
    id: 'basecamp',
    name: 'Basecamp',
    description: 'Browse projects and messages in Basecamp.',
    category: 'project',
    envPrefix: 'BASECAMP',
    authUrl: 'https://launchpad.37signals.com/authorization/new',
    tokenUrl: 'https://launchpad.37signals.com/authorization/token',
    userInfoUrl: 'https://launchpad.37signals.com/authorization.json',
    scopes: ['read'],
    baseUrl: 'https://3.basecampapi.com',
    resourcePath: '/projects.json',
  },
  {
    id: 'wrike',
    name: 'Wrike',
    description: 'Search folders and tasks in Wrike.',
    category: 'project',
    envPrefix: 'WRIKE',
    authUrl: 'https://login.wrike.com/oauth2/authorize/v4',
    tokenUrl: 'https://login.wrike.com/oauth2/token',
    userInfoUrl: 'https://www.wrike.com/api/v4/contacts?me=true',
    scopes: ['wsReadOnly', 'wsReadWrite'],
    baseUrl: 'https://www.wrike.com/api/v4',
    resourcePath: '/tasks',
  },
  {
    id: 'smartsheet',
    name: 'Smartsheet',
    description: 'Browse sheets and rows in Smartsheet.',
    category: 'project',
    envPrefix: 'SMARTSHEET',
    authUrl: 'https://app.smartsheet.com/b/authorize',
    tokenUrl: 'https://api.smartsheet.com/2.0/token',
    userInfoUrl: 'https://api.smartsheet.com/2.0/users/me',
    scopes: ['sheets_read', 'sheets_write'],
    baseUrl: 'https://api.smartsheet.com/2.0',
    resourcePath: '/sheets',
  },
  {
    id: 'coda',
    name: 'Coda',
    description: 'Read docs and tables from Coda.',
    category: 'docs',
    envPrefix: 'CODA',
    authUrl: 'https://coda.io/developers/apis/v1/oauth2/authorize',
    tokenUrl: 'https://coda.io/developers/apis/v1/oauth2/token',
    userInfoUrl: 'https://coda.io/apis/v1/whoami',
    scopes: ['readOnly', 'write'],
    baseUrl: 'https://coda.io/apis/v1',
    resourcePath: '/docs',
  },
  {
    id: 'todoist',
    name: 'Todoist',
    description: 'List and create tasks in Todoist.',
    category: 'tasks',
    envPrefix: 'TODOIST',
    authUrl: 'https://todoist.com/oauth/authorize',
    tokenUrl: 'https://todoist.com/oauth/access_token',
    userInfoUrl: 'https://api.todoist.com/rest/v2/user',
    scopes: ['data:read', 'data:read_write'],
    baseUrl: 'https://api.todoist.com/rest/v2',
    resourcePath: '/tasks',
  },
  {
    id: 'evernote',
    name: 'Evernote',
    description: 'Search notes and notebooks in Evernote.',
    category: 'docs',
    envPrefix: 'EVERNOTE',
    authUrl: 'https://www.evernote.com/oauth2/authorize',
    tokenUrl: 'https://www.evernote.com/oauth2/token',
    userInfoUrl: 'https://api.evernote.com/v1/users/me',
    scopes: ['basic', 'read'],
    baseUrl: 'https://api.evernote.com/v1',
    resourcePath: '/notes',
  },

  // CRM / support
  {
    id: 'hubspot',
    name: 'HubSpot',
    description: 'Search contacts, companies and deals in HubSpot.',
    category: 'crm',
    envPrefix: 'HUBSPOT',
    authUrl: 'https://app.hubspot.com/oauth/authorize',
    tokenUrl: 'https://api.hubapi.com/oauth/v1/token',
    userInfoUrl: 'https://api.hubapi.com/oauth/v1/access-tokens/me',
    scopes: ['crm.objects.contacts.read', 'crm.objects.deals.read'],
    baseUrl: 'https://api.hubapi.com',
    resourcePath: '/crm/v3/objects/contacts',
  },
  {
    id: 'salesforce',
    name: 'Salesforce',
    description: 'Query leads, accounts and opportunities in Salesforce.',
    category: 'crm',
    envPrefix: 'SALESFORCE',
    authUrl: 'https://login.salesforce.com/services/oauth2/authorize',
    tokenUrl: 'https://login.salesforce.com/services/oauth2/token',
    userInfoUrl: 'https://login.salesforce.com/services/oauth2/userinfo',
    scopes: ['api', 'refresh_token'],
    baseUrl: 'https://your-instance.salesforce.com/services/data/v60.0',
    resourcePath: '/sobjects',
  },
  {
    id: 'zendesk',
    name: 'Zendesk',
    description: 'Search tickets and users in Zendesk.',
    category: 'support',
    envPrefix: 'ZENDESK',
    authUrl: 'https://your-subdomain.zendesk.com/oauth/authorizations/new',
    tokenUrl: 'https://your-subdomain.zendesk.com/oauth/tokens',
    userInfoUrl: 'https://your-subdomain.zendesk.com/api/v2/users/me.json',
    scopes: ['read', 'write'],
    baseUrl: 'https://your-subdomain.zendesk.com/api/v2',
    resourcePath: '/tickets',
  },
  {
    id: 'intercom',
    name: 'Intercom',
    description: 'Search conversations and contacts in Intercom.',
    category: 'support',
    envPrefix: 'INTERCOM',
    authUrl: 'https://app.intercom.com/oauth',
    tokenUrl: 'https://api.intercom.io/auth/eagle/token',
    userInfoUrl: 'https://api.intercom.io/me',
    scopes: ['read', 'write'],
    baseUrl: 'https://api.intercom.io',
    resourcePath: '/conversations',
  },
  {
    id: 'freshdesk',
    name: 'Freshdesk',
    description: 'Browse tickets and contacts in Freshdesk.',
    category: 'support',
    envPrefix: 'FRESHDESK',
    authUrl: 'https://your-domain.freshdesk.com/oauth/authorize',
    tokenUrl: 'https://your-domain.freshdesk.com/oauth/token',
    userInfoUrl: 'https://your-domain.freshdesk.com/api/v2/agents/me',
    scopes: ['read', 'write'],
    baseUrl: 'https://your-domain.freshdesk.com/api/v2',
    resourcePath: '/tickets',
  },
  {
    id: 'pipedrive',
    name: 'Pipedrive',
    description: 'Search deals, persons and organizations in Pipedrive.',
    category: 'crm',
    envPrefix: 'PIPEDRIVE',
    authUrl: 'https://oauth.pipedrive.com/oauth/authorize',
    tokenUrl: 'https://oauth.pipedrive.com/oauth/token',
    userInfoUrl: 'https://api.pipedrive.com/v1/users/me',
    scopes: ['deals:read', 'contacts:read'],
    baseUrl: 'https://api.pipedrive.com/v1',
    resourcePath: '/deals',
  },
  {
    id: 'zoho-crm',
    name: 'Zoho CRM',
    description: 'Search leads, contacts and deals in Zoho CRM.',
    category: 'crm',
    envPrefix: 'ZOHOCRM',
    authUrl: 'https://accounts.zoho.in/oauth/v2/auth',
    tokenUrl: 'https://accounts.zoho.in/oauth/v2/token',
    userInfoUrl: 'https://www.zohoapis.in/crm/v5/users/me',
    scopes: ['ZohoCRM.modules.ALL', 'ZohoCRM.settings.ALL'],
    baseUrl: 'https://www.zohoapis.in/crm/v5',
    resourcePath: '/Leads',
  },
  {
    id: 'mailchimp',
    name: 'Mailchimp',
    description: 'Browse audiences and campaigns in Mailchimp.',
    category: 'marketing',
    envPrefix: 'MAILCHIMP',
    authUrl: 'https://login.mailchimp.com/oauth2/authorize',
    tokenUrl: 'https://login.mailchimp.com/oauth2/token',
    userInfoUrl: 'https://login.mailchimp.com/oauth2/metadata',
    scopes: ['read', 'write'],
    baseUrl: 'https://us1.api.mailchimp.com/3.0',
    resourcePath: '/lists',
  },
  {
    id: 'activecampaign',
    name: 'ActiveCampaign',
    description: 'Search contacts and automations in ActiveCampaign.',
    category: 'marketing',
    envPrefix: 'ACTIVECAMPAIGN',
    authUrl: 'https://your-account.activehosted.com/oauth2/authorize',
    tokenUrl: 'https://your-account.api-us1.com/oauth2/token',
    userInfoUrl: 'https://your-account.api-us1.com/api/3/users/me',
    scopes: ['contacts:read', 'campaigns:read'],
    baseUrl: 'https://your-account.api-us1.com/api/3',
    resourcePath: '/contacts',
  },
  {
    id: 'helpscout',
    name: 'Help Scout',
    description: 'Search conversations and customers in Help Scout.',
    category: 'support',
    envPrefix: 'HELPSCOUT',
    authUrl: 'https://secure.helpscout.net/authentication/authorizeClientApplication',
    tokenUrl: 'https://api.helpscout.net/v2/oauth2/token',
    userInfoUrl: 'https://api.helpscout.net/v2/users/me',
    scopes: ['conversations.read', 'customers.read'],
    baseUrl: 'https://api.helpscout.net/v2',
    resourcePath: '/conversations',
  },
  {
    id: 'servicenow',
    name: 'ServiceNow',
    description: 'Query incidents and requests in ServiceNow.',
    category: 'support',
    envPrefix: 'SERVICENOW',
    authUrl: 'https://your-instance.service-now.com/oauth_auth.do',
    tokenUrl: 'https://your-instance.service-now.com/oauth_token.do',
    userInfoUrl: 'https://your-instance.service-now.com/api/now/ui/user/current_user',
    scopes: ['useraccount'],
    baseUrl: 'https://your-instance.service-now.com/api/now/table',
    resourcePath: '/incident',
  },

  // Payments / commerce / finance
  {
    id: 'stripe',
    name: 'Stripe',
    description: 'List customers, payments and invoices in Stripe.',
    category: 'payments',
    envPrefix: 'STRIPE',
    authUrl: 'https://connect.stripe.com/oauth/authorize',
    tokenUrl: 'https://connect.stripe.com/oauth/token',
    userInfoUrl: 'https://api.stripe.com/v1/account',
    scopes: ['read_only'],
    baseUrl: 'https://api.stripe.com/v1',
    resourcePath: '/customers',
  },
  {
    id: 'shopify',
    name: 'Shopify',
    description: 'Browse products and orders in your Shopify store.',
    category: 'commerce',
    envPrefix: 'SHOPIFY',
    authUrl: 'https://your-store.myshopify.com/admin/oauth/authorize',
    tokenUrl: 'https://your-store.myshopify.com/admin/oauth/access_token',
    userInfoUrl: 'https://your-store.myshopify.com/admin/api/2024-01/shop.json',
    scopes: ['read_products', 'read_orders'],
    baseUrl: 'https://your-store.myshopify.com/admin/api/2024-01',
    resourcePath: '/products.json',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    description: 'List transactions and invoices in PayPal.',
    category: 'payments',
    envPrefix: 'PAYPAL',
    authUrl: 'https://www.paypal.com/signin/authorize',
    tokenUrl: 'https://api-m.paypal.com/v1/oauth2/token',
    userInfoUrl: 'https://api-m.paypal.com/v1/identity/oauth2/userinfo',
    scopes: ['openid', 'email'],
    tokenAuthStyle: 'basic',
    baseUrl: 'https://api-m.paypal.com/v1',
    resourcePath: '/reporting/transactions',
  },
  {
    id: 'square',
    name: 'Square',
    description: 'List payments and customers in Square.',
    category: 'payments',
    envPrefix: 'SQUARE',
    authUrl: 'https://connect.squareup.com/oauth2/authorize',
    tokenUrl: 'https://connect.squareup.com/oauth2/token',
    userInfoUrl: 'https://connect.squareup.com/v2/locations',
    scopes: ['PAYMENTS_READ', 'CUSTOMERS_READ'],
    baseUrl: 'https://connect.squareup.com/v2',
    resourcePath: '/payments',
  },
  {
    id: 'quickbooks',
    name: 'QuickBooks',
    description: 'Query invoices, customers and accounts in QuickBooks.',
    category: 'finance',
    envPrefix: 'QUICKBOOKS',
    authUrl: 'https://appcenter.intuit.com/connect/oauth2',
    tokenUrl: 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',
    userInfoUrl: 'https://accounts.platform.intuit.com/v1/openid_connect/userinfo',
    scopes: ['com.intuit.quickbooks.accounting'],
    baseUrl: 'https://quickbooks.api.intuit.com/v3/company',
    resourcePath: '/query',
  },
  {
    id: 'xero',
    name: 'Xero',
    description: 'Browse invoices and contacts in Xero.',
    category: 'finance',
    envPrefix: 'XERO',
    authUrl: 'https://login.xero.com/identity/connect/authorize',
    tokenUrl: 'https://identity.xero.com/connect/token',
    userInfoUrl: 'https://api.xero.com/connections',
    scopes: ['accounting.transactions.read', 'accounting.contacts.read', 'offline_access'],
    baseUrl: 'https://api.xero.com/api.xro/2.0',
    resourcePath: '/Invoices',
  },
  {
    id: 'woocommerce',
    name: 'WooCommerce',
    description: 'Browse products and orders in WooCommerce.',
    category: 'commerce',
    envPrefix: 'WOOCOMMERCE',
    authUrl: 'https://your-store.example.com/wc-auth/v1/authorize',
    tokenUrl: 'https://your-store.example.com/oauth/token',
    userInfoUrl: 'https://your-store.example.com/wp-json/wc/v3/system_status',
    scopes: ['read', 'write'],
    baseUrl: 'https://your-store.example.com/wp-json/wc/v3',
    resourcePath: '/products',
  },
  {
    id: 'bigcommerce',
    name: 'BigCommerce',
    description: 'Browse products and orders in BigCommerce.',
    category: 'commerce',
    envPrefix: 'BIGCOMMERCE',
    authUrl: 'https://login.bigcommerce.com/oauth2/authorize',
    tokenUrl: 'https://login.bigcommerce.com/oauth2/token',
    userInfoUrl: 'https://api.bigcommerce.com/stores/store_hash/v3/storefront/status',
    scopes: ['store_v2_products_read_only', 'store_v2_orders_read_only'],
    baseUrl: 'https://api.bigcommerce.com/stores/store_hash/v3',
    resourcePath: '/catalog/products',
  },

  // Design / storage / video
  {
    id: 'figma',
    name: 'Figma',
    description: 'Browse files, components and comments in Figma.',
    category: 'design',
    envPrefix: 'FIGMA',
    authUrl: 'https://www.figma.com/oauth',
    tokenUrl: 'https://www.figma.com/api/oauth/token',
    userInfoUrl: 'https://api.figma.com/v1/me',
    scopes: ['file_read', 'file_comments:read'],
    baseUrl: 'https://api.figma.com/v1',
    resourcePath: '/files',
  },
  {
    id: 'miro',
    name: 'Miro',
    description: 'Browse boards and items in Miro.',
    category: 'design',
    envPrefix: 'MIRO',
    authUrl: 'https://miro.com/oauth/authorize',
    tokenUrl: 'https://api.miro.com/v1/oauth/token',
    userInfoUrl: 'https://api.miro.com/v1/users/me',
    scopes: ['boards:read', 'boards:write'],
    baseUrl: 'https://api.miro.com/v2',
    resourcePath: '/boards',
  },
  {
    id: 'canva',
    name: 'Canva',
    description: 'Browse designs and folders in Canva.',
    category: 'design',
    envPrefix: 'CANVA',
    authUrl: 'https://www.canva.com/api/oauth/authorize',
    tokenUrl: 'https://api.canva.com/rest/v1/oauth/token',
    userInfoUrl: 'https://api.canva.com/rest/v1/users/me',
    scopes: ['design:meta:read', 'design:content:read'],
    tokenAuthStyle: 'basic',
    baseUrl: 'https://api.canva.com/rest/v1',
    resourcePath: '/designs',
  },
  {
    id: 'box',
    name: 'Box',
    description: 'Search and read files and folders in Box.',
    category: 'storage',
    envPrefix: 'BOX',
    authUrl: 'https://account.box.com/api/oauth2/authorize',
    tokenUrl: 'https://api.box.com/oauth2/token',
    userInfoUrl: 'https://api.box.com/2.0/users/me',
    scopes: ['root_readonly'],
    baseUrl: 'https://api.box.com/2.0',
    resourcePath: '/folders/0/items',
  },
  {
    id: 'zoom',
    name: 'Zoom',
    description: 'List meetings, recordings and users in Zoom.',
    category: 'video',
    envPrefix: 'ZOOM',
    authUrl: 'https://zoom.us/oauth/authorize',
    tokenUrl: 'https://zoom.us/oauth/token',
    userInfoUrl: 'https://api.zoom.us/v2/users/me',
    scopes: ['meeting:read', 'recording:read', 'user:read'],
    tokenAuthStyle: 'basic',
    baseUrl: 'https://api.zoom.us/v2',
    resourcePath: '/users/me/meetings',
  },
  {
    id: 'discord',
    name: 'Discord',
    description: 'Read guilds, channels and messages in Discord.',
    category: 'messaging',
    envPrefix: 'DISCORD',
    authUrl: 'https://discord.com/api/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    userInfoUrl: 'https://discord.com/api/users/@me',
    scopes: ['identify', 'guilds', 'messages.read'],
    baseUrl: 'https://discord.com/api/v10',
    resourcePath: '/users/@me/guilds',
  },
  {
    id: 'twilio',
    name: 'Twilio',
    description: 'List messages and calls in Twilio.',
    category: 'messaging',
    envPrefix: 'TWILIO',
    authUrl: 'https://www.twilio.com/console',
    tokenUrl: 'https://oauth.twilio.com/v2/token',
    userInfoUrl: 'https://api.twilio.com/2010-04-01/Accounts',
    scopes: ['messages:read', 'calls:read'],
    baseUrl: 'https://api.twilio.com/2010-04-01',
    resourcePath: '/Messages.json',
  },
  {
    id: 'webex',
    name: 'Webex',
    description: 'List meetings and spaces in Webex.',
    category: 'video',
    envPrefix: 'WEBEX',
    authUrl: 'https://webexapis.com/v1/authorize',
    tokenUrl: 'https://webexapis.com/v1/access_token',
    userInfoUrl: 'https://webexapis.com/v1/people/me',
    scopes: ['spark:rooms_read', 'meeting:read'],
    baseUrl: 'https://webexapis.com/v1',
    resourcePath: '/rooms',
  },

  // Developer tools
  {
    id: 'gitlab',
    name: 'GitLab',
    description: 'Browse projects, issues and merge requests in GitLab.',
    category: 'code',
    envPrefix: 'GITLAB',
    authUrl: 'https://gitlab.com/oauth/authorize',
    tokenUrl: 'https://gitlab.com/oauth/token',
    userInfoUrl: 'https://gitlab.com/api/v4/user',
    scopes: ['read_api', 'read_user'],
    baseUrl: 'https://gitlab.com/api/v4',
    resourcePath: '/projects',
  },
  {
    id: 'bitbucket',
    name: 'Bitbucket',
    description: 'Browse repositories and pull requests in Bitbucket.',
    category: 'code',
    envPrefix: 'BITBUCKET',
    authUrl: 'https://bitbucket.org/site/oauth2/authorize',
    tokenUrl: 'https://bitbucket.org/site/oauth2/access_token',
    userInfoUrl: 'https://api.bitbucket.org/2.0/user',
    scopes: ['repository:read', 'pullrequest:read'],
    baseUrl: 'https://api.bitbucket.org/2.0',
    resourcePath: '/repositories',
  },
  {
    id: 'azure-devops',
    name: 'Azure DevOps',
    description: 'Browse projects, work items and repositories in Azure DevOps.',
    category: 'code',
    envPrefix: 'AZUREDEVOPS',
    authUrl: 'https://app.vssps.visualstudio.com/oauth2/authorize',
    tokenUrl: 'https://app.vssps.visualstudio.com/oauth2/token',
    userInfoUrl: 'https://app.vssps.visualstudio.com/_apis/profile/profiles/me',
    scopes: ['vso.work_read', 'vso.code_read'],
    baseUrl: 'https://dev.azure.com/your-org',
    resourcePath: '/_apis/projects',
  },
  {
    id: 'sentry',
    name: 'Sentry',
    description: 'Browse issues and projects in Sentry.',
    category: 'code',
    envPrefix: 'SENTRY',
    authUrl: 'https://sentry.io/oauth/authorize',
    tokenUrl: 'https://sentry.io/oauth/token',
    userInfoUrl: 'https://sentry.io/api/0/auth/',
    scopes: ['event:read', 'project:read'],
    baseUrl: 'https://sentry.io/api/0',
    resourcePath: '/projects',
  },
  {
    id: 'datadog',
    name: 'Datadog',
    description: 'Query monitors, dashboards and events in Datadog.',
    category: 'analytics',
    envPrefix: 'DATADOG',
    authUrl: 'https://app.datadoghq.com/oauth2/v1/authorize',
    tokenUrl: 'https://api.datadoghq.com/oauth2/v1/token',
    userInfoUrl: 'https://api.datadoghq.com/api/v1/validate',
    scopes: ['dashboards_read', 'monitors_read'],
    baseUrl: 'https://api.datadoghq.com/api/v1',
    resourcePath: '/monitor',
  },
  {
    id: 'pagerduty',
    name: 'PagerDuty',
    description: 'Browse incidents and services in PagerDuty.',
    category: 'code',
    envPrefix: 'PAGERDUTY',
    authUrl: 'https://identity.pagerduty.com/oauth/authorize',
    tokenUrl: 'https://identity.pagerduty.com/oauth/token',
    userInfoUrl: 'https://api.pagerduty.com/users/me',
    scopes: ['incidents.read', 'services.read'],
    baseUrl: 'https://api.pagerduty.com',
    resourcePath: '/incidents',
  },
  {
    id: 'circleci',
    name: 'CircleCI',
    description: 'Browse pipelines and workflows in CircleCI.',
    category: 'code',
    envPrefix: 'CIRCLECI',
    authUrl: 'https://circleci.com/oauth/authorize',
    tokenUrl: 'https://circleci.com/oauth/token',
    userInfoUrl: 'https://circleci.com/api/v2/me',
    scopes: ['read'],
    baseUrl: 'https://circleci.com/api/v2',
    resourcePath: '/me/pipelines',
  },
  {
    id: 'vercel',
    name: 'Vercel',
    description: 'Browse projects and deployments in Vercel.',
    category: 'code',
    envPrefix: 'VERCEL',
    authUrl: 'https://vercel.com/oauth/authorize',
    tokenUrl: 'https://api.vercel.com/v2/oauth/access_token',
    userInfoUrl: 'https://api.vercel.com/v2/user',
    scopes: ['read'],
    baseUrl: 'https://api.vercel.com',
    resourcePath: '/v9/projects',
  },
  {
    id: 'netlify',
    name: 'Netlify',
    description: 'Browse sites and deploys in Netlify.',
    category: 'code',
    envPrefix: 'NETLIFY',
    authUrl: 'https://app.netlify.com/authorize',
    tokenUrl: 'https://api.netlify.com/oauth/token',
    userInfoUrl: 'https://api.netlify.com/api/v1/user',
    scopes: ['read'],
    baseUrl: 'https://api.netlify.com/api/v1',
    resourcePath: '/sites',
  },
  {
    id: 'npm',
    name: 'npm',
    description: 'Search packages and inspect your npm account.',
    category: 'code',
    envPrefix: 'NPM',
    authUrl: 'https://www.npmjs.com/login',
    tokenUrl: 'https://registry.npmjs.org/-/oauth/token',
    userInfoUrl: 'https://registry.npmjs.org/-/whoami',
    scopes: ['read'],
    baseUrl: 'https://registry.npmjs.org',
    resourcePath: '/-/v1/search',
  },
  {
    id: 'dockerhub',
    name: 'Docker Hub',
    description: 'Browse repositories and tags in Docker Hub.',
    category: 'code',
    envPrefix: 'DOCKERHUB',
    authUrl: 'https://hub.docker.com/login',
    tokenUrl: 'https://auth.docker.io/token',
    userInfoUrl: 'https://hub.docker.com/v2/user',
    scopes: ['read'],
    baseUrl: 'https://hub.docker.com/v2',
    resourcePath: '/repositories',
  },

  // Scheduling / forms / docs / infrastructure / analytics / marketing / social
  {
    id: 'calendly',
    name: 'Calendly',
    description: 'List scheduled events and event types in Calendly.',
    category: 'calendar',
    envPrefix: 'CALENDLY',
    authUrl: 'https://auth.calendly.com/oauth/authorize',
    tokenUrl: 'https://auth.calendly.com/oauth/token',
    userInfoUrl: 'https://api.calendly.com/users/me',
    scopes: ['default'],
    baseUrl: 'https://api.calendly.com',
    resourcePath: '/scheduled_events',
  },
  {
    id: 'typeform',
    name: 'Typeform',
    description: 'Read forms and responses from Typeform.',
    category: 'docs',
    envPrefix: 'TYPEFORM',
    authUrl: 'https://api.typeform.com/oauth/authorize',
    tokenUrl: 'https://api.typeform.com/oauth/token',
    userInfoUrl: 'https://api.typeform.com/me',
    scopes: ['forms:read', 'responses:read'],
    baseUrl: 'https://api.typeform.com',
    resourcePath: '/forms',
  },
  {
    id: 'survey-monkey',
    name: 'SurveyMonkey',
    description: 'Read surveys and responses from SurveyMonkey.',
    category: 'docs',
    envPrefix: 'SURVEYMONKEY',
    authUrl: 'https://api.surveymonkey.com/oauth/authorize',
    tokenUrl: 'https://api.surveymonkey.com/oauth/token',
    userInfoUrl: 'https://api.surveymonkey.com/v3/users/me',
    scopes: ['surveys_read', 'responses_read'],
    baseUrl: 'https://api.surveymonkey.com/v3',
    resourcePath: '/surveys',
  },
  {
    id: 'docusign',
    name: 'DocuSign',
    description: 'Browse envelopes and documents in DocuSign.',
    category: 'docs',
    envPrefix: 'DOCUSIGN',
    authUrl: 'https://account.docusign.com/oauth/auth',
    tokenUrl: 'https://account.docusign.com/oauth/token',
    userInfoUrl: 'https://account.docusign.com/oauth/userinfo',
    scopes: ['signature', 'extended'],
    baseUrl: 'https://na4.docusign.net/restapi/v2.1',
    resourcePath: '/accounts',
  },
  {
    id: 'amazon-s3',
    name: 'Amazon S3',
    description: 'List buckets and objects in Amazon S3.',
    category: 'storage',
    envPrefix: 'AWS',
    authUrl: 'https://signin.aws.amazon.com/oauth',
    tokenUrl: 'https://sts.amazonaws.com/oauth/token',
    userInfoUrl: 'https://sts.amazonaws.com/',
    scopes: ['s3:ListBucket', 's3:GetObject'],
    baseUrl: 'https://s3.amazonaws.com',
    resourcePath: '/',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    description: 'Browse zones, DNS records and Workers in Cloudflare.',
    category: 'code',
    envPrefix: 'CLOUDFLARE',
    authUrl: 'https://dash.cloudflare.com/oauth2/auth',
    tokenUrl: 'https://dash.cloudflare.com/oauth2/token',
    userInfoUrl: 'https://api.cloudflare.com/client/v4/user',
    scopes: ['zone:read', 'dns:read'],
    baseUrl: 'https://api.cloudflare.com/client/v4',
    resourcePath: '/zones',
  },
  {
    id: 'posthog',
    name: 'PostHog',
    description: 'Query events, insights and feature flags in PostHog.',
    category: 'analytics',
    envPrefix: 'POSTHOG',
    authUrl: 'https://app.posthog.com/oauth/authorize',
    tokenUrl: 'https://app.posthog.com/oauth/token',
    userInfoUrl: 'https://app.posthog.com/api/users/@me',
    scopes: ['read'],
    baseUrl: 'https://app.posthog.com/api',
    resourcePath: '/projects',
  },
  {
    id: 'mixpanel',
    name: 'Mixpanel',
    description: 'Query events and cohorts in Mixpanel.',
    category: 'analytics',
    envPrefix: 'MIXPANEL',
    authUrl: 'https://mixpanel.com/oauth/authorize',
    tokenUrl: 'https://mixpanel.com/oauth/token',
    userInfoUrl: 'https://mixpanel.com/api/app/me',
    scopes: ['read'],
    baseUrl: 'https://mixpanel.com/api',
    resourcePath: '/app/projects',
  },
  {
    id: 'amplitude',
    name: 'Amplitude',
    description: 'Query charts and cohorts in Amplitude.',
    category: 'analytics',
    envPrefix: 'AMPLITUDE',
    authUrl: 'https://amplitude.com/oauth/authorize',
    tokenUrl: 'https://amplitude.com/oauth/token',
    userInfoUrl: 'https://amplitude.com/api/2/users',
    scopes: ['read'],
    baseUrl: 'https://amplitude.com/api/2',
    resourcePath: '/users',
  },
  {
    id: 'klaviyo',
    name: 'Klaviyo',
    description: 'Browse profiles, lists and campaigns in Klaviyo.',
    category: 'marketing',
    envPrefix: 'KLAVIYO',
    authUrl: 'https://www.klaviyo.com/oauth/authorize',
    tokenUrl: 'https://a.klaviyo.com/oauth/token',
    userInfoUrl: 'https://a.klaviyo.com/api/accounts',
    scopes: ['profiles:read', 'lists:read'],
    baseUrl: 'https://a.klaviyo.com/api',
    resourcePath: '/profiles',
  },
  {
    id: 'telegram',
    name: 'Telegram',
    description: 'Read updates and send messages through the Telegram Bot API.',
    category: 'messaging',
    envPrefix: 'TELEGRAM',
    authUrl: 'https://oauth.telegram.org/auth',
    tokenUrl: 'https://oauth.telegram.org/auth/token',
    userInfoUrl: 'https://api.telegram.org/getMe',
    scopes: ['bot'],
    baseUrl: 'https://api.telegram.org',
    resourcePath: '/getUpdates',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    description: 'Read your LinkedIn profile and organization pages.',
    category: 'social',
    envPrefix: 'LINKEDIN',
    authUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    userInfoUrl: 'https://api.linkedin.com/v2/userinfo',
    scopes: ['r_liteprofile', 'r_organization_social'],
    baseUrl: 'https://api.linkedin.com/v2',
    resourcePath: '/me',
  },
  {
    id: 'twitter-x',
    name: 'X (Twitter)',
    description: 'Search posts and read your X account.',
    category: 'social',
    envPrefix: 'TWITTER',
    authUrl: 'https://twitter.com/i/oauth2/authorize',
    tokenUrl: 'https://api.twitter.com/2/oauth2/token',
    userInfoUrl: 'https://api.twitter.com/2/users/me',
    scopes: ['tweet.read', 'users.read', 'offline.access'],
    tokenAuthStyle: 'basic',
    baseUrl: 'https://api.twitter.com/2',
    resourcePath: '/tweets/search/recent',
  },
  {
    id: 'facebook',
    name: 'Facebook',
    description: 'Read pages, posts and insights from Facebook.',
    category: 'social',
    envPrefix: 'FACEBOOK',
    authUrl: 'https://www.facebook.com/v19.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v19.0/oauth/access_token',
    userInfoUrl: 'https://graph.facebook.com/me?fields=id,name,email',
    scopes: ['public_profile', 'pages_read_engagement'],
    baseUrl: 'https://graph.facebook.com/v19.0',
    resourcePath: '/me/accounts',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    description: 'Read media and insights from Instagram.',
    category: 'social',
    envPrefix: 'INSTAGRAM',
    authUrl: 'https://api.instagram.com/oauth/authorize',
    tokenUrl: 'https://api.instagram.com/oauth/access_token',
    userInfoUrl: 'https://graph.instagram.com/me?fields=id,username',
    scopes: ['user_profile', 'user_media'],
    baseUrl: 'https://graph.instagram.com',
    resourcePath: '/me/media',
  },
];

const GENERIC_DEFINITIONS: Record<string, ConnectorProviderDefinition> = Object.fromEntries(
  GENERIC_SEEDS.map((seed) => [seed.id, buildGenericDefinition(seed)]),
);

const PROVIDER_DEFINITIONS = {
  ...LEGACY_DEFINITIONS,
  ...GENERIC_DEFINITIONS,
} as Record<ConnectorProviderId, ConnectorProviderDefinition>;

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

let warnedDerivedStateSecret = false;

/**
 * Production must set CONNECTORS_STATE_SECRET explicitly so OAuth state is
 * signed with a dedicated key. Outside production the shared JWT/credentials
 * key is accepted as a derived fallback, with a one-time warning.
 */
export function getConnectorStateSecret(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.CONNECTORS_STATE_SECRET?.trim();
  if (explicit) {
    return explicit;
  }
  if (env.NODE_ENV === 'production') {
    throw new ConnectorError(
      'unavailable',
      'Connector OAuth state secret is not configured (set CONNECTORS_STATE_SECRET)',
      503,
    );
  }
  const derived = env.JWT_SECRET?.trim() || env.CREDS_KEY?.trim() || '';
  if (!derived) {
    throw new ConnectorError(
      'unavailable',
      'Connector OAuth state secret is not configured (set CONNECTORS_STATE_SECRET or JWT_SECRET)',
      503,
    );
  }
  if (!warnedDerivedStateSecret) {
    warnedDerivedStateSecret = true;
    // Kept dependency-free so the catalog module stays importable in isolation.
    console.warn(
      '[connectors] CONNECTORS_STATE_SECRET is not set; deriving OAuth state signing key from JWT_SECRET/CREDS_KEY outside production',
    );
  }
  return derived;
}
