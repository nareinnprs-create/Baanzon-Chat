import type {
  ConnectorConnectionSummary,
  ConnectorConnectionWithTokens,
  ConnectorFetch,
  ConnectorProviderId,
  ConnectorStore,
  UpsertConnectorConnectionInput,
} from './types';
import { createDurableConnectorSyncStore } from './sync';
import { createConnectorService } from './service';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface StoredRecord {
  connection: ConnectorConnectionSummary;
  accessToken: string | null;
  refreshToken: string | null;
}

function createFakeStore() {
  const records = new Map<string, StoredRecord>();
  const key = (user: string, provider: ConnectorProviderId) => `${user}:${provider}`;
  const cloneSummary = (summary: ConnectorConnectionSummary): ConnectorConnectionSummary => ({
    ...summary,
    scopes: [...summary.scopes],
    metadata: { ...summary.metadata },
  });

  const store: ConnectorStore = {
    upsertConnectorConnection: jest.fn(async (input: UpsertConnectorConnectionInput) => {
      const recordKey = key(input.user, input.provider);
      const existing = records.get(recordKey);
      let hasRefreshToken = existing?.connection.hasRefreshToken ?? false;
      if (input.refreshToken === null) {
        hasRefreshToken = false;
      } else if (input.refreshToken !== undefined) {
        hasRefreshToken = true;
      }
      const connection: ConnectorConnectionSummary = {
        provider: input.provider,
        status: input.status,
        scopes: input.scopes ?? existing?.connection.scopes ?? [],
        expiresAt: input.expiresAt ?? null,
        accountLabel: input.accountLabel ?? null,
        accountEmail: input.accountEmail ?? null,
        metadata: input.metadata ?? {},
        lastUsedAt: null,
        lastError: null,
        connectedAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        hasRefreshToken,
      };
      const accessToken =
        input.accessToken === undefined ? (existing?.accessToken ?? null) : input.accessToken;
      const refreshToken =
        input.refreshToken === undefined ? (existing?.refreshToken ?? null) : input.refreshToken;
      records.set(recordKey, { connection, accessToken, refreshToken });
      return cloneSummary(connection);
    }),
    getConnectorConnection: jest.fn(async (user, provider) => {
      const record = records.get(key(user, provider));
      return record ? cloneSummary(record.connection) : null;
    }),
    listConnectorConnections: jest.fn(async (user) =>
      [...records.entries()]
        .filter(([recordKey]) => recordKey.startsWith(`${user}:`))
        .map(([, record]) => cloneSummary(record.connection)),
    ),
    getConnectorConnectionWithTokens: jest.fn(async (user, provider) => {
      const record = records.get(key(user, provider));
      if (!record) {
        return null;
      }
      const result: ConnectorConnectionWithTokens = {
        connection: cloneSummary(record.connection),
        accessToken: record.accessToken,
        refreshToken: record.refreshToken,
      };
      return result;
    }),
    updateConnectorTokens: jest.fn(async (input) => {
      const record = records.get(key(input.user, input.provider));
      if (!record) {
        return null;
      }
      if (input.accessToken !== undefined) {
        record.accessToken = input.accessToken;
      }
      if (input.refreshToken === null) {
        record.refreshToken = null;
      } else if (input.refreshToken !== undefined) {
        record.refreshToken = input.refreshToken;
      }
      record.connection = {
        ...record.connection,
        status: 'connected',
        lastError: null,
        expiresAt: input.expiresAt === undefined ? record.connection.expiresAt : input.expiresAt,
        scopes: input.scopes ?? record.connection.scopes,
        hasRefreshToken: record.refreshToken != null,
      };
      return cloneSummary(record.connection);
    }),
    markConnectorUsed: jest.fn(async (user, provider, usedAt) => {
      const record = records.get(key(user, provider));
      if (record) {
        record.connection.lastUsedAt = usedAt ?? new Date('2026-01-01T00:00:00.000Z');
        record.connection.lastError = null;
      }
    }),
    markConnectorError: jest.fn(async (user, provider, message) => {
      const record = records.get(key(user, provider));
      if (record) {
        record.connection.status = 'error';
        record.connection.lastError = message;
      }
    }),
    deleteConnectorConnection: jest.fn(async (user, provider) =>
      records.delete(key(user, provider)),
    ),
  };

  return {
    store,
    records,
    getRecord: (user: string, provider: ConnectorProviderId) => records.get(key(user, provider)),
  };
}

