import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import '@testing-library/jest-dom';
import PublicChangelog from '../PublicChangelog';
import PublicApiDocs from '../PublicApiDocs';
import PublicStatus from '../PublicStatus';
import PublicHelp from '../PublicHelp';

jest.mock('~/hooks', () => ({
  useDocumentTitle: jest.fn(),
  useLocalize: () => (key: string) => key,
}));

function renderPage(ui: ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

function jsonResponse(body: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    text: () => Promise.resolve(JSON.stringify(body)),
  } as Response);
}

describe('PublicHelp', () => {
  it('renders help topics and resource links', () => {
    renderPage(<PublicHelp />);
    const main = screen.getByRole('main');
    expect(screen.getByRole('heading', { level: 1, name: 'Help Center' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Getting started' })).toBeInTheDocument();
    expect(within(main).getByRole('link', { name: 'API documentation' })).toHaveAttribute(
      'href',
      '/docs',
    );
    expect(within(main).getByRole('link', { name: 'Service status' })).toHaveAttribute(
      'href',
      '/status',
    );
    expect(within(main).getByRole('link', { name: "What's new" })).toHaveAttribute(
      'href',
      '/changelog',
    );
    expect(within(main).getByRole('link', { name: 'com_marketing_faq' })).toHaveAttribute(
      'href',
      '/welcome#faq',
    );
  });
});

describe('PublicApiDocs', () => {
  it('renders the API overview, endpoints and developer link', () => {
    renderPage(<PublicApiDocs />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'API documentation' }),
    ).toBeInTheDocument();
    expect(screen.getByText('/api/v1/chat/completions')).toBeInTheDocument();
    expect(screen.getAllByText('/api/v1/webhooks').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Open Developer settings' })).toHaveAttribute(
      'href',
      '/developer',
    );
  });
});

describe('PublicChangelog', () => {
  it('renders release notes', () => {
    renderPage(<PublicChangelog />);
    expect(screen.getByRole('heading', { level: 1, name: "What's new" })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Chat-first workspace' })).toBeInTheDocument();
    expect(screen.getByText('v1.0.0')).toBeInTheDocument();
  });
});

describe('PublicStatus', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('shows operational status and dependency checks from /readyz', async () => {
    global.fetch = jest.fn(() =>
      jsonResponse({ status: 'ok', checks: { server: 'ok', mongodb: 'ok' } }),
    ) as unknown as typeof fetch;
    renderPage(<PublicStatus />);

    expect(screen.getByRole('heading', { level: 1, name: 'Service status' })).toBeInTheDocument();
    expect(await screen.findByText('All systems operational')).toBeInTheDocument();
    expect(screen.getByText('mongodb')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith(
      '/readyz',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_refresh' }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
  });

  it('shows degraded status when /readyz reports a dependency down', async () => {
    global.fetch = jest.fn(() =>
      jsonResponse({ status: 'degraded', checks: { server: 'ok', mongodb: 'down' } }, false, 503),
    ) as unknown as typeof fetch;
    renderPage(<PublicStatus />);
    expect(await screen.findByText('Degraded performance')).toBeInTheDocument();
    expect(screen.getByText('down')).toBeInTheDocument();
  });

  it('falls back to /health when /readyz is unreachable', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('readyz down'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve('OK'),
      } as Response)
      .mockResolvedValue({
        ok: true,
        status: 200,
        text: () => Promise.resolve('OK'),
      } as Response) as unknown as typeof fetch;
    renderPage(<PublicStatus />);
    expect(await screen.findByText('All systems operational')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      '/health',
      expect.objectContaining({ headers: { Accept: 'text/plain' } }),
    );
  });

  it('shows an error state with retry when both probes fail', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    renderPage(<PublicStatus />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Status check is temporarily unavailable.',
    );

    global.fetch = jest.fn(() =>
      jsonResponse({ status: 'ok', checks: { server: 'ok' } }),
    ) as unknown as typeof fetch;
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(await screen.findByText('All systems operational')).toBeInTheDocument();
  });
});
