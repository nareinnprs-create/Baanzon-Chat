import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  PublicDpa,
  PublicSla,
  PublicSubprocessors,
  PublicSupport,
  PublicTrustCenter,
} from '../PublicTrustPages';

jest.mock('~/hooks', () => ({
  useDocumentTitle: jest.fn(),
  useLocalize: () => (key: string) => key,
}));

function renderPage(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('public trust and legal pages', () => {
  it('renders the Trust Center with links to every legal document', () => {
    renderPage(<PublicTrustCenter />);
    expect(screen.getByRole('heading', { level: 1, name: 'Trust Center' })).toBeInTheDocument();
    for (const href of ['/dpa', '/subprocessors', '/sla', '/support']) {
      expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === href)).toBe(
        true,
      );
    }
    expect(screen.getByRole('link', { name: /Open in-app trust workspace/ })).toHaveAttribute(
      'href',
      '/trust',
    );
  });

  it('renders DPA template sections and cross-links', () => {
    renderPage(<PublicDpa />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Data Processing Addendum' }),
    ).toBeInTheDocument();
    expect(screen.getByText('1. Scope and roles')).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: /Subprocessors/ })
        .some((link) => link.getAttribute('href') === '/subprocessors'),
    ).toBe(true);
  });

  it('renders subprocessors and the deployment confirmation note', () => {
    renderPage(<PublicSubprocessors />);
    expect(screen.getByRole('heading', { level: 1, name: 'Subprocessors' })).toBeInTheDocument();
    expect(screen.getByText('Cloud infrastructure & hosting')).toBeInTheDocument();
    expect(screen.getByText(/confirm the exact providers/)).toBeInTheDocument();
  });

  it('renders SLA targets and status link', () => {
    renderPage(<PublicSla />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Service Level Agreement' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Availability target')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Check service status/ })).toHaveAttribute(
      'href',
      '/status',
    );
  });

  it('renders support channels and reporting guidance', () => {
    renderPage(<PublicSupport />);
    expect(screen.getByRole('heading', { level: 1, name: 'Support Policy' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'support@opraiz.com' })).toHaveAttribute(
      'href',
      'mailto:support@opraiz.com',
    );
    expect(screen.getByRole('link', { name: 'security@opraiz.com' })).toHaveAttribute(
      'href',
      'mailto:security@opraiz.com',
    );
  });
});
