import { randomUUID } from 'node:crypto';
import { SystemRoles } from 'librechat-data-provider';
import type { Request, Response } from 'express';
import type { RateLimitRedisClient, SharedRateLimiter } from '~/utils/rateLimitStore';
import type { ServerRequest } from '~/types';
import { createSharedRateLimitStore } from '~/utils/rateLimitStore';

/**
 * Shared marketplace handlers for Skills and Agents. Listings, installs and
 * reviews live in three plain collections supplied by the route layer so this
 * module stays free of mongoose and storage imports. Every listing is scoped
 * by tenant and every mutation is checked against the caller's role.
 */

export interface MarketplaceCollection {
  findOne(filter: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  find(filter: Record<string, unknown>): { toArray(): Promise<Record<string, unknown>[]> };
  insertOne(doc: Record<string, unknown>): Promise<unknown>;
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  deleteOne(filter: Record<string, unknown>): Promise<unknown>;
}

export interface MarketplaceCollections {
  listings: MarketplaceCollection;
  installs: MarketplaceCollection;
  reviews: MarketplaceCollection;
}

export interface MarketplaceSource {
  resourceId: string;
  name: string;
  displayTitle?: string;
  description: string;
  category?: string;
  authorId: string;
  authorName?: string;
  tenantId?: string | null;
  version?: number;
}

export type MarketplaceRequest = ServerRequest &
  Request & {
    marketplaceSource?: MarketplaceSource;
  };

export interface MarketplaceRateLimitConfig {
  limit?: number;
  windowMs?: number;
}

export interface MarketplaceRateLimits {
  publish?: MarketplaceRateLimitConfig;
  unpublish?: MarketplaceRateLimitConfig;
  install?: MarketplaceRateLimitConfig;
  review?: MarketplaceRateLimitConfig;
}

export interface MarketplaceHandlerDeps {
  kind: 'skill' | 'agent';
  collections: () => MarketplaceCollections;
  now?: () => Date;
  newId?: () => string;
  /** Shared Redis client for cross-replica rate limits; falls back to memory. */
  redis?: RateLimitRedisClient | null;
  rateLimits?: MarketplaceRateLimits;
  logger?: { warn?: (...args: unknown[]) => void };
}

export interface MarketplaceHandlers {
  list: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  get: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  publish: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  unpublish: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  install: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  setInstallEnabled: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  installed: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  listReviews: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  submitReview: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  moderationQueue: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  moderate: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  verify: (req: MarketplaceRequest, res: Response) => Promise<Response>;
  analytics: (req: MarketplaceRequest, res: Response) => Promise<Response>;
}

const MAX_TITLE = 200;
const MAX_DESCRIPTION = 4000;
const MAX_COMMENT = 1000;

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function tenantOf(req: MarketplaceRequest): string | null {
  const tenantId =
    (req as { tenantId?: unknown }).tenantId ??
    (req.user as { tenantId?: unknown } | undefined)?.tenantId;
  return typeof tenantId === 'string' && tenantId.length > 0 ? tenantId : null;
}

function userIdOf(req: MarketplaceRequest): string {
  return req.user?.id ?? '';
}

function isAdmin(req: MarketplaceRequest): boolean {
  return req.user?.role === SystemRoles.ADMIN;
}

function visibleToTenant(tenantId: unknown, requestTenant: string | null): boolean {
  if (tenantId == null || tenantId === '') {
    return true;
  }
  return tenantId === requestTenant;
}

function listingView(doc: Record<string, unknown>) {
  return {
    id: asString(doc._id),
    kind: asString(doc.kind),
    resourceId: asString(doc.resourceId),
    title: asString(doc.title),
    description: asString(doc.description),
    category: asString(doc.category),
    authorId: asString(doc.authorId),
    authorName: asString(doc.authorName),
    tenantId: typeof doc.tenantId === 'string' ? doc.tenantId : null,
    version: asNumber(doc.version, 1),
    status: asString(doc.status),
    verified: doc.verified === true,
    views: asNumber(doc.views),
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null,
    rejectionReason: asString(doc.rejectionReason) || undefined,
  };
}

function param(req: MarketplaceRequest, key: string): string {
  return asString((req.params as Record<string, unknown> | undefined)?.[key]);
}

function query(req: MarketplaceRequest, key: string): string {
  const raw = (req.query as Record<string, unknown> | undefined)?.[key];
  return typeof raw === 'string' ? raw : '';
}

export function createMarketplaceHandlers(deps: MarketplaceHandlerDeps): MarketplaceHandlers {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => randomUUID());
  const makeLimiter = (
    scope: keyof MarketplaceRateLimits,
    defaultLimit: number,
    defaultWindowMs: number,
  ): SharedRateLimiter => {
    const config = deps.rateLimits?.[scope];
    return createSharedRateLimitStore({
      limit: config?.limit ?? defaultLimit,
      windowMs: config?.windowMs ?? defaultWindowMs,
      prefix: `marketplace:${deps.kind}:${scope}`,
      redis: deps.redis ?? null,
      logger: deps.logger,
    });
  };
  const limiters = {
    publish: makeLimiter('publish', 20, 60_000),
    unpublish: makeLimiter('unpublish', 30, 60_000),
    install: makeLimiter('install', 60, 60_000),
    review: makeLimiter('review', 20, 60_000),
  };

