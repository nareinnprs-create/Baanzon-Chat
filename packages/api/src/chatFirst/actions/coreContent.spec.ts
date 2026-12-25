import { createCoreContentActionHandlers } from './coreContent';

const ctx = { userId: 'user-1' };

const makeDb = (overrides: Record<string, any> = {}) => ({ ...overrides });

describe('createCoreContentActionHandlers', () => {
  it('exposes all core content tools', () => {
    const handlers = createCoreContentActionHandlers({ db: makeDb() });
    expect(Object.keys(handlers).sort()).toEqual(
      [
        'bookmarks_actions',
        'export_actions',
        'files_actions',
        'knowledge_actions',
        'memories_actions',
        'notifications_actions',
        'projects_actions',
        'prompts_actions',
        'schedules_actions',
        'share_actions',
      ].sort(),
    );
  });

  describe('projects_actions', () => {
    it('lists, creates, updates and adds decisions with the user id from ctx', async () => {
      const db = makeDb({
        listChatProjects: jest.fn().mockResolvedValue({
          projects: [{ _id: 'p1', name: 'Alpha', description: 'First', conversationCount: 2 }],
          nextCursor: null,
        }),
        createChatProject: jest.fn().mockResolvedValue({ _id: 'p2', name: 'Beta' }),
        getChatProject: jest.fn().mockResolvedValue({ _id: 'p1', name: 'Alpha' }),
        updateChatProject: jest.fn().mockResolvedValue({ _id: 'p1', name: 'Alpha 2' }),
        addProjectDecision: jest.fn().mockResolvedValue({ _id: 'p1', name: 'Alpha 2' }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const list = await handlers.projects_actions({ action: 'list' }, ctx);
      expect(db.listChatProjects).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ limit: 20 }),
      );
      expect(list).toMatchObject({
        ok: true,
        url: '/projects',
        data: { projects: [{ projectId: 'p1', name: 'Alpha' }], nextCursor: null },
      });

      const created = await handlers.projects_actions(
        { action: 'create', name: ' Beta ', description: 'desc' },
        ctx,
      );
      expect(db.createChatProject).toHaveBeenCalledWith('user-1', {
        name: 'Beta',
        description: 'desc',
      });
      expect(created).toMatchObject({ ok: true, data: { projectId: 'p2' } });

      const updated = await handlers.projects_actions(
        { action: 'update', projectId: 'p1', patch: { name: 'Alpha 2' } },
        ctx,
      );
      expect(db.getChatProject).toHaveBeenCalledWith('user-1', 'p1');
      expect(db.updateChatProject).toHaveBeenCalledWith('user-1', 'p1', { name: 'Alpha 2' });
      expect(updated).toMatchObject({ ok: true, data: { projectId: 'p1' } });

      const decision = await handlers.projects_actions(
        { action: 'add_decision', projectId: 'p1', text: 'Ship it' },
        ctx,
      );
      expect(db.addProjectDecision).toHaveBeenCalledWith('user-1', 'p1', 'Ship it');
      expect(decision.ok).toBe(true);
    });

    it('checks ownership before delete and assign', async () => {
      const db = makeDb({
        getChatProject: jest.fn().mockResolvedValue(null),
        deleteChatProject: jest.fn(),
        assignConversationToProject: jest.fn(),
      });
      const handlers = createCoreContentActionHandlers({ db });

      await expect(
        handlers.projects_actions({ action: 'delete', projectId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.projects_actions(
          { action: 'assign_conversation', projectId: 'p1', conversationId: 'c1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(db.deleteChatProject).not.toHaveBeenCalled();
      expect(db.assignConversationToProject).not.toHaveBeenCalled();
    });

    it('assigns a conversation when the project is owned and rejects unknown actions', async () => {
      const db = makeDb({
        getChatProject: jest.fn().mockResolvedValue({ _id: 'p1', name: 'Alpha' }),
        assignConversationToProject: jest
          .fn()
          .mockResolvedValue({ conversation: { conversationId: 'c1' }, projectId: 'p1' }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const result = await handlers.projects_actions(
        { action: 'assign_conversation', projectId: 'p1', conversationId: 'c1' },
        ctx,
      );
      expect(db.assignConversationToProject).toHaveBeenCalledWith('user-1', 'c1', 'p1');
      expect(result.ok).toBe(true);

      await expect(handlers.projects_actions({ action: 'nope' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
    });
  });

  describe('knowledge_actions', () => {
    it('uses rag handlers when provided for list/create/add_document/retrieve/delete', async () => {
      const ragHandlers = {
        listCollections: jest.fn().mockResolvedValue({
          ok: true,
          data: { collections: [{ id: 'k1', name: 'Notes' }], total: 1, hasMore: false },
        }),
        createCollection: jest.fn().mockResolvedValue({
          ok: true,
          data: { id: 'k2', name: 'New' },
        }),
        getCollection: jest.fn().mockResolvedValue({ ok: true, data: { id: 'k1', name: 'Notes' } }),
        addDocument: jest
          .fn()
          .mockResolvedValue({ ok: true, data: { documentId: 'd1', chunkCount: 2 } }),
        retrieve: jest.fn().mockResolvedValue({
          ok: true,
          data: [{ text: 'snippet', score: 0.9 }],
        }),
        deleteCollection: jest.fn().mockResolvedValue({ ok: true, data: true }),
      };
      const handlers = createCoreContentActionHandlers({
        db: makeDb(),
        services: { ragHandlers },
      });

      const list = await handlers.knowledge_actions({ action: 'list' }, ctx);
      expect(list).toMatchObject({ ok: true, data: { total: 1 } });

      const created = await handlers.knowledge_actions(
        { action: 'create', name: 'New', description: 'desc' },
        ctx,
      );
      expect(ragHandlers.createCollection).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', name: 'New', description: 'desc' }),
        undefined,
      );
      expect(created).toMatchObject({ ok: true, data: { collectionId: 'k2' } });

      const added = await handlers.knowledge_actions(
        { action: 'add_document', collectionId: 'k1', text: 'hello world' },
        ctx,
      );
      expect(ragHandlers.addDocument).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', collectionId: 'k1', content: 'hello world' }),
      );
      expect(added).toMatchObject({ ok: true, data: { documentId: 'd1', chunkCount: 2 } });

      const retrieved = await handlers.knowledge_actions(
        { action: 'retrieve', collectionId: 'k1', query: 'hello' },
        ctx,
      );
      expect(retrieved).toMatchObject({
        ok: true,
        data: { snippets: [{ text: 'snippet', score: 0.9 }] },
      });

      const deleted = await handlers.knowledge_actions(
        { action: 'delete', collectionId: 'k1' },
        ctx,
      );
      expect(ragHandlers.deleteCollection).toHaveBeenCalledWith('user-1', 'k1');
      expect(deleted.ok).toBe(true);
    });

    it('maps rag handler failures and falls back to db methods for owned collections', async () => {
      const ragHandlers = {
        getCollection: jest
          .fn()
          .mockResolvedValue({ ok: false, status: 404, message: 'Not Found' }),
        addDocument: jest.fn(),
        retrieve: jest.fn(),
      };
      const db = makeDb({
        listKnowledgeCollections: jest.fn().mockResolvedValue([{ id: 'k1', name: 'Mine' }]),
        countKnowledgeCollections: jest.fn().mockResolvedValue(1),
        createKnowledgeCollection: jest.fn().mockImplementation(async (input) => input),
        getKnowledgeCollection: jest
          .fn()
          .mockResolvedValue({ id: 'k1', name: 'Mine', userId: 'other' }),
        deleteKnowledgeCollection: jest.fn(),
      });
      const handlers = createCoreContentActionHandlers({
        db,
        services: { ragHandlers },
      });

      await expect(
        handlers.knowledge_actions({ action: 'get', collectionId: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      const fallback = createCoreContentActionHandlers({ db });
      const list = await fallback.knowledge_actions({ action: 'list' }, ctx);
      expect(db.listKnowledgeCollections).toHaveBeenCalledWith('user-1');
      expect(list).toMatchObject({ ok: true, data: { total: 1 } });

      const created = await fallback.knowledge_actions({ action: 'create', name: 'Mine' }, ctx);
      expect(db.createKnowledgeCollection).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', name: 'Mine', scope: 'private' }),
      );
      expect(created.ok).toBe(true);

      await expect(
        fallback.knowledge_actions({ action: 'delete', collectionId: 'k1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      expect(db.deleteKnowledgeCollection).not.toHaveBeenCalled();

      await expect(
        fallback.knowledge_actions(
          { action: 'add_document', collectionId: 'k1', text: 'text' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        fallback.knowledge_actions({ action: 'retrieve', collectionId: 'k1', query: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });
  });

  describe('prompts_actions', () => {
    it('lists accessible groups, saves a prompt and uses it by id', async () => {
      const db = makeDb({
        getPromptGroupAccessContext: jest.fn().mockResolvedValue({ accessibleIds: ['g1'] }),
        getListPromptGroupsByAccess: jest.fn().mockResolvedValue({
          data: [{ _id: 'g1', name: 'Summarize', oneliner: 'Short', category: 'work' }],
        }),
        createPromptGroup: jest.fn().mockResolvedValue({
          group: { _id: 'g2', name: 'Mine' },
          prompt: { _id: 'p2', prompt: 'hello' },
        }),
        getPrompt: jest.fn().mockResolvedValue({
          _id: 'p1',
          prompt: 'Do the thing',
          groupId: 'g1',
          author: 'user-1',
        }),
        getPromptGroup: jest
          .fn()
          .mockResolvedValue({ _id: 'g1', name: 'Summarize', author: 'user-1' }),
        incrementPromptGroupUsage: jest.fn().mockResolvedValue({ numberOfGenerations: 1 }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const list = await handlers.prompts_actions({ action: 'list', limit: 5 }, ctx);
      expect(db.getPromptGroupAccessContext).toHaveBeenCalledWith({
        userId: 'user-1',
        role: undefined,
      });
      expect(db.getListPromptGroupsByAccess).toHaveBeenCalledWith({
        accessibleIds: ['g1'],
        otherParams: {},
        limit: 5,
      });
      expect(list).toMatchObject({
        ok: true,
        data: { promptGroups: [{ id: 'g1', name: 'Summarize', description: 'Short' }] },
      });

      const saved = await handlers.prompts_actions(
        { action: 'save', name: 'Mine', prompt: 'hello', description: 'desc', category: 'work' },
        { userId: 'user-1', req: { user: { name: 'Ada' } } },
      );
      expect(db.createPromptGroup).toHaveBeenCalledWith({
        prompt: { prompt: 'hello', type: 'text' },
        group: { name: 'Mine', oneliner: 'desc', category: 'work' },
        author: 'user-1',
        authorName: 'Ada',
      });
      expect(saved).toMatchObject({
        ok: true,
        data: { groupId: 'g2', promptId: 'p2' },
      });

      const used = await handlers.prompts_actions({ action: 'use', promptId: 'p1' }, ctx);
      expect(db.incrementPromptGroupUsage).toHaveBeenCalledWith('g1');
      expect(used).toMatchObject({
        ok: true,
        data: { promptId: 'p1', groupId: 'g1', prompt: 'Do the thing' },
      });
    });

    it('resolves prompts by name and enforces ownership on use/delete', async () => {
      const db = makeDb({
        getPromptGroupAccessContext: jest.fn().mockResolvedValue({ accessibleIds: ['g1'] }),
        getListPromptGroupsByAccess: jest.fn().mockResolvedValue({
          data: [
            {
              _id: 'g1',
              name: 'Weekly Update',
              productionPrompt: { prompt: 'Write the update' },
            },
          ],
        }),
        getPrompt: jest.fn().mockResolvedValue({
          _id: 'p9',
          prompt: 'Secret',
          groupId: 'g-other',
          author: 'other-user',
        }),
        getPromptGroup: jest.fn().mockResolvedValue({ _id: 'g-other', author: 'other-user' }),
        deletePromptGroup: jest.fn(),
        deletePrompt: jest.fn(),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const used = await handlers.prompts_actions({ action: 'use', name: 'weekly update' }, ctx);
      expect(used).toMatchObject({
        ok: true,
        data: { groupId: 'g1', name: 'Weekly Update', prompt: 'Write the update' },
      });

      await expect(
        handlers.prompts_actions({ action: 'use', promptId: 'p9' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        handlers.prompts_actions({ action: 'delete', groupId: 'g-other' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        handlers.prompts_actions({ action: 'delete', promptId: 'p9' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      expect(db.deletePromptGroup).not.toHaveBeenCalled();
      expect(db.deletePrompt).not.toHaveBeenCalled();
    });

    it('deletes owned prompt groups and prompts', async () => {
      const db = makeDb({
        getPromptGroup: jest.fn().mockResolvedValue({ _id: 'g1', name: 'Mine', author: 'user-1' }),
        deletePromptGroup: jest.fn().mockResolvedValue({ message: 'deleted' }),
        getPrompt: jest.fn().mockResolvedValue({
          _id: 'p1',
          prompt: 'text',
          groupId: 'g1',
          author: 'user-1',
        }),
        deletePrompt: jest.fn().mockResolvedValue({ prompt: 'Prompt deleted successfully' }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      await expect(
        handlers.prompts_actions({ action: 'delete', groupId: 'g1' }, ctx),
      ).resolves.toMatchObject({ ok: true, data: { deleted: true } });
      expect(db.deletePromptGroup).toHaveBeenCalledWith({ _id: 'g1' });

      await expect(
        handlers.prompts_actions({ action: 'delete', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: true, data: { deleted: true } });
      expect(db.deletePrompt).toHaveBeenCalledWith({ promptId: 'p1', groupId: 'g1' });
    });
  });

  describe('bookmarks_actions', () => {
    it('lists, adds and removes conversation tag bookmarks', async () => {
      const db = makeDb({
        getConversationTags: jest
          .fn()
          .mockResolvedValue([
            { _id: 'b1', tag: 'important', description: 'Keep', count: 1, position: 1 },
          ]),
        createConversationTag: jest.fn().mockResolvedValue({ _id: 'b2', tag: 'later' }),
        getConvo: jest.fn().mockResolvedValue({ conversationId: 'c1', tags: ['important'] }),
        updateTagsForConversation: jest.fn().mockResolvedValue(['important', 'later']),
        deleteConversationTag: jest.fn().mockResolvedValue({ _id: 'b1', tag: 'important' }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const list = await handlers.bookmarks_actions({ action: 'list' }, ctx);
      expect(db.getConversationTags).toHaveBeenCalledWith('user-1');
      expect(list).toMatchObject({
        ok: true,
        data: { bookmarks: [{ bookmarkId: 'b1', label: 'important', count: 1 }] },
      });

      const added = await handlers.bookmarks_actions(
        { action: 'add', label: 'later', conversationId: 'c1' },
        ctx,
      );
      expect(db.getConvo).toHaveBeenCalledWith('user-1', 'c1');
      expect(db.updateTagsForConversation).toHaveBeenCalledWith('user-1', 'c1', [
        'important',
        'later',
      ]);
      expect(added).toMatchObject({
        ok: true,
        data: { label: 'later', tags: ['important', 'later'] },
      });

      const removed = await handlers.bookmarks_actions({ action: 'remove', bookmarkId: 'b1' }, ctx);
      expect(db.deleteConversationTag).toHaveBeenCalledWith('user-1', 'important');
      expect(removed).toMatchObject({ ok: true, data: { removed: true } });
    });

    it('rejects cross-user conversations, message bookmarks and missing bookmarks', async () => {
      const db = makeDb({
        getConversationTags: jest.fn().mockResolvedValue([]),
        createConversationTag: jest.fn(),
        getConvo: jest.fn().mockResolvedValue(null),
        updateTagsForConversation: jest.fn(),
        deleteConversationTag: jest.fn().mockResolvedValue(null),
      });
      const handlers = createCoreContentActionHandlers({ db });

      await expect(
        handlers.bookmarks_actions({ action: 'add', label: 'x', conversationId: 'c-other' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(db.createConversationTag).not.toHaveBeenCalled();

      await expect(
        handlers.bookmarks_actions({ action: 'add', label: 'x', messageId: 'm1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });

      await expect(
        handlers.bookmarks_actions({ action: 'remove', label: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
    });
  });

  describe('memories_actions', () => {
    it('lists, remembers with and without a key, forgets and toggles preferences', async () => {
      const db = makeDb({
        getAllUserMemories: jest
          .fn()
          .mockResolvedValue([
            { _id: 'm1', key: 'favourite_food', value: 'dosa', updated_at: '2026-01-01' },
          ]),
        setMemory: jest.fn().mockResolvedValue({ ok: true }),
        deleteMemory: jest.fn().mockResolvedValue({ ok: true }),
        toggleUserMemories: jest.fn().mockResolvedValue({ personalization: { memories: false } }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const list = await handlers.memories_actions({ action: 'list' }, ctx);
      expect(db.getAllUserMemories).toHaveBeenCalledWith('user-1');
      expect(list).toMatchObject({
        ok: true,
        data: { memories: [{ id: 'm1', key: 'favourite_food', value: 'dosa' }] },
      });

      const remembered = await handlers.memories_actions(
        { action: 'remember', key: 'favourite_food', text: 'idli' },
        ctx,
      );
      expect(db.setMemory).toHaveBeenCalledWith({
        userId: 'user-1',
        key: 'favourite_food',
        value: 'idli',
        tokenCount: 0,
      });
      expect(remembered).toMatchObject({ ok: true, data: { key: 'favourite_food' } });

      const autoKey = await handlers.memories_actions(
        { action: 'remember', text: 'Prefers morning meetings' },
        ctx,
      );
      const savedCall = db.setMemory.mock.calls[1][0];
      expect(savedCall.value).toBe('Prefers morning meetings');
      expect(savedCall.key).toMatch(/^[a-z_]+$/);
      expect(autoKey).toMatchObject({ ok: true, data: { remembered: true } });

      await expect(
        handlers.memories_actions({ action: 'remember', key: 'Bad Key', text: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });

      const forgot = await handlers.memories_actions(
        { action: 'forget', key: 'favourite_food' },
        ctx,
      );
      expect(db.deleteMemory).toHaveBeenCalledWith({ userId: 'user-1', key: 'favourite_food' });
      expect(forgot).toMatchObject({ ok: true, data: { deleted: true } });

      const prefs = await handlers.memories_actions(
        { action: 'update_preferences', enabled: false },
        ctx,
      );
      expect(db.toggleUserMemories).toHaveBeenCalledWith('user-1', false);
      expect(prefs).toMatchObject({
        ok: true,
        data: { enabled: false, preferences: { memories: false } },
      });
    });

    it('returns NOT_FOUND when forgetting a missing memory', async () => {
      const db = makeDb({ deleteMemory: jest.fn().mockResolvedValue({ ok: false }) });
      const handlers = createCoreContentActionHandlers({ db });
      await expect(
        handlers.memories_actions({ action: 'forget', key: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
    });
  });

  describe('schedules_actions', () => {
    it('lists, creates, updates and deletes schedules with real db method names', async () => {
      const created = {
        id: 'sched_1',
        name: 'Morning',
        prompt: 'Check news',
        agent_id: 'agent-1',
        cadence: { frequency: 'cron', expression: '0 9 * * *' },
        timezone: 'UTC',
        enabled: true,
        nextRunAt: new Date('2026-12-26T09:00:00Z'),
      };
      const db = makeDb({
        getSchedulesByUser: jest.fn().mockResolvedValue([created]),
        countSchedulesByUser: jest.fn().mockResolvedValue(0),
        createScheduleWithSlot: jest.fn().mockResolvedValue(created),
        getScheduleById: jest.fn().mockResolvedValue(created),
        updateScheduleById: jest.fn().mockResolvedValue({ ...created, name: 'Renamed' }),
        deleteScheduleById: jest.fn().mockResolvedValue(true),
      });
      const services = {
        getLimits: jest.fn().mockResolvedValue({ enabled: true, maxPerUser: 5 }),
        isUserDeleting: jest.fn().mockResolvedValue(false),
      };
      const handlers = createCoreContentActionHandlers({ db, services });

      const list = await handlers.schedules_actions({ action: 'list' }, ctx);
      expect(db.getSchedulesByUser).toHaveBeenCalledWith('user-1');
      expect(list).toMatchObject({
        ok: true,
        data: { schedules: [{ scheduleId: 'sched_1', name: 'Morning' }] },
      });

      const createResult = await handlers.schedules_actions(
        {
          action: 'create',
          prompt: 'Check news',
          name: 'Morning',
          cron: '0 9 * * *',
          agentId: 'agent-1',
        },
        ctx,
      );
      expect(db.createScheduleWithSlot).toHaveBeenCalledWith(
        expect.objectContaining({
          user: 'user-1',
          name: 'Morning',
          prompt: 'Check news',
          agent_id: 'agent-1',
          cadence: { frequency: 'cron', expression: '0 9 * * *' },
          timezone: 'UTC',
        }),
        5,
      );
      expect(createResult).toMatchObject({ ok: true, data: { scheduleId: 'sched_1' } });

      const updateResult = await handlers.schedules_actions(
        { action: 'update', scheduleId: 'sched_1', patch: { name: 'Renamed' } },
        ctx,
      );
      expect(db.getScheduleById).toHaveBeenCalledWith('sched_1', 'user-1');
      expect(db.updateScheduleById).toHaveBeenCalledWith(
        'sched_1',
        'user-1',
        { name: 'Renamed' },
        {},
      );
      expect(updateResult).toMatchObject({ ok: true, data: { schedule: { name: 'Renamed' } } });

      const deleteResult = await handlers.schedules_actions(
        { action: 'delete', scheduleId: 'sched_1' },
        ctx,
      );
      expect(db.deleteScheduleById).toHaveBeenCalledWith('sched_1', 'user-1');
      expect(deleteResult).toMatchObject({ ok: true, data: { deleted: true } });
    });

    it('validates inputs, ownership and optional schedule services', async () => {
      const db = makeDb({
        getSchedulesByUser: jest.fn(),
        getScheduleById: jest.fn().mockResolvedValue(null),
        createScheduleWithSlot: jest.fn(),
        updateScheduleById: jest.fn(),
        deleteScheduleById: jest.fn().mockResolvedValue(false),
      });
      const handlers = createCoreContentActionHandlers({ db });

      await expect(
        handlers.schedules_actions({ action: 'create', prompt: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });

      await expect(
        handlers.schedules_actions(
          { action: 'create', prompt: 'x', agentId: 'a1', runAt: '2026-12-26T09:00:00Z' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });

      await expect(
        handlers.schedules_actions(
          { action: 'update', scheduleId: 'missing', patch: { name: 'x' } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      await expect(
        handlers.schedules_actions({ action: 'delete', scheduleId: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      await expect(
        handlers.schedules_actions({ action: 'run_now', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
    });

    it('runs now through injected services and reports skipped runs', async () => {
      const schedule = { id: 's1', name: 'Daily', user: 'user-1' };
      const db = makeDb({ getScheduleById: jest.fn().mockResolvedValue(schedule) });
      const fireScheduleNow = jest.fn().mockResolvedValue({ fired: true, conversationId: 'c9' });
      const handlers = createCoreContentActionHandlers({
        db,
        services: {
          getLimits: jest.fn().mockResolvedValue({ enabled: true, maxPerUser: 5 }),
          fireScheduleNow,
        },
      });

      const result = await handlers.schedules_actions({ action: 'run_now', scheduleId: 's1' }, ctx);
      expect(fireScheduleNow).toHaveBeenCalledWith(schedule, { enabled: true, maxPerUser: 5 });
      expect(result).toMatchObject({
        ok: true,
        data: { scheduleId: 's1', conversationId: 'c9', status: 'started' },
      });

      fireScheduleNow.mockResolvedValue({ fired: false, skipped: 'balance', error: 'No credits' });
      await expect(
        handlers.schedules_actions({ action: 'run_now', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    });
  });

  describe('share_actions', () => {
    it('lists links, gets an existing link, creates, updates and revokes', async () => {
      const db = makeDb({
        getSharedLinks: jest.fn().mockResolvedValue({
          links: [{ shareId: 'sh1', title: 'Chat' }],
          nextCursor: null,
          hasNextPage: false,
        }),
        getSharedLink: jest.fn().mockResolvedValue({
          _id: 'id1',
          shareId: 'sh1',
          success: true,
          targetMessageId: null,
          snapshotFiles: true,
        }),
        createSharedLink: jest.fn().mockResolvedValue({
          _id: 'id2',
          shareId: 'sh2',
          conversationId: 'c1',
          targetMessageId: 'm1',
        }),
        updateSharedLink: jest.fn().mockResolvedValue({
          _id: 'id2',
          shareId: 'sh2',
          conversationId: 'c1',
          targetMessageId: 'm2',
        }),
        deleteSharedLink: jest.fn().mockResolvedValue({ success: true, shareId: 'sh2' }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const list = await handlers.share_actions({ action: 'list' }, ctx);
      expect(db.getSharedLinks).toHaveBeenCalledWith(
        'user-1',
        undefined,
        10,
        'createdAt',
        'desc',
        undefined,
      );
      expect(list).toMatchObject({ ok: true, data: { links: [{ shareId: 'sh1' }] } });

      const link = await handlers.share_actions({ action: 'get_link', conversationId: 'c1' }, ctx);
      expect(db.getSharedLink).toHaveBeenCalledWith('user-1', 'c1');
      expect(link).toMatchObject({ ok: true, data: { shareId: 'sh1', conversationId: 'c1' } });

      const created = await handlers.share_actions(
        {
          action: 'create',
          conversationId: 'c1',
          targetId: 'm1',
          expiryHours: 24,
          password: 'secret',
        },
        ctx,
      );
      expect(db.createSharedLink).toHaveBeenCalledWith(
        'user-1',
        'c1',
        'm1',
        expect.any(Date),
        true,
        undefined,
        { passwordHash: expect.any(String) },
      );
      expect(created).toMatchObject({
        ok: true,
        data: { shareId: 'sh2', shareUrl: '/share/sh2' },
      });

      const updated = await handlers.share_actions(
        { action: 'update', shareId: 'sh2', patch: { targetMessageId: 'm2', expiryHours: null } },
        ctx,
      );
      expect(db.updateSharedLink).toHaveBeenCalledWith(
        'user-1',
        'sh2',
        'm2',
        null,
        true,
        undefined,
        undefined,
      );
      expect(updated).toMatchObject({ ok: true, data: { targetMessageId: 'm2' } });

      const revoked = await handlers.share_actions({ action: 'revoke', shareId: 'sh2' }, ctx);
      expect(db.deleteSharedLink).toHaveBeenCalledWith('user-1', 'sh2');
      expect(revoked).toMatchObject({ ok: true, data: { revoked: true } });
    });

    it('returns NOT_FOUND / VALIDATION for missing links and bad input', async () => {
      const db = makeDb({
        getSharedLink: jest.fn().mockResolvedValue({ shareId: null, success: false }),
        deleteSharedLink: jest.fn().mockResolvedValue(null),
        createSharedLink: jest
          .fn()
          .mockRejectedValue(
            Object.assign(new Error('Share already exists'), { code: 'SHARE_EXISTS' }),
          ),
      });
      const handlers = createCoreContentActionHandlers({ db });

      await expect(
        handlers.share_actions({ action: 'get_link', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.share_actions({ action: 'revoke', shareId: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.share_actions({ action: 'create', conversationId: 'c1', password: 'abc' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        handlers.share_actions({ action: 'create', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    });
  });

  describe('files_actions', () => {
    const files = [
      { file_id: 'f1', filename: 'invoice.pdf', type: 'application/pdf', bytes: 120 },
      { file_id: 'f2', filename: 'notes.txt', type: 'text/plain', bytes: 40 },
    ];

    it('lists, searches, attaches with clientAction and deletes owned files', async () => {
      const db = makeDb({
        getFiles: jest.fn().mockImplementation(async (filter: any) => {
          if (filter.file_id) {
            return files.filter(
              (file) => file.file_id === filter.file_id && filter.user === 'user-1',
            );
          }
          return files;
        }),
        deleteFiles: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const list = await handlers.files_actions({ action: 'list', limit: 1 }, ctx);
      expect(db.getFiles).toHaveBeenCalledWith({ user: 'user-1' });
      expect(list).toMatchObject({ ok: true, data: { total: 2, files: [{ fileId: 'f1' }] } });

      const search = await handlers.files_actions({ action: 'search', q: 'invoice' }, ctx);
      expect(search).toMatchObject({ ok: true, data: { files: [{ fileId: 'f1' }] } });

      const attached = await handlers.files_actions({ action: 'attach', name: 'notes.txt' }, ctx);
      expect(attached).toMatchObject({
        ok: true,
        url: '/files',
        data: { fileId: 'f2', filename: 'notes.txt' },
        clientAction: { type: 'attachFile', fileId: 'f2', filename: 'notes.txt' },
      });

      const deleted = await handlers.files_actions({ action: 'delete', fileId: 'f1' }, ctx);
      expect(db.getFiles).toHaveBeenCalledWith({ file_id: 'f1', user: 'user-1' });
      expect(db.deleteFiles).toHaveBeenCalledWith(['f1']);
      expect(deleted).toMatchObject({ ok: true, data: { fileId: 'f1', deleted: true } });
    });

    it('refuses to attach or delete another user file', async () => {
      const db = makeDb({
        getFiles: jest.fn().mockResolvedValue([]),
        deleteFiles: jest.fn(),
      });
      const handlers = createCoreContentActionHandlers({ db });

      await expect(
        handlers.files_actions({ action: 'attach', fileId: 'f-other' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.files_actions({ action: 'delete', fileId: 'f-other' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(db.deleteFiles).not.toHaveBeenCalled();
    });
  });

  describe('notifications_actions', () => {
    it('lists, counts unread, marks read/all read and deletes', async () => {
      const row = { _id: 'n1', type: 'system', title: 'Hello', body: 'World', read: false };
      const db = makeDb({
        listNotifications: jest.fn().mockResolvedValue([row]),
        countUnreadNotifications: jest.fn().mockResolvedValue(3),
        markNotificationRead: jest.fn().mockResolvedValue({ ...row, read: true }),
        markAllNotificationsRead: jest.fn().mockResolvedValue(2),
        deleteNotification: jest.fn().mockResolvedValue(true),
      });
      const handlers = createCoreContentActionHandlers({ db });

      const list = await handlers.notifications_actions({ action: 'list', limit: 10 }, ctx);
      expect(db.listNotifications).toHaveBeenCalledWith('user-1', { limit: 10 });
      expect(list).toMatchObject({
        ok: true,
        data: { unreadCount: 3, notifications: [{ id: 'n1', title: 'Hello' }] },
      });

      const count = await handlers.notifications_actions({ action: 'unread_count' }, ctx);
      expect(count).toMatchObject({ ok: true, data: { unreadCount: 3 } });

      const read = await handlers.notifications_actions(
        { action: 'mark_read', notificationId: 'n1' },
        ctx,
      );
      expect(read).toMatchObject({ ok: true, data: { read: true } });

      const allRead = await handlers.notifications_actions({ action: 'mark_all_read' }, ctx);
      expect(allRead).toMatchObject({ ok: true, data: { updated: 2 } });

      const deleted = await handlers.notifications_actions(
        { action: 'delete', notificationId: 'n1' },
        ctx,
      );
      expect(db.deleteNotification).toHaveBeenCalledWith('user-1', 'n1');
      expect(deleted).toMatchObject({ ok: true, data: { deleted: true } });
    });

    it('returns NOT_FOUND for another user notification', async () => {
      const db = makeDb({
        markNotificationRead: jest.fn().mockResolvedValue(null),
        deleteNotification: jest.fn().mockResolvedValue(false),
      });
      const handlers = createCoreContentActionHandlers({ db });

      await expect(
        handlers.notifications_actions({ action: 'mark_read', notificationId: 'n-other' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.notifications_actions({ action: 'delete', notificationId: 'n-other' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
    });
  });

  describe('export_actions', () => {
    const messages = [
      { messageId: 'm1', isCreatedByUser: true, text: 'Hello there' },
      { messageId: 'm2', isCreatedByUser: false, sender: 'assistant', text: 'General Kenobi' },
    ];

    const makeExportDb = () =>
      makeDb({
        getConvo: jest
          .fn()
          .mockResolvedValue({ conversationId: 'c1', user: 'user-1', title: 'My Chat' }),
        getMessages: jest.fn().mockResolvedValue(messages),
      });

    it('exports a markdown transcript scoped to the user', async () => {
      const db = makeExportDb();
      const handlers = createCoreContentActionHandlers({ db });

      const result = await handlers.export_actions(
        { action: 'conversation', conversationId: 'c1', format: 'markdown' },
        ctx,
      );

      expect(db.getConvo).toHaveBeenCalledWith('user-1', 'c1');
      expect(db.getMessages).toHaveBeenCalledWith({ conversationId: 'c1', user: 'user-1' });
      expect(result).toMatchObject({
        ok: true,
        url: '/export',
        data: { format: 'markdown', conversationId: 'c1', title: 'My Chat', truncated: false },
      });
      expect(result.data?.markdown).toContain('# My Chat');
      expect(result.data?.markdown).toContain('## User');
      expect(result.data?.markdown).toContain('Hello there');
      expect(result.data?.markdown).toContain('## Assistant');
      expect(result.data?.markdown).toContain('General Kenobi');
    });

    it('exports JSON with message metadata', async () => {
      const db = makeExportDb();
      const handlers = createCoreContentActionHandlers({ db });

      const result = await handlers.export_actions(
        { action: 'conversation', conversationId: 'c1', format: 'json' },
        ctx,
      );

      expect(result.ok).toBe(true);
      const parsed = JSON.parse(String(result.data?.json));
      expect(parsed).toMatchObject({
        conversationId: 'c1',
        title: 'My Chat',
        format: 'json',
        messageCount: 2,
        totalMessages: 2,
      });
      expect(parsed.messages).toEqual([
        expect.objectContaining({ messageId: 'm1', isCreatedByUser: true, text: 'Hello there' }),
        expect.objectContaining({
          messageId: 'm2',
          isCreatedByUser: false,
          text: 'General Kenobi',
        }),
      ]);
    });

    it('returns a print clientAction for pdf', async () => {
      const db = makeExportDb();
      const handlers = createCoreContentActionHandlers({ db });

      const result = await handlers.export_actions(
        { action: 'conversation', conversationId: 'c1', format: 'pdf' },
        ctx,
      );

      expect(result).toMatchObject({
        ok: true,
        data: { format: 'pdf' },
        clientAction: { type: 'printConversation', title: 'My Chat' },
      });
      expect(result.clientAction?.markdown).toContain('# My Chat');
      expect(result.summary).toContain('Print view ready');
    });

    it('caps markdown at 100k chars and rejects missing/cross-user conversations', async () => {
      const bigDb = makeDb({
        getConvo: jest
          .fn()
          .mockResolvedValue({ conversationId: 'c1', user: 'user-1', title: 'Big' }),
        getMessages: jest
          .fn()
          .mockResolvedValue([
            { messageId: 'm1', isCreatedByUser: true, text: 'x'.repeat(120_000) },
          ]),
      });
      const bigHandlers = createCoreContentActionHandlers({ db: bigDb });
      const big = await bigHandlers.export_actions(
        { action: 'conversation', conversationId: 'c1', format: 'markdown' },
        ctx,
      );
      expect(big.data?.truncated).toBe(true);
      expect(String(big.data?.markdown).length).toBeLessThan(101_000);
      expect(big.data?.markdown).toContain('Export truncated');

      const missingDb = makeDb({
        getConvo: jest.fn().mockResolvedValue(null),
        getMessages: jest.fn(),
      });
      const missingHandlers = createCoreContentActionHandlers({ db: missingDb });
      await expect(
        missingHandlers.export_actions(
          { action: 'conversation', conversationId: 'c-other', format: 'markdown' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(missingDb.getMessages).not.toHaveBeenCalled();

      await expect(
        missingHandlers.export_actions({ action: 'conversation', format: 'xml' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        missingHandlers.export_actions(
          { action: 'conversation', conversationId: 'c1', format: 'xml' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    });
  });
});
