import { apiBaseUrl, request } from 'librechat-data-provider';

export type MarketplaceKind = 'skill' | 'agent';

export interface MarketplaceRatingSummary {
  count: number;
  average: number;
}

export interface MarketplaceListing {
  id: string;
  kind: MarketplaceKind;
  resourceId: string;
  title: string;
  description: string;
  category: string;
  authorId: string;
  authorName: string;
  tenantId: string | null;
  version: number;
  status: 'pending' | 'published' | 'rejected' | 'unpublished' | string;
  verified: boolean;
  views: number;
  createdAt: string | null;
  updatedAt: string | null;
  rejectionReason?: string;
  rating: MarketplaceRatingSummary;
  installs: number;
  enabledInstalls: number;
  installed: boolean;
  installEnabled: boolean;
}

export interface MarketplaceReviewSummary {
  listingId: string;
  count: number;
  average: number;
  mine: { rating: number; comment: string } | null;
  reviews: Array<{
    userId: string;
    authorName: string;
    rating: number;
    comment: string;
    updatedAt: string | null;
  }>;
}

export interface MarketplaceAnalytics {
  listingId: string;
  title?: string;
  status?: string;
  verified?: boolean;
  views: number;
  installs: number;
  enabledInstalls: number;
  reviews: number;
  averageRating: number;
}

const baseFor = (kind: MarketplaceKind) =>
  kind === 'skill'
    ? `${apiBaseUrl()}/api/skills/marketplace`
    : `${apiBaseUrl()}/api/agents/marketplace`;

export const marketplaceApi = {
  list: (kind: MarketplaceKind, params?: { search?: string; mine?: boolean }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.mine) query.set('mine', '1');
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request.get<{ listings: MarketplaceListing[] }>(`${baseFor(kind)}${suffix}`);
  },
  installed: (kind: MarketplaceKind) =>
    request.get<{ listings: MarketplaceListing[] }>(`${baseFor(kind)}/installed`),
  get: (kind: MarketplaceKind, listingId: string) =>
    request.get<{ listing: MarketplaceListing }>(
      `${baseFor(kind)}/listings/${encodeURIComponent(listingId)}`,
    ),
  install: (kind: MarketplaceKind, listingId: string) =>
    request.post<{ listingId: string; installed: boolean; enabled: boolean; installs: number }>(
      `${baseFor(kind)}/listings/${encodeURIComponent(listingId)}/install`,
      {},
    ),
  setInstallEnabled: (kind: MarketplaceKind, listingId: string, enabled: boolean) =>
    request.patch<{ listingId: string; installed: boolean; enabled: boolean; installs: number }>(
      `${baseFor(kind)}/listings/${encodeURIComponent(listingId)}/install`,
      { enabled },
    ),
  listReviews: (kind: MarketplaceKind, listingId: string) =>
    request.get<MarketplaceReviewSummary>(
      `${baseFor(kind)}/listings/${encodeURIComponent(listingId)}/reviews`,
    ),
  submitReview: (
    kind: MarketplaceKind,
    listingId: string,
    payload: { rating: number; comment?: string },
  ) =>
    request.post<MarketplaceReviewSummary>(
      `${baseFor(kind)}/listings/${encodeURIComponent(listingId)}/reviews`,
      payload,
    ),
  moderationQueue: (kind: MarketplaceKind) =>
    request.get<{ listings: MarketplaceListing[] }>(`${baseFor(kind)}/moderation`),
  moderate: (
    kind: MarketplaceKind,
    listingId: string,
    payload: { action: 'approve' | 'reject'; reason?: string },
  ) =>
    request.post<{ listing: MarketplaceListing }>(
      `${baseFor(kind)}/moderation/${encodeURIComponent(listingId)}`,
      payload,
    ),
  verify: (kind: MarketplaceKind, listingId: string, verified: boolean) =>
    request.post<{ listing: MarketplaceListing }>(
      `${baseFor(kind)}/moderation/${encodeURIComponent(listingId)}/verify`,
      { verified },
    ),
  analytics: (kind: MarketplaceKind) =>
    request.get<{ listings: MarketplaceAnalytics[] }>(`${baseFor(kind)}/analytics`),
  listingAnalytics: (kind: MarketplaceKind, listingId: string) =>
    request.get<MarketplaceAnalytics>(
      `${baseFor(kind)}/listings/${encodeURIComponent(listingId)}/analytics`,
    ),
  publishSkill: (
    skillId: string,
    payload?: { title?: string; description?: string; category?: string },
  ) =>
    request.post<{ listing: MarketplaceListing }>(
      `${apiBaseUrl()}/api/skills/${encodeURIComponent(skillId)}/publish`,
      payload ?? {},
    ),
  unpublishSkill: (skillId: string) =>
    request.post<{ listing: MarketplaceListing }>(
      `${apiBaseUrl()}/api/skills/${encodeURIComponent(skillId)}/unpublish`,
      {},
    ),
  publishAgent: (
    agentId: string,
    payload?: { title?: string; description?: string; category?: string },
  ) =>
    request.post<{ listing: MarketplaceListing }>(
      `${baseFor('agent')}/publish`,
      { agentId, ...(payload ?? {}) },
    ),
  unpublishAgent: (agentId: string) =>
    request.post<{ listing: MarketplaceListing }>(`${baseFor('agent')}/unpublish`, { agentId }),
};