  async function checkRateLimit(
    req: MarketplaceRequest,
    res: Response,
    limiter: SharedRateLimiter,
    scope: string,
  ): Promise<Response | null> {
    const key = `${tenantOf(req) ?? 'global'}:${userIdOf(req) || 'anonymous'}:${scope}`;
    const decision = await limiter.check(key);
    if (decision.allowed) {
      return null;
    }
    const retryAfterSec = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
    res.setHeader?.('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: 'Too many requests',
      code: 'rate_limited',
      retryAfterMs: decision.retryAfterMs,
    });
  }

  async function reviewStats(listingId: string) {
    const rows = await deps.collections().reviews.find({ listingId }).toArray();
    const total = rows.reduce((sum, row) => sum + asNumber(row.rating), 0);
    const count = rows.length;
    return { count, average: count === 0 ? 0 : Math.round((total / count) * 100) / 100 };
  }

  async function installStats(listingId: string) {
    const rows = await deps.collections().installs.find({ listingId }).toArray();
    return {
      installs: rows.length,
      enabledInstalls: rows.filter((row) => row.enabled !== false).length,
    };
  }

  async function enrich(doc: Record<string, unknown>, userId: string) {
    const listingId = asString(doc._id);
    const [rating, installs, mine] = await Promise.all([
      reviewStats(listingId),
      installStats(listingId),
      deps.collections().installs.findOne({ listingId, userId }),
    ]);
    return {
      ...listingView(doc),
      rating,
      installs: installs.installs,
      enabledInstalls: installs.enabledInstalls,
      installed: mine != null,
      installEnabled: mine != null && mine.enabled !== false,
    };
  }

  async function canSeeListing(req: MarketplaceRequest, listing: Record<string, unknown>) {
    const userId = userIdOf(req);
    if (isAdmin(req) || asString(listing.authorId) === userId) {
      return true;
    }
    return listing.status === 'published' && visibleToTenant(listing.tenantId, tenantOf(req));
  }

  async function loadVisibleListing(req: MarketplaceRequest, res: Response) {
    const listingId = param(req, 'listingId');
    if (!listingId) {
      res.status(400).json({ error: 'listingId is required' });
      return null;
    }
    const listing = await deps.collections().listings.findOne({ _id: listingId });
    if (!listing || !(await canSeeListing(req, listing))) {
      res.status(404).json({ error: 'Marketplace listing not found' });
      return null;
    }
    return listing;
  }

  async function list(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const userId = userIdOf(req);
      const mine = query(req, 'mine') === '1' || query(req, 'mine') === 'true';
      const search = query(req, 'search').trim().toLowerCase();
      const category = query(req, 'category').trim().toLowerCase();
      const status = query(req, 'status').trim();
      const requestTenant = tenantOf(req);
      const rows = await deps.collections().listings.find({ kind: deps.kind }).toArray();
      const filtered = rows.filter((row) => {
        if (mine) {
          if (asString(row.authorId) !== userId) return false;
        } else if (row.status !== 'published') {
          return false;
        }
        if (!mine && !visibleToTenant(row.tenantId, requestTenant)) return false;
        if (mine && status && row.status !== status) return false;
        if (category && asString(row.category).toLowerCase() !== category) return false;
        if (
          search &&
          !`${asString(row.title)} ${asString(row.description)}`.toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      });
      filtered.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
      const items = await Promise.all(filtered.map((row) => enrich(row, userId)));
      return res.json({ listings: items });
    } catch {
      return res.status(500).json({ error: 'Failed to list marketplace listings' });
    }
  }

  async function get(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const listing = await loadVisibleListing(req, res);
      if (!listing) return res;
      const listingId = asString(listing._id);
      await deps.collections().listings.updateOne({ _id: listingId }, { $inc: { views: 1 } });
      const next = { ...listing, views: asNumber(listing.views) + 1 };
      return res.json({ listing: await enrich(next, userIdOf(req)) });
    } catch {
      return res.status(500).json({ error: 'Failed to load marketplace listing' });
    }
  }

  async function publish(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const limited = await checkRateLimit(req, res, limiters.publish, 'publish');
      if (limited) return limited;
      const source = req.marketplaceSource;
      if (!source) {
        return res.status(400).json({ error: 'A resource is required to publish' });
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const title = (asString(body.title) || source.displayTitle || source.name).trim();
      const description = (asString(body.description) || source.description || '').trim();
      const category = (asString(body.category) || source.category || '').trim();
      if (!title || title.length > MAX_TITLE) {
        return res.status(400).json({ error: `title must be 1-${MAX_TITLE} characters` });
      }
      if (description.length > MAX_DESCRIPTION) {
        return res
          .status(400)
          .json({ error: `description must be at most ${MAX_DESCRIPTION} characters` });
      }
      const tenantId = tenantOf(req);
      if (!visibleToTenant(source.tenantId ?? null, tenantId)) {
        return res.status(404).json({ error: 'Resource not found' });
      }
      const timestamp = now().toISOString();
      const existing = await deps.collections().listings.findOne({
        kind: deps.kind,
        resourceId: source.resourceId,
        tenantId,
      });
      if (existing) {
        const listingId = asString(existing._id);
        await deps.collections().listings.updateOne(
          { _id: listingId },
          {
            $set: {
              title,
              description,
              category,
              authorId: source.authorId,
              authorName: source.authorName ?? asString(existing.authorName),
              version: source.version ?? asNumber(existing.version, 1),
              status: 'pending',
              rejectionReason: '',
              updatedAt: timestamp,
            },
          },
        );
        const updated = await deps.collections().listings.findOne({ _id: listingId });
        return res.status(201).json({ listing: listingView(updated ?? existing) });
      }
      const doc = {
        _id: newId(),
        kind: deps.kind,
        resourceId: source.resourceId,
        title,
        description,
        category,
        authorId: source.authorId,
        authorName: source.authorName ?? '',
        tenantId,
        version: source.version ?? 1,
        status: 'pending',
        verified: false,
        views: 0,
        submittedBy: userIdOf(req),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await deps.collections().listings.insertOne(doc);
      return res.status(201).json({ listing: listingView(doc) });
    } catch {
      return res.status(500).json({ error: 'Failed to publish marketplace listing' });
    }
  }

  async function unpublish(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const limited = await checkRateLimit(req, res, limiters.unpublish, 'unpublish');
      if (limited) return limited;
      const source = req.marketplaceSource;
      if (!source) {
        return res.status(400).json({ error: 'A resource is required to unpublish' });
      }
      const tenantId = tenantOf(req);
      const listing = await deps.collections().listings.findOne({
        kind: deps.kind,
        resourceId: source.resourceId,
        tenantId,
      });
      if (!listing || !(await canSeeListing(req, listing))) {
        return res.status(404).json({ error: 'Marketplace listing not found' });
      }
      const timestamp = now().toISOString();
      await deps
        .collections()
        .listings.updateOne(
          { _id: asString(listing._id) },
          { $set: { status: 'unpublished', updatedAt: timestamp } },
        );
      const updated = await deps.collections().listings.findOne({ _id: asString(listing._id) });
      return res.json({ listing: listingView(updated ?? listing) });
    } catch {
      return res.status(500).json({ error: 'Failed to unpublish marketplace listing' });
    }
  }

  async function install(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const limited = await checkRateLimit(req, res, limiters.install, 'install');
      if (limited) return limited;
      const listing = await loadVisibleListing(req, res);
      if (!listing) return res;
      if (listing.status !== 'published') {
        return res.status(404).json({ error: 'Marketplace listing not found' });
      }
      const listingId = asString(listing._id);
      const userId = userIdOf(req);
      const timestamp = now().toISOString();
      await deps.collections().installs.updateOne(
        { listingId, userId },
        {
          $set: {
            listingId,
            userId,
            tenantId: tenantOf(req),
            kind: deps.kind,
            enabled: true,
            updatedAt: timestamp,
          },
          $setOnInsert: { createdAt: timestamp },
        },
        { upsert: true },
      );
      const stats = await installStats(listingId);
      return res.json({
        listingId,
        installed: true,
        enabled: true,
        installs: stats.installs,
        enabledInstalls: stats.enabledInstalls,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to install marketplace listing' });
    }
  }

  async function setInstallEnabled(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const limited = await checkRateLimit(req, res, limiters.install, 'install');
      if (limited) return limited;
      const listing = await loadVisibleListing(req, res);
      if (!listing) return res;
      const enabled = req.body?.enabled;
      if (typeof enabled !== 'boolean') {
        return res.status(400).json({ error: 'enabled (boolean) is required' });
      }
      const listingId = asString(listing._id);
      const userId = userIdOf(req);
      const existing = await deps.collections().installs.findOne({ listingId, userId });
      if (!existing) {
        return res.status(404).json({ error: 'Listing is not installed' });
      }
      const timestamp = now().toISOString();
      await deps
        .collections()
        .installs.updateOne({ listingId, userId }, { $set: { enabled, updatedAt: timestamp } });
      const stats = await installStats(listingId);
      return res.json({
        listingId,
        installed: true,
        enabled,
        installs: stats.installs,
        enabledInstalls: stats.enabledInstalls,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to update install' });
    }
  }

  async function installed(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const userId = userIdOf(req);
      const rows = await deps.collections().installs.find({ userId, kind: deps.kind }).toArray();
      const items: Array<Record<string, unknown>> = [];
      for (const row of rows) {
        const listing = await deps.collections().listings.findOne({ _id: asString(row.listingId) });
        if (!listing || listing.status !== 'published') continue;
        if (!visibleToTenant(listing.tenantId, tenantOf(req))) continue;
        items.push({
          ...(await enrich(listing, userId)),
          installed: true,
          installEnabled: row.enabled !== false,
        });
      }
      return res.json({ listings: items });
    } catch {
      return res.status(500).json({ error: 'Failed to list installed listings' });
    }
  }

  async function reviewSummary(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const listing = await loadVisibleListing(req, res);
      if (!listing) return res;
      const listingId = asString(listing._id);
      const userId = userIdOf(req);
      const rows = await deps.collections().reviews.find({ listingId }).toArray();
      const mine = rows.find((row) => asString(row.userId) === userId);
      const total = rows.reduce((sum, row) => sum + asNumber(row.rating), 0);
      const count = rows.length;
      return res.json({
        listingId,
        count,
        average: count === 0 ? 0 : Math.round((total / count) * 100) / 100,
        mine: mine ? { rating: asNumber(mine.rating), comment: asString(mine.comment) } : null,
        reviews: rows
          .map((row) => ({
            userId: asString(row.userId),
            authorName: asString(row.authorName),
            rating: asNumber(row.rating),
            comment: asString(row.comment),
            updatedAt: row.updatedAt ?? null,
          }))
          .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))),
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load reviews' });
    }
  }

  async function submitReview(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const limited = await checkRateLimit(req, res, limiters.review, 'review');
      if (limited) return limited;
      const listing = await loadVisibleListing(req, res);
      if (!listing) return res;
      if (listing.status !== 'published') {
        return res.status(404).json({ error: 'Marketplace listing not found' });
      }
      const rating = req.body?.rating;
      const comment = req.body?.comment == null ? '' : req.body.comment;
      if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'rating must be an integer between 1 and 5' });
      }
      if (typeof comment !== 'string' || comment.length > MAX_COMMENT) {
        return res.status(400).json({ error: `comment must be at most ${MAX_COMMENT} characters` });
      }
      const listingId = asString(listing._id);
      const userId = userIdOf(req);
      const timestamp = now().toISOString();
      await deps.collections().reviews.updateOne(
        { listingId, userId },
        {
          $set: {
            listingId,
            userId,
            kind: deps.kind,
            authorName: asString(req.user?.name ?? req.user?.username),
            rating,
            comment,
            updatedAt: timestamp,
          },
          $setOnInsert: { createdAt: timestamp },
        },
        { upsert: true },
      );
      return reviewSummary(req, res);
    } catch {
      return res.status(500).json({ error: 'Failed to save review' });
    }
  }

  async function moderationQueue(req: MarketplaceRequest, res: Response): Promise<Response> {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    try {
      const status = query(req, 'status') || 'pending';
      const rows = await deps.collections().listings.find({ kind: deps.kind, status }).toArray();
      rows.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
      return res.json({ listings: rows.map(listingView) });
    } catch {
      return res.status(500).json({ error: 'Failed to load moderation queue' });
    }
  }

  async function moderate(req: MarketplaceRequest, res: Response): Promise<Response> {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    try {
      const listingId = param(req, 'listingId');
      const action = asString(req.body?.action);
      if (action !== 'approve' && action !== 'reject') {
        return res.status(400).json({ error: "action must be 'approve' or 'reject'" });
      }
      const listing = await deps.collections().listings.findOne({ _id: listingId });
      if (!listing) {
        return res.status(404).json({ error: 'Marketplace listing not found' });
      }
      const timestamp = now().toISOString();
      const status = action === 'approve' ? 'published' : 'rejected';
      const reason = action === 'reject' ? asString(req.body?.reason).slice(0, 500) : '';
      await deps.collections().listings.updateOne(
        { _id: listingId },
        {
          $set: {
            status,
            rejectionReason: reason,
            moderatedBy: userIdOf(req),
            moderatedAt: timestamp,
            updatedAt: timestamp,
          },
        },
      );
      const updated = await deps.collections().listings.findOne({ _id: listingId });
      return res.json({ listing: listingView(updated ?? listing) });
    } catch {
      return res.status(500).json({ error: 'Failed to moderate listing' });
    }
  }

  async function verify(req: MarketplaceRequest, res: Response): Promise<Response> {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    try {
      const listingId = param(req, 'listingId');
      const verified = req.body?.verified;
      if (typeof verified !== 'boolean') {
        return res.status(400).json({ error: 'verified (boolean) is required' });
      }
      const listing = await deps.collections().listings.findOne({ _id: listingId });
      if (!listing) {
        return res.status(404).json({ error: 'Marketplace listing not found' });
      }
      const timestamp = now().toISOString();
      await deps.collections().listings.updateOne(
        { _id: listingId },
        {
          $set: {
            verified,
            verifiedBy: verified ? userIdOf(req) : null,
            verifiedAt: verified ? timestamp : null,
            updatedAt: timestamp,
          },
        },
      );
      const updated = await deps.collections().listings.findOne({ _id: listingId });
      return res.json({ listing: listingView(updated ?? listing) });
    } catch {
      return res.status(500).json({ error: 'Failed to verify listing' });
    }
  }

  async function analytics(req: MarketplaceRequest, res: Response): Promise<Response> {
    try {
      const listingId = param(req, 'listingId');
      const userId = userIdOf(req);
      if (listingId) {
        const listing = await deps.collections().listings.findOne({ _id: listingId });
        if (!listing) {
          return res.status(404).json({ error: 'Marketplace listing not found' });
        }
        if (asString(listing.authorId) !== userId && !isAdmin(req)) {
          return res.status(403).json({ error: 'Only the publisher can view analytics' });
        }
        const [rating, installs] = await Promise.all([
          reviewStats(listingId),
          installStats(listingId),
        ]);
        return res.json({
          listingId,
          views: asNumber(listing.views),
          installs: installs.installs,
          enabledInstalls: installs.enabledInstalls,
          reviews: rating.count,
          averageRating: rating.average,
        });
      }
      const rows = await deps
        .collections()
        .listings.find({ kind: deps.kind, authorId: userId })
        .toArray();
      const items = await Promise.all(
        rows.map(async (row) => {
          const id = asString(row._id);
          const [rating, installs] = await Promise.all([reviewStats(id), installStats(id)]);
          return {
            listingId: id,
            title: asString(row.title),
            status: asString(row.status),
            verified: row.verified === true,
            views: asNumber(row.views),
            installs: installs.installs,
            enabledInstalls: installs.enabledInstalls,
            reviews: rating.count,
            averageRating: rating.average,
          };
        }),
      );
      return res.json({ listings: items });
    } catch {
      return res.status(500).json({ error: 'Failed to load analytics' });
    }
  }

  return {
    list,
    get,
    publish,
    unpublish,
    install,
    setInstallEnabled,
    installed,
    listReviews: reviewSummary,
    submitReview,
    moderationQueue,
    moderate,
    verify,
    analytics,
  };
}
