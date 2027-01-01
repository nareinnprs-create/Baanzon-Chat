import { randomUUID } from 'crypto';
import { isValidMemoryKey } from '@librechat/data-schemas';
import type {
  ChatFirstActionContext,
  ChatFirstActionHandler,
  ChatFirstActionHandlerMap,
  ChatFirstActionResult,
} from './types';
import { computeNextRunAt, isValidCronExpression, isValidTimezone } from '../../schedules/cadence';
import { hashSharePassword } from '../../shared-links/password';
import { createRagRuntime } from '../../rag/runtime';
import { RAG_DEFAULTS } from '../../rag/config';

const MAX_EXPORT_CHARS = 100_000;
const MAX_SHARE_EXPIRY_HOURS = 24 * 365;

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const clampLimit = (value: unknown, fallback = 20, max = 100): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : fallback;
};

const ok = (
  title: string,
  summary: string,
  data: Record<string, unknown>,
  url: string,
  extra: Partial<ChatFirstActionResult> = {},
): ChatFirstActionResult => ({ ok: true, title, summary, data, url, ...extra });

const fail = (code: string, summary: string, url?: string): ChatFirstActionResult => ({
  ok: false,
  code,
  summary,
  ...(url ? { url } : {}),
});

const NOT_CONFIGURED = (what: string, url?: string) =>
  fail('NOT_CONFIGURED', `${what} is not configured on this deployment.`, url);

const idOf = (record: any): string => String(record?._id ?? record?.id ?? record?.file_id ?? '');

const roleOf = (ctx: ChatFirstActionContext): string | undefined => {
  const user = (ctx.req as any)?.user;
  return typeof user?.role === 'string' ? user.role : undefined;
};

