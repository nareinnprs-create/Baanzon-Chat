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

  it('shows usage records in the logs tab', async () => {
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_logs' }));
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

  it('shows the honest OAuth apps empty state', () => {
    render(<DeveloperWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_developer_tab_oauth' }));
    expect(screen.getByTestId('developer-oauth')).toHaveTextContent(
      'com_ui_developer_oauth_empty',
    );
  });
});
