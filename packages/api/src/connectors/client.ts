import type { ConnectorFetch, ConnectorProviderDefinition } from './types';
import type { ConnectorParams } from './params';
import { readEnumParam, readIntParam, readStringParam, truncateText } from './params';
import { executeMockConnectorOperation } from './mock';
import { ConnectorError } from './types';

interface ProviderRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

interface SlackEnvelope {
  ok?: boolean;
  error?: string;
}

function providerFailure(
  provider: ConnectorProviderDefinition,
  status: number,
  detail?: string,
): ConnectorError {
  const message = detail
    ? `${provider.name} request failed (${status}): ${detail}`
    : `${provider.name} request failed (${status})`;
  return new ConnectorError('provider_error', message, status >= 500 ? 502 : 400, {
    providerStatus: status,
  });
}

function extractErrorMessage(payload: unknown): string | undefined {
  if (payload == null || typeof payload !== 'object') {
    return typeof payload === 'string' && payload.trim() !== ''
      ? payload.trim().slice(0, 300)
      : undefined;
  }
  const record = payload as {
    error?: unknown;
    message?: unknown;
    error_description?: unknown;
    errors?: Array<{ message?: unknown }>;
  };
  if (typeof record.error === 'string' && record.error) {
    return record.error_description && typeof record.error_description === 'string'
      ? record.error_description
      : record.error;
  }
  if (record.error != null && typeof record.error === 'object') {
    const nested = record.error as { message?: unknown; code?: unknown };
    if (typeof nested.message === 'string' && nested.message) {
      return nested.message;
    }
    if (typeof nested.code === 'string' && nested.code) {
      return nested.code;
    }
  }
  if (typeof record.message === 'string' && record.message) {
    return record.message;
  }
  if (Array.isArray(record.errors) && typeof record.errors[0]?.message === 'string') {
    return record.errors[0].message;
  }
  return undefined;
}

async function requestJson<T>(
  provider: ConnectorProviderDefinition,
  fetchImpl: ConnectorFetch,
  url: string,
  init: ProviderRequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: init.method ?? 'GET',
      headers: init.headers,
      body: init.body,
    });
  } catch (error) {
    throw new ConnectorError(
      'provider_error',
      error instanceof Error
        ? `${provider.name} request failed: ${error.message}`
        : `${provider.name} request failed`,
      502,
    );
  }
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!response.ok) {
    throw providerFailure(provider, response.status, extractErrorMessage(parsed));
  }
  return parsed as T;
}

function slackAuthFailureStatus(error: string | undefined): number {
  return error === 'invalid_auth' || error === 'token_expired' || error === 'not_authed'
    ? 401
    : 400;
}

function assertSlackOk<T extends SlackEnvelope>(
  provider: ConnectorProviderDefinition,
  payload: T,
): T {
  if (payload.ok !== true) {
    const detail = payload.error ?? 'unknown_error';
    throw new ConnectorError(
      'provider_error',
      `${provider.name} API error: ${detail}`,
      slackAuthFailureStatus(payload.error) === 401 ? 401 : 400,
      { providerStatus: slackAuthFailureStatus(payload.error) },
    );
  }
  return payload;
}

function jsonHeaders(
  accessToken: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...extra,
  };
}

/* Google Drive */

interface DriveFile {
  id?: string;
  name?: string;
  mimeType?: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
  owners?: Array<{ emailAddress?: string; displayName?: string }>;
}

interface DriveListResponse {
  files?: DriveFile[];
  nextPageToken?: string;
}

function normalizeDriveFile(file: DriveFile): Record<string, unknown> {
  return {
    id: file.id ?? '',
    name: file.name ?? '',
    mimeType: file.mimeType ?? '',
    modifiedTime: file.modifiedTime ?? null,
    webViewLink: file.webViewLink ?? null,
    size: file.size ?? null,
    owners: (file.owners ?? [])
      .map((owner) => owner.emailAddress ?? owner.displayName)
      .filter((owner): owner is string => Boolean(owner)),
  };
}

