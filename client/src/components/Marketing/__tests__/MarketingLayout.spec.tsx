import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import MarketingLayout from '../MarketingLayout';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) => {
    if (key === 'com_marketing_copyright') {
      return `© ${options?.[0] ?? ''} Baanzon Chat`;
    }
    return key;
  },
}));

function renderLayout() {
  return render(
    <MemoryRouter>
      <MarketingLayout>
        <p>{'page body'}</p>
      </MarketingLayout>
    </MemoryRouter>,
  );
}

describe('MarketingLayout mobile menu', () => {
  it('opens and closes an accessible disclosure with every header destination', () => {
    renderLayout();
    const button = screen.getByRole('button', { name: 'com_ui_open' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('mobile-marketing-menu')).toBeNull();

    fireEvent.click(button);

    const closeButton = screen.getByRole('button', { name: 'com_ui_close' });
    expect(closeButton).toHaveAttribute('aria-expanded', 'true');
    expect(closeButton).toHaveAttribute('aria-controls', 'mobile-marketing-menu');
    const menu = document.getElementById('mobile-marketing-menu') as HTMLElement;
    expect(menu).not.toBeNull();
    const menuLinks = within(menu).getAllByRole('link');
    expect(menuLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/welcome#capabilities',
      '/plans',
      '/welcome#faq',
      '/login',
      '/register',
    ]);
    expect(menuLinks.every((link) => link.className.includes('min-h-11'))).toBe(true);
  });

  it('closes on Escape and returns focus to the trigger', () => {
    renderLayout();
    const button = screen.getByRole('button', { name: 'com_ui_open' });
    fireEvent.click(button);
    expect(document.getElementById('mobile-marketing-menu')).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.getElementById('mobile-marketing-menu')).toBeNull();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('closes on outside pointerdown and on choosing a destination', () => {
    renderLayout();
    const button = screen.getByRole('button', { name: 'com_ui_open' });
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByText('page body'));
    expect(document.getElementById('mobile-marketing-menu')).toBeNull();

    fireEvent.click(button);
    const menu = document.getElementById('mobile-marketing-menu') as HTMLElement;
    fireEvent.click(within(menu).getByRole('link', { name: 'com_marketing_pricing' }));
    expect(document.getElementById('mobile-marketing-menu')).toBeNull();
  });

  it('links to public help, docs, status and changelog in the footer', () => {
    renderLayout();
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'com_nav_help' })).toHaveAttribute(
      'href',
      '/help',
    );
    expect(within(footer).getByRole('link', { name: 'API docs' })).toHaveAttribute('href', '/docs');
    expect(within(footer).getByRole('link', { name: 'Status' })).toHaveAttribute('href', '/status');
    expect(within(footer).getByRole('link', { name: "What's new" })).toHaveAttribute(
      'href',
      '/changelog',
    );
  });

  it('links to the public trust, DPA, subprocessors, SLA and support pages in the footer', () => {
    renderLayout();
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'Trust Center' })).toHaveAttribute(
      'href',
      '/trust-center',
    );
    expect(within(footer).getByRole('link', { name: 'DPA' })).toHaveAttribute('href', '/dpa');
    expect(within(footer).getByRole('link', { name: 'Subprocessors' })).toHaveAttribute(
      'href',
      '/subprocessors',
    );
    expect(within(footer).getByRole('link', { name: 'SLA' })).toHaveAttribute('href', '/sla');
    expect(within(footer).getByRole('link', { name: 'Support' })).toHaveAttribute(
      'href',
      '/support',
    );
  });
});
