import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import ChatFirstAuditHistory from '../ChatFirstAuditHistory';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ token: 'audit-token' }),
}));

const okResponse = (payload: unknown) => ({
  ok: true,
  status: 200,
  json: async () => payload,
});

describe('ChatFirstAuditHistory', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  const renderHistory = () =>
    render(
      <MemoryRouter>
        <ChatFirstAuditHistory />
      </MemoryRouter>,
    );

  it('fetches audit entries with the auth token and renders rows', async () => {
    global.fetch = jest.fn(async () =>
      okResponse({
        entries: [
          {
            id: 'a1',
            createdAt: '2026-12-25T10:00:00.000Z',
            toolId: 'study',
            ok: true,
            code: 'OK',
            durationMs: 42,
            promptPreview: 'Photosynthesis',
          },
          {
            id: 'a2',
            createdAt: '2026-12-25T10:05:00.000Z',
            toolId: 'payments',
            ok: false,
            code: 'FORBIDDEN',
            durationMs: 12,
            promptPreview: 'upi verify',
          },
        ],
      }),
    ) as unknown as typeof fetch;

    renderHistory();

    expect(screen.getByTestId('chat-first-audit-history')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId('chat-first-audit-row')).toHaveLength(2));
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/chat-first/audit?limit=50',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer audit-token' }),
      }),
    );
    const rows = screen.getAllByTestId('chat-first-audit-row');
    expect(rows[0]).toHaveTextContent('study');
    expect(rows[0]).toHaveTextContent('OK');
    expect(rows[0]).toHaveTextContent('42 ms');
    expect(rows[0]).toHaveTextContent('Photosynthesis');
    expect(rows[1]).toHaveTextContent('payments');
    expect(rows[1]).toHaveTextContent('Failed');
    expect(rows[1]).toHaveTextContent('FORBIDDEN');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('shows an empty state when there is no activity', async () => {
    global.fetch = jest.fn(async () => okResponse({ entries: [] })) as unknown as typeof fetch;
    renderHistory();
    await waitFor(() => expect(screen.getByText('No activity yet')).toBeInTheDocument());
    expect(screen.queryByTestId('chat-first-audit-row')).not.toBeInTheDocument();
  });

  it('shows an error state when the request fails', async () => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Could not load chat activity.' }),
    })) as unknown as typeof fetch;
    renderHistory();
    await waitFor(() =>
      expect(screen.getByText('Could not load chat activity.')).toBeInTheDocument(),
    );
  });
});
