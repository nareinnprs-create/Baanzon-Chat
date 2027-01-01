import { createCorePlatformActionHandlers } from './corePlatform';
import { createCoreContentActionHandlers } from './coreContent';
import { createIndiaCoreActionHandlers } from './indiaCore';

const ctx = { userId: 'user-1' };

describe('chat-first action branch coverage — unknown actions and validation', () => {
  describe('indiaCore', () => {
    const createIndia = (
      env: Record<string, string | undefined> = { NODE_ENV: 'test' },
      db: any = {},
    ) =>
      createIndiaCoreActionHandlers({
        db,
        env,
        now: () => new Date('2026-12-25T03:30:00.000Z'),
      });

    it('returns VALIDATION for unknown actions on every India core tool', async () => {
      const handlers = createIndia();
      const tools = [
        'today_actions',
        'document_ai_actions',
        'trust_actions',
        'language_actions',
        'messaging_actions',
        'payments_actions',
        'templates_actions',
        'experts_actions',
        'india_connectors_actions',
        'offline_actions',
      ] as const;
      for (const tool of tools) {
        const result = await handlers[tool]({ action: 'nope' }, ctx);
        expect(result).toMatchObject({
          ok: false,
          code: 'VALIDATION',
          summary: 'Unknown action nope',
        });
      }
    });

    it('validates today habit check-in inputs and handles missing/unknown habits', async () => {
      const handlers = createIndia();
      await expect(handlers.today_actions({ action: 'habit_checkin' }, ctx)).resolves.toMatchObject(
        {
          ok: false,
          code: 'VALIDATION',
          summary: 'habitId or title is required',
        },
      );
      const db = {
        listIndiaRecords: jest.fn(async () => []),
      };
      const withDb = createIndia({ NODE_ENV: 'test' }, db);
      await expect(
        withDb.today_actions({ action: 'habit_checkin', title: 'Missing' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'Habit not found: Missing',
      });
      const badTimezone = await withDb.today_actions(
        { action: 'summary', timezone: 'Not/AZone' },
        ctx,
      );
      expect(badTimezone).toMatchObject({ ok: false, code: 'HTTP_400' });
    });

    it('validates document OCR/action/delete inputs and trust/language payloads', async () => {
      const handlers = createIndia();
      const missingDb = createIndia(
        { NODE_ENV: 'test' },
        {
          getIndiaRecord: jest.fn(async () => null),
          listIndiaRecords: jest.fn(async () => []),
          deleteIndiaRecord: jest.fn(async () => false),
        },
      );
      await expect(handlers.document_ai_actions({ action: 'ocr' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'HTTP_400',
      });
      await expect(
        handlers.document_ai_actions({ action: 'action', documentId: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
      await expect(
        missingDb.document_ai_actions({ action: 'delete', documentId: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_404' });

      await expect(handlers.trust_actions({ action: 'redact' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'HTTP_400',
      });
      await expect(
        handlers.trust_actions({ action: 'update_settings', dataResidency: 'XX' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
      await expect(
        handlers.language_actions({ action: 'detect', text: '' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
      await expect(
        handlers.language_actions({ action: 'transform', text: 'hello' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
      await expect(
        handlers.language_actions(
          { action: 'transform', text: 'hello', targetLanguage: 'xx' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
      await expect(
        handlers.language_actions(
          { action: 'transform', text: 'hello', targetLanguage: 'hi', mode: 'bogus' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
    });

    it('validates messaging send/messages/conversations branches', async () => {
      const handlers = createIndia();
      const missingDb = createIndia(
        { NODE_ENV: 'test' },
        {
          getIndiaRecord: jest.fn(async () => null),
          listIndiaRecords: jest.fn(async () => []),
          deleteIndiaRecord: jest.fn(async () => false),
        },
      );
      await expect(
        handlers.messaging_actions({ action: 'send', channel: 'whatsapp', text: 'hi' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
      await expect(
        handlers.messaging_actions({ action: 'send', channel: 'whatsapp', to: '1', text: '' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_400' });
      await expect(
        missingDb.messaging_actions({ action: 'messages', conversationId: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'HTTP_404' });
      const badChannel = await handlers.messaging_actions(
        { action: 'conversations', channel: 'sms' },
        ctx,
      );
      expect(badChannel).toMatchObject({ ok: false, code: 'HTTP_400' });
      const plans = await handlers.payments_actions({ action: 'plans', audience: 'nobody' }, ctx);
      expect(plans).toMatchObject({ ok: true, summary: '0 plan(s) for nobody.' });
    });

    it('covers template update/delete validation and missing records', async () => {
      const db = {
        getIndiaRecord: jest.fn(async (): Promise<any> => null),
        updateIndiaRecord: jest.fn(async (): Promise<any> => null),
        deleteIndiaRecord: jest.fn(async () => false),
        createIndiaRecord: jest.fn(),
        listIndiaRecords: jest.fn(async (): Promise<any[]> => []),
      };
      const handlers = createIndia({ NODE_ENV: 'test' }, db);

      await expect(
        handlers.templates_actions({ action: 'save', title: '', content: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary: 'title is required' });
      await expect(
        handlers.templates_actions({ action: 'save', title: 'T', content: '' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary: 'content is required' });
      await expect(
        handlers.templates_actions({ action: 'get', templateId: 'unknown-id' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.templates_actions({ action: 'apply', templateId: 'unknown-id' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      await expect(
        handlers.templates_actions({ action: 'template_update', templateId: '' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'templateId is required',
      });
      await expect(
        handlers.templates_actions({ action: 'update', templateId: 'unknown-id' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      db.getIndiaRecord.mockResolvedValueOnce({
        id: 't1',
        data: { title: 'Old', content: 'Body', category: 'custom', role: 'general' },
      });
      await expect(
        handlers.templates_actions({ action: 'update', templateId: 't1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'Provide at least one of title, content, category, role',
      });
      for (const [field, message] of [
        ['title', 'title cannot be empty'],
        ['content', 'content cannot be empty'],
        ['category', 'category cannot be empty'],
        ['role', 'role cannot be empty'],
      ] as const) {
        db.getIndiaRecord.mockResolvedValueOnce({
          id: 't1',
          data: { title: 'Old', content: 'Body', category: 'custom', role: 'general' },
        });
        await expect(
          handlers.templates_actions(
            { action: 'update', templateId: 't1', patch: { [field]: '   ' } },
            ctx,
          ),
        ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary: message });
      }
      db.getIndiaRecord.mockResolvedValueOnce({
        id: 't1',
        data: { title: 'Old', content: 'Body', category: 'custom', role: 'general' },
      });
      await expect(
        handlers.templates_actions(
          { action: 'update', templateId: 't1', patch: { title: 'New' } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      await expect(
        handlers.templates_actions({ action: 'template_delete', templateId: '' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'templateId is required',
      });
      await expect(
        handlers.templates_actions({ action: 'delete', templateId: 'unknown-id' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.templates_actions({ action: 'delete', templateId: 'student-assignment' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    });

    it('surfaces guarded errors with explicit codes and falls back to VALIDATION', async () => {
      const db = {
        listIndiaRecords: jest.fn(async () => {
          const error = new Error('db offline') as Error & { code?: string };
          error.code = 'DB_DOWN';
          throw error;
        }),
        getIndiaRecord: jest.fn(async () => {
          throw new Error('boom');
        }),
      };
      const handlers = createIndia({ NODE_ENV: 'test' }, db);
      await expect(handlers.templates_actions({ action: 'search' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'DB_DOWN',
        summary: 'db offline',
      });
      await expect(handlers.experts_actions({ action: 'search' }, ctx)).resolves.toMatchObject({
        ok: false,
      });
      await expect(
        handlers.india_connectors_actions({ action: 'list' }, ctx),
      ).resolves.toMatchObject({ ok: false });
    });

    it('covers nested connector execute inputs and offline low-data coercion', async () => {
      const records = new Map<string, any>();
      let counter = 0;
      const db = {
        async createIndiaRecord(userId: string, kind: string, data: Record<string, unknown>) {
          const id = `r${++counter}`;
          const record = {
            id,
            user: userId,
            kind,
            data: { ...data },
            createdAt: '2026-12-25T00:00:00.000Z',
            updatedAt: '2026-12-25T00:00:00.000Z',
          };
          records.set(id, record);
          return { ...record, data: { ...record.data } };
        },
        async listIndiaRecords(userId: string, kind: string) {
          return [...records.values()].filter((r) => r.user === userId && r.kind === kind);
        },
        async getIndiaRecord(userId: string, kind: string, id: string) {
          const row = records.get(id);
          return row && row.user === userId && row.kind === kind ? row : null;
        },
        async updateIndiaRecord(userId: string, kind: string, id: string, patch: any) {
          const row = records.get(id);
          if (!row || row.user !== userId || row.kind !== kind) return null;
          row.data = { ...row.data, ...patch };
          return row;
        },
        async deleteIndiaRecord() {
          return false;
        },
      };
      const handlers = createIndia({ NODE_ENV: 'test' }, db);
      await handlers.india_connectors_actions({ action: 'connect', provider: 'tally' }, ctx);
      const nested = await handlers.india_connectors_actions(
        {
          action: 'execute',
          provider: 'tally',
          input: { operation: 'sync_ledgers', params: { company: 'Demo' } },
        },
        ctx,
      );
      expect(nested.ok).toBe(true);
      expect(nested.data?.result).toMatchObject({ mock: true, params: { company: 'Demo' } });

      const lowData = await handlers.offline_actions(
        { action: 'low_data_set', enabled: 'on' },
        ctx,
      );
      expect(lowData.clientAction).toEqual({ type: 'setLowData', enabled: true });
      const off = await handlers.offline_actions({ action: 'low_data_set', enabled: false }, ctx);
      expect(off.clientAction).toEqual({ type: 'setLowData', enabled: false });
    });
  });

  describe('coreContent', () => {
    it('returns VALIDATION for unknown actions on every core content tool', async () => {
      const handlers = createCoreContentActionHandlers({ db: {} });
      for (const tool of Object.keys(handlers)) {
        const result = await handlers[tool]({ action: 'nope' }, ctx);
        expect(result).toMatchObject({
          ok: false,
          code: 'VALIDATION',
          summary: 'Unknown action nope',
        });
      }
    });

    it('covers projects validation, workspace permissions and error branches', async () => {
      const handlers = createCoreContentActionHandlers({ db: {} });
      await expect(handlers.projects_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        handlers.projects_actions({ action: 'create', name: '   ' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary: 'name is required.' });
      await expect(handlers.projects_actions({ action: 'get' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(handlers.projects_actions({ action: 'update' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        handlers.projects_actions({ action: 'assign_conversation', projectId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        handlers.projects_actions({ action: 'add_decision', projectId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(handlers.projects_actions({ action: 'delete' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });

      const db = {
        getChatProject: jest.fn(async () => ({ _id: 'p1', name: 'Alpha' })),
        updateChatProject: jest.fn(async () => null),
        assignConversationToProject: jest.fn(async () => {
          throw new Error('Project not found');
        }),
        addProjectDecision: jest.fn(async () => null),
        deleteChatProject: jest.fn(async () => ({ deletedCount: 0 })),
      };
      const withDb = createCoreContentActionHandlers({ db });
      await expect(
        withDb.projects_actions({ action: 'update', projectId: 'p1', patch: { name: '' } }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'name must be a non-empty string.',
      });
      await expect(
        withDb.projects_actions({ action: 'update', projectId: 'p1', patch: {} }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'No project fields to update.',
      });
      await expect(
        withDb.projects_actions(
          { action: 'update', projectId: 'p1', patch: { workspaceId: '  ' } },
          ctx,
        ),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'workspaceId must be a string or null.',
      });
      await expect(
        withDb.projects_actions(
          { action: 'update', projectId: 'p1', patch: { workspaceId: 'w1' } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      const withForbiddenWorkspace = createCoreContentActionHandlers({
        db,
        services: {
          assertWorkspaceAccess: jest.fn(async () => {
            throw new Error('no');
          }),
        },
      });
      await expect(
        withForbiddenWorkspace.projects_actions(
          { action: 'update', projectId: 'p1', patch: { workspaceId: 'w1' } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      const withAllowedWorkspace = createCoreContentActionHandlers({
        db,
        services: { assertWorkspaceAccess: jest.fn(async () => true) },
      });
      await expect(
        withAllowedWorkspace.projects_actions(
          { action: 'update', projectId: 'p1', patch: { workspaceId: 'w1' } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        withDb.projects_actions(
          { action: 'update', projectId: 'p1', patch: { description: 42, isArchived: true } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        withDb.projects_actions(
          { action: 'assign_conversation', projectId: 'p1', conversationId: 'c1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Project not found.' });
      await expect(
        withDb.projects_actions({ action: 'add_decision', projectId: 'p1', text: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        withDb.projects_actions({ action: 'delete', projectId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      const notConfiguredDb = { getChatProject: jest.fn(async () => ({ _id: 'p1' })) };
      const partial = createCoreContentActionHandlers({ db: notConfiguredDb });
      await expect(
        partial.projects_actions({ action: 'update', projectId: 'p1', patch: { name: 'x' } }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        partial.projects_actions(
          { action: 'assign_conversation', projectId: 'p1', conversationId: 'c1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        partial.projects_actions({ action: 'add_decision', projectId: 'p1', text: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        partial.projects_actions({ action: 'delete', projectId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('covers knowledge validation, RAG error mapping and delete ownership', async () => {
      const disabled = createCoreContentActionHandlers({
        db: {},
        services: { ragDisabled: true },
      });
      await expect(disabled.knowledge_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });

      const ragHandlers = {
        listCollections: jest.fn(async () => ({ ok: false, status: 404, message: 'gone' })),
        createCollection: jest.fn(async () => ({ ok: false, status: 403, message: 'denied' })),
        getCollection: jest.fn(async () => ({ ok: false, status: 503, message: 'down' })),
        addDocument: jest.fn(async () => ({ ok: false, status: 400, message: 'bad' })),
        retrieve: jest.fn(async () => ({ ok: true, data: [] })),
        deleteCollection: jest.fn(async () => ({ ok: true })),
      };
      const rag = createCoreContentActionHandlers({ db: {}, services: { ragHandlers } });
      await expect(rag.knowledge_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
      });
      await expect(
        rag.knowledge_actions({ action: 'create', name: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        rag.knowledge_actions({ action: 'get', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        rag.knowledge_actions({ action: 'add_document', collectionId: 'c1', text: 'hi' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        rag.knowledge_actions({ action: 'retrieve', collectionId: 'c1', query: 'q' }, ctx),
      ).resolves.toMatchObject({ ok: true, summary: 'Found 0 snippet(s) for "q".' });

      const none = createCoreContentActionHandlers({ db: {} });
      await expect(
        none.knowledge_actions({ action: 'create', name: '' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.knowledge_actions({ action: 'create', name: 'x'.repeat(65) }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(none.knowledge_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        none.knowledge_actions({ action: 'create', name: 'ok' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        none.knowledge_actions({ action: 'get', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(none.knowledge_actions({ action: 'get' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        none.knowledge_actions({ action: 'add_document', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.knowledge_actions({ action: 'add_document', collectionId: 'c1', fileId: 'f1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        none.knowledge_actions({ action: 'retrieve', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.knowledge_actions({ action: 'retrieve', collectionId: 'c1', query: 'q' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(none.knowledge_actions({ action: 'delete' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });

      const db = {
        createKnowledgeCollection: jest.fn(async (input: any) => input),
        listKnowledgeCollections: jest.fn(async () => [{ id: 'c1' }]),
        countKnowledgeCollections: jest.fn(async () => 3),
        getKnowledgeCollection: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'c1', userId: 'other', name: 'Other' })
          .mockResolvedValueOnce({ id: 'c1', userId: 'user-1', name: 'Mine' })
          .mockResolvedValueOnce({ id: 'c1', userId: 'user-1', name: 'Mine' }),
        deleteKnowledgeCollection: jest.fn(async () => true),
        getFiles: jest.fn(async () => []),
      };
      const content = createCoreContentActionHandlers({ db });
      await expect(
        content.knowledge_actions({ action: 'create', name: 'private', scope: 'global' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      const adminCtx = { userId: 'user-1', req: { user: { role: 'ADMIN' } } };
      await expect(
        content.knowledge_actions({ action: 'create', name: 'global', scope: 'global' }, adminCtx),
      ).resolves.toMatchObject({ ok: true });
      const listed = await content.knowledge_actions({ action: 'list' }, ctx);
      expect(listed.data).toMatchObject({ total: 3, hasMore: true });
      await expect(
        content.knowledge_actions({ action: 'get', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        content.knowledge_actions({ action: 'delete', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        content.knowledge_actions({ action: 'delete', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: true });

      const noDelete = createCoreContentActionHandlers({
        db: {
          getKnowledgeCollection: jest.fn(async () => ({ id: 'c1', userId: 'user-1' })),
        },
      });
      await expect(
        noDelete.knowledge_actions({ action: 'delete', collectionId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });

      const fileDb = {
        getFiles: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ file_id: 'f1', filename: 'empty.txt', text: '   ' }])
          .mockResolvedValueOnce([{ file_id: 'f1', filename: 'notes.txt', text: 'hello' }]),
      };
      const withFiles = createCoreContentActionHandlers({ db: fileDb, services: { ragHandlers } });
      await expect(
        withFiles.knowledge_actions(
          { action: 'add_document', collectionId: 'c1', fileId: 'f1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        withFiles.knowledge_actions(
          { action: 'add_document', collectionId: 'c1', fileId: 'f1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        withFiles.knowledge_actions(
          { action: 'add_document', collectionId: 'c1', fileId: 'f1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    });

    it('covers prompts validation, ownership and delete error branches', async () => {
      const none = createCoreContentActionHandlers({ db: {} });
      await expect(none.prompts_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(none.prompts_actions({ action: 'save', name: 'n' }, ctx)).resolves.toMatchObject(
        {
          ok: false,
          code: 'VALIDATION',
          summary: 'name and prompt are required.',
        },
      );
      await expect(none.prompts_actions({ action: 'use' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'promptId or name is required.',
      });
      await expect(none.prompts_actions({ action: 'delete' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'promptId or groupId is required.',
      });
      await expect(
        none.prompts_actions({ action: 'use', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        createCoreContentActionHandlers({
          db: { getPrompts: jest.fn(async () => []) },
        }).prompts_actions({ action: 'use', name: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Prompt "x" not found.' });
      await expect(
        none.prompts_actions({ action: 'delete', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        none.prompts_actions({ action: 'delete', groupId: 'g1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });

      const db = {
        getPrompt: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ _id: 'p1', groupId: 'g1', author: 'other', prompt: 'text' })
          .mockResolvedValueOnce({ _id: 'p1', groupId: 'g1', author: 'user-1', prompt: '' })
          .mockResolvedValueOnce({ _id: 'p1', groupId: 'g1', author: 'user-1', prompt: 'text' })
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ _id: 'p1', author: 'user-1', prompt: 'text' })
          .mockResolvedValueOnce({ _id: 'p1', groupId: 'g1', author: 'user-1', prompt: 'text' })
          .mockResolvedValueOnce({ _id: 'p1', groupId: 'g1', author: 'user-1', prompt: 'text' })
          .mockResolvedValueOnce({ _id: 'p1', groupId: 'g1', author: 'user-1', prompt: 'text' }),
        getPromptGroup: jest
          .fn()
          .mockResolvedValueOnce({ _id: 'g1', author: 'other', name: 'Other' })
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ _id: 'g1', author: 'user-1', name: 'Mine' })
          .mockResolvedValueOnce({ _id: 'g1', author: 'other', name: 'Other' })
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ _id: 'g1', author: 'user-1', name: 'Mine' })
          .mockResolvedValueOnce({ _id: 'g1', author: 'user-1', name: 'Mine' })
          .mockResolvedValueOnce({ _id: 'g1', author: 'other', name: 'Other' })
          .mockResolvedValueOnce({ _id: 'g1', author: 'user-1', name: 'Mine' })
          .mockResolvedValueOnce({ _id: 'g1', author: 'user-1', name: 'Mine' }),
        deletePromptGroup: jest
          .fn()
          .mockRejectedValueOnce(new Error('Prompt group not found'))
          .mockResolvedValueOnce({ ok: true }),
        deletePrompt: jest
          .fn()
          .mockRejectedValueOnce(new Error('Failed to delete prompt'))
          .mockResolvedValueOnce({ ok: true }),
        getPromptGroups: jest.fn(async () => ({ promptGroups: [] })),
      };
      const handlers = createCoreContentActionHandlers({ db });
      await expect(
        handlers.prompts_actions({ action: 'use', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Prompt not found.' });
      await expect(
        handlers.prompts_actions({ action: 'use', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        handlers.prompts_actions({ action: 'use', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Prompt "p1" has no text.',
      });
      await expect(
        handlers.prompts_actions({ action: 'use', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        handlers.prompts_actions({ action: 'delete', groupId: 'g1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        handlers.prompts_actions({ action: 'delete', groupId: 'g1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Prompt group not found.',
      });
      await expect(
        handlers.prompts_actions({ action: 'delete', groupId: 'g1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Prompt group not found.',
      });
      await expect(
        handlers.prompts_actions({ action: 'delete', groupId: 'g1' }, ctx),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        handlers.prompts_actions({ action: 'delete', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Prompt not found.' });
      await expect(
        handlers.prompts_actions({ action: 'delete', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Prompt group not found.',
      });
      await expect(
        handlers.prompts_actions({ action: 'delete', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        handlers.prompts_actions({ action: 'delete', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Prompt not found.' });
      await expect(
        handlers.prompts_actions({ action: 'delete', promptId: 'p1' }, ctx),
      ).resolves.toMatchObject({ ok: true });

      const notFoundGroup = createCoreContentActionHandlers({
        db: {
          getPromptGroup: jest.fn(async () => null),
          deletePromptGroup: jest.fn(),
        },
      });
      await expect(
        notFoundGroup.prompts_actions({ action: 'delete', groupId: 'g1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
    });

    it('covers bookmarks, memories, share, files and notifications edge branches', async () => {
      const none = createCoreContentActionHandlers({ db: {} });
      await expect(none.bookmarks_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        none.bookmarks_actions({ action: 'add', label: 'x' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        none.bookmarks_actions({ action: 'add', label: 'x', messageId: 'm1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(none.bookmarks_actions({ action: 'add' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'label is required.',
      });
      await expect(
        none.bookmarks_actions({ action: 'remove', messageId: 'm1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(none.bookmarks_actions({ action: 'remove' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        none.bookmarks_actions({ action: 'remove', label: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });

      const bookmarkDb = {
        getConversationTags: jest.fn(async () => [{ _id: 'b1', tag: 'important' }]),
        createConversationTag: jest.fn(async () => ({ _id: 'b2', tag: 'new' })),
        deleteConversationTag: jest.fn(async () => false),
        getConvo: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ tags: ['other'] })
          .mockResolvedValueOnce(null),
        updateTagsForConversation: jest.fn(async () => true),
      };
      const bookmarks = createCoreContentActionHandlers({ db: bookmarkDb });
      await expect(
        bookmarks.bookmarks_actions({ action: 'add', label: 'x', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Conversation not found.',
      });
      await expect(
        bookmarks.bookmarks_actions({ action: 'add', label: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        bookmarks.bookmarks_actions({ action: 'remove', bookmarkId: 'missing' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Bookmark not found.' });
      await expect(
        bookmarks.bookmarks_actions({ action: 'remove', bookmarkId: 'b1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        bookmarks.bookmarks_actions({ action: 'remove', label: 'x', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Bookmark "x" is not on this conversation.',
      });
      await expect(
        bookmarks.bookmarks_actions({ action: 'remove', label: 'x', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Conversation not found.',
      });

      await expect(none.memories_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(none.memories_actions({ action: 'remember' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'text is required.',
      });
      await expect(
        none.memories_actions({ action: 'remember', key: 'Bad Key', text: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.memories_actions({ action: 'remember', text: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(none.memories_actions({ action: 'forget' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'key is required.',
      });
      await expect(
        none.memories_actions({ action: 'forget', key: 'k' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        none.memories_actions({ action: 'update_preferences', enabled: 'yes' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'enabled must be a boolean.',
      });
      await expect(
        none.memories_actions({ action: 'update_preferences', enabled: true }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });

      const memDb = {
        setMemory: jest.fn(async () => ({ ok: false })),
        deleteMemory: jest.fn(async () => ({ ok: false })),
        toggleUserMemories: jest.fn(async () => null),
      };
      const memories = createCoreContentActionHandlers({ db: memDb });
      await expect(
        memories.memories_actions({ action: 'remember', key: 'ok_key', text: 'x' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'Could not save that memory.',
      });
      await expect(
        memories.memories_actions({ action: 'forget', key: 'ok_key' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        memories.memories_actions({ action: 'update_preferences', enabled: false }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'User not found.' });

      await expect(none.share_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(none.share_actions({ action: 'get_link' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        none.share_actions({ action: 'get_link', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(none.share_actions({ action: 'create' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        none.share_actions({ action: 'create', conversationId: 'c1', targetId: ' ' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.share_actions({ action: 'create', conversationId: 'c1', expiryHours: 0 }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.share_actions({ action: 'create', conversationId: 'c1', password: 'abc' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.share_actions({ action: 'create', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(none.share_actions({ action: 'update' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        none.share_actions({ action: 'update', shareId: 's1', targetMessageId: ' ' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.share_actions({ action: 'update', shareId: 's1', expiredAt: 'not-a-date' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.share_actions({ action: 'update', shareId: 's1', password: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.share_actions({ action: 'update', shareId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(none.share_actions({ action: 'revoke' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        none.share_actions({ action: 'revoke', shareId: 's1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });

      const shareDb = {
        getSharedLinks: jest.fn(async () => ({ links: [], nextCursor: null, hasNextPage: false })),
        getSharedLink: jest.fn(async () => ({ success: false })),
        createSharedLink: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockRejectedValueOnce(Object.assign(new Error('exists'), { code: 'SHARE_EXISTS' }))
          .mockRejectedValueOnce(
            Object.assign(new Error('bad target'), { code: 'TARGET_MESSAGE_NOT_FOUND' }),
          )
          .mockRejectedValueOnce(
            Object.assign(new Error('missing'), { code: 'CONVERSATION_NOT_FOUND' }),
          ),
        updateSharedLink: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockRejectedValueOnce(Object.assign(new Error('missing'), { code: 'SHARE_NOT_FOUND' }))
          .mockRejectedValueOnce(
            Object.assign(new Error('bad target'), { code: 'INVALID_PARAMS' }),
          ),
        deleteSharedLink: jest.fn(async () => false),
      };
      const share = createCoreContentActionHandlers({ db: shareDb });
      await expect(
        share.share_actions({ action: 'get_link', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        share.share_actions({ action: 'create', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Conversation not found.',
      });
      await expect(
        share.share_actions({ action: 'create', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        share.share_actions({ action: 'create', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary: 'bad target' });
      await expect(
        share.share_actions({ action: 'create', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'missing' });
      await expect(
        share.share_actions({ action: 'update', shareId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Shared link not found.' });
      await expect(
        share.share_actions({ action: 'update', shareId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND', summary: 'Shared link not found.' });
      await expect(
        share.share_actions({ action: 'update', shareId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary: 'bad target' });
      await expect(
        share.share_actions({ action: 'revoke', shareId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

      await expect(none.files_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(none.notifications_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(none.notifications_actions({ action: 'mark_read' }, ctx)).resolves.toMatchObject(
        { ok: false, code: 'VALIDATION' },
      );
      await expect(
        none.notifications_actions({ action: 'mark_read', notificationId: 'n1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(none.notifications_actions({ action: 'delete' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        none.notifications_actions({ action: 'delete', notificationId: 'n1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        none.notifications_actions({ action: 'unread_count' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        none.notifications_actions({ action: 'mark_all_read' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });

      const fileDb = {
        getFiles: jest.fn(async () => []),
      };
      const files = createCoreContentActionHandlers({ db: fileDb });
      await expect(files.files_actions({ action: 'search' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'q is required.',
      });
      await expect(files.files_actions({ action: 'attach' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'fileId or name is required.',
      });
      await expect(
        files.files_actions({ action: 'attach', name: 'missing.pdf' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
      });
      await expect(files.files_actions({ action: 'delete' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'fileId is required.',
      });
      await expect(
        files.files_actions({ action: 'delete', fileId: 'missing' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
      });

      const notifyDb = {
        listNotifications: jest.fn(async () => []),
        countUnreadNotifications: jest.fn(async () => 0),
        markNotificationRead: jest.fn(async () => null),
        markAllNotificationsRead: jest.fn(async () => 0),
        deleteNotification: jest.fn(async () => false),
      };
      const notifications = createCoreContentActionHandlers({ db: notifyDb });
      await expect(
        notifications.notifications_actions({ action: 'mark_read', notificationId: 'n1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        notifications.notifications_actions({ action: 'delete', notificationId: 'n1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        notifications.notifications_actions({ action: 'list', unreadOnly: true }, ctx),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        notifications.notifications_actions({ action: 'mark_all_read' }, ctx),
      ).resolves.toMatchObject({ ok: true });

      await expect(none.export_actions({ action: 'conversation' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'conversationId is required.',
      });
      await expect(
        none.export_actions({ action: 'conversation', conversationId: 'c1', format: 'html' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
      await expect(
        none.export_actions({ action: 'conversation', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('covers schedules validation, limits, delete/run_now service branches', async () => {
      const none = createCoreContentActionHandlers({ db: {} });
      await expect(none.schedules_actions({ action: 'list' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(none.schedules_actions({ action: 'create' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'prompt is required.',
      });
      await expect(
        none.schedules_actions({ action: 'create', prompt: 'x' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'agentId is required for scheduled chats.',
      });
      await expect(
        none.schedules_actions({ action: 'create', prompt: 'x', agentId: 'a1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(none.schedules_actions({ action: 'update' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(none.schedules_actions({ action: 'delete' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(none.schedules_actions({ action: 'run_now' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
      await expect(
        none.schedules_actions({ action: 'delete', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        none.schedules_actions({ action: 'run_now', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        none.schedules_actions({ action: 'update', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });

      const baseDb = {
        getSchedulesByUser: jest.fn(async () => []),
        createSchedule: jest.fn(async (data: any) => ({ id: data.id, ...data })),
        createScheduleWithSlot: jest.fn(async (data: any) => ({ id: data.id, ...data })),
        countSchedulesByUser: jest.fn(async () => 0),
        getScheduleById: jest.fn(async () => ({
          id: 's1',
          name: 'Morning',
          enabled: true,
          timezone: 'UTC',
          cadence: { frequency: 'daily', hour: 9, minute: 0 },
        })),
        updateScheduleById: jest.fn(async () => ({ id: 's1', name: 'Updated' })),
        deleteScheduleById: jest.fn(async () => false),
      };
      const services: Record<string, any> = {
        defaultAgentId: 'agent-1',
      };
      const handlers = createCoreContentActionHandlers({ db: baseDb, services });
      const cases: Array<[Record<string, unknown>, string]> = [
        [
          { action: 'create', prompt: 'x', cadence: { frequency: 'bogus' } },
          'Unsupported schedule frequency "bogus".',
        ],
        [
          { action: 'create', prompt: 'x', cadence: { frequency: 'cron' } },
          'cron expression is required.',
        ],
        [
          { action: 'create', prompt: 'x', schedule: 'bogus' },
          'Unsupported schedule "bogus". Use a cron expression or hourly/daily/weekdays/weekly/monthly/once.',
        ],
        [{ action: 'create', prompt: 'x', runAt: 'not-a-date' }, 'runAt must be a valid ISO date.'],
        [{ action: 'create', prompt: 'x', timezone: 'Bad/Zone' }, 'Invalid IANA timezone.'],
        [{ action: 'create', prompt: 'x', cron: 'not a cron' }, 'Invalid cron expression.'],
      ];
      for (const [input, summary] of cases) {
        await expect(handlers.schedules_actions(input, ctx)).resolves.toMatchObject({
          ok: false,
          code: 'VALIDATION',
          summary,
        });
      }
      await expect(
        handlers.schedules_actions(
          { action: 'create', prompt: 'x', cadence: { frequency: 'hourly', hour: 99, minute: 99 } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        handlers.schedules_actions(
          {
            action: 'create',
            prompt: 'x',
            cadence: { frequency: 'monthly', dayOfMonth: 15, hour: 9, minute: 0 },
          },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        handlers.schedules_actions(
          { action: 'create', prompt: 'x', runAt: '2099-01-01T09:00:00Z', timezone: 'UTC' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        handlers.schedules_actions(
          { action: 'create', prompt: 'x', cadence: { frequency: 'weekly', dayOfWeek: 99 } },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        handlers.schedules_actions(
          { action: 'create', prompt: 'x', schedule: 'weekdays', enabled: false },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        handlers.schedules_actions({ action: 'create', prompt: 'x', schedule: '0 9 * * *' }, ctx),
      ).resolves.toMatchObject({ ok: true });

      await expect(
        createCoreContentActionHandlers({
          db: baseDb,
          services: { defaultAgentId: 'a', isUserDeleting: async () => true },
        }).schedules_actions({ action: 'create', prompt: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        createCoreContentActionHandlers({
          db: baseDb,
          services: { defaultAgentId: 'a', getLimits: async () => ({ enabled: false }) },
        }).schedules_actions({ action: 'create', prompt: 'x' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'FORBIDDEN',
        summary: 'Scheduled chats are disabled.',
      });
      await expect(
        createCoreContentActionHandlers({
          db: { ...baseDb, countSchedulesByUser: async () => 10 },
          services: { defaultAgentId: 'a', getLimits: async () => ({ maxPerUser: 10 }) },
        }).schedules_actions({ action: 'create', prompt: 'x' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: expect.stringContaining('Schedule limit reached'),
      });
      await expect(
        createCoreContentActionHandlers({
          db: { ...baseDb, createScheduleWithSlot: async () => 'limit' },
          services: { defaultAgentId: 'a' },
        }).schedules_actions({ action: 'create', prompt: 'x' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: expect.stringContaining('Schedule limit reached'),
      });
      await expect(
        createCoreContentActionHandlers({
          db: { ...baseDb, createSchedule: undefined, createScheduleWithSlot: undefined },
          services: { defaultAgentId: 'a' },
        }).schedules_actions({ action: 'create', prompt: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });

      for (const [patch, summary] of [
        [{ name: ' ' }, 'name must be a non-empty string.'],
        [{ prompt: ' ' }, 'prompt must be a non-empty string.'],
        [{ timezone: 'Bad/Zone' }, 'Invalid IANA timezone.'],
        [{ cadence: { frequency: 'bogus' } }, 'Unsupported schedule frequency "bogus".'],
      ] as const) {
        await expect(
          handlers.schedules_actions({ action: 'update', scheduleId: 's1', patch }, ctx),
        ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary });
      }
      await expect(
        handlers.schedules_actions({ action: 'update', scheduleId: 's1', patch: {} }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'Schedule update must include at least one field.',
      });
      await expect(
        handlers.schedules_actions(
          {
            action: 'update',
            scheduleId: 's1',
            patch: { name: 'N', chatProjectId: null, enabled: true },
          },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: true });

      await expect(
        handlers.schedules_actions({ action: 'delete', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      const deleteService = createCoreContentActionHandlers({
        db: baseDb,
        services: {
          deleteScheduleForOwner: jest
            .fn()
            .mockResolvedValueOnce('not_found')
            .mockResolvedValueOnce('unconfirmed')
            .mockResolvedValueOnce('draining')
            .mockResolvedValueOnce('deleted'),
        },
      });
      for (const expected of [
        { ok: false, code: 'NOT_FOUND' },
        { ok: false, code: 'VALIDATION' },
        { ok: true, summary: expect.stringContaining('in progress') },
        { ok: true, summary: 'Deleted schedule s1.' },
      ]) {
        await expect(
          deleteService.schedules_actions({ action: 'delete', scheduleId: 's1' }, ctx),
        ).resolves.toMatchObject(expected);
      }

      const runBase = createCoreContentActionHandlers({
        db: { ...baseDb, getScheduleById: async () => null },
      });
      await expect(
        runBase.schedules_actions({ action: 'run_now', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
      await expect(
        handlers.schedules_actions({ action: 'run_now', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      const fire = (result: any) =>
        createCoreContentActionHandlers({
          db: baseDb,
          services: {
            getLimits: async () => ({}),
            fireScheduleNow: async () => result,
          },
        });
      await expect(
        fire(null).schedules_actions({ action: 'run_now', scheduleId: 's1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'A run for this schedule is already in progress.',
      });
      await expect(
        fire({ fired: false, skipped: 'limit' }).schedules_actions(
          { action: 'run_now', scheduleId: 's1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION', summary: 'Run skipped (limit).' });
      await expect(
        fire({ fired: false, skipped: 'limit', error: 'too many' }).schedules_actions(
          { action: 'run_now', scheduleId: 's1' },
          ctx,
        ),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'Run skipped (limit: too many).',
      });
      await expect(
        fire({ fired: true, conversationId: 'c9' }).schedules_actions(
          { action: 'run_now', scheduleId: 's1' },
          ctx,
        ),
      ).resolves.toMatchObject({ ok: true, data: { conversationId: 'c9' } });
    });

    it('covers export conversation ownership and empty-message branches', async () => {
      const db = {
        getConvo: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ user: 'other', title: 'X' })
          .mockResolvedValueOnce({ user: 'user-1', title: 'Mine' }),
        getMessages: jest.fn(async () => []),
      };
      const handlers = createCoreContentActionHandlers({ db });
      await expect(
        handlers.export_actions({ action: 'conversation', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'Conversation not found.',
      });
      await expect(
        handlers.export_actions({ action: 'conversation', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });
      await expect(
        handlers.export_actions({ action: 'conversation', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'NOT_FOUND',
        summary: 'No messages found for this conversation.',
      });
      const noMessages = createCoreContentActionHandlers({
        db: { getConvo: jest.fn(async () => ({ user: 'user-1', title: 'Mine' })) },
      });
      await expect(
        noMessages.export_actions({ action: 'conversation', conversationId: 'c1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });
  });

  describe('corePlatform', () => {
    it('covers validation branches across tools', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {}, env: {} });
      const cases: Array<[string, Record<string, unknown>, string]> = [
        [
          'personalization_actions',
          { action: 'create_style', name: 'x' },
          'Provide a style name and instructions.',
        ],
        ['agents_actions', { action: 'get_agent' }, 'Provide an agent id.'],
        [
          'agents_actions',
          { action: 'create_agent', name: 'x' },
          'Provide an agent name and instructions.',
        ],
        ['agents_actions', { action: 'run_agent' }, 'Provide an agent id.'],
        ['agents_actions', { action: 'enable_skill' }, 'Provide a skill id.'],
        [
          'role_actions',
          { action: 'set', role: 'wizard' },
          expect.stringContaining('Unknown role.'),
        ],
        ['mcp_actions', { action: 'run_tool' }, 'Provide a server name and tool name.'],
        ['web_search_run', { action: 'search' }, 'Provide a search query.'],
        ['web_search_run', { action: 'list' }, 'Unknown action list'],
        ['code_run', { action: 'run', code: '   ' }, 'Provide code to run.'],
        ['code_run', { action: 'execute', code: 'x' }, 'Unknown action execute'],
        ['file_search_run', { action: 'search' }, 'Provide a file search query.'],
        ['file_search_run', { action: 'list' }, 'Unknown action list'],
      ];
      for (const [tool, input, summary] of cases) {
        await expect(handlers[tool](input, ctx)).resolves.toMatchObject({
          ok: false,
          code: 'VALIDATION',
          summary,
        });
      }
      const adminCtx = { userId: 'admin-1', req: { user: { role: 'ADMIN' } } };
      await expect(
        handlers.admin_actions({ action: 'users_lookup' }, adminCtx),
      ).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'Provide a user name, email or username to look up.',
      });
      await expect(handlers.admin_actions({ action: 'nope' }, adminCtx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
        summary: 'Unknown action nope',
      });
    });

    it('covers admin lookup/retention fallbacks and audit service shapes', async () => {
      const adminCtx = { userId: 'admin-1', req: { user: { role: 'ADMIN' }, tenantId: 't1' } };
      const viaServices = createCorePlatformActionHandlers({
        db: {},
        env: {},
        services: {
          listAdminAuditLogs: jest.fn(async () => ({ entries: [{ action: 'x' }], total: 1 })),
          findUser: jest.fn(async () => ({ _id: 'u1', email: 'a@b.c', password: 'hidden' })),
          getRetentionPolicy: jest.fn(async () => ({ id: 'r1', days: 30 })),
        },
      });
      await expect(
        viaServices.admin_actions({ action: 'audit_summary' }, adminCtx),
      ).resolves.toMatchObject({ ok: true, data: { total: 1 } });
      const lookup = await viaServices.admin_actions({ action: 'users_lookup', q: 'a' }, adminCtx);
      expect(lookup).toMatchObject({ ok: true, data: { users: [{ email: 'a@b.c' }] } });
      expect(JSON.stringify(lookup)).not.toContain('password');
      await expect(
        viaServices.admin_actions({ action: 'retention_status' }, adminCtx),
      ).resolves.toMatchObject({ ok: true, data: { policies: [{ id: 'r1' }], tenantId: 't1' } });

      const viaDb = createCorePlatformActionHandlers({
        db: {
          listAuditLogPage: jest.fn(async () => ({ entries: [], total: 0 })),
          searchUsers: jest.fn(async () => [{ _id: 'u2', email: 'b@c.d' }]),
          listRetentionPolicies: jest.fn(async () => [{ id: 'r2' }]),
        },
        env: {},
      });
      await expect(
        viaDb.admin_actions({ action: 'audit_summary' }, adminCtx),
      ).resolves.toMatchObject({ ok: true });
      await expect(
        viaDb.admin_actions({ action: 'users_lookup', query: 'b' }, adminCtx),
      ).resolves.toMatchObject({ ok: true, data: { users: [{ email: 'b@c.d' }] } });
      await expect(
        viaDb.admin_actions({ action: 'retention_status' }, adminCtx),
      ).resolves.toMatchObject({ ok: true, data: { policies: [{ id: 'r2' }] } });

      const legacyDb = createCorePlatformActionHandlers({
        db: {
          listAuditLogs: jest.fn(async () => [{ action: 'legacy' }]),
          findUser: jest.fn(async () => ({ _id: 'u3', email: 'c@d.e' })),
          getRetentionPolicy: jest.fn(async () => ({ id: 'r3' })),
        },
        env: {},
      });
      await expect(
        legacyDb.admin_actions({ action: 'audit_summary' }, adminCtx),
      ).resolves.toMatchObject({ ok: true, data: { total: 1 } });
      await expect(
        legacyDb.admin_actions({ action: 'users_lookup', q: 'c' }, adminCtx),
      ).resolves.toMatchObject({ ok: true, data: { users: [{ email: 'c@d.e' }] } });
      await expect(
        legacyDb.admin_actions({ action: 'retention_status' }, adminCtx),
      ).resolves.toMatchObject({ ok: true, data: { policies: [{ id: 'r3' }] } });

      const noAdminData = createCorePlatformActionHandlers({
        db: { getAuditLogs: jest.fn(async () => ({ entries: [], total: 0 })) },
        env: {},
      });
      await expect(
        noAdminData.admin_actions({ action: 'users_lookup', q: 'x' }, adminCtx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        noAdminData.admin_actions({ action: 'retention_status' }, adminCtx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('covers MCP list shape normalization and guarded throws', async () => {
      const handlers = createCorePlatformActionHandlers({
        db: {},
        env: {},
        services: {
          getMCPServersList: jest
            .fn()
            .mockImplementationOnce(async (_req: any, res: any) => res.json([{ name: 's1' }]))
            .mockImplementationOnce(async (_req: any, res: any) =>
              res.json({ servers: [{ name: 's2' }] }),
            )
            .mockImplementationOnce(async (_req: any, res: any) =>
              res.json({ s3: { title: 'S3' } }),
            ),
          getMCPTools: jest.fn(async (_req: any, res: any) =>
            res.json({
              servers: {
                s1: { tools: [{ name: 't1', description: 'desc' }] },
                s2: { tools: 'bad' },
              },
            }),
          ),
          runMcpTool: jest.fn(async () => ({ result: { answer: 42 } })),
        },
      });
      for (const expected of [
        { ok: true, summary: 'Found 1 MCP server(s).' },
        { ok: true, summary: 'Found 1 MCP server(s).' },
        { ok: true, summary: 'Found 1 MCP server(s).' },
      ]) {
        await expect(handlers.mcp_actions({ action: 'list_servers' }, ctx)).resolves.toMatchObject(
          expected,
        );
      }
      await expect(handlers.mcp_actions({ action: 'list_tools' }, ctx)).resolves.toMatchObject({
        ok: true,
        summary: 'Found 1 MCP tool(s) across 2 server(s).',
      });
      await expect(
        handlers.mcp_actions({ action: 'run_tool', serverName: 's', toolName: 't' }, ctx),
      ).resolves.toMatchObject({ ok: true, data: { result: { answer: 42 } } });

      const throwing = createCorePlatformActionHandlers({
        db: {},
        env: {},
        services: {
          webSearch: jest.fn(async () => {
            throw new Error('search exploded');
          }),
        },
      });
      await expect(
        throwing.web_search_run({ action: 'search', query: 'x' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'TOOL_ERROR', summary: 'search exploded' });
    });
  });
});
