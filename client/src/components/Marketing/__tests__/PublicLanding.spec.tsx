import { MemoryRouter } from 'react-router-dom';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import PublicLanding from '../PublicLanding';

jest.mock('~/hooks', () => ({
  useDocumentTitle: jest.fn(),
  useLocalize: () => (key: string, options?: Record<string, string>) => {
    if (key === 'com_marketing_copyright') {
      return `© ${options?.[0] ?? ''} Baanzon Chat`;
    }
    return key;
  },
}));

function renderLanding() {
  return render(
    <MemoryRouter>
      <PublicLanding />
    </MemoryRouter>,
  );
}

describe('PublicLanding', () => {
  it('keeps one page h1 and labelled sections', () => {
    renderLanding();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'com_marketing_hero_title_1',
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'com_marketing_cap_title' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'com_marketing_faq_title' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'com_marketing_cta_title' }),
    ).toBeInTheDocument();
  });

  it('renders all 15 languages as a list', () => {
    renderLanding();
    const languageHeading = screen.getByRole('heading', { name: 'com_marketing_languages_label' });
    const section = languageHeading.closest('section');
    expect(section).not.toBeNull();
    expect(within(section as HTMLElement).getAllByRole('listitem')).toHaveLength(15);
  });

  it('keeps the primary and secondary hero calls to action', () => {
    renderLanding();
    const startFree = screen.getAllByRole('link', { name: 'com_marketing_start_free' });
    expect(startFree.length).toBeGreaterThanOrEqual(1);
    expect(startFree[0]).toHaveAttribute('href', '/register');
    expect(screen.getByRole('link', { name: 'com_marketing_see_pricing' })).toHaveAttribute(
      'href',
      '/plans',
    );
    expect(screen.getByRole('link', { name: 'com_lucky_rules_title' })).toHaveAttribute(
      'href',
      '/lucky-draw-rules',
    );
  });

  it('provides a skip link to the main content landmark', () => {
    renderLanding();
    expect(screen.getByRole('link', { name: 'com_marketing_skip' })).toHaveAttribute(
      'href',
      '#main-content',
    );
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
  });
});
