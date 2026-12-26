import {
  APPROVAL_TOKEN_TTL_MS,
  CHAT_FIRST_AUDIT_KIND,
  createApprovalToken,
  recordChatFirstAudit,
  verifyApprovalToken,
} from '../safety';
import { createCorePlatformActionHandlers } from './corePlatform';
import { createCoreContentActionHandlers } from './coreContent';
import { createIndiaCoreActionHandlers } from './indiaCore';

const ctx = { userId: 'user-1' };

describe('chat-first failure injection', () => {
  describe('tool handler throws', () => {
    it('returns ok:false instead of throwing for guarded platform tools', async () => {
      const handlers = createCorePlatformActionHandlers({
        db: {},
        env: {},
        services: {
          personalization: jest.fn(async () => {
            throw new Error('personalization down');
          }),
          listAgents: jest.fn(async () => {
            throw new Error('agents down');
          }),
          webSearch: jest.fn(async () => {
            throw new Error('search down');
          }),
          runCode: jest.fn(async () => {
            throw new Error('sandbox down');
          }),
          fileSearch: jest.fn(async () => {
            throw new Error('rag down');
          }),
          runMcpTool: jest.fn(async () => {
            throw new Error('mcp down');
          }),
          listAdminAuditLogs: jest.fn(async () => {
            throw new Error('audit store down');
          }),
        },
      });
      const adminCtx = { userId: 'admin-1', req: { user: { role: 'ADMIN' } } };

      for (const [tool, input, useCtx] of [
        ['personalization_actions', { action: 'get_profile' }, ctx],
        ['web_search_run', { action: 'search', query: 'gst' }, ctx],
        ['code_run', { action: 'run', code: 'print(1)' }, ctx],
        ['file_search_run', { action: 'search', query: 'invoice' }, ctx],
        ['mcp_actions', { action: 'run_tool', serverName: 's', toolName: 't' }, ctx],
        ['admin_actions', { action: 'audit_summary' }, adminCtx],
      ] as const) {
        const result = await handlers[tool](input, useCtx as any);
        expect(result.ok).toBe(false);
        expect(typeof result.summary).toBe('string');
        expect(result.summary.length).toBeGreaterThan(0);
      }
    });

    it('returns ok:false when India core backing store throws', async () => {
      const handlers = createIndiaCoreActionHandlers({
        db: {
          listIndiaRecords: jest.fn(async () => {
            const error = new Error('mongo timeout') as Error & { code?: string };
            error.code = 'DB_TIMEOUT';
            throw error;
          }),
        },
        env: { NODE_ENV: 'test' },
      });
      const result = await handlers.templates_actions({ action: 'search' }, ctx);
      expect(result).toMatchObject({
        ok: false,
        code: 'DB_TIMEOUT',
        summary: 'mongo timeout',
      });
    });

    it('propagates unexpected store errors from core content handlers to the route boundary', async () => {
      const handlers = createCoreContentActionHandlers({
        db: {
          listChatProjects: jest.fn(async () => {
            throw new Error('projects store unavailable');
          }),
          getConversationTags: jest.fn(async () => {
            throw new Error('tags store unavailable');
          }),
        },
      });
      await expect(handlers.projects_actions({ action: 'list' }, ctx)).rejects.toThrow(
        'projects store unavailable',
      );
      await expect(handlers.bookmarks_actions({ action: 'list' }, ctx)).rejects.toThrow(
        'tags store unavailable',
      );
    });
  });

  describe('provider returns error', () => {
    it('maps messaging provider 5xx to SEND_FAILED without recording success', async () => {
      const fetchImpl = jest.fn(async () => ({
        ok: false,
        status: 502,
        json: async () => ({}),
      }));
      const handlers = createIndiaCoreActionHandlers({
        db: {
          createIndiaRecord: jest.fn(),
          listIndiaRecords: jest.fn(async () => []),
        },
        env: {
          NODE_ENV: 'production',
          WHATSAPP_ACCESS_TOKEN: 'token',
          WHATSAPP_PHONE_NUMBER_ID: '123',
        },
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      const result = await handlers.messaging_actions(
        { action: 'send', channel: 'whatsapp', to: '9999999999', text: 'hello' },
        ctx,
      );
      expect(result).toMatchObject({
        ok: false,
        code: 'SEND_FAILED',
        data: { ok: false, error: 'provider_error_502', mode: 'live' },
      });
    });

    it('does not persist OCR output when the configured provider errors', async () => {
      const createIndiaRecord = jest.fn(async (_userId: string, _kind: string, data: any) => ({
        id: 'doc-1',
        data: { ...data },
      }));
      const handlers = createIndiaCoreActionHandlers({
        db: { createIndiaRecord, listIndiaRecords: jest.fn(async () => []) },
        env: {
          NODE_ENV: 'production',
          OCR_API_URL: 'https://ocr.example',
          OCR_API_KEY: 'secret',
        },
        fetchImpl: jest.fn(async () => ({
          ok: false,
          status: 503,
          json: async () => ({}),
        })) as unknown as typeof fetch,
      });
      const result = await handlers.document_ai_actions(
        { action: 'ocr', imageBase64: 'aGVsbG8=', fileName: 'bill.png' },
        ctx,
      );
      expect(result.ok).toBe(true);
      expect(result.data?.document).toMatchObject({
        mode: 'unconfigured',
        configured: true,
        confidence: 0,
        text: '',
      });
      const persisted = createIndiaRecord.mock.calls[0][2] as Record<string, unknown>;
      expect(persisted.ocrError).toContain('OCR provider returned 503');
      expect(persisted.text).toBe('');
    });

    it('reports UPI provider verification errors as failures', async () => {
      const records = new Map<string, any>();
      let counter = 0;
      const db = {
        async createIndiaRecord(userId: string, kind: string, data: Record<string, unknown>) {
          const id = `p${++counter}`;
          const row = {
            id,
            user: userId,
            kind,
            data: { ...data },
            createdAt: '2026-12-25T00:00:00.000Z',
            updatedAt: '2026-12-25T00:00:00.000Z',
          };
          records.set(id, row);
          return row;
        },
        async listIndiaRecords() {
          return [];
        },
        async getIndiaRecord(userId: string, kind: string, id: string) {
          const row = records.get(id);
          return row && row.user === userId && row.kind === kind ? row : null;
        },
        async updateIndiaRecord() {
          return null;
        },
        async deleteIndiaRecord() {
          return false;
        },
      };
      const handlers = createIndiaCoreActionHandlers({
        db,
        env: {
          NODE_ENV: 'production',
          UPI_VPA: 'baanzon@upi',
          UPI_PROVIDER: 'razorpay',
          UPI_VERIFY_URL: 'https://verify.example/upi',
        },
        fetchImpl: jest.fn(async () => ({
          ok: false,
          status: 500,
          json: async () => ({}),
        })) as unknown as typeof fetch,
      });
      const created = await handlers.payments_actions(
        { action: 'upi_create', planId: 'student-daily' },
        ctx,
      );
      const paymentId = (created.data?.payment as { id: string }).id;
      const verified = await handlers.payments_actions(
        { action: 'upi_verify', transactionId: paymentId },
        ctx,
      );
      expect(verified.ok).toBe(false);
      expect(verified.summary).toContain('UPI provider verification failed');
      expect(records.get(paymentId)?.data.status).toBe('pending');
    });
  });

  describe('audit persistence failure', () => {
    it('never throws when audit persistence or logging fails, and redacts previews', async () => {
      const persist = jest.fn(async () => {
        throw new Error('audit collection unavailable');
      });
      const logger = {
        info: jest.fn(() => {
          throw new Error('logger broken');
        }),
        warn: jest.fn(),
      };
      await expect(
        recordChatFirstAudit(
          { persist, logger },
          {
            userId: 'user-1',
            source: 'execute',
            toolId: 'messaging',
            toolName: 'messaging_actions',
            ok: true,
            code: 'OK',
            status: 200,
            durationMs: 12,
            promptPreview: 'Aadhaar 1234 5678 9012 phone 9876543210',
          },
        ),
      ).resolves.toBeUndefined();

      expect(persist).toHaveBeenCalledTimes(1);
      const [userId, kind, payload] = persist.mock.calls[0] as unknown as [
        string,
        string,
        Record<string, unknown>,
      ];
      expect(userId).toBe('user-1');
      expect(kind).toBe(CHAT_FIRST_AUDIT_KIND);
      expect(String(payload.promptPreview)).not.toContain('1234 5678 9012');
      expect(String(payload.promptPreview)).not.toContain('9876543210');
      expect(logger.warn).toHaveBeenCalledWith(
        '[chatFirst] audit persistence failed',
        expect.any(Error),
      );
    });

    it('does not throw when the warning logger itself fails', async () => {
      await expect(
        recordChatFirstAudit(
          {
            persist: jest.fn(async () => {
              throw new Error('disk full');
            }),
            logger: {
              warn: jest.fn(() => {
                throw new Error('logger down');
              }),
            },
          },
          {
            userId: 'user-1',
            source: 'execute',
            toolId: 'study',
            toolName: 'study_create_set',
          } as any,
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('approval token invalid / expired', () => {
    const binding = {
      userId: 'user-1',
      toolId: 'browser-agent',
      toolName: 'browser_navigate',
      input: { url: 'https://example.com', goal: 'Open example' },
    };

    it('rejects missing, malformed, tampered and mis-bound tokens', () => {
      const { token } = createApprovalToken({ ...binding, now: 1_000 });
      expect(verifyApprovalToken(undefined, binding, { now: 1_000 })).toMatchObject({
        ok: false,
        code: 'APPROVAL_INVALID',
      });
      expect(verifyApprovalToken('not-a-token', binding, { now: 1_000 })).toMatchObject({
        ok: false,
        code: 'APPROVAL_INVALID',
      });
      const [payload] = token.split('.');
      expect(verifyApprovalToken(`${payload}.bad`, binding, { now: 1_000 })).toMatchObject({
        ok: false,
        code: 'APPROVAL_INVALID',
      });
      expect(
        verifyApprovalToken(token, { ...binding, userId: 'user-2' }, { now: 1_000 }),
      ).toMatchObject({ ok: false, code: 'APPROVAL_INVALID' });
      expect(
        verifyApprovalToken(
          token,
          { ...binding, input: { url: 'https://evil.example', goal: 'Open example' } },
          { now: 1_000 },
        ),
      ).toMatchObject({ ok: false, code: 'APPROVAL_INVALID' });
    });

    it('rejects expired tokens and accepts tokens before expiry', () => {
      const { token, expiresAt } = createApprovalToken({ ...binding, now: 1_000 });
      expect(expiresAt).toBe(1_000 + APPROVAL_TOKEN_TTL_MS);
      expect(verifyApprovalToken(token, binding, { now: expiresAt - 1 })).toMatchObject({
        ok: true,
      });
      expect(verifyApprovalToken(token, binding, { now: expiresAt })).toEqual({
        ok: false,
        code: 'APPROVAL_EXPIRED',
        error: 'Approval token has expired. Request approval again.',
      });
    });
  });
});