async function executeGoogleDrive(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  if (operation === 'search_files') {
    const query = readStringParam(params, 'query');
    const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 50 });
    const escaped = (query ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const q = escaped
      ? `trashed = false and (name contains '${escaped}' or fullText contains '${escaped}')`
      : 'trashed = false';
    const search = new URLSearchParams({
      q,
      pageSize: String(limit),
      fields: 'files(id,name,mimeType,modifiedTime,webViewLink,size,owners),nextPageToken',
    });
    const data = await requestJson<DriveListResponse>(
      provider,
      fetchImpl,
      `https://www.googleapis.com/drive/v3/files?${search.toString()}`,
      { headers: jsonHeaders(accessToken) },
    );
    return {
      files: (data.files ?? []).map(normalizeDriveFile),
      nextPageToken: data.nextPageToken ?? null,
    };
  }
  if (operation === 'read_file') {
    const fileId = readStringParam(params, 'fileId', { required: true, maxLength: 256 })!;
    const encodedId = encodeURIComponent(fileId);
    const meta = await requestJson<DriveFile>(
      provider,
      fetchImpl,
      `https://www.googleapis.com/drive/v3/files/${encodedId}?fields=id,name,mimeType,modifiedTime,webViewLink,size`,
      { headers: jsonHeaders(accessToken) },
    );
    const mimeType = meta.mimeType ?? 'application/octet-stream';
    const isGoogleNative = mimeType.startsWith('application/vnd.google-apps.');
    const contentUrl = isGoogleNative
      ? `https://www.googleapis.com/drive/v3/files/${encodedId}/export?mimeType=text%2Fplain`
      : `https://www.googleapis.com/drive/v3/files/${encodedId}?alt=media`;
    let response: Response;
    try {
      response = await fetchImpl(contentUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch (error) {
      throw new ConnectorError(
        'provider_error',
        error instanceof Error
          ? `${provider.name} download failed: ${error.message}`
          : `${provider.name} download failed`,
        502,
      );
    }
    if (!response.ok) {
      throw providerFailure(provider, response.status);
    }
    const text = await response.text();
    return {
      ...normalizeDriveFile(meta),
      ...truncateText(text),
    };
  }
  throw new ConnectorError(
    'unknown_operation',
    `Unknown operation: google-drive/${operation}`,
    404,
  );
}

/* Gmail */

interface GmailListResponse {
  messages?: Array<{ id?: string; threadId?: string }>;
  resultSizeEstimate?: number;
}

interface GmailMessage {
  id?: string;
  threadId?: string;
  snippet?: string;
  payload?: GmailPayload;
}

interface GmailPayload {
  mimeType?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { data?: string };
  parts?: GmailPayload[];
}

function gmailHeader(payload: GmailPayload | undefined, name: string): string | null {
  const match = payload?.headers?.find(
    (header) => header.name?.toLowerCase() === name.toLowerCase(),
  );
  return match?.value ?? null;
}

function decodeGmailBody(payload: GmailPayload | undefined): string {
  if (!payload) {
    return '';
  }
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return Buffer.from(payload.body.data, 'base64url').toString('utf8');
  }
  for (const part of payload.parts ?? []) {
    const text = decodeGmailBody(part);
    if (text) {
      return text;
    }
  }
  if (payload.body?.data) {
    return Buffer.from(payload.body.data, 'base64url').toString('utf8');
  }
  return '';
}

