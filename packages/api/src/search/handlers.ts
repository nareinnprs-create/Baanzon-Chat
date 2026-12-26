import { logger } from '@librechat/data-schemas';
import {
  CROSS_ENTITY_SEARCH_DEFAULT_LIMIT,
  CROSS_ENTITY_SEARCH_MAX_LIMIT,
  CROSS_ENTITY_SEARCH_MAX_QUERY_LENGTH,
  crossEntitySearchConfigSchema,
  type TSearchAllRecord,
  type TSearchAllResponse,
} from 'librechat-data-provider';
import type { Response } from 'express';
import type { SearchHandlers, SearchHandlersDeps, SearchRecord } from './types';
import type { ServerRequest } from '~/types/http';

const AUTH_REQUIRED = 'Authentication required';
const QUERY_TOO_LONG = 'Search query too long';
const SEARCH_FAILED = 'Error searching';

/**
 * Cross-entity search handlers for the Command Palette. The injected store does
 * the work (both entities are user-scoped at the data-schemas layer), inputs
 * are validated before the store is touched, and every lever is bounded.
 *
 * Scoping edge: `requireJwtAuth` on the route makes `req.user` the only scope —
 * both store methods narrow to that user's own rows via their existing user
 * index; a workspace member's peers' chats/projects are deliberately not in the
 * palette (cross-member geography lives in the workspace and project browsers).
 */
export function createSearchHandlers(deps: SearchHandlersDeps): SearchHandlers {
  const { store, searchConversationsFullText } = deps;

  async function findConversations(
    user: string,
    query: string,
    limit: number,
  ): Promise<SearchRecord[]> {
    if (searchConversationsFullText != null) {
      try {
        const hits = await searchConversationsFullText(user, query, limit);
        if (hits != null) {
          return hits.map<TSearchAllRecord>((hit) => ({
            type: 'conversation',
            id: hit.conversationId,
            title: hit.title,
            updatedAt: hit.updatedAt ? new Date(hit.updatedAt).toISOString() : null,
            href: `/c/${encodeURIComponent(hit.conversationId)}`,
          }));
        }
      } catch (error) {
        logger.warn(
          '[searchAll] Full-text conversation search failed, falling back to bounded regex',
          error,
        );
      }
    }
    const hits = await store.searchConversationsByTitle(user, query, limit);
    return hits.map<TSearchAllRecord>((hit) => ({
      type: 'conversation',
      id: hit.conversationId,
      title: hit.title,
      updatedAt: hit.updatedAt ? new Date(hit.updatedAt).toISOString() : null,
      href: `/c/${encodeURIComponent(hit.conversationId)}`,
    }));
  }

  async function searchAll(req: ServerRequest, res: Response): Promise<Response> {
    const user = req.user?._id?.toString() ?? req.user?.id;
    if (!user) {
      /** Defense in depth for direct reuse; the route carries requireJwtAuth. */
      return res.status(401).json({ error: AUTH_REQUIRED });
    }

    /** Per-deploy default budget when the client sends no `?limit` lever. */
    let defaultLimit = CROSS_ENTITY_SEARCH_DEFAULT_LIMIT;
    const rawLever = req.config?.config?.crossEntitySearch;
    if (rawLever != null) {
      const parsed = crossEntitySearchConfigSchema.safeParse(rawLever);
      if (parsed.success) {
        defaultLimit = parsed.data.limit;
      }
    }

    const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
    const query = rawQuery.trim();
    if (!query) {
      return res.status(200).json({ results: [] });
    }
    if (query.length > CROSS_ENTITY_SEARCH_MAX_QUERY_LENGTH) {
      return res.status(400).json({ error: QUERY_TOO_LONG });
    }

    let limit = defaultLimit;
    const rawLimit = parseInt(String(req.query.limit ?? ''), 10);
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      limit = Math.min(rawLimit, CROSS_ENTITY_SEARCH_MAX_LIMIT);
    }

    try {
      /**
       * One promise per entity, each capped at `limit`; the merged list is
       * freshly-activity-first, so the palette shows the most recently touched
       * hits without either entity starving the other.
       */
      const [conversations, projects, memories, files, artifacts] = await Promise.all([
        findConversations(user, query, limit),
        store.searchChatProjectsByTitle(user, query, limit),
        store.searchMemoriesByKeyOrValue
          ? store.searchMemoriesByKeyOrValue(user, query, limit)
          : Promise.resolve([]),
        store.searchFilesByFilename
          ? store.searchFilesByFilename(user, query, limit)
          : Promise.resolve([]),
        store.searchArtifactsByTitle
          ? store.searchArtifactsByTitle(user, query, limit)
          : Promise.resolve([]),
      ]);
      const rows: SearchRecord[] = [
        ...conversations,
        ...projects.map<TSearchAllRecord>((hit) => ({
          type: 'project',
          id: hit.id,
          title: hit.name,
          updatedAt: hit.lastConversationAt ? new Date(hit.lastConversationAt).toISOString() : null,
          href: `/projects/${hit.id}`,
        })),
        ...memories.map<TSearchAllRecord>((hit) => ({
          type: 'memory',
          id: hit.id,
          title: hit.key ? `${hit.key}: ${hit.value}` : hit.value,
          updatedAt: hit.updatedAt ? new Date(hit.updatedAt).toISOString() : null,
          href: '/library?tab=memories',
        })),
        ...files.map<TSearchAllRecord>((hit) => ({
          type: 'file',
          id: hit.id,
          title: hit.filename,
          updatedAt: hit.updatedAt ? new Date(hit.updatedAt).toISOString() : null,
          href: hit.conversationId
            ? `/c/${encodeURIComponent(hit.conversationId)}`
            : `/files?fileId=${encodeURIComponent(hit.id)}`,
        })),
        ...artifacts.map<TSearchAllRecord>((hit) => ({
          type: 'artifact',
          id: hit.id,
          title: hit.title,
          updatedAt: hit.updatedAt ? new Date(hit.updatedAt).toISOString() : null,
          href: `/canvas?artifactId=${encodeURIComponent(hit.id)}`,
        })),
      ];
      const results = rows.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
      const response: TSearchAllResponse = { results };
      return res.status(200).json(response);
    } catch (error) {
      logger.error('[searchAll] Error searching', error);
      return res.status(500).json({ error: SEARCH_FAILED });
    }
  }

  return { searchAll };
}