const NOW = new Date('2026-01-01T00:00:00.000Z');
const REDIRECT_URI = 'https://app.example/api/connectors/github/oauth/callback';

describe('createConnectorService in mock mode', () => {
  it('connects through the signed mock callback, browses mock data and disconnects', async () => {
    const { store, getRecord } = createFakeStore();
    const service = createConnectorService({
      store,
      env: { NODE_ENV: 'test', CONNECTORS_STATE_SECRET: 'test-secret' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });

    const catalog = await service.getCatalog('user-1');
    expect(catalog.length).toBeGreaterThanOrEqual(60);
    expect(catalog.every((entry) => entry.mode === 'mock')).toBe(true);
    expect(catalog.every((entry) => entry.status === 'disconnected')).toBe(true);

    const started = await service.startOAuth('user-1', 'slack', {
      redirectUri: 'https://app.example/api/connectors/slack/oauth/callback',
      returnTo: '/connectors?tab=browse',
    });
    expect(started.mode).toBe('mock');
    const callbackUrl = new URL(started.authorizationUrl);
    expect(callbackUrl.searchParams.get('code')).toBe('mock_slack');
    const state = callbackUrl.searchParams.get('state') ?? '';
    expect(state).not.toBe('');

    await expect(
      service.handleCallback({
        provider: 'slack',
        code: 'mock_slack',
        state,
        redirectUri: 'https://app.example/api/connectors/slack/oauth/callback',
      }),
    ).resolves.toMatchObject({
      provider: 'slack',
      returnTo: '/connectors?tab=browse',
      connection: { status: 'mock', accountLabel: 'Slack (Demo)' },
    });
    expect(getRecord('user-1', 'slack')?.accessToken).toBeNull();

    const catalogAfter = await service.getCatalog('user-1');
    expect(catalogAfter.find((entry) => entry.id === 'slack')?.status).toBe('mock');

    const executed = await service.executeTool('user-1', 'slack', 'list_channels', {});
    expect(executed).toMatchObject({ provider: 'slack', operation: 'list_channels', mode: 'mock' });
    expect(store.markConnectorUsed).toHaveBeenCalledWith('user-1', 'slack', NOW);

    await expect(service.disconnect('user-1', 'slack')).resolves.toBe(true);
    await expect(service.executeTool('user-1', 'slack', 'list_channels', {})).rejects.toMatchObject(
      {
        code: 'not_connected',
      },
    );
  });

  it('fails closed when the data-residency gate rejects the connector provider', async () => {
    const { store } = createFakeStore();
    const residencyCheck = jest.fn(async () => ({
      ok: false as const,
      code: 'residency_unavailable',
      reason: 'provider_not_allowed:slack',
    }));
    const service = createConnectorService({
      store,
      env: { NODE_ENV: 'test', CONNECTORS_STATE_SECRET: 'test-secret' } as NodeJS.ProcessEnv,
      now: () => NOW,
      residencyCheck,
    });
    await expect(service.executeTool('user-1', 'slack', 'list_channels', {})).rejects.toMatchObject(
      {
        code: 'residency_unavailable',
        status: 451,
      },
    );
    expect(residencyCheck).toHaveBeenCalledWith({ userId: 'user-1', provider: 'slack' });
    expect(store.getConnectorConnectionWithTokens).not.toHaveBeenCalled();
  });

  it('rejects unknown providers, operations and invalid state', async () => {
    const { store } = createFakeStore();
    const service = createConnectorService({
      store,
      env: { NODE_ENV: 'test', CONNECTORS_STATE_SECRET: 'test-secret' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });

    expect(() => service.getTools('myspace' as ConnectorProviderId)).toThrow(
      'Unknown connector provider',
    );
    await expect(
      service.executeTool('user-1', 'github', 'delete_everything', {}),
    ).rejects.toMatchObject({ code: 'unknown_operation' });
    await expect(
      service.handleCallback({
        provider: 'github',
        code: 'x',
        state: 'tampered.state',
        redirectUri: REDIRECT_URI,
      }),
    ).rejects.toMatchObject({ code: 'oauth_state_invalid' });
  });

  it('runs sync jobs for generic providers and records bounded job/log history', async () => {
    const { store } = createFakeStore();
    const service = createConnectorService({
      store,
      env: { NODE_ENV: 'test', CONNECTORS_STATE_SECRET: 'test-secret' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const redirectUri = 'https://app.example/api/connectors/jira/oauth/callback';
    const started = await service.startOAuth('user-1', 'jira', { redirectUri });
    const state = new URL(started.authorizationUrl).searchParams.get('state') ?? '';
    await service.handleCallback({ provider: 'jira', code: 'mock_jira', state, redirectUri });

    const executed = await service.executeTool('user-1', 'jira', 'search_items', {
      query: 'demo',
      limit: 5,
    });
    expect(executed.result).toMatchObject({ items: expect.any(Array), demo: true });

    const job = await service.startSync('user-1', 'jira');
    expect(job).toMatchObject({
      provider: 'jira',
      operation: 'list_items',
      status: 'completed',
      mode: 'mock',
      resultCount: 2,
      error: null,
    });
    const jobs = await service.listSyncJobs('user-1', 'jira');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].id).toBe(job.id);
    expect(await service.listSyncJobs('user-1', 'slack')).toEqual([]);
    const logs = await service.listSyncLogs('user-1', 'jira');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ jobId: job.id, level: 'info' });
    expect(await service.listSyncLogs('user-1')).toHaveLength(1);

    await expect(service.startSync('user-1', 'notion')).rejects.toMatchObject({
      code: 'not_connected',
    });
    const failedJobs = await service.listSyncJobs('user-1', 'notion');
    expect(failedJobs).toHaveLength(1);
    expect(failedJobs[0]).toMatchObject({ status: 'failed', resultCount: null });
    const failedLogs = await service.listSyncLogs('user-1', 'notion');
    expect(failedLogs[0]).toMatchObject({ level: 'error' });
  });

  it('rejects unknown operations on sync without recording a job', async () => {
    const { store } = createFakeStore();
    const service = createConnectorService({
      store,
      env: { NODE_ENV: 'test', CONNECTORS_STATE_SECRET: 'test-secret' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    await expect(
      service.startSync('user-1', 'jira', { operation: 'drop_database' }),
    ).rejects.toMatchObject({ code: 'unknown_operation' });
    expect(await service.listSyncJobs('user-1')).toEqual([]);
    await expect(
      service.listSyncJobs('user-1', 'myspace' as ConnectorProviderId),
    ).rejects.toMatchObject({ code: 'unknown_provider' });
  });

  it('reports unavailable when credentials are missing in production', async () => {
    const { store } = createFakeStore();
    const service = createConnectorService({
      store,
      env: {
        NODE_ENV: 'production',
        CONNECTORS_STATE_SECRET: 'test-secret',
      } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const catalog = await service.getCatalog('user-1');
    expect(catalog.every((entry) => entry.mode === 'unavailable')).toBe(true);
    await expect(
      service.startOAuth('user-1', 'github', { redirectUri: REDIRECT_URI }),
    ).rejects.toMatchObject({ code: 'unavailable', status: 503 });
  });

  it('requires CONNECTORS_STATE_SECRET in production and fails closed without it', async () => {
    const { store } = createFakeStore();
    const service = createConnectorService({
      store,
      env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    await expect(
      service.startOAuth('user-1', 'github', { redirectUri: REDIRECT_URI }),
    ).rejects.toMatchObject({ code: 'unavailable', status: 503 });
    await expect(
      service.handleCallback({
        provider: 'github',
        code: 'code',
        state: 'state.sig',
        redirectUri: REDIRECT_URI,
      }),
    ).rejects.toMatchObject({ code: 'unavailable', status: 503 });
  });

  it('persists sync jobs/logs across service instances through the durable store', async () => {
    const records = new Map<
      string,
      { id: string; data: Record<string, unknown>; createdAt: string }
    >();
    let seq = 0;
    const indiaRecords = {
      async createIndiaRecord(userId: string, kind: string, data: Record<string, unknown>) {
        seq += 1;
        const id = `rec-${seq}`;
        records.set(id, {
          id,
          data: { ...data, userId, kind },
          createdAt: new Date(NOW.getTime() + seq).toISOString(),
        });
        return { id };
      },
      async listIndiaRecords(
        userId: string,
        kind: string,
        options: { limit?: number; filter?: Record<string, unknown> } = {},
      ) {
        return [...records.values()]
          .filter(
            (row) =>
              row.data.userId === userId &&
              row.data.kind === kind &&
              Object.entries(options.filter ?? {}).every(([key, value]) => row.data[key] === value),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, options.limit ?? 50)
          .map((row) => ({ ...row, data: { ...row.data } }));
      },
      async deleteIndiaRecord(_userId: string, _kind: string, id: string) {
        return records.delete(id);
      },
    };
    const syncStore = createDurableConnectorSyncStore(indiaRecords, { now: () => NOW });
    const { store } = createFakeStore();
    const env = { NODE_ENV: 'test', CONNECTORS_STATE_SECRET: 'test-secret' } as NodeJS.ProcessEnv;
    const first = createConnectorService({ store, env, syncStore, now: () => NOW });
    const redirectUri = 'https://app.example/api/connectors/jira/oauth/callback';
    const started = await first.startOAuth('user-1', 'jira', { redirectUri });
    const state = new URL(started.authorizationUrl).searchParams.get('state') ?? '';
    await first.handleCallback({ provider: 'jira', code: 'mock_jira', state, redirectUri });
    const job = await first.startSync('user-1', 'jira');
    expect(job.status).toBe('completed');

    const second = createConnectorService({ store, env, syncStore, now: () => NOW });
    const jobs = await second.listSyncJobs('user-1', 'jira');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ id: job.id, status: 'completed', operation: 'list_items' });
    const logs = await second.listSyncLogs('user-1', 'jira');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ jobId: job.id, level: 'info' });

    await expect(second.startSync('user-1', 'notion')).rejects.toMatchObject({
      code: 'not_connected',
    });
    const failed = await second.listSyncJobs('user-1', 'notion');
    expect(failed[0]).toMatchObject({ status: 'failed', deadLettered: true });
  });
});

describe('createConnectorService in OAuth mode', () => {
  const env = {
    NODE_ENV: 'test',
    CONNECTORS_STATE_SECRET: 'test-secret',
    CONNECTORS_GITHUB_CLIENT_ID: 'gh-client',
    CONNECTORS_GITHUB_CLIENT_SECRET: 'gh-secret',
  } as NodeJS.ProcessEnv;

  function setup(fetchImpl: ConnectorFetch, now: () => Date = () => NOW) {
    const fake = createFakeStore();
    const service = createConnectorService({ store: fake.store, env, fetchImpl, now });
    return { ...fake, service };
  }

  async function connectGithub(service: ReturnType<typeof createConnectorService>) {
    const started = await service.startOAuth('user-1', 'github', {
      redirectUri: REDIRECT_URI,
      returnTo: '/connectors',
    });
    expect(started.mode).toBe('oauth');
    const authorizeUrl = new URL(started.authorizationUrl);
    expect(authorizeUrl.searchParams.get('client_id')).toBe('gh-client');
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    const state = authorizeUrl.searchParams.get('state') ?? '';
    return service.handleCallback({
      provider: 'github',
      code: 'oauth-code',
      state,
      redirectUri: REDIRECT_URI,
    });
  }

  it('exchanges the code, stores tokens out of the catalog and calls provider tools', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.includes('github.com/login/oauth/access_token')) {
        return jsonResponse({
          access_token: 'gho_live_token',
          refresh_token: 'ghr_live_refresh',
          token_type: 'bearer',
          scope: 'repo,read:user',
          expires_in: 3600,
        });
      }
      if (url === 'https://api.github.com/user') {
        return jsonResponse({
          id: 42,
          login: 'octocat',
          name: 'The Octocat',
          email: 'octo@example.com',
        });
      }
      if (url.includes('/user/repos')) {
        return jsonResponse([
          {
            id: 1,
            name: 'hello',
            full_name: 'octocat/hello',
            private: false,
            html_url: 'https://github.com/octocat/hello',
          },
        ]);
      }
      return jsonResponse({ message: 'not found' }, 404);
    }) as unknown as ConnectorFetch;
    const { service, getRecord } = setup(fetchImpl);

    const callback = await connectGithub(service);
    expect(callback.connection).toMatchObject({
      status: 'connected',
      accountLabel: 'The Octocat',
      accountEmail: 'octo@example.com',
      hasRefreshToken: true,
    });
    expect(getRecord('user-1', 'github')).toMatchObject({
      accessToken: 'gho_live_token',
      refreshToken: 'ghr_live_refresh',
    });

    const catalog = await service.getCatalog('user-1');
    const github = catalog.find((entry) => entry.id === 'github');
    expect(github).toMatchObject({ mode: 'oauth', status: 'connected' });
    expect(JSON.stringify(catalog)).not.toContain('gho_live_token');
    expect(JSON.stringify(catalog)).not.toContain('ghr_live_refresh');

    const result = await service.executeTool('user-1', 'github', 'list_repos', { limit: 5 });
    expect(result.mode).toBe('oauth');
    expect(result.result).toMatchObject({
      repositories: [{ fullName: 'octocat/hello' }],
    });
    const reposCall = (fetchImpl as unknown as jest.Mock).mock.calls.find(([url]: [string]) =>
      url.includes('/user/repos'),
    ) as [string, RequestInit];
    expect((reposCall[1].headers as Record<string, string>).Authorization).toBe(
      'Bearer gho_live_token',
    );
  });

  it('refreshes an expired access token before calling the provider', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.includes('access_token')) {
        return jsonResponse({
          access_token: 'gho_fresh',
          refresh_token: 'ghr_fresh',
          expires_in: 3600,
          scope: 'repo',
        });
      }
      if (url === 'https://api.github.com/user') {
        return jsonResponse({ id: 1, login: 'octocat' });
      }
      return jsonResponse([{ id: 1, name: 'repo', full_name: 'octocat/repo' }]);
    }) as unknown as ConnectorFetch;
    let current = new Date('2026-01-01T00:00:00.000Z');
    const { service, getRecord } = setup(fetchImpl, () => current);
    await connectGithub(service);

    current = new Date('2026-01-01T02:00:00.000Z');
    await service.executeTool('user-1', 'github', 'list_repos', {});
    expect(getRecord('user-1', 'github')).toMatchObject({
      accessToken: 'gho_fresh',
      refreshToken: 'ghr_fresh',
    });
    const refreshCall = (fetchImpl as unknown as jest.Mock).mock.calls.find(
      ([url, init]: [string, RequestInit]) =>
        url.includes('access_token') && String(init.body).includes('grant_type=refresh_token'),
    );
    expect(refreshCall).toBeDefined();
  });

  it('refreshes and retries once when the provider rejects the token with 401', async () => {
    let repoCalls = 0;
    const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('access_token')) {
        const body = String(init?.body);
        return jsonResponse(
          body.includes('refresh_token')
            ? { access_token: 'gho_retry', refresh_token: 'ghr_retry', expires_in: 3600 }
            : { access_token: 'gho_initial', refresh_token: 'ghr_initial', expires_in: 3600 },
        );
      }
      if (url === 'https://api.github.com/user') {
        return jsonResponse({ id: 1, login: 'octocat' });
      }
      repoCalls += 1;
      if (repoCalls === 1) {
        return jsonResponse({ message: 'Bad credentials' }, 401);
      }
      return jsonResponse([{ id: 1, name: 'repo', full_name: 'octocat/repo' }]);
    }) as unknown as ConnectorFetch;
    const { service, getRecord } = setup(fetchImpl);
    await connectGithub(service);

    const result = await service.executeTool('user-1', 'github', 'list_repos', {});
    expect(result.result).toMatchObject({ repositories: [{ fullName: 'octocat/repo' }] });
    expect(getRecord('user-1', 'github')?.accessToken).toBe('gho_retry');
  });

  it('marks the connection as errored when refresh fails', async () => {
    const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('access_token')) {
        if (String(init?.body).includes('refresh_token')) {
          return jsonResponse({ error: 'bad_refresh_token' }, 400);
        }
        return jsonResponse({
          access_token: 'gho_initial',
          refresh_token: 'ghr_initial',
          expires_in: 3600,
        });
      }
      return jsonResponse({ id: 1, login: 'octocat' });
    }) as unknown as ConnectorFetch;
    let current = new Date('2026-01-01T00:00:00.000Z');
    const { service, getRecord } = setup(fetchImpl, () => current);
    await connectGithub(service);

    current = new Date('2026-01-01T03:00:00.000Z');
    await expect(service.executeTool('user-1', 'github', 'list_repos', {})).rejects.toMatchObject({
      code: 'reauth_required',
      status: 401,
    });
    expect(getRecord('user-1', 'github')?.connection.status).toBe('error');
  });

  it('handles provider denial and missing authorization code', async () => {
    const fetchImpl = jest.fn() as unknown as ConnectorFetch;
    const { service } = setup(fetchImpl);
    const started = await service.startOAuth('user-1', 'github', { redirectUri: REDIRECT_URI });
    const state = new URL(started.authorizationUrl).searchParams.get('state') ?? '';

    await expect(
      service.handleCallback({
        provider: 'github',
        state,
        error: 'access_denied',
        redirectUri: REDIRECT_URI,
      }),
    ).rejects.toMatchObject({ code: 'oauth_denied' });

    await expect(
      service.handleCallback({
        provider: 'github',
        state,
        redirectUri: REDIRECT_URI,
      }),
    ).rejects.toMatchObject({ code: 'oauth_failed' });
  });

  it('revokes and deletes on disconnect without failing when revocation errors', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.includes('access_token')) {
        return jsonResponse({ access_token: 'gho_token', refresh_token: 'ghr_refresh' });
      }
      if (url === 'https://api.github.com/user') {
        return jsonResponse({ id: 1, login: 'octocat' });
      }
      throw new Error('network down');
    }) as unknown as ConnectorFetch;
    const { service, getRecord } = setup(fetchImpl);
    await connectGithub(service);

    await expect(service.disconnect('user-1', 'github')).resolves.toBe(true);
    expect(getRecord('user-1', 'github')).toBeUndefined();
    expect(
      (fetchImpl as unknown as jest.Mock).mock.calls.some(([url]: [string]) =>
        url.includes('/applications/'),
      ),
    ).toBe(true);
  });

  it('lists statuses with connected flags', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.includes('access_token')) {
        return jsonResponse({ access_token: 'gho_token' });
      }
      return jsonResponse({ id: 1, login: 'octocat' });
    }) as unknown as ConnectorFetch;
    const { service } = setup(fetchImpl);
    await connectGithub(service);
    const statuses = await service.listStatuses('user-1');
    const github = statuses.find((entry) => entry.provider === 'github');
    expect(github).toMatchObject({ connected: true, status: 'connected', mode: 'oauth' });
    expect(statuses.find((entry) => entry.provider === 'slack')).toMatchObject({
      connected: false,
      status: 'disconnected',
    });
  });
});
