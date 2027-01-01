import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import DeveloperWorkspace from '../DeveloperWorkspace';

const mockRequest = jest.fn();
const mockShowToast = jest.fn();
const mockCopy = jest.fn();

jest.mock('../api', () => ({
  developerRequest: (path: string, options?: RequestInit) => mockRequest(path, options),
}));

jest.mock('copy-to-clipboard', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockCopy(...args),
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
    mockCopy.mockReset().mockReturnValue(true);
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

  it('loads structured request logs and renders path, status, latency and request id', async () => {
    mockRequest.mockImplementation((path: string) => {
      if (path === '/api/api-keys') return Promise.resolve({ keys: [] });
      if (path === '/api/developer/webhooks') return Promise.resolve({ data: [] });
      if (path === '/api/developer/batches') return Promise.resolve({ data: [] });
      if (path === '/api/developer/request-logs?limit=50') {
        return Promise.resolve({
          data: [
            {
              id: 'log-1',
              requestId: 'req_abc123',
              method: 'POST',
              path: '/api/v1/chat/completions',
              status: 200,
              latencyMs: 142,
              timestamp: '2026-01-02T10:00:00.000Z',
            },
          ],
          limit: 50,
        });
      }
      return Promise.resolve({});
    });
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_logs' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith('/api/developer/request-logs?limit=50', undefined),
    );
    const logs = await screen.findByTestId('developer-logs');
    expect(logs).toHaveTextContent('POST');
    expect(logs).toHaveTextContent('/api/v1/chat/completions');
    expect(logs).toHaveTextContent('200');
    expect(logs).toHaveTextContent('142 ms');
    expect(logs).toHaveTextContent('req_abc123');
  });

  it('extracts structured request log fields from usage record metadata', async () => {
    mockRequest.mockImplementation((path: string) => {
      if (path === '/api/api-keys') return Promise.resolve({ keys: [] });
      if (path === '/api/developer/webhooks') return Promise.resolve({ data: [] });
      if (path === '/api/developer/batches') return Promise.resolve({ data: [] });
      if (path === '/api/developer/request-logs?limit=50') {
        return Promise.resolve({
          data: [
            {
              id: 'log-2',
              key: 'public_api.request_log',
              value: 1,
              unit: 'request',
              recorded_at: '2026-01-02T10:00:00.000Z',
              metadata: {
                method: 'GET',
                path: '/api/v1/models',
                status: 200,
                latencyMs: 12,
                requestId: 'req_meta_1',
              },
            },
          ],
          limit: 50,
        });
      }
      return Promise.resolve({});
    });
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_logs' }));
    const logs = await screen.findByTestId('developer-logs');
    expect(logs).toHaveTextContent('GET');
    expect(logs).toHaveTextContent('/api/v1/models');
    expect(logs).toHaveTextContent('12 ms');
    expect(logs).toHaveTextContent('req_meta_1');
  });

  it('renders legacy usage rows gracefully when the logs endpoint returns usage records', async () => {
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_logs' }));
    const rows = await screen.findByTestId('developer-logs-usage-rows');
    expect(rows).toHaveTextContent('public_api.requests');
    expect(rows).toHaveTextContent('4 requests');
  });

  it('loads more request logs with the cursor fields', async () => {
    mockRequest.mockImplementation((path: string) => {
      if (path === '/api/api-keys') return Promise.resolve({ keys: [] });
      if (path === '/api/developer/webhooks') return Promise.resolve({ data: [] });
      if (path === '/api/developer/batches') return Promise.resolve({ data: [] });
      if (path === '/api/developer/request-logs?limit=50') {
        return Promise.resolve({
          data: [
            {
              id: 'log-1',
              method: 'GET',
              path: '/api/v1/models',
              status: 200,
              latencyMs: 5,
              requestId: 'req_1',
              timestamp: '2026-01-02T10:00:00.000Z',
            },
          ],
          limit: 50,
          has_more: true,
          next_cursor: 'cursor-1',
        });
      }
      if (path === '/api/developer/request-logs?limit=50&cursor=cursor-1') {
        return Promise.resolve({
          data: [
            {
              id: 'log-2',
              method: 'POST',
              path: '/api/v1/chat/completions',
              status: 201,
              latencyMs: 10,
              requestId: 'req_2',
              timestamp: '2026-01-02T11:00:00.000Z',
            },
          ],
          limit: 50,
          has_more: false,
          next_cursor: null,
        });
      }
      return Promise.resolve({});
    });
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_logs' }));
    expect(await screen.findByText('/api/v1/models')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_load_more' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        '/api/developer/request-logs?limit=50&cursor=cursor-1',
        undefined,
      ),
    );
    expect(await screen.findByText('/api/v1/chat/completions')).toBeInTheDocument();
    expect(screen.getByText('/api/v1/models')).toBeInTheDocument();
  });

  it('renders usage records and paginates them with the cursor fields', async () => {
    mockRequest.mockImplementation((path: string) => {
      if (path === '/api/api-keys') return Promise.resolve({ keys: [] });
      if (path === '/api/developer/webhooks') return Promise.resolve({ data: [] });
      if (path === '/api/developer/batches') return Promise.resolve({ data: [] });
      if (path === '/api/developer/usage') {
        return Promise.resolve({
          totals: [{ key: 'k1', value: 2, unit: 'requests' }],
          daily: [],
          records: [
            {
              id: 'u1',
              key: 'k1',
              value: 2,
              unit: 'requests',
              recorded_at: '2026-01-02T10:00:00.000Z',
            },
          ],
          has_more: true,
          next_cursor: 'uc1',
        });
      }
      if (path === '/api/developer/usage?cursor=uc1') {
        return Promise.resolve({
          totals: [{ key: 'k1', value: 2, unit: 'requests' }],
          daily: [],
          records: [
            {
              id: 'u2',
              key: 'k2',
              value: 3,
              unit: 'requests',
              recorded_at: '2026-01-03T10:00:00.000Z',
            },
          ],
          has_more: false,
          next_cursor: null,
        });
      }
      return Promise.resolve({});
    });
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_usage' }));
    const records = await screen.findByTestId('developer-usage-records');
    expect(records).toHaveTextContent('k1');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_load_more' }));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith('/api/developer/usage?cursor=uc1', undefined),
    );
    await waitFor(() => expect(records).toHaveTextContent('k2'));
    expect(records).toHaveTextContent('k1');
  });

  it('copies through copy-to-clipboard and reports failures', async () => {
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_docs' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_copy' }));
    expect(mockCopy).toHaveBeenCalledWith(
      expect.stringContaining('curl https://baanzonchat.opraiz.com/api/v1/chat/completions'),
      { format: 'text/plain' },
    );
    mockCopy.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_copy' }));
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_developer_copy_failed',
      status: 'error',
    });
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
