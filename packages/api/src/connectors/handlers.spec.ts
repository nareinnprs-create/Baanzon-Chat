jest.mock(
  '@librechat/data-schemas',
  () => ({
    logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  }),
  { virtual: true },
);

import type { Request, Response } from 'express';
import type { ConnectorService } from './service';
import { createConnectorHandlers } from './handlers';
import { ConnectorError } from './types';

interface MockResponse {
  statusCode: number;
  body: unknown;
  redirectedTo?: string;
  status: jest.Mock;
  json: jest.Mock;
  redirect: jest.Mock;
}

function mockResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    body: undefined,
    redirectedTo: undefined,
    status: jest.fn(),
    json: jest.fn(),
    redirect: jest.fn(),
  };
  res.status.mockImplementation((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json.mockImplementation((body: unknown) => {
    res.body = body;
    return res;
  });
  res.redirect.mockImplementation((_status: number, url: string) => {
    res.redirectedTo = url;
    return res;
  });
  return res;
}

function mockRequest(overrides: {
  user?: { id: string };
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
  headers?: Record<string, string>;
}): Request {
  return {
    user: overrides.user,
    params: overrides.params ?? {},
    query: overrides.query ?? {},
    body: overrides.body ?? {},
    headers: overrides.headers ?? { host: 'api.example' },
    protocol: 'https',
    get: (name: string) => (name === 'host' ? 'api.example' : undefined),
  } as unknown as Request;
}

function createMockService(): jest.Mocked<ConnectorService> {
  return {
    getCatalog: jest.fn(),
    getConnectorStatus: jest.fn(),
    listStatuses: jest.fn(),
    getTools: jest.fn(),
    startOAuth: jest.fn(),
    handleCallback: jest.fn(),
    disconnect: jest.fn(),
    executeTool: jest.fn(),
    startSync: jest.fn(),
    listSyncJobs: jest.fn(),
    listSyncLogs: jest.fn(),
  };
}

describe('connector HTTP handlers', () => {
  it('requires an authenticated user for protected handlers', async () => {
    const service = createMockService();
    const handlers = createConnectorHandlers({ service });
    const res = mockResponse();
    await handlers.list(mockRequest({}), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(service.getCatalog).not.toHaveBeenCalled();
  });

  it('lists the catalog for the authenticated user', async () => {
    const service = createMockService();
    service.getCatalog.mockResolvedValue([
      {
        id: 'github',
        name: 'GitHub',
        description: 'Repos',
        category: 'code',
        mode: 'mock',
        configured: false,
        status: 'disconnected',
        connection: null,
        scopes: [],
        permissions: [],
        tools: [],
      },
    ]);
    const handlers = createConnectorHandlers({ service });
    const res = mockResponse();
    await handlers.list(mockRequest({ user: { id: 'user-1' } }), res as unknown as Response);
    expect(service.getCatalog).toHaveBeenCalledWith('user-1');
    expect(res.body).toMatchObject({ connectors: [{ id: 'github' }] });
  });

  it('starts OAuth with a callback URL built from the request host', async () => {
    const service = createMockService();
    service.startOAuth.mockResolvedValue({
      provider: 'slack',
      mode: 'mock',
      authorizationUrl: 'https://api.example/api/connectors/slack/oauth/callback?code=mock_slack',
    });
    const handlers = createConnectorHandlers({
      service,
      getBaseUrl: () => 'https://api.example',
      getClientBaseUrl: () => 'https://app.example',
    });
    const res = mockResponse();
    await handlers.startOAuth(
      mockRequest({
        user: { id: 'user-1' },
        params: { provider: 'slack' },
        body: { returnTo: '/connectors?tab=browse' },
      }),
      res as unknown as Response,
    );
    expect(service.startOAuth).toHaveBeenCalledWith('user-1', 'slack', {
      redirectUri: 'https://api.example/api/connectors/slack/oauth/callback',
      returnTo: '/connectors?tab=browse',
    });
    expect(res.body).toMatchObject({ mode: 'mock' });
  });

  it('redirects successful callbacks to the client with the provider', async () => {
    const service = createMockService();
    service.handleCallback.mockResolvedValue({
      provider: 'slack',
      returnTo: '/connectors?tab=browse',
      connection: {
        provider: 'slack',
        status: 'mock',
        scopes: [],
        expiresAt: null,
        accountLabel: 'Slack (Demo)',
        accountEmail: null,
        metadata: {},
        lastUsedAt: null,
        lastError: null,
        connectedAt: null,
        updatedAt: null,
        hasRefreshToken: false,
      },
    });
    const handlers = createConnectorHandlers({
      service,
      getBaseUrl: () => 'https://api.example',
      getClientBaseUrl: () => 'https://app.example',
    });
    const res = mockResponse();
    await handlers.callback(
      mockRequest({
        params: { provider: 'slack' },
        query: { code: 'mock_slack', state: 'signed' },
      }),
      res as unknown as Response,
    );
    expect(service.handleCallback).toHaveBeenCalledWith({
      provider: 'slack',
      code: 'mock_slack',
      state: 'signed',
      error: undefined,
      redirectUri: 'https://api.example/api/connectors/slack/oauth/callback',
    });
    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'https://app.example/connectors?tab=browse&connected=slack',
    );
  });

  it('redirects callback failures with a stable error code', async () => {
    const service = createMockService();
    service.handleCallback.mockRejectedValue(
      new ConnectorError('oauth_state_invalid', 'Invalid OAuth state', 400),
    );
    const handlers = createConnectorHandlers({
      service,
      getBaseUrl: () => 'https://api.example',
      getClientBaseUrl: () => 'https://app.example',
    });
    const res = mockResponse();
    await handlers.callback(
      mockRequest({ params: { provider: 'slack' }, query: { error: 'access_denied' } }),
      res as unknown as Response,
    );
    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'https://app.example/connectors?error=oauth_state_invalid&provider=slack',
    );
  });

  it('executes a tool with nested params and maps connector errors', async () => {
    const service = createMockService();
    service.executeTool.mockResolvedValue({
      provider: 'github',
      operation: 'list_repos',
      mode: 'mock',
      result: { repositories: [] },
    });
    const handlers = createConnectorHandlers({ service });
    const res = mockResponse();
    await handlers.executeTool(
      mockRequest({
        user: { id: 'user-1' },
        params: { provider: 'github', operation: 'list_repos' },
        body: { params: { limit: 5 } },
      }),
      res as unknown as Response,
    );
    expect(service.executeTool).toHaveBeenCalledWith('user-1', 'github', 'list_repos', {
      limit: 5,
    });
    expect(res.body).toMatchObject({ operation: 'list_repos' });

    service.executeTool.mockRejectedValue(
      new ConnectorError('not_connected', 'GitHub is not connected', 404),
    );
    const errorRes = mockResponse();
    await handlers.executeTool(
      mockRequest({
        user: { id: 'user-1' },
        params: { provider: 'github', operation: 'list_repos' },
      }),
      errorRes as unknown as Response,
    );
    expect(errorRes.status).toHaveBeenCalledWith(404);
    expect(errorRes.body).toMatchObject({ code: 'not_connected' });
  });

  it('starts sync jobs and lists sync jobs/logs with optional provider filters', async () => {
    const service = createMockService();
    const job = {
      id: 'sync-1',
      userId: 'user-1',
      provider: 'jira' as const,
      operation: 'list_items',
      mode: 'mock' as const,
      status: 'completed' as const,
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      durationMs: 1000,
      resultCount: 2,
      error: null,
    };
    service.startSync.mockResolvedValue(job);
    service.listSyncJobs.mockResolvedValue([job]);
    service.listSyncLogs.mockResolvedValue([]);
    const handlers = createConnectorHandlers({ service });

    const res = mockResponse();
    await handlers.startSync(
      mockRequest({
        user: { id: 'user-1' },
        params: { provider: 'jira' },
        body: { operation: 'search_items', params: { query: 'demo' } },
      }),
      res as unknown as Response,
    );
    expect(service.startSync).toHaveBeenCalledWith('user-1', 'jira', {
      operation: 'search_items',
      params: { query: 'demo' },
    });
    expect(res.body).toEqual({ job });

    const jobsRes = mockResponse();
    await handlers.listSyncJobs(
      mockRequest({ user: { id: 'user-1' }, query: { provider: 'jira' } }),
      jobsRes as unknown as Response,
    );
    expect(service.listSyncJobs).toHaveBeenCalledWith('user-1', 'jira');
    expect(jobsRes.body).toEqual({ jobs: [job] });

    const providerJobsRes = mockResponse();
    await handlers.listSyncJobs(
      mockRequest({ user: { id: 'user-1' }, params: { provider: 'jira' } }),
      providerJobsRes as unknown as Response,
    );
    expect(service.listSyncJobs).toHaveBeenLastCalledWith('user-1', 'jira');

    const logsRes = mockResponse();
    await handlers.listSyncLogs(
      mockRequest({ user: { id: 'user-1' } }),
      logsRes as unknown as Response,
    );
    expect(service.listSyncLogs).toHaveBeenCalledWith('user-1', undefined);
    expect(logsRes.body).toEqual({ logs: [] });

    const unauth = mockResponse();
    await handlers.startSync(
      mockRequest({ params: { provider: 'jira' } }),
      unauth as unknown as Response,
    );
    expect(unauth.status).toHaveBeenCalledWith(401);
  });

  it('returns JSON for callback requests with format=json', async () => {
    const service = createMockService();
    service.handleCallback.mockRejectedValue(new ConnectorError('oauth_denied', 'Denied', 400));
    const handlers = createConnectorHandlers({ service });
    const res = mockResponse();
    await handlers.callback(
      mockRequest({
        params: { provider: 'github' },
        query: { format: 'json', error: 'access_denied' },
      }),
      res as unknown as Response,
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.body).toEqual({ error: 'Denied', code: 'oauth_denied' });
  });
});
