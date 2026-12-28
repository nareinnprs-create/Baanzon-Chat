import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import KnowledgeMaintenance from '../KnowledgeMaintenance';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Label: ({ children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...props}>{children}</label>
  ),
}));

const originalFetch = global.fetch;
const mockFetch = jest.fn();

describe('KnowledgeMaintenance', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('reindexes a collection and reports the result', async () => {
    const onChanged = jest.fn();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ reindexed: true, chunks: 4, embedded: 4 }),
    });
    render(
      <KnowledgeMaintenance collectionId="col-1" token="tok" onChanged={onChanged} />,
    );

    fireEvent.click(screen.getByTestId('knowledge-reindex'));

    await waitFor(() => {
      expect(screen.getByTestId('knowledge-reindex-result')).toHaveTextContent(
        'Re-embedded 4 of 4 chunk(s).',
      );
    });
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/knowledge/col-1/reindex',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it('surfaces reindex errors from the server', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Embedding provider is not configured' }),
    });
    render(<KnowledgeMaintenance collectionId="col-1" token="tok" onChanged={jest.fn()} />);

    fireEvent.click(screen.getByTestId('knowledge-reindex'));

    await waitFor(() => {
      expect(screen.getByTestId('knowledge-reindex-error')).toHaveTextContent(
        'Embedding provider is not configured',
      );
    });
  });

  it('syncs a connector with provider, operation and query', async () => {
    const onChanged = jest.fn();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ synced: true, documents: 2, chunks: 5, skipped: 1 }),
    });
    render(
      <KnowledgeMaintenance collectionId="col-1" token="tok" onChanged={onChanged} />,
    );

    fireEvent.change(screen.getByLabelText('Provider'), {
      target: { value: 'slack' },
    });
    fireEvent.change(screen.getByLabelText('Operation'), {
      target: { value: 'search' },
    });
    fireEvent.change(screen.getByLabelText('Query (optional)'), {
      target: { value: 'quarterly report' },
    });
    fireEvent.click(screen.getByTestId('knowledge-connector-sync'));

    await waitFor(() => {
      expect(screen.getByTestId('knowledge-sync-result')).toHaveTextContent(
        'Synced 2 document(s) (5 chunks, 1 skipped).',
      );
    });
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/knowledge/col-1/sync');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      provider: 'slack',
      operation: 'search',
      params: { query: 'quarterly report' },
    });
    expect(onChanged).toHaveBeenCalled();
  });
});
