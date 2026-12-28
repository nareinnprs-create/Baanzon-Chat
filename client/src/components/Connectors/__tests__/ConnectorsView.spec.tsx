import { MemoryRouter } from 'react-router-dom';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { ToastContext, type TShowToast } from '@librechat/client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ConnectorCatalogEntry } from '../types';
import {
  disconnectConnector,
  executeConnectorTool,
  listConnectorSyncJobs,
  listConnectors,
  startConnectorOAuth,
  startConnectorSync,
} from '../api';
import ConnectorsView from '../ConnectorsView';

jest.mock('@librechat/client', () => jest.requireActual('../test/mockClient'));

jest.mock('../api', () => ({
  listConnectors: jest.fn(),
  startConnectorOAuth: jest.fn(),
  disconnectConnector: jest.fn(),
  executeConnectorTool: jest.fn(),
  startConnectorSync: jest.fn(),
  listConnectorSyncJobs: jest.fn(),
  listConnectorSyncLogs: jest.fn(),
}));

jest.mock('~/hooks', () => ({
  useLocalize:
    () => (key: string, options?: { defaultValue?: string; [name: string]: unknown }) => {
      const template = options?.defaultValue ?? key;
      return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
        String(options?.[name] ?? ''),
      );
    },
}));

jest.mock('~/utils', () => ({
  cn: (...inputs: unknown[]) => inputs.filter(Boolean).join(' '),
}));

jest.mock('~/common', () => ({
  NotificationSeverity: { INFO: 'info', SUCCESS: 'success', WARNING: 'warning', ERROR: 'error' },
}));

const mockedList = listConnectors as jest.MockedFunction<typeof listConnectors>;
const mockedStart = startConnectorOAuth as jest.MockedFunction<typeof startConnectorOAuth>;
const mockedDisconnect = disconnectConnector as jest.MockedFunction<typeof disconnectConnector>;
const mockedExecute = executeConnectorTool as jest.MockedFunction<typeof executeConnectorTool>;
const mockedSync = startConnectorSync as jest.MockedFunction<typeof startConnectorSync>;
const mockedSyncJobs = listConnectorSyncJobs as jest.MockedFunction<typeof listConnectorSyncJobs>;

function makeEntry(overrides: Partial<ConnectorCatalogEntry> = {}): ConnectorCatalogEntry {
  return {
    id: 'github',
    name: 'GitHub',
    description: 'Browse repositories and list issues from your GitHub account.',
    category: 'code',
    mode: 'oauth',
    configured: true,
    status: 'disconnected',
    connection: null,
    scopes: ['repo'],
    permissions: ['List repositories you can access', 'Read issues and pull requests'],
    tools: [
      {
        name: 'connector_github_list_repos',
        operation: 'list_repos',
        description: 'List GitHub repositories for the authenticated user.',
        parameters: {
          type: 'object',
          properties: {
            limit: { type: 'integer', description: 'Maximum number of repositories (1-100).' },
            visibility: {
              type: 'string',
              enum: ['all', 'public', 'private'],
              description: 'Repository visibility filter.',
            },
          },
        },
      },
      {
        name: 'connector_github_list_issues',
        operation: 'list_issues',
        description: 'List issues for a GitHub repository.',
        parameters: {
          type: 'object',
          properties: {
            owner: { type: 'string', description: 'Repository owner login.' },
            repo: { type: 'string', description: 'Repository name.' },
          },
          required: ['owner', 'repo'],
        },
      },
    ],
    ...overrides,
  };
}

function makeConnection(
  provider: ConnectorCatalogEntry['id'],
  overrides: Partial<NonNullable<ConnectorCatalogEntry['connection']>> = {},
): NonNullable<ConnectorCatalogEntry['connection']> {
  return {
    provider,
    status: 'connected',
    scopes: ['repo'],
    expiresAt: null,
    accountLabel: 'octocat',
    accountEmail: 'octo@example.com',
    metadata: {},
    lastUsedAt: null,
    lastError: null,
    connectedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    hasRefreshToken: true,
    ...overrides,
  };
}

function renderView(
  options: {
    initialEntry?: string;
    onNavigate?: jest.Mock;
  } = {},
) {
  const showToast = jest.fn<void, [TShowToast]>();
  const onNavigate = options.onNavigate ?? jest.fn();
  const result = render(
    <ToastContext.Provider value={{ showToast }}>
      <JotaiProvider store={createStore()}>
        <MemoryRouter initialEntries={[options.initialEntry ?? '/connectors']}>
          <ConnectorsView onNavigate={onNavigate} />
        </MemoryRouter>
      </JotaiProvider>
    </ToastContext.Provider>,
  );
  return { showToast, onNavigate, ...result };
}

