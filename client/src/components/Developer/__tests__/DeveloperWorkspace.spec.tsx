import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import DeveloperWorkspace from '../DeveloperWorkspace';

const mockRequest = jest.fn();
const mockShowToast = jest.fn();

jest.mock('../api', () => ({
  developerRequest: (path: string, options?: RequestInit) => mockRequest(path, options),
}));

jest.mock('~/components/Workspace/WorkspaceShell', () => ({
  __esModule: true,
  default: ({
    tabs = [],
    onTabChange,
    children,
  }: {
    tabs?: Array<{ id: string; label: string }>;
    onTabChange?: (id: string) => void;
    children?: React.ReactNode;
  }) => (
    <div>
      <div>
        {tabs.map((tab) => (
          <button key={tab.id} type="button" onClick={() => onTabChange?.(tab.id)}>
            {tab.label}
          </button>
        ))}
      </div>
      {children}
    </div>
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

const usageResponse = {
  totals: [{ key: 'public_api.requests', value: 12, unit: 'requests' }],
  daily: [{ date: '2026-01-02', values: { 'public_api.requests': 4 } }],
  records: [
    {
      id: 'r1',
      key: 'public_api.requests',
      value: 4,
      unit: 'requests',
      recorded_at: '2026-01-02T10:00:00.000Z',
      metadata: { model: 'gpt-4o-mini' },
    },
  ],
};

describe('DeveloperWorkspace new tabs', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockRequest.mockReset().mockImplementation((path: string) => {
      if (path === '/api/api-keys') return Promise.resolve({ keys: [] });
      if (path === '/api/developer/webhooks') return Promise.resolve({ data: [] });
      if (path === '/api/developer/batches') return Promise.resolve({ data: [] });
      if (path === '/api/developer/usage') return Promise.resolve(usageResponse);
      if (path === '/api/developer/request-logs?limit=50') {
        return Promise.resolve({ data: usageResponse.records, limit: 50 });
      }
      if (path === '/api/developer/oauth-clients') return Promise.resolve({ clients: [] });
      return Promise.resolve({});
    });
    mockShowToast.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('renders usage totals and daily breakdown from /api/developer/usage', async () => {
    render(<DeveloperWorkspace />);
    await waitFor(() => expect(mockRequest).toHaveBeenCalledWith('/api/api-keys', undefined));

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_usage' }));
    expect((await screen.findAllByText('public_api.requests')).length).toBeGreaterThan(0);
    expect(screen.getByText('12 requests')).toBeInTheDocument();
    expect(screen.getByTestId('developer-usage')).toHaveTextContent('2026-01-02');
  });

  it('loads recent request logs from the dedicated endpoint in the logs tab', async () => {
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_logs' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith('/api/developer/request-logs?limit=50', undefined),
    );
    expect(await screen.findByTestId('developer-logs')).toHaveTextContent('gpt-4o-mini');
    expect(screen.getByTestId('developer-logs')).toHaveTextContent('public_api.requests');
  });

  it('sends a playground request with the pasted API key', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () =>
        Promise.resolve(
          JSON.stringify({ choices: [{ message: { content: 'Hello from the model' } }] }),
        ),
    }) as unknown as typeof fetch;
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_playground' }));
    fireEvent.change(screen.getByLabelText('com_ui_developer_playground_key'), {
      target: { value: 'sk-test' },
    });
    fireEvent.change(screen.getByLabelText('com_ui_developer_playground_prompt'), {
      target: { value: 'Say hi' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_playground_send' }));

    expect(await screen.findByTestId('developer-playground-response')).toHaveTextContent(
      'Hello from the model',
    );
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer sk-test' }),
      }),
    );
  });

  it('loads OAuth apps and shows the empty state when none exist', async () => {
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_oauth' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith('/api/developer/oauth-clients', undefined),
    );
    expect(await screen.findByTestId('developer-oauth')).toHaveTextContent(
      'com_ui_developer_oauth_empty',
    );
  });

  it('creates an OAuth app, shows the secret once, and revokes it', async () => {
    let clients: Array<Record<string, unknown>> = [];
    mockRequest.mockImplementation((path: string, options?: RequestInit) => {
      if (path === '/api/api-keys') return Promise.resolve({ keys: [] });
      if (path === '/api/developer/webhooks') return Promise.resolve({ data: [] });
      if (path === '/api/developer/batches') return Promise.resolve({ data: [] });
      if (path === '/api/developer/oauth-clients' && options?.method === 'POST') {
        const created = {
          id: 'oc-1',
          name: 'Docs app',
          clientId: 'bz_oauth_abc',
          secretPrefix: 'bz_oauth_secret_123456',
          scopes: ['chat', 'models'],
          createdAt: '2026-01-02T10:00:00.000Z',
        };
        clients = [created];
        return Promise.resolve({
          client: { ...created, clientSecret: 'bz_oauth_secret_full' },
        });
      }
      if (path === '/api/developer/oauth-clients') return Promise.resolve({ clients });
      if (path === '/api/developer/oauth-clients/oc-1/revoke') {
        clients = clients.map((client) => ({
          ...client,
          revokedAt: '2026-01-03T10:00:00.000Z',
        }));
        return Promise.resolve({ client: clients[0] });
      }
      return Promise.resolve({});
    });
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_oauth' }));
    await screen.findByText('com_ui_developer_oauth_empty');
    fireEvent.change(screen.getByLabelText('com_ui_developer_oauth_app_name'), {
      target: { value: 'Docs app' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_oauth_create' }));
    expect(await screen.findByTestId('developer-oauth-client-id')).toHaveTextContent(
      'bz_oauth_abc',
    );
    expect(screen.getByTestId('developer-oauth-client-secret')).toHaveTextContent(
      'bz_oauth_secret_full',
    );
    expect(await screen.findByTestId('developer-oauth-client-oc-1')).toHaveTextContent('Docs app');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_revoke' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        '/api/developer/oauth-clients/oc-1/revoke',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});