async function executeGmail(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  if (operation === 'list_mail') {
    const query = readStringParam(params, 'query');
    const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 25 });
    const search = new URLSearchParams({ maxResults: String(limit) });
    if (query) {
      search.set('q', query);
    }
    const list = await requestJson<GmailListResponse>(
      provider,
      fetchImpl,
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${search.toString()}`,
      { headers: jsonHeaders(accessToken) },
    );
    const ids = (list.messages ?? [])
      .map((message) => message.id)
      .filter((id): id is string => Boolean(id));
    const messages = await Promise.all(
      ids.slice(0, limit).map(async (id) => {
        const detail = await requestJson<GmailMessage>(
          provider,
          fetchImpl,
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
          { headers: jsonHeaders(accessToken) },
        );
        return {
          id: detail.id ?? id,
          threadId: detail.threadId ?? null,
          subject: gmailHeader(detail.payload, 'Subject'),
          from: gmailHeader(detail.payload, 'From'),
          date: gmailHeader(detail.payload, 'Date'),
          snippet: detail.snippet ?? '',
        };
      }),
    );
    return { messages, resultSizeEstimate: list.resultSizeEstimate ?? messages.length };
  }
  if (operation === 'read_mail') {
    const messageId = readStringParam(params, 'messageId', { required: true, maxLength: 256 })!;
    const detail = await requestJson<GmailMessage>(
      provider,
      fetchImpl,
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`,
      { headers: jsonHeaders(accessToken) },
    );
    return {
      id: detail.id ?? messageId,
      threadId: detail.threadId ?? null,
      subject: gmailHeader(detail.payload, 'Subject'),
      from: gmailHeader(detail.payload, 'From'),
      to: gmailHeader(detail.payload, 'To'),
      date: gmailHeader(detail.payload, 'Date'),
      snippet: detail.snippet ?? '',
      ...truncateText(decodeGmailBody(detail.payload)),
    };
  }
  throw new ConnectorError('unknown_operation', `Unknown operation: gmail/${operation}`, 404);
}

/* Google Calendar */

interface CalendarEvent {
  id?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

interface CalendarListResponse {
  items?: CalendarEvent[];
}

function normalizeCalendarEvent(event: CalendarEvent): Record<string, unknown> {
  return {
    id: event.id ?? '',
    summary: event.summary ?? '',
    description: event.description ?? null,
    location: event.location ?? null,
    start: event.start?.dateTime ?? event.start?.date ?? null,
    end: event.end?.dateTime ?? event.end?.date ?? null,
    htmlLink: event.htmlLink ?? null,
    status: event.status ?? null,
  };
}

async function executeGoogleCalendar(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  if (operation === 'list_events') {
    const timeMin = readStringParam(params, 'timeMin');
    const timeMax = readStringParam(params, 'timeMax');
    const query = readStringParam(params, 'query');
    const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 50 });
    const search = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: String(limit),
    });
    if (timeMin) {
      search.set('timeMin', timeMin);
    }
    if (timeMax) {
      search.set('timeMax', timeMax);
    }
    if (query) {
      search.set('q', query);
    }
    const data = await requestJson<CalendarListResponse>(
      provider,
      fetchImpl,
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?${search.toString()}`,
      { headers: jsonHeaders(accessToken) },
    );
    return { events: (data.items ?? []).map(normalizeCalendarEvent) };
  }
  if (operation === 'create_event') {
    const summary = readStringParam(params, 'summary', { required: true, maxLength: 300 })!;
    const start = readStringParam(params, 'start', { required: true, maxLength: 64 })!;
    const end = readStringParam(params, 'end', { required: true, maxLength: 64 })!;
    const description = readStringParam(params, 'description', { maxLength: 2000 });
    const location = readStringParam(params, 'location', { maxLength: 300 });
    const attendees = readStringParam(params, 'attendees', { maxLength: 2000 });
    const body: Record<string, unknown> = {
      summary,
      start: { dateTime: start },
      end: { dateTime: end },
    };
    if (description) {
      body.description = description;
    }
    if (location) {
      body.location = location;
    }
    if (attendees) {
      body.attendees = attendees
        .split(',')
        .map((email) => email.trim())
        .filter(Boolean)
        .map((email) => ({ email }));
    }
    const created = await requestJson<CalendarEvent>(
      provider,
      fetchImpl,
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      { method: 'POST', headers: jsonHeaders(accessToken), body: JSON.stringify(body) },
    );
    return normalizeCalendarEvent(created);
  }
  throw new ConnectorError(
    'unknown_operation',
    `Unknown operation: google-calendar/${operation}`,
    404,
  );
}

/* Slack */

interface SlackChannelsResponse extends SlackEnvelope {
  channels?: Array<{
    id?: string;
    name?: string;
    is_private?: boolean;
    num_members?: number;
    topic?: { value?: string };
    purpose?: { value?: string };
  }>;
}

interface SlackHistoryResponse extends SlackEnvelope {
  messages?: Array<{ ts?: string; user?: string; text?: string; thread_ts?: string }>;
}

async function executeSlack(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
  if (operation === 'list_channels') {
    const limit = readIntParam(params, 'limit', { defaultValue: 100, min: 1, max: 200 });
    const search = new URLSearchParams({
      limit: String(limit),
      types: 'public_channel,private_channel',
      exclude_archived: 'true',
    });
    const payload = assertSlackOk(
      provider,
      await requestJson<SlackChannelsResponse>(
        provider,
        fetchImpl,
        `https://slack.com/api/conversations.list?${search.toString()}`,
        { headers },
      ),
    );
    return {
      channels: (payload.channels ?? []).map((channel) => ({
        id: channel.id ?? '',
        name: channel.name ?? '',
        isPrivate: channel.is_private === true,
        numMembers: channel.num_members ?? 0,
        topic: channel.topic?.value ?? '',
        purpose: channel.purpose?.value ?? '',
      })),
    };
  }
  if (operation === 'list_messages') {
    const channel = readStringParam(params, 'channel', { required: true, maxLength: 64 })!;
    const limit = readIntParam(params, 'limit', { defaultValue: 20, min: 1, max: 100 });
    const search = new URLSearchParams({ channel, limit: String(limit) });
    const payload = assertSlackOk(
      provider,
      await requestJson<SlackHistoryResponse>(
        provider,
        fetchImpl,
        `https://slack.com/api/conversations.history?${search.toString()}`,
        { headers },
      ),
    );
    return {
      channel,
      messages: (payload.messages ?? []).map((message) => ({
        ts: message.ts ?? '',
        user: message.user ?? null,
        text: message.text ?? '',
        threadTs: message.thread_ts ?? null,
      })),
    };
  }
  throw new ConnectorError('unknown_operation', `Unknown operation: slack/${operation}`, 404);
}