export function createCoreContentActionHandlers(deps: {
  db: any;
  services?: Record<string, any>;
}): ChatFirstActionHandlerMap {
  const db = deps.db ?? {};
  const services = deps.services ?? {};

  const projectUrl = '/projects';
  const knowledgeUrl = '/knowledge';
  const promptsUrl = '/prompts';
  const bookmarksUrl = '/bookmarks';
  const memoriesUrl = '/memories';
  const schedulesUrl = '/schedules';
  const shareUrl = '/share';
  const filesUrl = '/files';
  const notificationsUrl = '/notifications';
  const exportUrl = '/export';

  // ---------------------------------------------------------------------------
  // Projects
  // ---------------------------------------------------------------------------
  const projects: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;

    const requireOwnedProject = async (projectId: string) => {
      if (typeof db.getChatProject !== 'function') {
        return { error: NOT_CONFIGURED('Projects', projectUrl) };
      }
      const project = await db.getChatProject(userId, projectId);
      if (!project) {
        return { error: fail('NOT_FOUND', 'Project not found.', projectUrl) };
      }
      return { project };
    };

    switch (action) {
      case 'list': {
        if (typeof db.listChatProjects !== 'function') {
          return NOT_CONFIGURED('Projects', projectUrl);
        }
        const result = await db.listChatProjects(userId, {
          limit: clampLimit(input.limit, 20, 100),
          ...(str(input.search) ? { search: str(input.search) } : {}),
          ...(input.includeArchived === true ? { includeArchived: true } : {}),
        });
        const list = Array.isArray(result?.projects) ? result.projects : [];
        return ok(
          'Projects',
          `Found ${list.length} project(s).`,
          {
            projects: list.map((project: any) => ({
              projectId: idOf(project),
              id: idOf(project),
              name: project.name,
              description: project.description ?? '',
              conversationCount: project.conversationCount ?? 0,
              isArchived: project.isArchived === true,
            })),
            nextCursor: result?.nextCursor ?? null,
          },
          projectUrl,
        );
      }
      case 'create': {
        const name = str(input.name);
        if (!name) {
          return fail('VALIDATION', 'name is required.', projectUrl);
        }
        if (typeof db.createChatProject !== 'function') {
          return NOT_CONFIGURED('Projects', projectUrl);
        }
        const project = await db.createChatProject(userId, {
          name,
          description: typeof input.description === 'string' ? input.description : '',
        });
        const projectId = idOf(project);
        return ok(
          'Project created',
          `Created project "${name}".`,
          { projectId, project },
          projectUrl,
        );
      }
      case 'get': {
        const projectId = str(input.projectId);
        if (!projectId) {
          return fail('VALIDATION', 'projectId is required.', projectUrl);
        }
        const owned = await requireOwnedProject(projectId);
        if (owned.error) {
          return owned.error;
        }
        return ok(
          owned.project.name ?? 'Project',
          `Loaded project "${owned.project.name ?? projectId}".`,
          { projectId, project: owned.project },
          projectUrl,
        );
      }
      case 'update': {
        const projectId = str(input.projectId);
        if (!projectId) {
          return fail('VALIDATION', 'projectId is required.', projectUrl);
        }
        const owned = await requireOwnedProject(projectId);
        if (owned.error) {
          return owned.error;
        }
        const rawPatch = asRecord(input.patch) ?? input;
        const allowed = [
          'name',
          'description',
          'isArchived',
          'instructions',
          'pinned',
          'knowledgeCollectionIds',
          'fileIds',
          'workspaceId',
        ];
        const patch: Record<string, unknown> = {};
        for (const key of allowed) {
          if (rawPatch[key] !== undefined && !(rawPatch === input && key === 'projectId')) {
            patch[key] = rawPatch[key];
          }
        }
        if (patch.name !== undefined) {
          const name = str(patch.name);
          if (!name) {
            return fail('VALIDATION', 'name must be a non-empty string.', projectUrl);
          }
          patch.name = name;
        }
        if (patch.description !== undefined && typeof patch.description !== 'string') {
          patch.description = '';
        }
        if (patch.isArchived !== undefined) {
          patch.isArchived = patch.isArchived === true;
        }
        if (patch.workspaceId !== undefined && patch.workspaceId !== null) {
          const workspaceId = str(patch.workspaceId);
          if (!workspaceId) {
            return fail('VALIDATION', 'workspaceId must be a string or null.', projectUrl);
          }
          const assertAccess = services.assertWorkspaceAccess;
          if (typeof assertAccess !== 'function') {
            return fail('FORBIDDEN', 'Insufficient workspace permissions.', projectUrl);
          }
          try {
            await assertAccess(workspaceId, userId);
          } catch {
            return fail('FORBIDDEN', 'Insufficient workspace permissions.', projectUrl);
          }
          patch.workspaceId = workspaceId;
        }
        if (Object.keys(patch).length === 0) {
          return fail('VALIDATION', 'No project fields to update.', projectUrl);
        }
        if (typeof db.updateChatProject !== 'function') {
          return NOT_CONFIGURED('Projects', projectUrl);
        }
        const project = await db.updateChatProject(userId, projectId, patch);
        if (!project) {
          return fail('NOT_FOUND', 'Project not found.', projectUrl);
        }
        return ok(
          'Project updated',
          `Updated project "${project.name ?? projectId}".`,
          { projectId, project },
          projectUrl,
        );
      }
      case 'assign_conversation': {
        const projectId = str(input.projectId);
        const conversationId = str(input.conversationId);
        if (!projectId || !conversationId) {
          return fail('VALIDATION', 'projectId and conversationId are required.', projectUrl);
        }
        const owned = await requireOwnedProject(projectId);
        if (owned.error) {
          return owned.error;
        }
        if (typeof db.assignConversationToProject !== 'function') {
          return NOT_CONFIGURED('Projects', projectUrl);
        }
        try {
          const result = await db.assignConversationToProject(userId, conversationId, projectId);
          if (!result) {
            return fail('NOT_FOUND', 'Conversation not found.', projectUrl);
          }
          return ok(
            'Conversation assigned',
            `Assigned conversation to project "${owned.project.name ?? projectId}".`,
            { projectId, conversationId, result },
            projectUrl,
          );
        } catch (error) {
          if (error instanceof Error && error.message === 'Project not found') {
            return fail('NOT_FOUND', 'Project not found.', projectUrl);
          }
          throw error;
        }
      }
      case 'add_decision': {
        const projectId = str(input.projectId);
        const text = str(input.text);
        if (!projectId || !text) {
          return fail('VALIDATION', 'projectId and text are required.', projectUrl);
        }
        const owned = await requireOwnedProject(projectId);
        if (owned.error) {
          return owned.error;
        }
        if (typeof db.addProjectDecision !== 'function') {
          return NOT_CONFIGURED('Projects', projectUrl);
        }
        const project = await db.addProjectDecision(userId, projectId, text);
        if (!project) {
          return fail('NOT_FOUND', 'Project not found.', projectUrl);
        }
        return ok(
          'Decision added',
          `Added decision to project "${project.name ?? projectId}".`,
          { projectId, project },
          projectUrl,
        );
      }
      case 'delete': {
        const projectId = str(input.projectId);
        if (!projectId) {
          return fail('VALIDATION', 'projectId is required.', projectUrl);
        }
        const owned = await requireOwnedProject(projectId);
        if (owned.error) {
          return owned.error;
        }
        if (typeof db.deleteChatProject !== 'function') {
          return NOT_CONFIGURED('Projects', projectUrl);
        }
        const result = await db.deleteChatProject(userId, projectId);
        if (!result?.deletedCount) {
          return fail('NOT_FOUND', 'Project not found.', projectUrl);
        }
        return ok(
          'Project deleted',
          `Deleted project "${owned.project.name ?? projectId}".`,
          { projectId, deleted: true },
          projectUrl,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, projectUrl);
    }
  };

  // ---------------------------------------------------------------------------
  // Knowledge
  // ---------------------------------------------------------------------------
  let runtimeHandlers: any;
  const getRagHandlers = (): any => {
    if (services.ragHandlers) {
      return services.ragHandlers;
    }
    if (services.ragRuntime?.domainHandlers) {
      return services.ragRuntime.domainHandlers;
    }
    if (services.vectorStore && typeof db.createKnowledgeCollection === 'function') {
      if (!runtimeHandlers) {
        runtimeHandlers = createRagRuntime({
          knowledgeMethods: db,
          vectorStore: services.vectorStore,
          ...(services.ragSemantic ? { semantic: services.ragSemantic } : {}),
          ...(services.ragEmbedder ? { embedder: services.ragEmbedder } : {}),
          ...(services.ragReranker ? { reranker: services.ragReranker } : {}),
        }).domainHandlers;
      }
      return runtimeHandlers;
    }
    return null;
  };

  const ragError = (result: any): ChatFirstActionResult => {
    const status = Number(result?.status) || 500;
    const code =
      status === 404
        ? 'NOT_FOUND'
        : status === 403
          ? 'FORBIDDEN'
          : status === 503
            ? 'NOT_CONFIGURED'
            : 'VALIDATION';
    return fail(code, String(result?.message || 'Knowledge request failed.'), knowledgeUrl);
  };

  const knowledge: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = knowledgeUrl;

    if (services.ragRuntime?.disabled === true || services.ragDisabled === true) {
      return fail('NOT_CONFIGURED', 'Knowledge retrieval is disabled on this deployment.', url);
    }

    const handlers = getRagHandlers();
    const actor = roleOf(ctx) ? { role: roleOf(ctx) } : undefined;

    switch (action) {
      case 'list': {
        if (handlers) {
          const result = await handlers.listCollections(userId);
          if (!result?.ok) {
            return ragError(result);
          }
          const collections = result.data?.collections ?? [];
          return ok(
            'Knowledge collections',
            `Found ${collections.length} collection(s).`,
            {
              collections,
              total: result.data?.total ?? collections.length,
              hasMore: result.data?.hasMore === true,
              capacity: result.data?.capacity ?? null,
            },
            url,
          );
        }
        if (typeof db.listKnowledgeCollections !== 'function') {
          return NOT_CONFIGURED('Knowledge collections', url);
        }
        const collections = await db.listKnowledgeCollections(userId);
        const list = Array.isArray(collections) ? collections : [];
        const total =
          typeof db.countKnowledgeCollections === 'function'
            ? await db.countKnowledgeCollections(userId)
            : list.length;
        return ok(
          'Knowledge collections',
          `Found ${list.length} collection(s).`,
          { collections: list, total, hasMore: total > list.length },
          url,
        );
      }
      case 'create': {
        const name = str(input.name);
        const length = [...name].length;
        if (length === 0 || length > 64) {
          return fail('VALIDATION', 'Collection name must be 1..64 characters.', url);
        }
        const description = typeof input.description === 'string' ? input.description : undefined;
        if (handlers) {
          const result = await handlers.createCollection(
            {
              userId,
              name,
              ...(description !== undefined ? { description } : {}),
              ...(str(input.scope) ? { scope: str(input.scope) } : {}),
            },
            actor,
          );
          if (!result?.ok) {
            return ragError(result);
          }
          const collection = result.data;
          return ok(
            'Knowledge collection created',
            `Created collection "${collection?.name ?? name}".`,
            { collectionId: collection?.id ?? '', collection },
            url,
          );
        }
        if (typeof db.createKnowledgeCollection !== 'function') {
          return NOT_CONFIGURED('Knowledge collections', url);
        }
        const scope = str(input.scope) || 'private';
        if (scope !== 'private') {
          const role = roleOf(ctx);
          if (scope !== 'global' || role !== 'ADMIN') {
            return fail('FORBIDDEN', `Collection scope not permitted: ${scope}`, url);
          }
        }
        const id = randomUUID();
        const collection = await db.createKnowledgeCollection({
          id,
          userId,
          name,
          ...(description !== undefined ? { description } : {}),
          scope,
          chunkSize: RAG_DEFAULTS.chunkSize,
          chunkOverlap: RAG_DEFAULTS.chunkOverlap,
        });
        return ok(
          'Knowledge collection created',
          `Created collection "${collection?.name ?? name}".`,
          { collectionId: collection?.id ?? id, collection },
          url,
        );
      }
      case 'get': {
        const collectionId = str(input.collectionId);
        if (!collectionId) {
          return fail('VALIDATION', 'collectionId is required.', url);
        }
        if (handlers) {
          const result = await handlers.getCollection(userId, collectionId);
          if (!result?.ok) {
            return ragError(result);
          }
          return ok(
            'Knowledge collection',
            `Loaded collection "${result.data?.name ?? collectionId}".`,
            { collectionId, collection: result.data },
            url,
          );
        }
        if (typeof db.getKnowledgeCollection !== 'function') {
          return NOT_CONFIGURED('Knowledge collections', url);
        }
        const collection = await db.getKnowledgeCollection(userId, collectionId);
        if (!collection) {
          return fail('NOT_FOUND', 'Collection not found.', url);
        }
        return ok(
          'Knowledge collection',
          `Loaded collection "${collection.name ?? collectionId}".`,
          { collectionId, collection },
          url,
        );
      }
      case 'add_document': {
        const collectionId = str(input.collectionId);
        if (!collectionId) {
          return fail('VALIDATION', 'collectionId is required.', url);
        }
        let content = str(input.text ?? input.content);
        let source = str(input.source);
        const fileId = str(input.fileId ?? input.file_id);
        if (!content && fileId) {
          if (typeof db.getFiles !== 'function') {
            return NOT_CONFIGURED('Files', url);
          }
          const files = await db.getFiles({ file_id: fileId, user: userId }, null, {
            text: 1,
            file_id: 1,
            filename: 1,
            textFormat: 1,
          });
          const file = Array.isArray(files) ? files[0] : null;
          if (!file) {
            return fail('NOT_FOUND', 'File not found.', url);
          }
          if (typeof file.text !== 'string' || !file.text.trim()) {
            return fail('VALIDATION', 'That file has no extractable text.', url);
          }
          content = file.text;
          source = source || file.filename || fileId;
        }
        if (!content) {
          return fail('VALIDATION', 'text or a file with extractable text is required.', url);
        }
        if (!handlers) {
          return NOT_CONFIGURED(
            'Knowledge indexing (provide services.ragHandlers or services.vectorStore)',
            url,
          );
        }
        const result = await handlers.addDocument({
          userId,
          collectionId,
          content,
          ...(source ? { source } : {}),
          ...(fileId ? { metadata: { fileId } } : {}),
        });
        if (!result?.ok) {
          return ragError(result);
        }
        const doc = result.data ?? {};
        return ok(
          'Document added',
          `Added document to collection (${doc.chunkCount ?? 0} chunk(s)).`,
          {
            collectionId,
            documentId: doc.documentId ?? '',
            chunkCount: doc.chunkCount ?? 0,
            ...(doc.ledgerStale ? { ledgerStale: true } : {}),
            ...(doc.embedding ? { embedding: doc.embedding } : {}),
          },
          url,
        );
      }
      case 'retrieve': {
        const collectionId = str(input.collectionId);
        const query = str(input.query);
        if (!collectionId || !query) {
          return fail('VALIDATION', 'collectionId and query are required.', url);
        }
        if (!handlers) {
          return NOT_CONFIGURED(
            'Knowledge retrieval (provide services.ragHandlers or services.vectorStore)',
            url,
          );
        }
        const result = await handlers.retrieve({
          userId,
          collectionId,
          query,
          ...(input.topK !== undefined ? { topK: clampLimit(input.topK, 6, 20) } : {}),
        });
        if (!result?.ok) {
          return ragError(result);
        }
        const snippets = Array.isArray(result.data) ? result.data : [];
        return ok(
          'Knowledge results',
          `Found ${snippets.length} snippet(s) for "${query}".`,
          { collectionId, query, snippets },
          url,
        );
      }
      case 'delete': {
        const collectionId = str(input.collectionId);
        if (!collectionId) {
          return fail('VALIDATION', 'collectionId is required.', url);
        }
        if (handlers) {
          const result = await handlers.deleteCollection(userId, collectionId);
          if (!result?.ok) {
            return ragError(result);
          }
          return ok(
            'Knowledge collection deleted',
            `Deleted collection ${collectionId}.`,
            { collectionId, deleted: true },
            url,
          );
        }
        if (typeof db.getKnowledgeCollection !== 'function') {
          return NOT_CONFIGURED('Knowledge collections', url);
        }
        const collection = await db.getKnowledgeCollection(userId, collectionId);
        if (!collection) {
          return fail('NOT_FOUND', 'Collection not found.', url);
        }
        if (String(collection.userId) !== userId) {
          return fail('FORBIDDEN', 'Only the owner can delete this collection.', url);
        }
        if (typeof db.deleteKnowledgeCollection !== 'function') {
          return NOT_CONFIGURED('Knowledge collections', url);
        }
        const deleted = await db.deleteKnowledgeCollection(userId, collectionId);
        if (!deleted) {
          return fail('NOT_FOUND', 'Collection not found.', url);
        }
        return ok(
          'Knowledge collection deleted',
          `Deleted collection "${collection.name ?? collectionId}".`,
          { collectionId, deleted: true },
          url,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Prompts
  // ---------------------------------------------------------------------------
  const summarizePromptGroup = (group: any) => ({
    id: idOf(group),
    groupId: idOf(group),
    name: group?.name ?? '',
    description: group?.oneliner ?? group?.description ?? '',
    category: group?.category ?? '',
    author: group?.author ? String(group.author) : undefined,
    usage: group?.numberOfGenerations ?? 0,
  });

  const listAccessiblePromptGroups = async (
    userId: string,
    role: string | undefined,
    limit: number,
  ): Promise<any[] | null> => {
    if (
      typeof db.getPromptGroupAccessContext === 'function' &&
      typeof db.getListPromptGroupsByAccess === 'function'
    ) {
      const access = await db.getPromptGroupAccessContext({ userId, role });
      const accessibleIds = Array.isArray(access?.accessibleIds) ? access.accessibleIds : [];
      const result = await db.getListPromptGroupsByAccess({
        accessibleIds,
        otherParams: {},
        limit,
      });
      return Array.isArray(result?.data) ? result.data : [];
    }
    if (typeof db.getPromptGroups === 'function') {
      const result = await db.getPromptGroups({ author: userId, pageSize: limit });
      return Array.isArray(result?.promptGroups) ? result.promptGroups : [];
    }
    if (typeof db.getAllPromptGroups === 'function') {
      const result = await db.getAllPromptGroups({ author: userId });
      return Array.isArray(result) ? result.slice(0, limit) : [];
    }
    if (typeof db.getPrompts === 'function') {
      const result = await db.getPrompts({ author: userId });
      return Array.isArray(result) ? result.slice(0, limit) : [];
    }
    return null;
  };

  const canAccessPromptGroup = async (
    userId: string,
    role: string | undefined,
    groupId: string,
    group: any,
  ): Promise<boolean> => {
    if (group?.author && String(group.author) === userId) {
      return true;
    }
    if (typeof db.getPromptGroupAccessContext === 'function') {
      const access = await db.getPromptGroupAccessContext({ userId, role });
      return (access?.accessibleIds ?? []).some((id: unknown) => String(id) === groupId);
    }
    return false;
  };

  const prompts: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = promptsUrl;
    const role = roleOf(ctx);

    switch (action) {
      case 'list': {
        const limit = clampLimit(input.limit, 20, 100);
        const groups = await listAccessiblePromptGroups(userId, role, limit);
        if (groups == null) {
          return NOT_CONFIGURED('Prompts', url);
        }
        const mapped = groups.slice(0, limit).map(summarizePromptGroup);
        return ok(
          'Prompts',
          `Found ${mapped.length} prompt group(s).`,
          { promptGroups: mapped, count: mapped.length },
          url,
        );
      }
      case 'save': {
        const name = str(input.name);
        const text = str(input.prompt);
        if (!name || !text) {
          return fail('VALIDATION', 'name and prompt are required.', url);
        }
        if (typeof db.createPromptGroup !== 'function') {
          return NOT_CONFIGURED('Prompts', url);
        }
        const description = str(input.description);
        const category = str(input.category);
        const authorName =
          str((ctx.req as any)?.user?.name) || str((ctx.req as any)?.user?.username) || 'User';
        const result = await db.createPromptGroup({
          prompt: { prompt: text, type: 'text' },
          group: {
            name,
            oneliner: description,
            ...(category ? { category } : {}),
          },
          author: userId,
          authorName,
        });
        const groupId = idOf(result?.group);
        const promptId = idOf(result?.prompt);
        return ok(
          'Prompt saved',
          `Saved prompt "${name}".`,
          {
            groupId,
            promptId,
            name,
            prompt: text,
            description,
            category,
          },
          url,
        );
      }
      case 'use': {
        const promptIdInput = str(input.promptId);
        const nameInput = str(input.name);
        if (!promptIdInput && !nameInput) {
          return fail('VALIDATION', 'promptId or name is required.', url);
        }
        if (typeof db.getPrompt !== 'function' && typeof db.getPrompts !== 'function') {
          return NOT_CONFIGURED('Prompts', url);
        }
        let text = '';
        let promptId = '';
        let groupId = '';
        let groupName = nameInput;

        if (promptIdInput) {
          if (typeof db.getPrompt !== 'function') {
            return NOT_CONFIGURED('Prompts', url);
          }
          const prompt = await db.getPrompt({ _id: promptIdInput });
          if (!prompt || prompt.message) {
            return fail('NOT_FOUND', 'Prompt not found.', url);
          }
          groupId = prompt.groupId ? String(prompt.groupId) : '';
          const group =
            groupId && typeof db.getPromptGroup === 'function'
              ? await db.getPromptGroup({ _id: groupId })
              : null;
          let allowed: boolean;
          if (group || typeof db.getPromptGroupAccessContext === 'function') {
            allowed = await canAccessPromptGroup(userId, role, groupId, group);
          } else {
            allowed = String(prompt.author ?? '') === userId;
          }
          if (!allowed) {
            return fail('FORBIDDEN', 'You do not have access to that prompt.', url);
          }
          promptId = idOf(prompt);
          text = str(prompt.prompt);
          groupName = group?.name ?? groupName;
        } else {
          const groups = await listAccessiblePromptGroups(userId, role, 100);
          const target = (groups ?? []).find(
            (group: any) => str(group?.name).toLowerCase() === nameInput.toLowerCase(),
          );
          if (!target) {
            return fail('NOT_FOUND', `Prompt "${nameInput}" not found.`, url);
          }
          groupId = idOf(target);
          groupName = target.name ?? nameInput;
          if (typeof target.productionPrompt?.prompt === 'string') {
            text = target.productionPrompt.prompt;
          } else if (target.productionId && typeof db.getPrompt === 'function') {
            const production = await db.getPrompt({ _id: String(target.productionId) });
            if (production && !production.message) {
              promptId = idOf(production);
              text = str(production.prompt);
            }
          }
          if (!text && typeof db.getPrompts === 'function') {
            const list = await db.getPrompts({ groupId });
            if (Array.isArray(list) && list.length > 0) {
              promptId = promptId || idOf(list[0]);
              text = str(list[0]?.prompt);
            }
          }
        }

        if (!text) {
          return fail('NOT_FOUND', `Prompt "${groupName || promptIdInput}" has no text.`, url);
        }
        if (typeof db.incrementPromptGroupUsage === 'function' && groupId) {
          try {
            await db.incrementPromptGroupUsage(groupId);
          } catch {
            // Usage tracking is best-effort; the prompt itself resolved.
          }
        }
        return ok(
          'Prompt ready',
          `Using prompt "${groupName || promptId || 'prompt'}".`,
          { promptId, groupId, name: groupName || null, prompt: text },
          url,
        );
      }
      case 'delete': {
        const promptId = str(input.promptId);
        const groupIdInput = str(input.groupId);
        if (!promptId && !groupIdInput) {
          return fail('VALIDATION', 'promptId or groupId is required.', url);
        }
        if (groupIdInput) {
          if (
            typeof db.getPromptGroup !== 'function' ||
            typeof db.deletePromptGroup !== 'function'
          ) {
            return NOT_CONFIGURED('Prompts', url);
          }
          const group = await db.getPromptGroup({ _id: groupIdInput });
          if (!group) {
            return fail('NOT_FOUND', 'Prompt group not found.', url);
          }
          if (String(group.author ?? '') !== userId) {
            return fail('FORBIDDEN', 'Only the prompt owner can delete this prompt group.', url);
          }
          try {
            const result = await db.deletePromptGroup({ _id: groupIdInput });
            return ok(
              'Prompt group deleted',
              `Deleted prompt group "${group.name ?? groupIdInput}".`,
              { groupId: groupIdInput, deleted: true, result },
              url,
            );
          } catch (error) {
            if (error instanceof Error && /not found/i.test(error.message)) {
              return fail('NOT_FOUND', 'Prompt group not found.', url);
            }
            throw error;
          }
        }
        if (typeof db.getPrompt !== 'function' || typeof db.deletePrompt !== 'function') {
          return NOT_CONFIGURED('Prompts', url);
        }
        const prompt = await db.getPrompt({ _id: promptId });
        if (!prompt || prompt.message) {
          return fail('NOT_FOUND', 'Prompt not found.', url);
        }
        const groupId = prompt.groupId ? String(prompt.groupId) : '';
        if (!groupId) {
          return fail('NOT_FOUND', 'Prompt group not found.', url);
        }
        const group =
          typeof db.getPromptGroup === 'function'
            ? await db.getPromptGroup({ _id: groupId })
            : null;
        const owner = String(group?.author ?? prompt.author ?? '');
        if (owner !== userId) {
          return fail('FORBIDDEN', 'Only the prompt owner can delete this prompt.', url);
        }
        try {
          const result = await db.deletePrompt({ promptId, groupId });
          return ok(
            'Prompt deleted',
            `Deleted prompt ${promptId}.`,
            { promptId, groupId, deleted: true, result },
            url,
          );
        } catch (error) {
          if (error instanceof Error && /not found|failed to delete/i.test(error.message)) {
            return fail('NOT_FOUND', 'Prompt not found.', url);
          }
          throw error;
        }
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Bookmarks (conversation tags)
  // ---------------------------------------------------------------------------
  const bookmarks: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = bookmarksUrl;

    switch (action) {
      case 'list': {
        if (typeof db.getConversationTags !== 'function') {
          return NOT_CONFIGURED('Bookmarks', url);
        }
        const tags = await db.getConversationTags(userId);
        const list = Array.isArray(tags) ? tags : [];
        return ok(
          'Bookmarks',
          `Found ${list.length} bookmark(s).`,
          {
            bookmarks: list.map((tag: any) => ({
              id: idOf(tag),
              bookmarkId: idOf(tag),
              tag: tag.tag,
              label: tag.tag,
              description: tag.description ?? '',
              count: tag.count ?? 0,
              position: tag.position ?? 0,
            })),
          },
          url,
        );
      }
      case 'add': {
        const label = str(input.label ?? input.tag);
        if (!label) {
          return fail('VALIDATION', 'label is required.', url);
        }
        if (str(input.messageId)) {
          return fail(
            'VALIDATION',
            'Message-level bookmarks are not supported; add a conversation bookmark label instead.',
            url,
          );
        }
        const conversationId = str(input.conversationId);
        if (typeof db.createConversationTag !== 'function') {
          return NOT_CONFIGURED('Bookmarks', url);
        }
        if (conversationId) {
          if (
            typeof db.getConvo !== 'function' ||
            typeof db.updateTagsForConversation !== 'function'
          ) {
            return NOT_CONFIGURED('Bookmarks', url);
          }
          const convo = await db.getConvo(userId, conversationId);
          if (!convo) {
            return fail('NOT_FOUND', 'Conversation not found.', url);
          }
          const tag = await db.createConversationTag(userId, { tag: label });
          const currentTags: string[] = Array.isArray(convo.tags) ? convo.tags : [];
          let nextTags = currentTags;
          if (!currentTags.includes(label)) {
            nextTags = [...currentTags, label];
            await db.updateTagsForConversation(userId, conversationId, nextTags);
          }
          return ok(
            'Bookmark added',
            `Added bookmark "${label}" to the conversation.`,
            {
              bookmarkId: idOf(tag),
              label,
              tag: label,
              conversationId,
              tags: nextTags,
            },
            url,
          );
        }
        const tag = await db.createConversationTag(userId, { tag: label });
        return ok(
          'Bookmark added',
          `Added bookmark "${label}".`,
          { bookmarkId: idOf(tag), label, tag: label, bookmark: tag },
          url,
        );
      }
      case 'remove': {
        const bookmarkId = str(input.bookmarkId);
        const conversationId = str(input.conversationId);
        let label = str(input.label ?? input.tag);
        if (str(input.messageId) && !label && !bookmarkId) {
          return fail(
            'VALIDATION',
            'Message-level bookmarks are not supported; provide bookmarkId or label.',
            url,
          );
        }
        if (typeof db.getConversationTags !== 'function') {
          return NOT_CONFIGURED('Bookmarks', url);
        }
        if (!label && bookmarkId) {
          const tags = await db.getConversationTags(userId);
          const found = (Array.isArray(tags) ? tags : []).find(
            (tag: any) => idOf(tag) === bookmarkId,
          );
          if (!found) {
            return fail('NOT_FOUND', 'Bookmark not found.', url);
          }
          label = found.tag;
        }
        if (!label) {
          return fail('VALIDATION', 'bookmarkId or label is required.', url);
        }
        if (conversationId) {
          if (
            typeof db.getConvo !== 'function' ||
            typeof db.updateTagsForConversation !== 'function'
          ) {
            return NOT_CONFIGURED('Bookmarks', url);
          }
          const convo = await db.getConvo(userId, conversationId);
          if (!convo) {
            return fail('NOT_FOUND', 'Conversation not found.', url);
          }
          const currentTags: string[] = Array.isArray(convo.tags) ? convo.tags : [];
          if (!currentTags.includes(label)) {
            return fail('NOT_FOUND', `Bookmark "${label}" is not on this conversation.`, url);
          }
          const nextTags = currentTags.filter((tag) => tag !== label);
          await db.updateTagsForConversation(userId, conversationId, nextTags);
          return ok(
            'Bookmark removed',
            `Removed bookmark "${label}" from the conversation.`,
            { label, conversationId, removed: true, tags: nextTags },
            url,
          );
        }
        if (typeof db.deleteConversationTag !== 'function') {
          return NOT_CONFIGURED('Bookmarks', url);
        }
        const deleted = await db.deleteConversationTag(userId, label);
        if (!deleted) {
          return fail('NOT_FOUND', 'Bookmark not found.', url);
        }
        return ok(
          'Bookmark removed',
          `Removed bookmark "${label}".`,
          { bookmarkId, label, removed: true },
          url,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Memories
  // ---------------------------------------------------------------------------
  const memories: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = memoriesUrl;

    switch (action) {
      case 'list': {
        let list: any[] | null = null;
        if (typeof db.getAllUserMemories === 'function') {
          list = await db.getAllUserMemories(userId);
        } else if (typeof db.getUserMemories === 'function') {
          list = await db.getUserMemories({ userId });
        } else {
          return NOT_CONFIGURED('Memories', url);
        }
        const rows = Array.isArray(list) ? list : [];
        return ok(
          'Memories',
          `Found ${rows.length} memory item(s).`,
          {
            memories: rows.map((memory: any) => ({
              id: idOf(memory),
              key: memory.key,
              value: memory.value,
              updatedAt: memory.updated_at ?? memory.updatedAt ?? null,
              ...(memory.agentId ? { agentId: String(memory.agentId) } : {}),
            })),
          },
          url,
        );
      }
      case 'remember': {
        const text = str(input.text ?? input.value);
        if (!text) {
          return fail('VALIDATION', 'text is required.', url);
        }
        let key = str(input.key);
        if (key) {
          if (!isValidMemoryKey(key)) {
            return fail(
              'VALIDATION',
              'Key must only contain lowercase letters and underscores.',
              url,
            );
          }
        } else {
          const slug =
            text
              .toLowerCase()
              .replace(/[^a-z]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 40) || 'note';
          const suffix = randomUUID()
            .replace(/-/g, '')
            .slice(0, 6)
            .replace(/[0-9a-f]/g, (ch) => String.fromCharCode(97 + parseInt(ch, 16)));
          key = `memory_${slug}_${suffix}`;
        }
        const save =
          typeof db.setMemory === 'function'
            ? db.setMemory.bind(db)
            : typeof db.createMemory === 'function'
              ? db.createMemory.bind(db)
              : null;
        if (!save) {
          return NOT_CONFIGURED('Memories', url);
        }
        const result = await save({ userId, key, value: text, tokenCount: 0 });
        if (result && result.ok === false) {
          return fail('VALIDATION', 'Could not save that memory.', url);
        }
        return ok(
          'Memory saved',
          `Remembered "${key}".`,
          { key, value: text, remembered: true },
          url,
        );
      }
      case 'forget': {
        const key = str(input.key);
        if (!key) {
          return fail('VALIDATION', 'key is required.', url);
        }
        if (typeof db.deleteMemory !== 'function') {
          return NOT_CONFIGURED('Memories', url);
        }
        const result = await db.deleteMemory({ userId, key });
        if (result && result.ok === false) {
          return fail('NOT_FOUND', `Memory "${key}" not found.`, url);
        }
        return ok('Memory forgotten', `Forgot "${key}".`, { key, deleted: true }, url);
      }
      case 'update_preferences': {
        const enabled = input.enabled;
        if (typeof enabled !== 'boolean') {
          return fail('VALIDATION', 'enabled must be a boolean.', url);
        }
        if (typeof db.toggleUserMemories !== 'function') {
          return NOT_CONFIGURED('Memories', url);
        }
        const updated = await db.toggleUserMemories(userId, enabled);
        if (!updated) {
          return fail('NOT_FOUND', 'User not found.', url);
        }
        const preferences = updated.personalization?.memories ?? true;
        return ok(
          'Memory preferences updated',
          `Memories ${enabled ? 'enabled' : 'disabled'}.`,
          { enabled, preferences: { memories: preferences } },
          url,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Schedules
  // ---------------------------------------------------------------------------
  const parseHour = (value: unknown, fallback: number): number => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
  };
  const parseMinute = (value: unknown, fallback: number): number => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 59 ? n : fallback;
  };
  const parseDay = (value: unknown, fallback: number): number => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= 6 ? n : fallback;
  };
  const parseDayOfMonth = (value: unknown): number | null => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
  };
  const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const parseOnceDate = (value: unknown): string | null => {
    const raw = str(value);
    if (!CALENDAR_DATE.test(raw)) {
      return null;
    }
    const [year, month, day] = raw.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return raw;
  };
  /** Projects an ISO instant into date/hour/minute in the schedule timezone. */
  const localPartsInTimezone = (
    instant: Date,
    timezone: string,
  ): { date: string; hour: number; minute: number } | null => {
    try {
      const parts: Record<string, string> = {};
      for (const part of new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).formatToParts(instant)) {
        parts[part.type] = part.value;
      }
      return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        hour: Number(parts.hour),
        minute: Number(parts.minute),
      };
    } catch {
      return null;
    }
  };

  const buildCadence = (input: Record<string, unknown>): { cadence?: any; error?: string } => {
    const raw =
      asRecord(input.cadence) ??
      (asRecord(input.schedule) ? (input.schedule as Record<string, unknown>) : null);
    if (raw && raw.frequency !== undefined) {
      const frequency = str(raw.frequency).toLowerCase();
      if (frequency === 'cron') {
        const expression = str(raw.expression ?? raw.cron);
        if (!expression) {
          return { error: 'cron expression is required.' };
        }
        return { cadence: { frequency: 'cron', expression } };
      }
      if (frequency === 'once') {
        const date = parseOnceDate(raw.date ?? input.date);
        if (!date) {
          return { error: 'date is required for a one-time schedule (YYYY-MM-DD).' };
        }
        const hour = parseHour(raw.hour ?? input.hour, 9);
        const minute = parseMinute(raw.minute ?? input.minute, 0);
        return { cadence: { frequency: 'once', date, hour, minute } };
      }
      if (frequency === 'monthly') {
        const dayOfMonth = parseDayOfMonth(raw.dayOfMonth ?? input.dayOfMonth);
        if (dayOfMonth == null) {
          return { error: 'dayOfMonth must be an integer between 1 and 31.' };
        }
        const hour = parseHour(raw.hour ?? input.hour, 9);
        const minute = parseMinute(raw.minute ?? input.minute, 0);
        return { cadence: { frequency: 'monthly', dayOfMonth, hour, minute } };
      }
      if (['hourly', 'daily', 'weekdays', 'weekly'].includes(frequency)) {
        const hour = parseHour(raw.hour ?? input.hour, frequency === 'hourly' ? 0 : 9);
        const minute = parseMinute(raw.minute ?? input.minute, 0);
        if (frequency === 'weekly') {
          const day = parseDay(raw.dayOfWeek ?? input.dayOfWeek, 1);
          return { cadence: { frequency, hour, minute, daysOfWeek: [day] } };
        }
        if (frequency === 'weekdays') {
          return { cadence: { frequency, hour, minute, daysOfWeek: [1, 2, 3, 4, 5] } };
        }
        return { cadence: { frequency, hour, minute } };
      }
      return { error: `Unsupported schedule frequency "${frequency}".` };
    }

    const cron = str(input.cron);
    if (cron) {
      return { cadence: { frequency: 'cron', expression: cron } };
    }

    const schedule = str(input.schedule);
    if (schedule) {
      const lower = schedule.toLowerCase();
      if (['hourly', 'daily', 'weekdays', 'weekly', 'monthly', 'once'].includes(lower)) {
        return buildCadence({ ...input, schedule: undefined, cadence: { frequency: lower } });
      }
      if (schedule.includes(' ')) {
        return { cadence: { frequency: 'cron', expression: schedule } };
      }
      return {
        error: `Unsupported schedule "${schedule}". Use a cron expression or hourly/daily/weekdays/weekly/monthly/once.`,
      };
    }

    if (input.runAt !== undefined) {
      const instant = new Date(str(input.runAt));
      if (Number.isNaN(instant.getTime())) {
        return { error: 'runAt must be a valid ISO date.' };
      }
      const timezone = str(input.timezone) || 'UTC';
      if (!isValidTimezone(timezone)) {
        return { error: 'Invalid IANA timezone.' };
      }
      const local = localPartsInTimezone(instant, timezone);
      if (!local) {
        return { error: 'runAt must be a valid ISO date.' };
      }
      return { cadence: { frequency: 'once', ...local } };
    }

    return { cadence: { frequency: 'daily', hour: 9, minute: 0 } };
  };

  const summarizeSchedule = (schedule: any) => ({
    scheduleId: String(schedule?.id ?? ''),
    id: String(schedule?.id ?? ''),
    name: schedule?.name ?? '',
    prompt: schedule?.prompt ?? '',
    agentId: schedule?.agent_id ?? null,
    cadence: schedule?.cadence ?? null,
    timezone: schedule?.timezone ?? 'UTC',
    enabled: schedule?.enabled !== false,
    nextRunAt: schedule?.nextRunAt ?? null,
    lastRun: schedule?.lastRun ?? null,
    runCount: schedule?.runCount ?? 0,
  });

  const schedules: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = schedulesUrl;
    const userContext = {
      id: userId,
      ...((ctx.req as any)?.user?.tenantId ? { tenantId: (ctx.req as any).user.tenantId } : {}),
      ...(roleOf(ctx) ? { role: roleOf(ctx) } : {}),
    };

    switch (action) {
      case 'list': {
        if (typeof db.getSchedulesByUser !== 'function') {
          return NOT_CONFIGURED('Schedules', url);
        }
        const rows = await db.getSchedulesByUser(userId);
        const list = Array.isArray(rows) ? rows : [];
        return ok(
          'Schedules',
          `Found ${list.length} schedule(s).`,
          { schedules: list.map(summarizeSchedule) },
          url,
        );
      }
      case 'create': {
        if (typeof services.isUserDeleting === 'function') {
          if (await services.isUserDeleting(userId)) {
            return fail('FORBIDDEN', 'This account is being deleted.', url);
          }
        }
        const prompt = str(input.prompt);
        if (!prompt) {
          return fail('VALIDATION', 'prompt is required.', url);
        }
        let agentId = str(input.agent_id ?? input.agentId ?? services.defaultAgentId);
        if (!agentId && typeof services.resolveDefaultAgentId === 'function') {
          agentId = str(await services.resolveDefaultAgentId(ctx));
        }
        if (!agentId) {
          return fail('VALIDATION', 'agentId is required for scheduled chats.', url);
        }
        const { cadence, error } = buildCadence(input);
        if (error) {
          return fail('VALIDATION', error, url);
        }
        const timezone = str(input.timezone) || 'UTC';
        if (!isValidTimezone(timezone)) {
          return fail('VALIDATION', 'Invalid IANA timezone.', url);
        }
        if (cadence.frequency === 'cron' && !isValidCronExpression(cadence.expression, timezone)) {
          return fail('VALIDATION', 'Invalid cron expression.', url);
        }

        let limits: any = null;
        if (typeof services.getLimits === 'function') {
          limits = await services.getLimits(userContext);
          if (limits?.enabled === false) {
            return fail('FORBIDDEN', 'Scheduled chats are disabled.', url);
          }
        }
        const maxPerUser = Number.isFinite(Number(limits?.maxPerUser))
          ? Number(limits.maxPerUser)
          : 10;
        if (typeof db.countSchedulesByUser === 'function' && limits) {
          const count = await db.countSchedulesByUser(userId);
          if (Number(count) >= maxPerUser) {
            return fail(
              'VALIDATION',
              `Schedule limit reached (${maxPerUser}). Delete a schedule to add another.`,
              url,
            );
          }
        }

        const id = `sched_${randomUUID()}`;
        const enabled = input.enabled !== false;
        const nextRunAt = enabled
          ? computeNextRunAt({ cadence, timezone, scheduleId: id })
          : undefined;
        if (enabled && !nextRunAt) {
          return fail('VALIDATION', 'Schedule has no computable next run.', url);
        }
        const name = str(input.name) || prompt.slice(0, 60) || 'Scheduled chat';
        const data: Record<string, unknown> = {
          id,
          user: userId,
          name,
          prompt,
          agent_id: agentId,
          cadence,
          timezone,
          target: 'new',
          enabled,
          ...(nextRunAt ? { nextRunAt } : {}),
          ...(str(input.chatProjectId) ? { chatProjectId: str(input.chatProjectId) } : {}),
        };
        // shortcut: chat-first schedules always target a new conversation; the
        // existing schedule model has no conversationId field (see schedules/FOLLOWUPS.md).
        let created: any;
        if (typeof db.createScheduleWithSlot === 'function') {
          created = await db.createScheduleWithSlot(data, maxPerUser);
          if (created === 'limit') {
            return fail(
              'VALIDATION',
              `Schedule limit reached (${maxPerUser}). Delete a schedule to add another.`,
              url,
            );
          }
        } else if (typeof db.createSchedule === 'function') {
          created = await db.createSchedule(data);
        } else {
          return NOT_CONFIGURED('Schedules', url);
        }
        return ok(
          'Schedule created',
          `Created schedule "${name}".`,
          { scheduleId: String(created?.id ?? id), schedule: summarizeSchedule(created ?? data) },
          url,
        );
      }
      case 'update': {
        const scheduleId = str(input.scheduleId ?? input.id);
        if (!scheduleId) {
          return fail('VALIDATION', 'scheduleId is required.', url);
        }
        if (
          typeof db.getScheduleById !== 'function' ||
          typeof db.updateScheduleById !== 'function'
        ) {
          return NOT_CONFIGURED('Schedules', url);
        }
        const existing = await db.getScheduleById(scheduleId, userId);
        if (!existing) {
          return fail('NOT_FOUND', 'Schedule not found.', url);
        }
        const rawPatch = asRecord(input.patch) ?? input;
        const update: Record<string, unknown> = {};
        if (rawPatch.name !== undefined) {
          const name = str(rawPatch.name);
          if (!name) {
            return fail('VALIDATION', 'name must be a non-empty string.', url);
          }
          update.name = name;
        }
        if (rawPatch.prompt !== undefined) {
          const prompt = str(rawPatch.prompt);
          if (!prompt) {
            return fail('VALIDATION', 'prompt must be a non-empty string.', url);
          }
          update.prompt = prompt;
        }
        if (rawPatch.timezone !== undefined) {
          const timezone = str(rawPatch.timezone);
          if (!isValidTimezone(timezone)) {
            return fail('VALIDATION', 'Invalid IANA timezone.', url);
          }
          update.timezone = timezone;
        }
        if (rawPatch.enabled !== undefined) {
          update.enabled = rawPatch.enabled === true;
        }
        if (rawPatch.chatProjectId !== undefined) {
          update.chatProjectId =
            rawPatch.chatProjectId === null ? null : str(rawPatch.chatProjectId);
        }
        if (rawPatch.agent_id !== undefined || rawPatch.agentId !== undefined) {
          update.agent_id = str(rawPatch.agent_id ?? rawPatch.agentId);
        }
        if (
          rawPatch.cadence !== undefined ||
          rawPatch.cron !== undefined ||
          rawPatch.schedule !== undefined
        ) {
          const parsed = buildCadence(rawPatch);
          if (parsed.error) {
            return fail('VALIDATION', parsed.error, url);
          }
          update.cadence = parsed.cadence;
        }
        if (Object.keys(update).length === 0) {
          return fail('VALIDATION', 'Schedule update must include at least one field.', url);
        }
        const effectiveCadence = (update.cadence as any) ?? existing.cadence;
        const effectiveTimezone = str(update.timezone) || existing.timezone || 'UTC';
        const effectiveEnabled =
          update.enabled !== undefined ? update.enabled === true : existing.enabled !== false;
        if (
          effectiveEnabled &&
          (update.cadence !== undefined || update.timezone !== undefined || update.enabled === true)
        ) {
          if (
            effectiveCadence?.frequency === 'cron' &&
            !isValidCronExpression(effectiveCadence.expression, effectiveTimezone)
          ) {
            return fail('VALIDATION', 'Invalid cron expression.', url);
          }
          const nextRunAt = computeNextRunAt({
            cadence: effectiveCadence,
            timezone: effectiveTimezone,
            scheduleId,
          });
          if (!nextRunAt) {
            return fail('VALIDATION', 'Schedule has no computable next run.', url);
          }
          update.nextRunAt = nextRunAt;
        }
        if (update.chatProjectId === null) {
          delete update.chatProjectId;
        }
        const updated = await db.updateScheduleById(scheduleId, userId, update, {
          ...(rawPatch.chatProjectId === null ? { chatProjectId: 1 } : {}),
        });
        if (!updated) {
          return fail('NOT_FOUND', 'Schedule not found.', url);
        }
        return ok(
          'Schedule updated',
          `Updated schedule "${updated.name ?? scheduleId}".`,
          { scheduleId, schedule: summarizeSchedule(updated) },
          url,
        );
      }
      case 'delete': {
        const scheduleId = str(input.scheduleId ?? input.id);
        if (!scheduleId) {
          return fail('VALIDATION', 'scheduleId is required.', url);
        }
        if (typeof services.isUserDeleting === 'function') {
          if (await services.isUserDeleting(userId)) {
            return fail('FORBIDDEN', 'This account is being deleted.', url);
          }
        }
        if (typeof services.deleteScheduleForOwner === 'function') {
          const result = await services.deleteScheduleForOwner(scheduleId, userId);
          if (result === 'not_found') {
            return fail('NOT_FOUND', 'Schedule not found.', url);
          }
          if (result === 'unconfirmed') {
            return fail(
              'VALIDATION',
              'Could not confirm the active run was stopped. Please retry shortly.',
              url,
            );
          }
          return ok(
            'Schedule deleted',
            result === 'draining'
              ? 'Schedule delete is in progress and will finish once the active run settles.'
              : `Deleted schedule ${scheduleId}.`,
            { scheduleId, deleted: result === 'deleted', status: result },
            url,
          );
        }
        if (typeof db.deleteScheduleById !== 'function') {
          return NOT_CONFIGURED('Schedules', url);
        }
        const deleted = await db.deleteScheduleById(scheduleId, userId);
        if (!deleted) {
          return fail('NOT_FOUND', 'Schedule not found.', url);
        }
        return ok(
          'Schedule deleted',
          `Deleted schedule ${scheduleId}.`,
          { scheduleId, deleted: true },
          url,
        );
      }
      case 'run_now': {
        const scheduleId = str(input.scheduleId ?? input.id);
        if (!scheduleId) {
          return fail('VALIDATION', 'scheduleId is required.', url);
        }
        if (typeof db.getScheduleById !== 'function') {
          return NOT_CONFIGURED('Schedules', url);
        }
        const schedule = await db.getScheduleById(scheduleId, userId);
        if (!schedule) {
          return fail('NOT_FOUND', 'Schedule not found.', url);
        }
        if (
          typeof services.fireScheduleNow !== 'function' ||
          typeof services.getLimits !== 'function'
        ) {
          return NOT_CONFIGURED(
            'Running schedules (provide services.fireScheduleNow and services.getLimits)',
            url,
          );
        }
        if (typeof services.isUserDeleting === 'function') {
          if (await services.isUserDeleting(userId)) {
            return fail('FORBIDDEN', 'This account is being deleted.', url);
          }
        }
        const limits = await services.getLimits(userContext);
        const result = await services.fireScheduleNow(schedule, limits);
        if (result == null) {
          return fail('VALIDATION', 'A run for this schedule is already in progress.', url);
        }
        if (!result.fired) {
          const reason = result.error
            ? `${result.skipped ?? 'skipped'}: ${result.error}`
            : (result.skipped ?? 'unknown');
          return fail('VALIDATION', `Run skipped (${reason}).`, url);
        }
        return ok(
          'Schedule started',
          `Started schedule "${schedule.name ?? scheduleId}".`,
          {
            scheduleId,
            conversationId: result.conversationId ?? null,
            status: 'started',
          },
          url,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Share
  // ---------------------------------------------------------------------------
  const parseShareExpiry = (
    input: Record<string, unknown>,
    keys: string[],
  ): { expiredAt?: Date | null; error?: string } => {
    for (const key of keys) {
      if (input[key] === undefined) {
        continue;
      }
      const raw = input[key];
      if (raw === null) {
        return { expiredAt: null };
      }
      const hours = Number(raw);
      if (!Number.isFinite(hours) || hours <= 0 || hours > MAX_SHARE_EXPIRY_HOURS) {
        return { error: `expiresInHours must be between 0 and ${MAX_SHARE_EXPIRY_HOURS}.` };
      }
      return { expiredAt: new Date(Date.now() + hours * 3600 * 1000) };
    }
    return {};
  };

  const parseSharePassword = (value: unknown): { passwordHash?: string | null; error?: string } => {
    if (value === undefined) {
      return {};
    }
    if (value === null || value === '') {
      return { passwordHash: null };
    }
    if (typeof value !== 'string' || value.length < 4 || value.length > 128) {
      return { error: 'password must be between 4 and 128 characters.' };
    }
    return { passwordHash: hashSharePassword(value) };
  };

  const share: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = shareUrl;

    switch (action) {
      case 'list': {
        if (typeof db.getSharedLinks !== 'function') {
          return NOT_CONFIGURED('Shared links', url);
        }
        const pageSize = clampLimit(input.limit, 10, 50);
        const result = await db.getSharedLinks(
          userId,
          undefined,
          pageSize,
          'createdAt',
          'desc',
          str(input.search) || undefined,
        );
        const links = Array.isArray(result?.links) ? result.links : [];
        return ok(
          'Shared links',
          `Found ${links.length} shared link(s).`,
          {
            links,
            nextCursor: result?.nextCursor ?? null,
            hasNextPage: result?.hasNextPage === true,
          },
          url,
        );
      }
      case 'get_link': {
        const conversationId = str(input.conversationId);
        if (!conversationId) {
          return fail('VALIDATION', 'conversationId is required.', url);
        }
        if (typeof db.getSharedLink !== 'function') {
          return NOT_CONFIGURED('Shared links', url);
        }
        const result = await db.getSharedLink(userId, conversationId);
        if (!result || !result.success || !result.shareId) {
          return fail('NOT_FOUND', 'No shared link for this conversation.', url);
        }
        return ok('Shared link', 'Active shared link found.', { conversationId, ...result }, url);
      }
      case 'create': {
        const conversationId = str(input.conversationId);
        if (!conversationId) {
          return fail('VALIDATION', 'conversationId is required.', url);
        }
        let targetMessageId: string | undefined;
        if (input.targetId !== undefined) {
          targetMessageId = str(input.targetId);
          if (!targetMessageId) {
            return fail('VALIDATION', 'targetId must be a non-empty string.', url);
          }
        }
        const expiry = parseShareExpiry(input, ['expiryHours', 'expiresInHours']);
        if (expiry.error) {
          return fail('VALIDATION', expiry.error, url);
        }
        const password = parseSharePassword(input.password);
        if (password.error) {
          return fail('VALIDATION', password.error, url);
        }
        if (typeof db.createSharedLink !== 'function') {
          return NOT_CONFIGURED('Shared links', url);
        }
        const snapshotFiles = input.snapshotFiles !== false;
        const args: any[] = [
          userId,
          conversationId,
          targetMessageId,
          expiry.expiredAt ?? undefined,
          snapshotFiles,
        ];
        if (password.passwordHash) {
          args.push(undefined, { passwordHash: password.passwordHash });
        }
        try {
          const created = await db.createSharedLink(...args);
          if (!created) {
            return fail('NOT_FOUND', 'Conversation not found.', url);
          }
          const shareId = created.shareId ?? '';
          return ok(
            'Shared link created',
            `Created shared link${shareId ? ` (${shareId})` : ''}.`,
            {
              shareId,
              id: created._id ?? null,
              conversationId: created.conversationId ?? conversationId,
              targetMessageId: created.targetMessageId ?? targetMessageId ?? null,
              shareUrl: shareId ? `/share/${shareId}` : null,
            },
            url,
          );
        } catch (error: any) {
          const code = error?.code;
          if (code === 'CONVERSATION_NOT_FOUND' || code === 'SHARE_NOT_FOUND') {
            return fail('NOT_FOUND', error?.message || 'Conversation not found.', url);
          }
          if (code === 'SHARE_EXISTS') {
            return fail('VALIDATION', 'A share link already exists for this conversation.', url);
          }
          if (
            code === 'TARGET_MESSAGE_NOT_FOUND' ||
            code === 'NO_MESSAGES' ||
            code === 'INVALID_PARAMS'
          ) {
            return fail('VALIDATION', error?.message || 'Could not create the shared link.', url);
          }
          throw error;
        }
      }
      case 'update': {
        const shareId = str(input.shareId);
        if (!shareId) {
          return fail('VALIDATION', 'shareId is required.', url);
        }
        const patch = asRecord(input.patch) ?? input;
        let targetMessageId: string | undefined;
        if (patch.targetMessageId !== undefined || patch.targetId !== undefined) {
          targetMessageId = str(patch.targetMessageId ?? patch.targetId);
          if (!targetMessageId) {
            return fail('VALIDATION', 'targetMessageId must be a non-empty string.', url);
          }
        }
        const expiry = parseShareExpiry(patch, ['expiresInHours', 'expiryHours']);
        if (expiry.error) {
          return fail('VALIDATION', expiry.error, url);
        }
        let expiredAt: Date | null | undefined = expiry.expiredAt;
        if (patch.expiredAt !== undefined) {
          if (patch.expiredAt === null) {
            expiredAt = null;
          } else {
            const parsed = new Date(String(patch.expiredAt));
            if (Number.isNaN(parsed.getTime())) {
              return fail('VALIDATION', 'expiredAt must be a valid date or null.', url);
            }
            expiredAt = parsed;
          }
        }
        const password = parseSharePassword(patch.password);
        if (password.error) {
          return fail('VALIDATION', password.error, url);
        }
        const snapshotFiles =
          patch.snapshotFiles !== undefined ? patch.snapshotFiles === true : true;
        if (typeof db.updateSharedLink !== 'function') {
          return NOT_CONFIGURED('Shared links', url);
        }
        const args: any[] = [
          userId,
          shareId,
          targetMessageId,
          expiredAt,
          snapshotFiles,
          undefined,
          undefined,
        ];
        if (password.passwordHash !== undefined) {
          args.push({ passwordHash: password.passwordHash });
        }
        try {
          const updated = await db.updateSharedLink(...args);
          if (!updated) {
            return fail('NOT_FOUND', 'Shared link not found.', url);
          }
          return ok(
            'Shared link updated',
            `Updated shared link ${shareId}.`,
            {
              shareId,
              id: updated._id ?? null,
              conversationId: updated.conversationId ?? null,
              targetMessageId: updated.targetMessageId ?? null,
            },
            url,
          );
        } catch (error: any) {
          const code = error?.code;
          if (code === 'SHARE_NOT_FOUND') {
            return fail('NOT_FOUND', 'Shared link not found.', url);
          }
          if (
            code === 'TARGET_MESSAGE_NOT_FOUND' ||
            code === 'NO_MESSAGES' ||
            code === 'INVALID_PARAMS'
          ) {
            return fail('VALIDATION', error?.message || 'Could not update the shared link.', url);
          }
          throw error;
        }
      }
      case 'revoke': {
        const shareId = str(input.shareId);
        if (!shareId) {
          return fail('VALIDATION', 'shareId is required.', url);
        }
        if (typeof db.deleteSharedLink !== 'function') {
          return NOT_CONFIGURED('Shared links', url);
        }
        const result = await db.deleteSharedLink(userId, shareId);
        if (!result) {
          return fail('NOT_FOUND', 'Shared link not found.', url);
        }
        return ok(
          'Shared link revoked',
          `Revoked shared link ${shareId}.`,
          { shareId, revoked: true },
          url,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Files
  // ---------------------------------------------------------------------------
  const mapFile = (file: any) => ({
    fileId: String(file?.file_id ?? ''),
    file_id: String(file?.file_id ?? ''),
    filename: file?.filename ?? '',
    type: file?.type ?? null,
    bytes: file?.bytes ?? null,
    source: file?.source ?? null,
    createdAt: file?.createdAt ?? null,
    updatedAt: file?.updatedAt ?? null,
    conversationId: file?.conversationId ?? null,
    message: file?.message ?? null,
  });

  const files: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = filesUrl;

    if (action !== 'list' && action !== 'search' && action !== 'attach' && action !== 'delete') {
      return fail('VALIDATION', `Unknown action ${action}`, url);
    }
    if (typeof db.getFiles !== 'function') {
      return NOT_CONFIGURED('Files', url);
    }

    switch (action) {
      case 'list': {
        const all = await db.getFiles({ user: userId });
        const list = Array.isArray(all) ? all : [];
        const limit = clampLimit(input.limit, 20, 100);
        const sliced = list.slice(0, limit);
        return ok(
          'Files',
          `Found ${sliced.length} file(s).`,
          { files: sliced.map(mapFile), total: list.length },
          url,
        );
      }
      case 'search': {
        const query = str(input.q ?? input.query);
        if (!query) {
          return fail('VALIDATION', 'q is required.', url);
        }
        const all = await db.getFiles({ user: userId });
        const list = Array.isArray(all) ? all : [];
        const needle = query.toLowerCase();
        const matches = list
          .filter(
            (file: any) =>
              String(file?.filename ?? '')
                .toLowerCase()
                .includes(needle) ||
              String(file?.type ?? '')
                .toLowerCase()
                .includes(needle),
          )
          .slice(0, clampLimit(input.limit, 20, 100));
        return ok(
          'File search',
          `Found ${matches.length} file(s) matching "${query}".`,
          { query, files: matches.map(mapFile) },
          url,
        );
      }
      case 'attach': {
        const fileId = str(input.fileId ?? input.file_id);
        const name = str(input.name ?? input.filename);
        if (!fileId && !name) {
          return fail('VALIDATION', 'fileId or name is required.', url);
        }
        let file: any = null;
        if (fileId) {
          const found = await db.getFiles({ file_id: fileId, user: userId });
          file = Array.isArray(found) ? found[0] : null;
        } else {
          const all = await db.getFiles({ user: userId });
          const list = Array.isArray(all) ? all : [];
          const needle = name.toLowerCase();
          file =
            list.find((item: any) => String(item?.filename ?? '').toLowerCase() === needle) ??
            list.find((item: any) =>
              String(item?.filename ?? '')
                .toLowerCase()
                .includes(needle),
            ) ??
            null;
        }
        if (!file) {
          return fail('NOT_FOUND', 'File not found.', url);
        }
        const resolvedId = String(file.file_id);
        const filename = file.filename ?? resolvedId;
        return ok(
          'File attached',
          `Attached file "${filename}".`,
          { ...mapFile(file), file },
          url,
          { clientAction: { type: 'attachFile', fileId: resolvedId, filename } },
        );
      }
      case 'delete': {
        const fileId = str(input.fileId ?? input.file_id);
        if (!fileId) {
          return fail('VALIDATION', 'fileId is required.', url);
        }
        const owned = await db.getFiles({ file_id: fileId, user: userId });
        const file = Array.isArray(owned) ? owned[0] : null;
        if (!file) {
          return fail('NOT_FOUND', 'File not found.', url);
        }
        if (typeof db.deleteFiles !== 'function') {
          return NOT_CONFIGURED('File deletion', url);
        }
        // deleteFiles only honors `file_id` when no user filter is passed (its
        // user branch replaces the whole query), so ownership is checked above.
        const result = await db.deleteFiles([fileId]);
        if (!result?.deletedCount) {
          return fail('NOT_FOUND', 'File not found.', url);
        }
        return ok(
          'File deleted',
          `Deleted file "${file.filename ?? fileId}".`,
          { fileId, filename: file.filename ?? '', deleted: true },
          url,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Notifications
  // ---------------------------------------------------------------------------
  const mapNotification = (row: any) => ({
    id: idOf(row),
    notificationId: idOf(row),
    type: row?.type ?? null,
    title: row?.title ?? '',
    body: row?.body ?? '',
    link: row?.link ?? null,
    read: Boolean(row?.read),
    readAt: row?.readAt ?? null,
    data: row?.data ?? null,
    createdAt: row?.createdAt ?? null,
  });

  const notifications: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = notificationsUrl;

    switch (action) {
      case 'list': {
        if (typeof db.listNotifications !== 'function') {
          return NOT_CONFIGURED('Notifications', url);
        }
        const rows = await db.listNotifications(userId, {
          limit: clampLimit(input.limit, 20, 100),
          ...(input.unreadOnly === true ? { unreadOnly: true } : {}),
        });
        const list = Array.isArray(rows) ? rows : [];
        const unreadCount =
          typeof db.countUnreadNotifications === 'function'
            ? await db.countUnreadNotifications(userId)
            : undefined;
        return ok(
          'Notifications',
          `Found ${list.length} notification(s).`,
          {
            notifications: list.map(mapNotification),
            ...(unreadCount !== undefined ? { unreadCount } : {}),
          },
          url,
        );
      }
      case 'unread_count': {
        if (typeof db.countUnreadNotifications !== 'function') {
          return NOT_CONFIGURED('Notifications', url);
        }
        const unreadCount = await db.countUnreadNotifications(userId);
        return ok(
          'Unread notifications',
          `${unreadCount} unread notification(s).`,
          { unreadCount },
          url,
        );
      }
      case 'mark_read': {
        const notificationId = str(input.notificationId ?? input.id);
        if (!notificationId) {
          return fail('VALIDATION', 'notificationId is required.', url);
        }
        if (typeof db.markNotificationRead !== 'function') {
          return NOT_CONFIGURED('Notifications', url);
        }
        const updated = await db.markNotificationRead(userId, notificationId);
        if (!updated) {
          return fail('NOT_FOUND', 'Notification not found.', url);
        }
        return ok(
          'Notification read',
          'Notification marked as read.',
          { notificationId, read: true, notification: mapNotification(updated) },
          url,
        );
      }
      case 'mark_all_read': {
        if (typeof db.markAllNotificationsRead !== 'function') {
          return NOT_CONFIGURED('Notifications', url);
        }
        const updated = await db.markAllNotificationsRead(userId);
        return ok(
          'Notifications read',
          `Marked ${updated} notification(s) as read.`,
          { updated },
          url,
        );
      }
      case 'delete': {
        const notificationId = str(input.notificationId ?? input.id);
        if (!notificationId) {
          return fail('VALIDATION', 'notificationId is required.', url);
        }
        if (typeof db.deleteNotification !== 'function') {
          return NOT_CONFIGURED('Notifications', url);
        }
        const deleted = await db.deleteNotification(userId, notificationId);
        if (!deleted) {
          return fail('NOT_FOUND', 'Notification not found.', url);
        }
        return ok(
          'Notification deleted',
          'Notification deleted.',
          { notificationId, deleted: true },
          url,
        );
      }
      default:
        return fail('VALIDATION', `Unknown action ${action}`, url);
    }
  };

  // ---------------------------------------------------------------------------
  // Export
  // ---------------------------------------------------------------------------
  const messageText = (message: any): string => {
    if (typeof message?.text === 'string' && message.text.trim()) {
      return message.text;
    }
    if (Array.isArray(message?.content)) {
      const parts = message.content
        .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
        .filter(Boolean);
      if (parts.length > 0) {
        return parts.join('\n');
      }
    }
    return '';
  };

  const buildMarkdown = (title: string, messages: any[]): string => {
    const lines: string[] = [`# ${title}`, ''];
    for (const message of messages) {
      const sender = str(message?.sender);
      const role = message?.isCreatedByUser
        ? 'User'
        : sender.toLowerCase() === 'assistant'
          ? 'Assistant'
          : sender.toLowerCase() === 'user'
            ? 'User'
            : sender || 'Assistant';
      const text = messageText(message).trim();
      lines.push(`## ${role}`, '', text || '_No text content._', '');
    }
    return lines.join('\n').trimEnd() + '\n';
  };

  const exportActions: ChatFirstActionHandler = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const userId = ctx.userId;
    const url = exportUrl;
    if (action !== 'conversation') {
      return fail('VALIDATION', `Unknown action ${action}`, url);
    }
    const conversationId = str(input.conversationId) || str(ctx.body?.conversationId);
    if (!conversationId) {
      return fail('VALIDATION', 'conversationId is required.', url);
    }
    const format = str(input.format).toLowerCase() || 'markdown';
    if (!['markdown', 'json', 'pdf'].includes(format)) {
      return fail('VALIDATION', 'format must be markdown, json or pdf.', url);
    }
    if (typeof db.getConvo !== 'function') {
      return NOT_CONFIGURED('Conversations', url);
    }
    const convo = await db.getConvo(userId, conversationId);
    if (!convo) {
      return fail('NOT_FOUND', 'Conversation not found.', url);
    }
    if (convo.user !== undefined && String(convo.user) !== userId) {
      return fail('FORBIDDEN', 'You do not have access to that conversation.', url);
    }
    if (typeof db.getMessages !== 'function') {
      return NOT_CONFIGURED('Messages', url);
    }
    const rawMessages = await db.getMessages({ conversationId, user: userId });
    const messages = Array.isArray(rawMessages) ? rawMessages : [];
    if (messages.length === 0) {
      return fail('NOT_FOUND', 'No messages found for this conversation.', url);
    }
    const title = str(convo.title) || 'Untitled conversation';
    const exportedAt = (ctx.now ? ctx.now() : new Date()).toISOString();

    if (format === 'json') {
      const totalMessages = messages.length;
      const buildPayload = (subset: any[], truncated: boolean) => ({
        conversationId,
        title,
        exportedAt,
        format: 'json',
        messageCount: subset.length,
        totalMessages,
        ...(truncated
          ? {
              truncated: true,
              note: `Export truncated to ${MAX_EXPORT_CHARS} characters.`,
            }
          : {}),
        messages: subset.map((message: any) => ({
          messageId: message?.messageId ?? null,
          parentMessageId: message?.parentMessageId ?? null,
          sender: message?.sender ?? null,
          isCreatedByUser: message?.isCreatedByUser === true,
          text: messageText(message),
          createdAt: message?.createdAt ?? null,
        })),
      });
      let subset = messages;
      let truncated = false;
      let json = JSON.stringify(buildPayload(subset, false), null, 2);
      if (json.length > MAX_EXPORT_CHARS) {
        truncated = true;
        let low = 0;
        let high = messages.length;
        let best = 0;
        while (low <= high) {
          const mid = Math.floor((low + high) / 2);
          const candidate = JSON.stringify(buildPayload(messages.slice(0, mid), true), null, 2);
          if (candidate.length <= MAX_EXPORT_CHARS) {
            best = mid;
            low = mid + 1;
          } else {
            high = mid - 1;
          }
        }
        subset = messages.slice(0, best);
        json = JSON.stringify(buildPayload(subset, true), null, 2);
      }
      return ok(
        'Conversation exported',
        `Exported "${title}" as JSON (${subset.length} of ${totalMessages} message(s)).`,
        {
          format: 'json',
          conversationId,
          title,
          messageCount: subset.length,
          totalMessages,
          truncated,
          json,
          content: json,
        },
        url,
      );
    }

    let markdown = buildMarkdown(title, messages);
    let truncated = false;
    if (markdown.length > MAX_EXPORT_CHARS) {
      truncated = true;
      markdown = `${markdown.slice(0, MAX_EXPORT_CHARS)}\n\n[Export truncated to ${MAX_EXPORT_CHARS} characters.]`;
    }

    if (format === 'pdf') {
      return ok(
        'Conversation export ready',
        `Print view ready for "${title}" (${messages.length} message(s)).`,
        {
          format: 'pdf',
          conversationId,
          title,
          messageCount: messages.length,
          truncated,
          markdown,
          content: markdown,
        },
        url,
        { clientAction: { type: 'printConversation', markdown, title } },
      );
    }

    return ok(
      'Conversation exported',
      `Exported "${title}" as Markdown (${messages.length} message(s)).`,
      {
        format: 'markdown',
        conversationId,
        title,
        messageCount: messages.length,
        truncated,
        markdown,
        content: markdown,
      },
      url,
    );
  };

  return {
    projects_actions: projects,
    knowledge_actions: knowledge,
    prompts_actions: prompts,
    bookmarks_actions: bookmarks,
    memories_actions: memories,
    schedules_actions: schedules,
    share_actions: share,
    files_actions: files,
    notifications_actions: notifications,
    export_actions: exportActions,
  };
}
