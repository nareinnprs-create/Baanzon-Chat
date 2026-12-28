const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();

jest.mock('librechat-data-provider', () => ({
  apiBaseUrl: () => 'http://localhost:3080',
  request: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
  },
}));

import { marketplaceApi } from '../marketplace';

describe('marketplaceApi', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockResolvedValue({});
    mockPost.mockResolvedValue({});
    mockPatch.mockResolvedValue({});
  });

  it('targets the skills and agents marketplace endpoints', async () => {
    await marketplaceApi.list('skill', { search: 'launch' });
    expect(mockGet).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/skills/marketplace?search=launch',
    );

    await marketplaceApi.list('agent', { mine: true });
    expect(mockGet).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/agents/marketplace?mine=1',
    );

    await marketplaceApi.install('skill', 'l1');
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/skills/marketplace/listings/l1/install',
      {},
    );

    await marketplaceApi.setInstallEnabled('agent', 'l2', false);
    expect(mockPatch).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/agents/marketplace/listings/l2/install',
      { enabled: false },
    );

    await marketplaceApi.submitReview('skill', 'l1', { rating: 5, comment: 'Great' });
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/skills/marketplace/listings/l1/reviews',
      { rating: 5, comment: 'Great' },
    );

    await marketplaceApi.moderate('agent', 'l2', { action: 'approve' });
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/agents/marketplace/moderation/l2',
      { action: 'approve' },
    );

    await marketplaceApi.verify('skill', 'l1', true);
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/skills/marketplace/moderation/l1/verify',
      { verified: true },
    );

    await marketplaceApi.analytics('agent');
    expect(mockGet).toHaveBeenLastCalledWith('http://localhost:3080/api/agents/marketplace/analytics');

    await marketplaceApi.listingAnalytics('skill', 'l1');
    expect(mockGet).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/skills/marketplace/listings/l1/analytics',
    );
  });

  it('publishes and unpublishes skills and agents', async () => {
    await marketplaceApi.publishSkill('s1', { title: 'T' });
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/skills/s1/publish',
      { title: 'T' },
    );

    await marketplaceApi.unpublishSkill('s1');
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/skills/s1/unpublish',
      {},
    );

    await marketplaceApi.publishAgent('a1', { description: 'D' });
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/agents/marketplace/publish',
      { agentId: 'a1', description: 'D' },
    );

    await marketplaceApi.unpublishAgent('a1');
    expect(mockPost).toHaveBeenLastCalledWith(
      'http://localhost:3080/api/agents/marketplace/unpublish',
      { agentId: 'a1' },
    );
  });
});
