import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AgentMarketplacePanel from '~/components/Agents/AgentMarketplacePanel';
import PublishSkillButton from '../PublishSkillButton';
import { MARKETPLACE_LABELS as L } from '../labels';
import MarketplacePanel from '../MarketplacePanel';

jest.setTimeout(30000);

const mockShowToast = jest.fn();

jest.mock('~/data-provider', () => ({
  marketplaceApi: {
    list: jest.fn(),
    installed: jest.fn(),
    analytics: jest.fn(),
    moderationQueue: jest.fn(),
    listReviews: jest.fn(),
    submitReview: jest.fn(),
    install: jest.fn(),
    setInstallEnabled: jest.fn(),
    moderate: jest.fn(),
    verify: jest.fn(),
    unpublishSkill: jest.fn(),
    unpublishAgent: jest.fn(),
    publishSkill: jest.fn(),
    publishAgent: jest.fn(),
  },
}));

import { marketplaceApi } from '~/data-provider';

const mockApi = marketplaceApi as jest.Mocked<typeof marketplaceApi>;

const stableLocalize = (key: string) => key;
const stableAuth = { user: { id: 'admin', role: 'ADMIN' } };

jest.mock('~/hooks', () => ({
  useLocalize: () => stableLocalize,
  useAuthContext: () => stableAuth,
}));

jest.mock('@librechat/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactMock = require('react');
  const passthrough =
    (tag: string) =>
    ({ children, variant: _v, size: _s, asChild: _a, ...rest }: any) =>
      ReactMock.createElement(tag, rest, children);
  const Input = ReactMock.forwardRef((props: any, ref: any) =>
    ReactMock.createElement('input', { ...props, ref }),
  );
  return {
    __esModule: true,
    Button: passthrough('button'),
    Input,
    Alert: passthrough('div'),
    Spinner: () => ReactMock.createElement('div', { 'data-testid': 'spinner' }),
    useToastContext: () => ({ showToast: mockShowToast }),
  };
});

const listing = (overrides: Record<string, unknown> = {}) => ({
  id: 'l1',
  kind: 'skill' as const,
  resourceId: 'skill-1',
  title: 'Launch Helper',
  description: 'Helps launch things',
  category: 'productivity',
  authorId: 'owner',
  authorName: 'Owner',
  tenantId: 'tenant-a',
  version: 1,
  status: 'published',
  verified: true,
  views: 4,
  createdAt: null,
  updatedAt: null,
  rating: { count: 2, average: 4.5 },
  installs: 3,
  enabledInstalls: 2,
  installed: false,
  installEnabled: false,
  ...overrides,
});