/* Notion */

interface NotionSearchResponse {
  results?: Array<{
    id?: string;
    url?: string;
    last_edited_time?: string;
    parent?: { type?: string };
    properties?: Record<string, NotionProperty>;
  }>;
}

interface NotionProperty {
  type?: string;
  title?: Array<{ plain_text?: string }>;
}

interface NotionPageResponse {
  id?: string;
  url?: string;
  last_edited_time?: string;
  properties?: Record<string, NotionProperty>;
}

interface NotionBlocksResponse {
  results?: Array<{
    id?: string;
    type?: string;
    [key: string]: unknown;
  }>;
}

function notionTitle(properties: Record<string, NotionProperty> | undefined): string {
  if (!properties) {
    return '';
  }
  for (const property of Object.values(properties)) {
    if (Array.isArray(property?.title)) {
      const title = property.title
        .map((part) => part.plain_text ?? '')
        .join('')
        .trim();
      if (title) {
        return title;
      }
    }
  }
  return '';
}

function notionRichText(value: unknown): string {
  if (!value || typeof value !== 'object') {
    return '';
  }
  const block = value as { rich_text?: Array<{ plain_text?: string }> };
  return (block.rich_text ?? [])
    .map((part) => part.plain_text ?? '')
    .join('')
    .trim();
}

function notionBlockText(block: Record<string, unknown>): string {
  const type = typeof block.type === 'string' ? block.type : '';
  if (!type) {
    return '';
  }
  if (type === 'child_page') {
    const child = block.child_page as { title?: string } | undefined;
    return child?.title ?? '';
  }
  return notionRichText(block[type]);
}

