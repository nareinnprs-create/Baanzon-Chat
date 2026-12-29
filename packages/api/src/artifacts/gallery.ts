import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type { ArtifactType } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { RateLimitRedisClient, SharedRateLimiter } from '~/utils/rateLimitStore';
import type { ArtifactHandlerDeps } from './handlers';
import type { ServerRequest } from '~/types/http';
import { createSharedRateLimitStore } from '~/utils/rateLimitStore';
import { ARTIFACT_TYPES } from './handlers';

/** Minimal collection surface used for public artifact gallery entries. */
export interface GalleryCollection {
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

export interface ArtifactGalleryDeps extends ArtifactHandlerDeps {
  gallery: () => GalleryCollection;
  now?: () => Date;
  newId?: () => string;
  redis?: RateLimitRedisClient | null;
  rateLimits?: {
    publish?: { limit?: number; windowMs?: number };
    remix?: { limit?: number; windowMs?: number };
  };
}

export interface ArtifactGalleryHandlers {
  publish: (req: ServerRequest, res: Response) => Promise<Response>;
  unpublish: (req: ServerRequest, res: Response) => Promise<Response>;
  listGallery: (req: ServerRequest, res: Response) => Promise<Response>;
  getGalleryItem: (req: ServerRequest, res: Response) => Promise<Response>;
  remix: (req: ServerRequest, res: Response) => Promise<Response>;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function artifactTypeOf(value: unknown): ArtifactType {
  const raw = asString(value);
  return (ARTIFACT_TYPES as readonly string[]).includes(raw) ? (raw as ArtifactType) : 'document';
}

function tenantOf(req: ServerRequest): string | null {
  const tenantId =
    (req as { tenantId?: unknown }).tenantId ??
    (req.user as { tenantId?: unknown } | undefined)?.tenantId;
  return typeof tenantId === 'string' && tenantId.length > 0 ? tenantId : null;
}

function visibleToTenant(tenantId: unknown, requestTenant: string | null): boolean {
  if (tenantId == null || tenantId === '') {
    return true;
  }
  return tenantId === requestTenant;
}

function galleryView(doc: Record<string, unknown>, includeContent: boolean) {
  const content = asString(doc.content);
  return {
    id: asString(doc._id),
    artifactId: asString(doc.artifactId),
    title: asString(doc.title),
    type: asString(doc.type) || 'document',
    language: asString(doc.language) || null,
    authorName: asString(doc.authorName),
    authorId: asString(doc.userId),
    remixes: asNumber(doc.remixes),
    publishedAt: doc.publishedAt ?? null,
    ...(includeContent ? { content } : { preview: content.slice(0, 280) }),
  };
}

/**
 * Public artifact gallery: publish a snapshot of an owned artifact's latest
 * revision, browse gallery entries scoped to the caller's tenant, and remix
 * (fork) an entry into a new artifact owned by the caller.
 */
export function createArtifactGalleryHandlers(deps: ArtifactGalleryDeps): ArtifactGalleryHandlers {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => randomUUID());
  const limiters: Record<'publish' | 'remix', SharedRateLimiter> = {
    publish: createSharedRateLimitStore({
      limit: deps.rateLimits?.publish?.limit ?? 20,
      windowMs: deps.rateLimits?.publish?.windowMs ?? 60_000,
      prefix: 'artifacts:gallery:publish',
      redis: deps.redis ?? null,
      logger,
    }),
    remix: createSharedRateLimitStore({
      limit: deps.rateLimits?.remix?.limit ?? 30,
      windowMs: deps.rateLimits?.remix?.windowMs ?? 60_000,
      prefix: 'artifacts:gallery:remix',
      redis: deps.redis ?? null,
      logger,
    }),
  };