describe('MarketplacePanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApi.list.mockImplementation(async (_kind, params) =>
      params?.mine
        ? {
            listings: [
              listing({
                id: 'mine-1',
                resourceId: 'skill-2',
                status: 'pending',
                title: 'My Skill',
              }),
            ],
          }
        : { listings: [listing()] },
    );
    mockApi.analytics.mockResolvedValue({
      listings: [
        {
          listingId: 'mine-1',
          views: 9,
          installs: 4,
          enabledInstalls: 3,
          reviews: 2,
          averageRating: 4.5,
        },
      ],
    });
    mockApi.moderationQueue.mockResolvedValue({
      listings: [listing({ id: 'mod-1', title: 'Pending Skill', verified: false })],
    });
    mockApi.listReviews.mockResolvedValue({
      listingId: 'l1',
      count: 1,
      average: 5,
      mine: { rating: 5, comment: 'Great' },
      reviews: [{ userId: 'u1', authorName: 'U', rating: 5, comment: 'Great', updatedAt: null }],
    });
    mockApi.submitReview.mockResolvedValue({
      listingId: 'l1',
      count: 2,
      average: 4.5,
      mine: null,
      reviews: [],
    });
    mockApi.install.mockResolvedValue({
      listingId: 'l1',
      installed: true,
      enabled: true,
      installs: 4,
    });
    mockApi.setInstallEnabled.mockResolvedValue({
      listingId: 'l1',
      installed: true,
      enabled: false,
      installs: 4,
    });
    mockApi.moderate.mockResolvedValue({ listing: listing() });
    mockApi.verify.mockResolvedValue({ listing: listing() });
    mockApi.unpublishSkill.mockResolvedValue({ listing: listing({ status: 'unpublished' }) });
    mockApi.publishSkill.mockResolvedValue({ listing: listing({ status: 'pending' }) });
    mockApi.publishAgent.mockResolvedValue({ listing: listing({ status: 'pending' }) });
  });

  it('lists published, own and moderation entries with analytics', async () => {
    render(<MarketplacePanel kind="skill" />);
    expect(await screen.findByTestId('marketplace-listing')).toHaveTextContent('Launch Helper');
    expect(screen.getByTestId('marketplace-verified')).toBeInTheDocument();
    expect(screen.getByTestId('marketplace-rating')).toHaveTextContent('4.5');
    expect(screen.getByTestId('marketplace-mine-item')).toHaveTextContent('My Skill');
    expect(screen.getByTestId('marketplace-analytics')).toHaveTextContent('9');
    expect(screen.getByTestId('marketplace-moderation-item')).toHaveTextContent('Pending Skill');
  });

  it('installs, toggles enable, opens reviews, submits a review and moderates', async () => {
    render(<MarketplacePanel kind="skill" />);
    await screen.findByTestId('marketplace-listing');

    fireEvent.click(screen.getByRole('button', { name: L.install }));
    await waitFor(() => expect(mockApi.install).toHaveBeenCalledWith('skill', 'l1'));

    fireEvent.click(screen.getByRole('button', { name: L.reviews }));
    await waitFor(() => expect(mockApi.listReviews).toHaveBeenCalledWith('skill', 'l1'));
    expect(await screen.findByTestId('marketplace-reviews')).toHaveTextContent('Great');

    fireEvent.change(screen.getByLabelText(L.commentLabel), { target: { value: 'Nice' } });
    fireEvent.click(screen.getByRole('button', { name: L.submitReview }));
    await waitFor(() =>
      expect(mockApi.submitReview).toHaveBeenCalledWith('skill', 'l1', {
        rating: 5,
        comment: 'Nice',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: L.approve }));
    await waitFor(() =>
      expect(mockApi.moderate).toHaveBeenCalledWith('skill', 'mod-1', { action: 'approve' }),
    );

    fireEvent.click(screen.getByRole('button', { name: L.reject }));
    await waitFor(() =>
      expect(mockApi.moderate).toHaveBeenCalledWith('skill', 'mod-1', { action: 'reject' }),
    );

    fireEvent.click(screen.getByRole('button', { name: L.verify }));
    await waitFor(() => expect(mockApi.verify).toHaveBeenCalledWith('skill', 'mod-1', true));

    fireEvent.click(screen.getByRole('button', { name: L.unpublish }));
    await waitFor(() => expect(mockApi.unpublishSkill).toHaveBeenCalledWith('skill-2'));
  });

  it('surfaces load failures with a retry affordance', async () => {
    mockApi.list.mockRejectedValueOnce(new Error('offline'));
    render(<MarketplacePanel kind="agent" />);
    expect(await screen.findByTestId('marketplace-error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.refresh })).toBeInTheDocument();
  });

  it('publishes an agent from the agent marketplace panel', async () => {
    render(<AgentMarketplacePanel />);
    const input = screen.getByLabelText(L.agentIdLabel);
    fireEvent.change(input, { target: { value: 'agent-9' } });
    fireEvent.click(screen.getByRole('button', { name: L.publishAgent }));
    await waitFor(() => expect(mockApi.publishAgent).toHaveBeenCalledWith('agent-9'));
  });

  it('publishes and unpublishes a skill from the detail button', async () => {
    render(<PublishSkillButton skillId="skill-1" />);
    const button = screen.getByRole('button', { name: L.publish });
    fireEvent.click(button);
    await waitFor(() => expect(mockApi.publishSkill).toHaveBeenCalledWith('skill-1'));
    expect(await screen.findByRole('button', { name: L.unpublish })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: L.unpublish }));
    await waitFor(() => expect(mockApi.unpublishSkill).toHaveBeenCalledWith('skill-1'));
  });
});