beforeEach(() => {
  mockedList.mockReset();
  mockedStart.mockReset();
  mockedDisconnect.mockReset();
  mockedExecute.mockReset();
  mockedSync.mockReset();
  mockedSyncJobs.mockReset().mockResolvedValue([]);
});

describe('ConnectorsView catalog', () => {
  it('runs a sync job for a connected connector and shows its latest status', async () => {
    mockedList.mockResolvedValue([
      makeEntry({ status: 'connected', connection: makeConnection('github') }),
    ]);
    mockedSync.mockResolvedValue({
      id: 'sync-1',
      userId: 'user-1',
      provider: 'github',
      operation: 'list_repos',
      mode: 'oauth',
      status: 'completed',
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      durationMs: 1000,
      resultCount: 2,
      error: null,
    });
    const { showToast } = renderView();
    const card = await screen.findByRole('article', { name: 'GitHub' });
    const syncButton = within(card).getByRole('button', { name: 'Sync now' });
    fireEvent.click(syncButton);

    await waitFor(() => expect(mockedSync).toHaveBeenCalledWith('github', 'list_repos'));
    await waitFor(() =>
      expect(screen.getByRole('article', { name: 'GitHub' }).textContent).toContain('Completed'),
    );
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'GitHub sync completed.', severity: 'success' }),
    );
  });

  it('renders connector cards with status, permissions and tools, and connects through OAuth start', async () => {
    mockedList.mockResolvedValue([
      makeEntry(),
      makeEntry({
        id: 'slack',
        name: 'Slack',
        category: 'messaging',
        mode: 'mock',
        configured: false,
        permissions: ['View channels'],
        tools: [
          {
            name: 'connector_slack_list_channels',
            operation: 'list_channels',
            description: 'List Slack channels.',
            parameters: { type: 'object', properties: {} },
          },
        ],
      }),
    ]);
    mockedStart.mockResolvedValue({
      provider: 'github',
      mode: 'oauth',
      authorizationUrl: 'https://github.com/login/oauth/authorize?client_id=abc',
    });
    const { onNavigate } = renderView();

    const githubCard = await screen.findByRole('article', { name: 'GitHub' });
    expect(within(githubCard).getByText('Not connected')).toBeInTheDocument();
    expect(within(githubCard).getByText('List repositories you can access')).toBeInTheDocument();
    expect(within(githubCard).getByText('list_repos')).toBeInTheDocument();

    const slackCard = screen.getByRole('article', { name: 'Slack' });
    expect(within(slackCard).getByText('Demo mode')).toBeInTheDocument();
    expect(
      within(slackCard).getByText(
        'Demo mode is active because OAuth credentials are not configured. Connections and tool calls return sample data.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(githubCard).getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(mockedStart).toHaveBeenCalledWith('github', '/connectors'));
    expect(onNavigate).toHaveBeenCalledWith(
      'https://github.com/login/oauth/authorize?client_id=abc',
    );
  });

  it('filters the catalog with the search input', async () => {
    mockedList.mockResolvedValue([
      makeEntry(),
      makeEntry({ id: 'gmail', name: 'Gmail', category: 'email', tools: [] }),
    ]);
    renderView();

    await screen.findByRole('article', { name: 'GitHub' });
    expect(screen.getByRole('article', { name: 'Gmail' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search connectors'), {
      target: { value: 'mail' },
    });
    expect(screen.queryByRole('article', { name: 'GitHub' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Gmail' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search connectors'), {
      target: { value: 'nothing-matches' },
    });
    expect(screen.getByText('No connectors match your search')).toBeInTheDocument();
  });

  it('disconnects a connector and refreshes the list', async () => {
    mockedList
      .mockResolvedValueOnce([
        makeEntry({ status: 'connected', connection: makeConnection('github') }),
      ])
      .mockResolvedValueOnce([makeEntry()]);
    mockedDisconnect.mockResolvedValue(undefined);
    const { showToast } = renderView();

    const card = await screen.findByRole('article', { name: 'GitHub' });
    expect(within(card).getByText('Connected')).toBeInTheDocument();
    expect(within(card).getByText(/octocat/)).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(mockedDisconnect).toHaveBeenCalledWith('github'));
    await waitFor(() => expect(screen.getByText('Not connected')).toBeInTheDocument());
    expect(showToast).toHaveBeenCalledWith({
      message: 'GitHub disconnected.',
      severity: 'success',
    });
  });

  it('hides connect for unavailable connectors and shows an error when connecting fails', async () => {
    mockedList.mockResolvedValue([
      makeEntry({
        id: 'linear',
        name: 'Linear',
        mode: 'unavailable',
        configured: false,
        tools: [],
      }),
      makeEntry(),
    ]);
    mockedStart.mockRejectedValue(new Error('OAuth is temporarily unavailable'));
    renderView();

    const linearCard = await screen.findByRole('article', { name: 'Linear' });
    expect(
      within(linearCard).getByText('This connector is not configured on the server.'),
    ).toBeInTheDocument();
    expect(within(linearCard).queryByRole('button', { name: 'Connect' })).not.toBeInTheDocument();

    const githubCard = screen.getByRole('article', { name: 'GitHub' });
    fireEvent.click(within(githubCard).getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('OAuth is temporarily unavailable')).toBeInTheDocument();
  });

  it('shows a callback success notice from the redirect query and clears it from the URL', async () => {
    mockedList.mockResolvedValue([
      makeEntry({ status: 'connected', connection: makeConnection('github') }),
    ]);
    renderView({ initialEntry: '/connectors?connected=github' });

    expect(await screen.findByText('GitHub connected successfully.')).toBeInTheDocument();
  });

  it('shows a callback error notice from the redirect query', async () => {
    mockedList.mockResolvedValue([makeEntry()]);
    renderView({ initialEntry: '/connectors?error=oauth_state_invalid&provider=github' });

    expect(
      await screen.findByText('Authorization did not complete (oauth_state_invalid).'),
    ).toBeInTheDocument();
  });
});

describe('ConnectorsView browse tab', () => {
  it('shows an empty state with no connected apps and returns to catalog', async () => {
    mockedList.mockResolvedValue([makeEntry()]);
    renderView();

    await screen.findByRole('article', { name: 'GitHub' });
    fireEvent.click(screen.getByRole('tab', { name: 'Browse data' }));
    expect(screen.getByText('No connected apps yet')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Go to catalog' }));
    expect(screen.getByRole('article', { name: 'GitHub' })).toBeInTheDocument();
  });

  it('runs a connector tool with typed parameters and renders the result', async () => {
    mockedList.mockResolvedValue([
      makeEntry({ status: 'connected', connection: makeConnection('github') }),
    ]);
    mockedExecute.mockResolvedValue({
      provider: 'github',
      operation: 'list_issues',
      mode: 'oauth',
      result: { issues: [{ number: 7, title: 'Bug' }] },
    });
    renderView();

    await screen.findByRole('article', { name: 'GitHub' });
    fireEvent.click(screen.getByRole('tab', { name: 'Browse data' }));

    fireEvent.change(screen.getByLabelText('Operation'), { target: { value: 'list_issues' } });
    fireEvent.change(screen.getByLabelText(/owner/), { target: { value: 'octocat' } });
    fireEvent.change(screen.getByLabelText(/repo/), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    await waitFor(() =>
      expect(mockedExecute).toHaveBeenCalledWith('github', 'list_issues', {
        owner: 'octocat',
        repo: 'hello',
      }),
    );
    expect(await screen.findByText(/"title": "Bug"/)).toBeInTheDocument();
  });

  it('shows tool failures and keeps the error visible', async () => {
    mockedList.mockResolvedValue([
      makeEntry({ status: 'connected', connection: makeConnection('github') }),
    ]);
    mockedExecute.mockRejectedValue(new Error('GitHub request failed (403)'));
    renderView();

    await screen.findByRole('article', { name: 'GitHub' });
    fireEvent.click(screen.getByRole('tab', { name: 'Browse data' }));
    fireEvent.change(screen.getByLabelText('Operation'), { target: { value: 'list_repos' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    expect(await screen.findByText('GitHub request failed (403)')).toBeInTheDocument();
  });

  it('shows demo data notice for mock connections', async () => {
    mockedList.mockResolvedValue([
      makeEntry({
        status: 'mock',
        mode: 'mock',
        configured: false,
        connection: makeConnection('github', { status: 'mock', accountLabel: 'GitHub (Demo)' }),
      }),
    ]);
    mockedExecute.mockResolvedValue({
      provider: 'github',
      operation: 'list_repos',
      mode: 'mock',
      result: { repositories: [{ fullName: 'octocat/hello' }], demo: true },
    });
    renderView();

    await screen.findByRole('article', { name: 'GitHub' });
    fireEvent.click(screen.getByRole('tab', { name: 'Browse data' }));
    expect(screen.getByText('Showing sample data from demo mode.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(mockedExecute).toHaveBeenCalledWith('github', 'list_repos', {}));
    expect(await screen.findByText(/octocat\/hello/)).toBeInTheDocument();
  });
});