  async function checkRateLimit(
    req: ServerRequest,
    res: Response,
    scope: 'publish' | 'remix',
  ): Promise<Response | null> {
    const userId = req.user?.id ?? 'anonymous';
    const key = `${tenantOf(req) ?? 'global'}:${userId}:${scope}`;
    const decision = await limiters[scope].check(key);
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

  async function ownedArtifact(req: ServerRequest) {
    const userId = req.user?.id ?? '';
    const id = asString((req.params as Record<string, unknown> | undefined)?.id);
    if (!userId) return { error: 401 as const };
    const artifact = await deps.getArtifact(userId, id);
    return artifact ? { artifact, userId } : { error: 404 as const };
  }

  async function publish(req: ServerRequest, res: Response): Promise<Response> {
    try {
      const limited = await checkRateLimit(req, res, 'publish');
      if (limited) return limited;
      const owned = await ownedArtifact(req);
      if ('error' in owned) {
        return res
          .status(owned.error === 401 ? 401 : 404)
          .json({ error: owned.error === 401 ? 'Unauthorized' : 'Artifact not found' });
      }
      const { artifact, userId } = owned;
      const latest = await deps.getLatestArtifactVersion(String(artifact._id));
      if (!latest) {
        return res.status(404).json({ error: 'Artifact has no revision to publish' });
      }
      const timestamp = now().toISOString();
      const existing = await deps.gallery().findOne({ artifactId: String(artifact._id), userId });
      const user = req.user as { name?: string; username?: string } | undefined;
      if (existing) {
        await deps.gallery().updateOne(
          { _id: asString(existing._id) },
          {
            $set: {
              title: artifact.title,
              type: artifact.type,
              content: latest.content,
              language: latest.language ?? null,
              version: latest.version,
              tenantId: tenantOf(req),
              publishedAt: timestamp,
              updatedAt: timestamp,
            },
          },
        );
        const updated = await deps.gallery().findOne({ _id: asString(existing._id) });
        return res.status(200).json({ entry: galleryView(updated ?? existing, true) });
      }
      const doc = {
        _id: newId(),
        artifactId: String(artifact._id),
        userId,
        authorName: user?.name ?? user?.username ?? '',
        tenantId: tenantOf(req),
        title: artifact.title,
        type: artifact.type,
        content: latest.content,
        language: latest.language ?? null,
        version: latest.version,
        remixes: 0,
        publishedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await deps.gallery().insertOne(doc);
      return res.status(201).json({ entry: galleryView(doc, true) });
    } catch (error) {
      logger.error('[Artifacts] Failed to publish artifact:', error);
      return res.status(500).json({ error: 'Failed to publish artifact' });
    }
  }

  async function unpublish(req: ServerRequest, res: Response): Promise<Response> {
    try {
      const owned = await ownedArtifact(req);
      if ('error' in owned) {
        return res
          .status(owned.error === 401 ? 401 : 404)
          .json({ error: owned.error === 401 ? 'Unauthorized' : 'Artifact not found' });
      }
      const result = await deps
        .gallery()
        .deleteOne({ artifactId: String(owned.artifact._id), userId: owned.userId });
      return res.json({ unpublished: true, result });
    } catch (error) {
      logger.error('[Artifacts] Failed to unpublish artifact:', error);
      return res.status(500).json({ error: 'Failed to unpublish artifact' });
    }
  }

  async function listGallery(req: ServerRequest, res: Response): Promise<Response> {
    try {
      const query = (req.query ?? {}) as Record<string, unknown>;
      const search = asString(query.search).trim().toLowerCase();
      const type = asString(query.type).trim();
      const requestTenant = tenantOf(req);
      const rows = await deps.gallery().find({}).toArray();
      const items = rows
        .filter((row) => visibleToTenant(row.tenantId, requestTenant))
        .filter((row) => (type ? asString(row.type) === type : true))
        .filter((row) => (search ? asString(row.title).toLowerCase().includes(search) : true))
        .sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')))
        .map((row) => galleryView(row, false));
      return res.json({ items });
    } catch (error) {
      logger.error('[Artifacts] Failed to list gallery:', error);
      return res.status(500).json({ error: 'Failed to list gallery' });
    }
  }

  async function getGalleryItem(req: ServerRequest, res: Response): Promise<Response> {
    try {
      const entryId = asString((req.params as Record<string, unknown> | undefined)?.entryId);
      const entry = await deps.gallery().findOne({ _id: entryId });
      if (!entry || !visibleToTenant(entry.tenantId, tenantOf(req))) {
        return res.status(404).json({ error: 'Gallery entry not found' });
      }
      return res.json({ entry: galleryView(entry, true) });
    } catch (error) {
      logger.error('[Artifacts] Failed to read gallery entry:', error);
      return res.status(500).json({ error: 'Failed to read gallery entry' });
    }
  }

  async function remix(req: ServerRequest, res: Response): Promise<Response> {
    try {
      const limited = await checkRateLimit(req, res, 'remix');
      if (limited) return limited;
      const userId = req.user?.id ?? '';
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const entryId = asString((req.params as Record<string, unknown> | undefined)?.entryId);
      const entry = await deps.gallery().findOne({ _id: entryId });
      if (!entry || !visibleToTenant(entry.tenantId, tenantOf(req))) {
        return res.status(404).json({ error: 'Gallery entry not found' });
      }
      const requestedTitle = asString(req.body?.title).trim();
      const title = (requestedTitle || `${asString(entry.title)} (remix)`).slice(0, 200);
      const created = await deps.createArtifact({
        title,
        type: artifactTypeOf(entry.type),
        user: userId,
      });
      const version = await deps.createArtifactVersion({
        artifactId: String(created._id),
        createdBy: userId,
        content: asString(entry.content),
        ...(asString(entry.language) ? { language: asString(entry.language) } : {}),
      });
      await deps.gallery().updateOne({ _id: entryId }, { $inc: { remixes: 1 } });
      return res.status(201).json({
        artifact: {
          id: String(created._id),
          title,
          type: artifactTypeOf(entry.type),
          conversationId: created.conversationId ?? null,
          currentVersion: version.version,
          metadata: created.metadata ?? null,
          createdAt: created.createdAt ?? null,
          updatedAt: created.updatedAt ?? null,
        },
        version: {
          id: String(version._id),
          artifactId: String(version.artifactId),
          version: version.version,
          content: version.content,
          language: version.language ?? null,
          createdBy: String(version.createdBy),
          createdAt: version.createdAt ?? null,
        },
        remixedFrom: entryId,
      });
    } catch (error) {
      logger.error('[Artifacts] Failed to remix gallery entry:', error);
      return res.status(500).json({ error: 'Failed to remix gallery entry' });
    }
  }

  return { publish, unpublish, listGallery, getGalleryItem, remix };
}
