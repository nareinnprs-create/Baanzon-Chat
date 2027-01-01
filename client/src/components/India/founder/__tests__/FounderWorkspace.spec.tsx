import { request } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { downloadXlsx } from '~/components/DataLab/exportXlsx';
import FounderWorkspace from '../FounderWorkspace';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/components/DataLab/exportXlsx', () => ({
  downloadXlsx: jest.fn(),
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    apiBaseUrl: () => 'http://localhost:3080',
    request: {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const api = request as jest.Mocked<typeof request>;

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.get.mockImplementation((url: string) => {
    if (url.endsWith('/founder/schemes')) {
      return Promise.resolve({
        schemes: [
          {
            id: 'startup_india',
            name: 'Startup India (DPIIT Recognition)',
            provider: 'DPIIT, Government of India',
            category: 'startup_recognition',
            description: 'DPIIT recognition for eligible startups.',
            benefits: ['Tax benefits'],
            eligibilitySummary: 'Registered entity within 10 years.',
          },
        ],
        count: 1,
      });
    }
    return Promise.resolve({});
  });
});

describe('FounderWorkspace', () => {
  it('validates an idea and shows scorecard, market sizing, risks and recommendation', async () => {
    render(<FounderWorkspace />);

    fireEvent.change(screen.getByLabelText('Business idea'), {
      target: { value: 'Tiffin delivery for students in Pune' },
    });
    fireEvent.change(screen.getByLabelText('Target market / location (optional)'), {
      target: { value: 'Pune' },
    });
    api.post.mockResolvedValueOnce({
      idea: 'Tiffin delivery for students in Pune',
      sector: { key: 'foodtech', label: 'FoodTech' },
      scorecard: { total: 72, max: 100, band: 'promising' },
      recommendation: {
        verdict: 'CONDITIONAL_GO',
        confidence: 'medium',
        reasons: ['Clear problem'],
      },
      marketSizing: {
        tamInr: 9000000,
        formatted: { tam: '₹900 Cr', sam: '₹90 Cr', som: '₹9 Cr' },
        assumptions: ['Urban demand'],
      },
      risks: [
        {
          category: 'Regulatory',
          risk: 'FSSAI licence required',
          mitigation: 'Register early',
          severity: 'medium',
        },
      ],
      disclaimer: 'Planning estimate only',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Validate idea' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/founder/validate',
        expect.objectContaining({
          idea: 'Tiffin delivery for students in Pune',
          market: 'Pune',
          currency: 'INR',
        }),
      ),
    );

    expect(await screen.findByText('72 / 100')).toBeInTheDocument();
    expect(screen.getAllByText('CONDITIONAL_GO').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹9 Cr').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/FSSAI licence required/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Planning estimate only/).length).toBeGreaterThan(0);
  });

  it('generates a business plan with sections and financials', async () => {
    render(<FounderWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Business Plan' }));

    fireEvent.change(screen.getByLabelText('Business idea'), {
      target: { value: 'Tiffin delivery for students' },
    });
    api.post.mockResolvedValueOnce({
      title: 'Tiffin delivery - Business Plan',
      idea: 'Tiffin delivery for students',
      sections: [
        {
          id: 'executive_summary',
          title: 'Executive Summary',
          content: 'This plan covers tiffin delivery.',
        },
      ],
      financials: { fundingAsk: { formatted: '₹5,00,000' } },
      disclaimer: 'Estimates only',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate business plan' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/founder/business-plan',
        expect.objectContaining({ idea: 'Tiffin delivery for students', includeFinancials: true }),
      ),
    );
    expect(
      await screen.findByRole('heading', { name: 'Tiffin delivery - Business Plan' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Executive Summary')).toBeInTheDocument();
    expect(screen.getByText('This plan covers tiffin delivery.')).toBeInTheDocument();
    expect(screen.getByText('₹5,00,000')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download XLSX' }));
    expect(downloadXlsx).toHaveBeenCalledWith(
      'business-plan.xlsx',
      ['Section', 'Content'],
      [
        ['Executive Summary', 'This plan covers tiffin delivery.'],
        ['Financial projections', expect.any(String)],
      ],
    );
  });

  it('shows the scheme catalog and matches a profile', async () => {
    render(<FounderWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Schemes' }));

    expect(await screen.findByText('Startup India (DPIIT Recognition)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'Maharashtra' } });
    fireEvent.change(screen.getByLabelText('Sector'), { target: { value: 'food' } });
    api.post.mockResolvedValueOnce({
      matches: [
        {
          id: 'startup_india',
          name: 'Startup India (DPIIT Recognition)',
          provider: 'DPIIT, Government of India',
          status: 'likely',
          eligible: false,
          reasons: ['DPIIT recognition eligible'],
          missing: ['incorporation date'],
        },
      ],
      summary: { eligible: 0, likely: 1, needsInfo: 0, notEligible: 0 },
      disclaimer: 'Verify on official portals',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Match schemes' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/founder/schemes/match',
        expect.objectContaining({
          profile: expect.objectContaining({
            entityType: 'proprietorship',
            state: 'Maharashtra',
            sector: 'food',
          }),
        }),
      ),
    );
    expect(await screen.findByText('likely')).toBeInTheDocument();
    expect(screen.getByText('DPIIT recognition eligible')).toBeInTheDocument();
    expect(screen.getByText(/incorporation date/)).toBeInTheDocument();
  });
});
