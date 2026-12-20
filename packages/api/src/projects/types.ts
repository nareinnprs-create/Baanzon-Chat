import type { ChatProjectSortBy, ChatProjectSortDirection } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { WorkspaceAccessGuard } from '../workspaces/types';

/**
 * Storage-shaped project row. Kept Mongoose-free and declared here rather than
 * imported from `packages/data-schemas`, so this module never carries
 * `Types.ObjectId` / `Document` in an exported signature and its contract does
 * not track the storage build: ids are `unknown`, dates are `Date | string`,
 * and the injected data-schemas methods return values structurally compatible
 * with this.
 */
export interface ChatProjectRecord {
  _id?: unknown;
  name: string;
  description?: string;
  /** Standing instructions new chats in this project inherit. */
  instructions?: string;
  /** Pinned projects sort first in the project list. */
  pinned?: boolean;
  /** Knowledge collection ids linked to this project. */
  knowledgeCollectionIds?: string[];
  /** File ids linked to this project. */
  fileIds?: string[];
  user?: string;
  conversationCount?: number;
  lastConversationAt?: Date | string | null;
  lastConversationId?: string | null;
  decisions?: Array<{ _id?: unknown; text: string; decidedAt?: Date | string }>;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  /** Workspace the project belongs to; absent on projects created before scoping. */
  workspaceId?: string;
  tenantId?: string;
  isArchived?: boolean;
  archivedAt?: Date | string | null;
  /** Users the owner shared the project with; `user` stays the owner. */
  members?: Array<{ userId: string; role: 'viewer' | 'editor'; addedAt?: Date | string }>;
}

/**
 * Wire shape returned by the project API. Field-for-field the storage row —
 * `_id` included, since the client keys its project cache on it — with the
 * workspace normalized to a trimmed string or nothing, so adding `workspaceId`
 * to the document is the only difference a caller sees.
 */
export type ChatProjectDTO = ChatProjectRecord;

/** A page of projects plus the cursor for the next one. */
export interface ChatProjectListResult {
  projects: ChatProjectRecord[];
  nextCursor?: string | null;
}

/**
 * `GET /api/projects` options. `workspaceId` scopes the read to one workspace:
 * it is pushed down so storage filters before paginating, and re-checked on
 * every row the handler serializes.
 */
export interface ListChatProjectsQuery {
  cursor?: string | null;
  limit?: number;
  sortBy?: ChatProjectSortBy;
  sortDirection?: ChatProjectSortDirection;
  search?: string;
  workspaceId?: string;
  /** Include archived projects; the default hides them. */
  includeArchived?: boolean;
}

/** `POST /api/projects` body. `workspaceId` is optional: omitted means unscoped. */
export interface ProjectCreateInput {
  name: string;
  description?: string;
  instructions?: string;
  pinned?: boolean;
  knowledgeCollectionIds?: string[];
  fileIds?: string[];
  workspaceId?: string;
}

/** `PATCH /api/projects/:projectId` body; a missing key leaves the field alone. */
export interface ProjectUpdateInput {
  name?: string;
  description?: string;
  instructions?: string;
  pinned?: boolean;
  knowledgeCollectionIds?: string[];
  fileIds?: string[];
  /** A string moves the project; `null` detaches it (storage `$unset`s the field). */
  workspaceId?: string | null;
  /** Files the project away without deleting it or its chats. */
  isArchived?: boolean;
}

export interface ProjectDeleteResult {
  deletedCount: number;
  modifiedCount?: number;
}

/**
 * The conversation assignment result, forwarded verbatim. The conversation
 * document is a Mongoose document, so it stays `unknown` here rather than
 * dragging the storage types across the module boundary.
 */
export type ProjectAssignment = Record<string, unknown>;

/**
 * The subset of `packages/data-schemas` chat-project methods the handlers
 * depend on. Every call is scoped to the authenticated user inside storage;
 * `workspaceId` narrows that further.
 */
export interface ProjectDataSource {
  listChatProjects(user: string, query?: ListChatProjectsQuery): Promise<ChatProjectListResult>;
  createChatProject(user: string, input: ProjectCreateInput): Promise<ChatProjectRecord>;
  getChatProject(user: string, projectId: string): Promise<ChatProjectRecord | null>;
  updateChatProject(
    user: string,
    projectId: string,
    input: ProjectUpdateInput,
  ): Promise<ChatProjectRecord | null>;
  deleteChatProject(user: string, projectId: string): Promise<ProjectDeleteResult>;
  addProjectDecision(
    user: string,
    projectId: string,
    text: string,
  ): Promise<ChatProjectRecord | null>;
  removeProjectDecision(
    user: string,
    projectId: string,
    decisionId: string,
  ): Promise<ChatProjectRecord | null>;
  assignConversationToProject(
    user: string,
    conversationId: string,
    projectId: string | null,
  ): Promise<ProjectAssignment | null>;
  /**
   * The workspace authority check the mount site wires. Its absence denies:
   * the workspace checks here validate only a value's shape, never the
   * caller's membership, so no wired guard must fail closed.
   */
  assertWorkspaceAccess?: WorkspaceAccessGuard;
  /** Owner only: add or update a member (re-adding changes the role). */
  addChatProjectMember?(
    owner: string,
    projectId: string,
    memberId: string,
    role?: 'viewer' | 'editor',
  ): Promise<ChatProjectRecord | null>;
  /** Owner only: revoke a member's access. */
  removeChatProjectMember?(
    owner: string,
    projectId: string,
    memberId: string,
  ): Promise<ChatProjectRecord | null>;
  /** Resolve a member by email or username. */
  findUserByEmailOrUsername?(
    query: string,
  ): Promise<{ id: string; name?: string; email?: string } | null>;
  /** Resolve a member's display name for the members list. */
  findUserById?(userId: string): Promise<{ id: string; name?: string; email?: string } | null>;
}

export interface ProjectRequestUser {
  id: string;
  _id?: {
    toString(): string;
  };
}

export interface ProjectRequest extends Request {
  user?: ProjectRequestUser;
}

export interface ProjectHandlers {
  listProjects: (req: ProjectRequest, res: Response) => Promise<Response>;
  createProject: (req: ProjectRequest, res: Response) => Promise<Response>;
  assignConversationToProject: (req: ProjectRequest, res: Response) => Promise<Response>;
  getProject: (req: ProjectRequest, res: Response) => Promise<Response>;
  updateProject: (req: ProjectRequest, res: Response) => Promise<Response>;
  addDecision: (req: ProjectRequest, res: Response) => Promise<Response>;
  removeDecision: (req: ProjectRequest, res: Response) => Promise<Response>;
  listMembers: (req: ProjectRequest, res: Response) => Promise<Response>;
  addMember: (req: ProjectRequest, res: Response) => Promise<Response>;
  removeMember: (req: ProjectRequest, res: Response) => Promise<Response>;
  deleteProject: (req: ProjectRequest, res: Response) => Promise<Response>;
}
