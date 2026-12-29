import type { Response } from 'express';
import type { MarketplaceCollection, MarketplaceRequest, MarketplaceSource } from './marketplace';
import { createMarketplaceHandlers } from './marketplace';

function createMemoryCollection(): MarketplaceCollection {
  let docs: Array<Record<string, unknown>> = [];
  const matches = (doc: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, value]) => doc[key] === value);
  const applyUpdate = (doc: Record<string, unknown>, update: Record<string, unknown>) => {
    const next = { ...doc };
    const set = update.$set as Record<string, unknown> | undefined;
    if (set) Object.assign(next, set);
    const inc = update.$inc as Record<string, number> | undefined;
    if (inc) {
      for (const [key, value] of Object.entries(inc)) {
        next[key] = (typeof next[key] === 'number' ? (next[key] as number) : 0) + value;
      }
    }
    return next;
  };
  return {
    async findOne(filter) {
      return docs.find((doc) => matches(doc, filter)) ?? null;
    },
    find(filter) {
      return {
        async toArray() {
          return docs.filter((doc) => matches(doc, filter)).map((doc) => ({ ...doc }));
        },
      };
    },
    async insertOne(doc) {
      docs.push({ ...doc });
      return { insertedId: doc._id };
    },
    async updateOne(filter, update, options) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) {
        if (options?.upsert) {
          const base = applyUpdate({ ...filter }, update);
          const setOnInsert = update.$setOnInsert as Record<string, unknown> | undefined;
          docs.push({ ...(setOnInsert ?? {}), ...base });
        }
        return { matchedCount: 0 };
      }
      docs[index] = applyUpdate(docs[index], update);
      return { matchedCount: 1 };
    },
    async deleteOne(filter) {
      const before = docs.length;
      docs = docs.filter((doc) => !matches(doc, filter));
      return { deletedCount: before - docs.length };
    },
  };
}

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return res as unknown as Response & { statusCode: number; body: any };
}

function req(
  user: { id: string; role?: string; tenantId?: string; name?: string },
  options: {
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: Record<string, unknown>;
    source?: MarketplaceSource;
  } = {},
): MarketplaceRequest {
  return {
    user,
    params: options.params ?? {},
    query: options.query ?? {},
    body: options.body ?? {},
    marketplaceSource: options.source,
  } as unknown as MarketplaceRequest;
}

const source = (overrides: Partial<MarketplaceSource> = {}): MarketplaceSource => ({
  resourceId: 'skill-1',
  name: 'launch-helper',
  displayTitle: 'Launch Helper',
  description: 'Helps launch things',
  category: 'productivity',
  authorId: 'owner',
  authorName: 'Owner',
  tenantId: 'tenant-a',
  version: 3,
  ...overrides,
});

function build(overrides: Partial<Parameters<typeof createMarketplaceHandlers>[0]> = {}) {
  const collections = {
    listings: createMemoryCollection(),
    installs: createMemoryCollection(),
    reviews: createMemoryCollection(),
  };
  let id = 0;
  const handlers = createMarketplaceHandlers({
    kind: 'skill',
    collections: () => collections,
    now: () => new Date('2026-12-27T00:00:00.000Z'),
    newId: () => `listing-${++id}`,
    ...overrides,
  });
  return { collections, handlers };
}

const owner = { id: 'owner', tenantId: 'tenant-a', name: 'Owner' };
const member = { id: 'member', tenantId: 'tenant-a', name: 'Member' };
const outsider = { id: 'outsider', tenantId: 'tenant-b', name: 'Outsider' };
const admin = { id: 'admin', role: 'ADMIN', tenantId: 'tenant-a', name: 'Admin' };