async function executeNotion(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  const headers = jsonHeaders(accessToken, { 'Notion-Version': '2022-06-28' });
  if (operation === 'search_pages') {
    const query = readStringParam(params, 'query');
    const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 50 });
    const body: Record<string, unknown> = {
      filter: { property: 'object', value: 'page' },
      page_size: limit,
    };
    if (query) {
      body.query = query;
    }
    const payload = await requestJson<NotionSearchResponse>(
      provider,
      fetchImpl,
      'https://api.notion.com/v1/search',
      { method: 'POST', headers, body: JSON.stringify(body) },
    );
    return {
      pages: (payload.results ?? []).map((page) => ({
        id: page.id ?? '',
        title: notionTitle(page.properties),
        url: page.url ?? null,
        lastEditedTime: page.last_edited_time ?? null,
        parentType: page.parent?.type ?? null,
      })),
    };
  }
  if (operation === 'read_page') {
    const pageId = readStringParam(params, 'pageId', { required: true, maxLength: 128 })!;
    const encodedId = encodeURIComponent(pageId);
    const [page, blocks] = await Promise.all([
      requestJson<NotionPageResponse>(
        provider,
        fetchImpl,
        `https://api.notion.com/v1/pages/${encodedId}`,
        { headers },
      ),
      requestJson<NotionBlocksResponse>(
        provider,
        fetchImpl,
        `https://api.notion.com/v1/blocks/${encodedId}/children?page_size=100`,
        { headers },
      ),
    ]);
    const normalizedBlocks = (blocks.results ?? []).map((block) => ({
      id: block.id ?? '',
      type: typeof block.type === 'string' ? block.type : 'unknown',
      text: notionBlockText(block),
    }));
    const text = normalizedBlocks
      .map((block) => block.text)
      .filter(Boolean)
      .join('\n');
    return {
      id: page.id ?? pageId,
      title: notionTitle(page.properties),
      url: page.url ?? null,
      lastEditedTime: page.last_edited_time ?? null,
      blocks: normalizedBlocks,
      ...truncateText(text),
    };
  }
  throw new ConnectorError('unknown_operation', `Unknown operation: notion/${operation}`, 404);
}

/* GitHub */

interface GithubRepo {
  id?: number;
  name?: string;
  full_name?: string;
  private?: boolean;
  description?: string | null;
  html_url?: string;
  default_branch?: string;
  updated_at?: string;
  language?: string | null;
}

interface GithubIssue {
  id?: number;
  number?: number;
  title?: string;
  state?: string;
  user?: { login?: string } | null;
  labels?: Array<string | { name?: string }>;
  html_url?: string;
  created_at?: string;
  updated_at?: string;
  pull_request?: unknown;
}

