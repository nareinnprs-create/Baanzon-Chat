import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MCPCatalogPanel from '../MCPCatalogPanel';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));
jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => undefined,
}));
jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  FilterInput: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input aria-label="catalog-search" {...props} />
  ),
  Spinner: () => <span data-testid="spinner" />,
}));

const catalog = [
  {
    id: 'filesystem',
    name: 'Filesystem',
    description: 'Read and write files.',
    category: 'developer',
    transport: 'stdio',
    installed: false,
    installedServers: [],
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Repositories and issues.',
    category: 'developer',
    transport: 'streamable-http',
    installed: true,
    installedServers: [{ serverName: 'github', toolCount: 12 }],
  },
];

describe('MCPCatalogPanel', () => {
  it('lists the catalog, filters and marks installed servers', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({ catalog }),
    }));
    render(<MCPCatalogPanel token="tok" fetchImpl={fetchImpl as never} />);

    expect(await screen.findByTestId('mcp-catalog-entry-filesystem')).toHaveTextContent(
      'Filesystem',
    );
    const github = screen.getByTestId('mcp-catalog-entry-github');
    expect(github).toHaveTextContent('Installed');
    expect(github).toHaveTextContent('github (12 tools)');
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/mcp/catalog',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    );

    fireEvent.change(screen.getByLabelText('catalog-search'), { target: { value: 'files' } });
    expect(screen.getByTestId('mcp-catalog-entry-filesystem')).toBeInTheDocument();
    expect(screen.queryByTestId('mcp-catalog-entry-github')).not.toBeInTheDocument();
  });

  it('installs a catalog entry and refreshes the list', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ catalog }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ serverName: 'filesystem' }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          catalog: [
            {
              ...catalog[0],
              installed: true,
              installedServers: [{ serverName: 'filesystem', toolCount: 4 }],
            },
            catalog[1],
          ],
        }),
      });
    const onInstalled = jest.fn();
    render(
      <MCPCatalogPanel token="tok" fetchImpl={fetchImpl as never} onInstalled={onInstalled} />,
    );

    await screen.findByTestId('mcp-catalog-install-filesystem');
    fireEvent.click(screen.getByTestId('mcp-catalog-install-filesystem'));

    await waitFor(() => {
      expect(screen.getByTestId('mcp-catalog-notice')).toHaveTextContent(
        'Filesystem installed as filesystem.',
      );
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/mcp/catalog/filesystem/install',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(onInstalled).toHaveBeenCalledWith('filesystem');
  });

  it('shows load and install errors', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: 'catalog unavailable' }),
    }));
    render(<MCPCatalogPanel token="tok" fetchImpl={fetchImpl as never} />);
    expect(await screen.findByText('catalog unavailable')).toBeInTheDocument();
  });
});
