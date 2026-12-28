import { MemoryRouter } from 'react-router-dom';
import { ToastContext, type TShowToast } from '@librechat/client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ConnectorCatalogEntry } from '../types';
import { disconnectConnector, listConnectors, startConnectorOAuth } from '../api';
import ConnectorsSettings from '../ConnectorsSettings';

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

function makeEntry(overrides: Partial<ConnectorCatalogEntry> = {}): ConnectorCatalogEntry {
  return {
    id: 'github',
    name: 'GitHub',
    description: 'Browse repositories',
    category: 'code',
    mode: 'oauth',
    configured: true,
    status: 'disconnected',
    connection: null,
    scopes: [],
    permissions: [],
    tools: [],
    ...overrides,
  };
}

function renderSettings(onNavigate = jest.fn()) {
  const showToast = jest.fn<void, [TShowToast]>();
  render(
    <ToastContext.Provider value={{ showToast }}>
      <MemoryRouter initialEntries={['/settings']}>
        <ConnectorsSettings onNavigate={onNavigate} />
      </MemoryRouter>
    </ToastContext.Provider>,
  );
  return { showToast, onNavigate };
}

beforeEach(() => {
  mockedList.mockReset();
  mockedStart.mockReset();
  mockedDisconnect.mockReset();
});

describe('ConnectorsSettings', () => {
  it('lists connectors and starts the OAuth flow', async () => {
    mockedList.mockResolvedValue([makeEntry()]);
    mockedStart.mockResolvedValue({
      provider: 'github',
      mode: 'oauth',
      authorizationUrl: 'https://github.com/login/oauth/authorize?state=s',
    });
    const { onNavigate } = renderSettings();

    expect(await screen.findByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('Not connected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(mockedStart).toHaveBeenCalledWith('github', '/connectors'));
    expect(onNavigate).toHaveBeenCalledWith('https://github.com/login/oauth/authorize?state=s');
  });

  it('disconnects a connected connector and reloads', async () => {
    mockedList
      .mockResolvedValueOnce([
        makeEntry({
          status: 'connected',
          connection: {
            provider: 'github',
            status: 'connected',
            scopes: [],
            expiresAt: null,
            accountLabel: 'octocat',
            accountEmail: null,
            metadata: {},
            lastUsedAt: null,
            lastError: null,
            connectedAt: null,
            updatedAt: null,
            hasRefreshToken: false,
          },
        }),
      ])
      .mockResolvedValueOnce([makeEntry()]);
    mockedDisconnect.mockResolvedValue(undefined);
    const { showToast } = renderSettings();

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(mockedDisconnect).toHaveBeenCalledWith('github'));
    await waitFor(() => expect(screen.getByText('Not connected')).toBeInTheDocument());
    expect(showToast).toHaveBeenCalledWith({
      message: 'GitHub disconnected.',
      severity: 'success',
    });
  });

  it('shows an error when loading fails', async () => {
    mockedList.mockRejectedValue(new Error('Network unavailable'));
    renderSettings();
    expect(await screen.findByText('Network unavailable')).toBeInTheDocument();
  });
});