async function executeGithub(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  const headers = jsonHeaders(accessToken, {
    'User-Agent': 'BaanzonChat',
    'X-GitHub-Api-Version': '2022-11-28',
  });
  if (operation === 'list_repos') {
    const limit = readIntParam(params, 'limit', { defaultValue: 30, min: 1, max: 100 });
    const visibility = readEnumParam(
      params,
      'visibility',
      ['all', 'public', 'private'] as const,
      'all',
    );
    const search = new URLSearchParams({
      sort: 'updated',
      per_page: String(limit),
      visibility,
    });
    const repos = await requestJson<GithubRepo[]>(
      provider,
      fetchImpl,
      `https://api.github.com/user/repos?${search.toString()}`,
      { headers },
    );
    return {
      repositories: (Array.isArray(repos) ? repos : []).map((repo) => ({
        id: repo.id ?? 0,
        name: repo.name ?? '',
        fullName: repo.full_name ?? '',
        private: repo.private === true,
        description: repo.description ?? null,
        htmlUrl: repo.html_url ?? '',
        defaultBranch: repo.default_branch ?? null,
        language: repo.language ?? null,
        updatedAt: repo.updated_at ?? null,
      })),
    };
  }
  if (operation === 'list_issues') {
    const owner = readStringParam(params, 'owner', { required: true, maxLength: 100 })!;
    const repo = readStringParam(params, 'repo', { required: true, maxLength: 100 })!;
    const state = readEnumParam(params, 'state', ['open', 'closed', 'all'] as const, 'open');
    const limit = readIntParam(params, 'limit', { defaultValue: 30, min: 1, max: 100 });
    const search = new URLSearchParams({ state, per_page: String(limit) });
    const issues = await requestJson<GithubIssue[]>(
      provider,
      fetchImpl,
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?${search.toString()}`,
      { headers },
    );
    return {
      repository: `${owner}/${repo}`,
      issues: (Array.isArray(issues) ? issues : []).map((issue) => ({
        id: issue.id ?? 0,
        number: issue.number ?? 0,
        title: issue.title ?? '',
        state: issue.state ?? '',
        user: issue.user?.login ?? null,
        labels: (issue.labels ?? [])
          .map((label) => (typeof label === 'string' ? label : label.name))
          .filter((label): label is string => Boolean(label)),
        htmlUrl: issue.html_url ?? '',
        createdAt: issue.created_at ?? null,
        updatedAt: issue.updated_at ?? null,
        pullRequest: issue.pull_request != null,
      })),
    };
  }
  throw new ConnectorError('unknown_operation', `Unknown operation: github/${operation}`, 404);
}

/* Dropbox */

interface DropboxEntry {
  '.tag'?: string;
  id?: string;
  name?: string;
  path_display?: string;
  size?: number;
  server_modified?: string;
}

interface DropboxListResponse {
  entries?: DropboxEntry[];
  cursor?: string;
  has_more?: boolean;
}

interface DropboxSearchResponse {
  matches?: Array<{ metadata?: { metadata?: DropboxEntry } }>;
}

function normalizeDropboxEntry(entry: DropboxEntry): Record<string, unknown> {
  return {
    id: entry.id ?? null,
    name: entry.name ?? '',
    pathDisplay: entry.path_display ?? '',
    tag: entry['.tag'] ?? 'file',
    size: entry.size ?? null,
    modified: entry.server_modified ?? null,
  };
}

async function executeDropbox(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  if (operation === 'list_files') {
    const path = readStringParam(params, 'path', { maxLength: 1024 }) ?? '';
    const limit = readIntParam(params, 'limit', { defaultValue: 100, min: 1, max: 200 });
    const payload = await requestJson<DropboxListResponse>(
      provider,
      fetchImpl,
      'https://api.dropboxapi.com/2/files/list_folder',
      {
        method: 'POST',
        headers: jsonHeaders(accessToken),
        body: JSON.stringify({ path, limit, recursive: false }),
      },
    );
    return {
      path,
      entries: (payload.entries ?? []).map(normalizeDropboxEntry),
      hasMore: payload.has_more === true,
    };
  }
  if (operation === 'search_files') {
    const query = readStringParam(params, 'query', { required: true, maxLength: 256 })!;
    const limit = readIntParam(params, 'limit', { defaultValue: 20, min: 1, max: 100 });
    const payload = await requestJson<DropboxSearchResponse>(
      provider,
      fetchImpl,
      'https://api.dropboxapi.com/2/files/search_v2',
      {
        method: 'POST',
        headers: jsonHeaders(accessToken),
        body: JSON.stringify({ query, options: { max_results: limit, filename_only: true } }),
      },
    );
    return {
      query,
      matches: (payload.matches ?? [])
        .map((match) => match.metadata?.metadata)
        .filter((entry): entry is DropboxEntry => entry != null)
        .map(normalizeDropboxEntry),
    };
  }
  if (operation === 'read_file') {
    const path = readStringParam(params, 'path', { required: true, maxLength: 1024 })!;
    let response: Response;
    try {
      response = await fetchImpl('https://api.dropboxapi.com/2/files/download', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Dropbox-API-Arg': JSON.stringify({ path }),
        },
      });
    } catch (error) {
      throw new ConnectorError(
        'provider_error',
        error instanceof Error
          ? `${provider.name} download failed: ${error.message}`
          : `${provider.name} download failed`,
        502,
      );
    }
    if (!response.ok) {
      throw providerFailure(provider, response.status);
    }
    const text = await response.text();
    return { path, ...truncateText(text) };
  }
  throw new ConnectorError('unknown_operation', `Unknown operation: dropbox/${operation}`, 404);
}

/* Linear */

interface LinearIssueNode {
  id?: string;
  identifier?: string;
  title?: string;
  description?: string | null;
  priority?: number | null;
  state?: { name?: string } | null;
  assignee?: { name?: string } | null;
  url?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface LinearGraphqlResponse<T> {
  data?: T;
  errors?: Array<{ message?: string }>;
}

function linearIssue(node: LinearIssueNode): Record<string, unknown> {
  return {
    id: node.id ?? '',
    identifier: node.identifier ?? '',
    title: node.title ?? '',
    description: node.description ?? null,
    priority: node.priority ?? null,
    state: node.state?.name ?? null,
    assignee: node.assignee?.name ?? null,
    url: node.url ?? '',
    createdAt: node.createdAt ?? null,
    updatedAt: node.updatedAt ?? null,
  };
}

async function executeLinear(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  const runGraphql = async <T>(query: string, variables: Record<string, unknown>): Promise<T> => {
    const payload = await requestJson<LinearGraphqlResponse<T>>(
      provider,
      fetchImpl,
      'https://api.linear.app/graphql',
      {
        method: 'POST',
        headers: { ...jsonHeaders(accessToken) },
        body: JSON.stringify({ query, variables }),
      },
    );
    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      const message = payload.errors[0]?.message ?? 'Linear GraphQL error';
      throw new ConnectorError('provider_error', `${provider.name}: ${message}`, 400);
    }
    if (!payload.data) {
      throw new ConnectorError('provider_error', `${provider.name} returned no data`, 502);
    }
    return payload.data;
  };

  if (operation === 'list_issues') {
    const teamId = readStringParam(params, 'teamId', { maxLength: 128 });
    const limit = readIntParam(params, 'limit', { defaultValue: 25, min: 1, max: 50 });
    const query = teamId
      ? `query Issues($first: Int!, $teamId: ID!) {
          issues(first: $first, filter: { team: { id: { eq: $teamId } } }) {
            nodes { id identifier title description priority state { name } assignee { name } url createdAt updatedAt }
          }
        }`
      : `query Issues($first: Int!) {
          issues(first: $first) {
            nodes { id identifier title description priority state { name } assignee { name } url createdAt updatedAt }
          }
        }`;
    const data = await runGraphql<{ issues?: { nodes?: LinearIssueNode[] } }>(
      query,
      teamId ? { first: limit, teamId } : { first: limit },
    );
    return {
      teamId: teamId ?? null,
      issues: (data.issues?.nodes ?? []).map(linearIssue),
    };
  }
  if (operation === 'search_issues') {
    const queryText = readStringParam(params, 'query', { required: true, maxLength: 256 })!;
    const limit = readIntParam(params, 'limit', { defaultValue: 25, min: 1, max: 50 });
    const data = await runGraphql<{ searchIssues?: { nodes?: LinearIssueNode[] } }>(
      `query SearchIssues($term: String!, $first: Int!) {
        searchIssues(term: $term, first: $first) {
          nodes { id identifier title description priority state { name } assignee { name } url createdAt updatedAt }
        }
      }`,
      { term: queryText, first: limit },
    );
    return {
      query: queryText,
      issues: (data.searchIssues?.nodes ?? []).map(linearIssue),
    };
  }
  throw new ConnectorError('unknown_operation', `Unknown operation: linear/${operation}`, 404);
}

/* Generic REST adapter for providers without a bespoke client */

async function executeGenericRest(
  provider: ConnectorProviderDefinition,
  operation: string,
  params: ConnectorParams,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<unknown> {
  const rest = provider.rest;
  const spec = rest?.operations[operation];
  if (!rest || !spec) {
    throw new ConnectorError(
      'unknown_operation',
      `Unknown operation: ${provider.id}/${operation}`,
      404,
    );
  }
  let path = spec.path;
  for (const [placeholder, paramName] of Object.entries(spec.pathParams ?? {})) {
    const value = readStringParam(params, paramName, { required: true, maxLength: 256 })!;
    path = path.replace(`{${placeholder}}`, encodeURIComponent(value));
  }
  if (path.includes('{')) {
    throw new ConnectorError('invalid_params', 'Missing path parameter for connector request', 400);
  }
  let url: URL;
  try {
    url = new URL(`${rest.baseUrl}${path.startsWith('/') ? path : `/${path}`}`);
  } catch {
    throw new ConnectorError(
      'unavailable',
      `${provider.name} endpoint is not configured with a valid URL`,
      503,
    );
  }
  if (operation === 'search_items') {
    readStringParam(params, 'query', { required: true, maxLength: 256 });
  }
  if (params.limit !== undefined && params.limit !== null && params.limit !== '') {
    readIntParam(params, 'limit', { defaultValue: 25, min: 1, max: 100 });
  }
  for (const [paramName, queryKey] of Object.entries(spec.query ?? {})) {
    const value = params[paramName];
    if (value === undefined || value === null || value === '') {
      continue;
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      url.searchParams.set(queryKey, String(value).trim());
    } else {
      throw new ConnectorError(
        'invalid_params',
        `Parameter "${paramName}" must be a primitive value`,
        400,
      );
    }
  }
  const init: ProviderRequestInit = { headers: jsonHeaders(accessToken) };
  if (spec.body === 'params') {
    init.method = spec.method === 'GET' ? 'POST' : spec.method;
    init.body = JSON.stringify(params ?? {});
  } else {
    init.method = spec.method;
  }
  const payload = await requestJson<unknown>(provider, fetchImpl, url.toString(), init);
  return payload ?? {};
}

export async function executeConnectorOperation(input: {
  provider: ConnectorProviderDefinition;
  operation: string;
  params: ConnectorParams;
  accessToken?: string | null;
  mode: 'oauth' | 'mock';
  fetchImpl: ConnectorFetch;
}): Promise<unknown> {
  const { provider, operation, params, mode, fetchImpl } = input;
  const knownOperation = provider.operations.some((entry) => entry.operation === operation);
  if (!knownOperation) {
    throw new ConnectorError(
      'unknown_operation',
      `Unknown operation: ${provider.id}/${operation}`,
      404,
    );
  }
  if (mode === 'mock') {
    return executeMockConnectorOperation(provider.id, operation, params);
  }
  if (!input.accessToken) {
    throw new ConnectorError('reauth_required', 'Connector is missing an access token', 401);
  }
  switch (provider.id) {
    case 'google-drive':
      return executeGoogleDrive(provider, operation, params, input.accessToken, fetchImpl);
    case 'gmail':
      return executeGmail(provider, operation, params, input.accessToken, fetchImpl);
    case 'google-calendar':
      return executeGoogleCalendar(provider, operation, params, input.accessToken, fetchImpl);
    case 'slack':
      return executeSlack(provider, operation, params, input.accessToken, fetchImpl);
    case 'notion':
      return executeNotion(provider, operation, params, input.accessToken, fetchImpl);
    case 'github':
      return executeGithub(provider, operation, params, input.accessToken, fetchImpl);
    case 'dropbox':
      return executeDropbox(provider, operation, params, input.accessToken, fetchImpl);
    case 'linear':
      return executeLinear(provider, operation, params, input.accessToken, fetchImpl);
    default:
      if (provider.rest) {
        return executeGenericRest(provider, operation, params, input.accessToken, fetchImpl);
      }
      throw new ConnectorError(
        'unknown_provider',
        `Unknown connector provider: ${provider.id}`,
        404,
      );
  }
}
