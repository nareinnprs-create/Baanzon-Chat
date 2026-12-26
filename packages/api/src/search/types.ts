import type { TSearchAllRecord } from 'librechat-data-provider';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';

/** The wire record for one search hit (`packages/api` keeps it alias-identical). */
export type SearchRecord = TSearchAllRecord;

/**
 * Storage-shaped conversation hit; `packages/api` never carries Mongoose types
 * in its exported signatures (see the workspace-boundary policy in AGENTS.md).
 */
export interface SearchConversationRow {
  conversationId: string;
  title: string;
  updatedAt?: Date | null;
}

/** Storage-shaped project hit, mirroring `ChatProjectTitleHit`. */
export interface SearchProjectRow {
  id: string;
  name: string;
  lastConversationAt?: Date | null;
}

/** Storage-shaped file hit from `searchFilesByFilename`. */
export interface SearchFileRow {
  id: string;
  filename: string;
  conversationId?: string | null;
  updatedAt?: string | Date | null;
}

/** Storage-shaped artifact hit from `searchArtifactsByTitle`. */
export interface SearchArtifactRow {
  id: string;
  title: string;
  updatedAt?: string | Date | null;
}

/** Storage-shaped memory hit from `searchMemoriesByKeyOrValue`. */
export interface SearchMemoryRow {
  id: string;
  key: string;
  value: string;
  updatedAt?: string | Date | null;
}

/** The data-schemas search methods the handlers depend on (DI-injected). */
export interface SearchStore {
  searchConversationsByTitle(
    user: string,
    query: string,
    limit?: number,
  ): Promise<SearchConversationRow[]>;
  searchChatProjectsByTitle(
    user: string,
    query: string,
    limit?: number,
  ): Promise<SearchProjectRow[]>;
  /** Optional so existing wiring/tests keep working until the route injects it. */
  searchMemoriesByKeyOrValue?(
    user: string,
    query: string,
    limit?: number,
  ): Promise<SearchMemoryRow[]>;
  searchFilesByFilename?(user: string, query: string, limit?: number): Promise<SearchFileRow[]>;
  searchArtifactsByTitle?(
    user: string,
    query: string,
    limit?: number,
  ): Promise<SearchArtifactRow[]>;
}

/**
 * Optional Meilisearch-backed conversation search. Returning `null` (or
 * throwing) tells the handler to fall back to the store's bounded regex path.
 */
export type SearchConversationsFullTextFn = (
  user: string,
  query: string,
  limit: number,
) => Promise<SearchConversationRow[] | null>;

export interface SearchHandlersDeps {
  store: SearchStore;
  searchConversationsFullText?: SearchConversationsFullTextFn | null;
}

export interface SearchHandlers {
  /** `GET /api/search/all?q=&limit=`: bounded cross-entity hits for the palette. */
  searchAll: (req: ServerRequest, res: Response) => Promise<Response>;
}