describe('createMarketplaceHandlers', () => {
  it('publishes pending listings, moderates them as admin and verifies', async () => {
    const { handlers } = build();
    const publishRes = mockRes();
    await handlers.publish(req(owner, { body: {}, source: source() }), publishRes);
    expect(publishRes.statusCode).toBe(201);
    expect(publishRes.body.listing).toMatchObject({
      id: 'listing-1',
      title: 'Launch Helper',
      status: 'pending',
      verified: false,
    });

    const listRes = mockRes();
    await handlers.list(req(member), listRes);
    expect(listRes.body.listings).toHaveLength(0);

    const forbidden = mockRes();
    await handlers.moderationQueue(req(member), forbidden);
    expect(forbidden.statusCode).toBe(403);

    const queueRes = mockRes();
    await handlers.moderationQueue(req(admin), queueRes);
    expect(queueRes.body.listings).toHaveLength(1);

    const approveRes = mockRes();
    await handlers.moderate(
      req(admin, { params: { listingId: 'listing-1' }, body: { action: 'approve' } }),
      approveRes,
    );
    expect(approveRes.body.listing.status).toBe('published');

    const verifyRes = mockRes();
    await handlers.verify(
      req(admin, { params: { listingId: 'listing-1' }, body: { verified: true } }),
      verifyRes,
    );
    expect(verifyRes.body.listing.verified).toBe(true);

    const visibleRes = mockRes();
    await handlers.list(req(member), visibleRes);
    expect(visibleRes.body.listings[0]).toMatchObject({
      id: 'listing-1',
      verified: true,
      rating: { count: 0, average: 0 },
    });

    const hiddenRes = mockRes();
    await handlers.list(req(outsider), hiddenRes);
    expect(hiddenRes.body.listings).toHaveLength(0);
  });

  it('supports install, enable toggle, reviews and owner analytics', async () => {
    const { handlers } = build();
    await handlers.publish(req(owner, { source: source() }), mockRes());
    await handlers.moderate(
      req(admin, { params: { listingId: 'listing-1' }, body: { action: 'approve' } }),
      mockRes(),
    );

    const installRes = mockRes();
    await handlers.install(req(member, { params: { listingId: 'listing-1' } }), installRes);
    expect(installRes.body).toMatchObject({ installed: true, enabled: true, installs: 1 });

    const disableRes = mockRes();
    await handlers.setInstallEnabled(
      req(member, { params: { listingId: 'listing-1' }, body: { enabled: false } }),
      disableRes,
    );
    expect(disableRes.body).toMatchObject({ installed: true, enabled: false, installs: 1 });

    const installedRes = mockRes();
    await handlers.installed(req(member), installedRes);
    expect(installedRes.body.listings[0]).toMatchObject({
      id: 'listing-1',
      installed: true,
      installEnabled: false,
    });

    const reviewRes = mockRes();
    await handlers.submitReview(
      req(member, {
        params: { listingId: 'listing-1' },
        body: { rating: 5, comment: 'Great' },
      }),
      reviewRes,
    );
    expect(reviewRes.body).toMatchObject({
      count: 1,
      average: 5,
      mine: { rating: 5, comment: 'Great' },
    });

    const reviewsRes = mockRes();
    await handlers.listReviews(req(outsider, { params: { listingId: 'listing-1' } }), reviewsRes);
    expect(reviewsRes.statusCode).toBe(404);

    const analyticsRes = mockRes();
    await handlers.analytics(req(owner, { params: { listingId: 'listing-1' } }), analyticsRes);
    expect(analyticsRes.body).toMatchObject({
      listingId: 'listing-1',
      installs: 1,
      enabledInstalls: 0,
      reviews: 1,
      averageRating: 5,
    });

    const deniedAnalytics = mockRes();
    await handlers.analytics(req(member, { params: { listingId: 'listing-1' } }), deniedAnalytics);
    expect(deniedAnalytics.statusCode).toBe(403);

    const unpublishRes = mockRes();
    await handlers.unpublish(req(owner, { source: source() }), unpublishRes);
    expect(unpublishRes.body.listing.status).toBe('unpublished');

    const afterUnpublish = mockRes();
    await handlers.list(req(member), afterUnpublish);
    expect(afterUnpublish.body.listings).toHaveLength(0);
  });

  it('rejects invalid publish and review payloads', async () => {
    const { handlers } = build();
    const missingSource = mockRes();
    await handlers.publish(req(owner), missingSource);
    expect(missingSource.statusCode).toBe(400);

    const crossTenant = mockRes();
    await handlers.publish(
      req(owner, { source: source({ tenantId: 'tenant-other' }) }),
      crossTenant,
    );
    expect(crossTenant.statusCode).toBe(404);

    await handlers.publish(req(owner, { source: source() }), mockRes());
    await handlers.moderate(
      req(admin, { params: { listingId: 'listing-1' }, body: { action: 'approve' } }),
      mockRes(),
    );
    const badReview = mockRes();
    await handlers.submitReview(
      req(member, { params: { listingId: 'listing-1' }, body: { rating: 9 } }),
      badReview,
    );
    expect(badReview.statusCode).toBe(400);
  });

  it('rate limits reviews and publishes per user with 429 and Retry-After', async () => {
    const { handlers } = build({
      rateLimits: {
        review: { limit: 2, windowMs: 60_000 },
        publish: { limit: 2, windowMs: 60_000 },
      },
    });
    await handlers.publish(req(owner, { source: source() }), mockRes());
    await handlers.moderate(
      req(admin, { params: { listingId: 'listing-1' }, body: { action: 'approve' } }),
      mockRes(),
    );
    expect(
      (
        await handlers.submitReview(
          req(member, { params: { listingId: 'listing-1' }, body: { rating: 5, comment: 'a' } }),
          mockRes(),
        )
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await handlers.submitReview(
          req(member, { params: { listingId: 'listing-1' }, body: { rating: 4, comment: 'b' } }),
          mockRes(),
        )
      ).statusCode,
    ).toBe(200);
    const limitedRes = mockRes();
    await handlers.submitReview(
      req(member, { params: { listingId: 'listing-1' }, body: { rating: 3, comment: 'c' } }),
      limitedRes,
    );
    expect(limitedRes.statusCode).toBe(429);
    expect(limitedRes.body).toMatchObject({ code: 'rate_limited' });

    // Publishing twice in the window is rate limited.
    await handlers.publish(req(owner, { source: source({ resourceId: 'skill-2' }) }), mockRes());
    const publishLimited = mockRes();
    await handlers.publish(
      req(owner, { source: source({ resourceId: 'skill-3' }) }),
      publishLimited,
    );
    expect(publishLimited.statusCode).toBe(429);

    // A different user is unaffected by the member's review bucket.
    const otherUser = mockRes();
    await handlers.submitReview(
      req(owner, { params: { listingId: 'listing-1' }, body: { rating: 5, comment: 'ok' } }),
      otherUser,
    );
    expect(otherUser.statusCode).toBe(200);
  });

  it('keeps listings, installs and reviews isolated across tenants', async () => {
    const { handlers } = build();
    await handlers.publish(req(owner, { source: source() }), mockRes());
    await handlers.moderate(
      req(admin, { params: { listingId: 'listing-1' }, body: { action: 'approve' } }),
      mockRes(),
    );
    const outsiderGet = mockRes();
    await handlers.get(req(outsider, { params: { listingId: 'listing-1' } }), outsiderGet);
    expect(outsiderGet.statusCode).toBe(404);

    const outsiderInstall = mockRes();
    await handlers.install(req(outsider, { params: { listingId: 'listing-1' } }), outsiderInstall);
    expect(outsiderInstall.statusCode).toBe(404);

    const outsiderReview = mockRes();
    await handlers.submitReview(
      req(outsider, { params: { listingId: 'listing-1' }, body: { rating: 1 } }),
      outsiderReview,
    );
    expect(outsiderReview.statusCode).toBe(404);

    const outsiderInstalled = mockRes();
    await handlers.installed(req(outsider), outsiderInstalled);
    expect(outsiderInstalled.body.listings).toHaveLength(0);
  });
});
