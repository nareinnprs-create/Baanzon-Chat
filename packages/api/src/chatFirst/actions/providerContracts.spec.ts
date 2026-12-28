import type { IndiaRecordLike } from '~/india/core';
import { createCorePlatformActionHandlers } from './corePlatform';
import { createIndiaCoreActionHandlers } from './indiaCore';
import { createOpraizCompleter } from '~/india/core/llm';

const USER_ID = '507f1f77bcf86cd799439011';
const FIXED_NOW = new Date('2026-12-25T03:30:00.000Z');

function createMemoryDb() {
  const records = new Map<string, IndiaRecordLike>();
  let counter = 0;
  const db = {
    async createIndiaRecord(userId: string, kind: string, data: Record<string, unknown>) {
      counter += 1;
      const id = `rec-${counter}`;
      const createdAt = new Date(FIXED_NOW.getTime() + counter * 1000).toISOString();
      const record: IndiaRecordLike = {
        id,
        user: userId,
        kind,
        data: { ...data },
        createdAt,
        updatedAt: createdAt,
      };
      records.set(id, record);
      return { ...record, data: { ...record.data } };
    },
    async listIndiaRecords(
      userId: string,
      kind: string,
      options?: { limit?: number; filter?: Record<string, unknown> },
    ) {
      let rows = [...records.values()].filter((row) => row.user === userId && row.kind === kind);
      if (options?.filter) {
        rows = rows.filter((row) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => row.data[key] === value,
          ),
        );
      }
      return rows.slice(0, options?.limit ?? 50).map((row) => ({ ...row, data: { ...row.data } }));
    },
    async getIndiaRecord(userId: string, kind: string, id: string) {
      const row = records.get(id);
      return row && row.user === userId && row.kind === kind
        ? { ...row, data: { ...row.data } }
        : null;
    },
    async updateIndiaRecord(
      userId: string,
      kind: string,
      id: string,
      patch: Record<string, unknown>,
    ) {
      const row = records.get(id);
      if (!row || row.user !== userId || row.kind !== kind) {
        return null;
      }
      row.data = { ...row.data, ...patch };
      row.updatedAt = new Date(FIXED_NOW.getTime() + ++counter * 1000).toISOString();
      return { ...row, data: { ...row.data } };
    },
    async deleteIndiaRecord(userId: string, kind: string, id: string) {
      const row = records.get(id);
      if (!row || row.user !== userId || row.kind !== kind) {
        return false;
      }
      records.delete(id);
      return true;
    },
    listTasks: jest.fn(async () => []),
    listStudySets: jest.fn(async () => []),
    listNotifications: jest.fn(async () => []),
  };
  return db;
}

function handlersFor(
  env: Record<string, string | undefined>,
  fetchImpl?: jest.Mock,
  db = createMemoryDb(),
) {
  const handlers = createIndiaCoreActionHandlers({
    db: db as any,
    env,
    now: () => FIXED_NOW,
    ...(fetchImpl ? { fetchImpl: fetchImpl as unknown as typeof fetch } : {}),
  });
  return { handlers, db, ctx: { userId: USER_ID, now: () => FIXED_NOW } };
}

function response(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: jest.fn(async () => body),
    text: jest.fn(async () => (typeof body === 'string' ? body : JSON.stringify(body))),
  };
}

describe('provider contracts — no fake success without configuration', () => {
  describe('WhatsApp / Telegram messaging', () => {
    it('reports both channels unconfigured in production and refuses to send', async () => {
      const fetchImpl = jest.fn();
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'production' }, fetchImpl);

      const status = await handlers.messaging_actions({ action: 'status' }, ctx);
      expect(status.ok).toBe(true);
      expect(status.data?.channels).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ channel: 'whatsapp', configured: false, mode: 'unconfigured' }),
          expect.objectContaining({ channel: 'telegram', configured: false, mode: 'unconfigured' }),
        ]),
      );
      expect(status.summary).toContain('whatsapp: unconfigured');
      expect(status.summary).toContain('telegram: unconfigured');

      const sent = await handlers.messaging_actions(
        { action: 'send', channel: 'whatsapp', to: '9876543210', text: 'Hello' },
        ctx,
      );
      expect(sent.ok).toBe(false);
      expect(sent.code).toBe('SEND_FAILED');
      expect(sent.data).toMatchObject({
        ok: false,
        mode: 'unconfigured',
        configured: false,
        error: 'not_configured',
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('uses live WhatsApp API only when credentials are configured and propagates provider errors', async () => {
      const env = {
        NODE_ENV: 'production',
        WHATSAPP_ACCESS_TOKEN: 'wa-token',
        WHATSAPP_PHONE_NUMBER_ID: '123456',
      };
      const okFetch = jest.fn(async () => response({ messages: [{ id: 'wamid.42' }] }));
      const { handlers, ctx } = handlersFor(env, okFetch);

      const sent = await handlers.messaging_actions(
        { action: 'send', channel: 'whatsapp', to: '9876543210', text: 'Namaste' },
        ctx,
      );
      expect(sent.ok).toBe(true);
      expect(sent.data).toMatchObject({
        ok: true,
        messageId: 'wamid.42',
        mode: 'live',
        configured: true,
      });
      expect(okFetch).toHaveBeenCalledTimes(1);
      const [url, init] = okFetch.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('https://graph.facebook.com/v20.0/123456/messages');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer wa-token');
      expect(JSON.parse(String(init.body))).toMatchObject({
        messaging_product: 'whatsapp',
        to: '9876543210',
        text: { body: 'Namaste' },
      });

      const failFetch = jest.fn(async () =>
        response({ error: 'down' }, { ok: false, status: 503 }),
      );
      const failing = handlersFor(env, failFetch);
      const failed = await failing.handlers.messaging_actions(
        { action: 'send', channel: 'whatsapp', to: '9876543210', text: 'Namaste' },
        failing.ctx,
      );
      expect(failed.ok).toBe(false);
      expect(failed.code).toBe('SEND_FAILED');
      expect(failed.data).toMatchObject({
        ok: false,
        mode: 'live',
        configured: true,
        error: 'provider_error_503',
      });
    });

    it('uses live Telegram API when configured and surfaces network errors', async () => {
      const env = { NODE_ENV: 'production', TELEGRAM_BOT_TOKEN: 'bot-token' };
      const okFetch = jest.fn(async () => response({ result: { message_id: 77 } }));
      const { handlers, ctx } = handlersFor(env, okFetch);

      const sent = await handlers.messaging_actions(
        { action: 'send', channel: 'telegram', to: '12345', text: 'Hi' },
        ctx,
      );
      expect(sent.ok).toBe(true);
      expect(sent.data).toMatchObject({ messageId: '77', mode: 'live', configured: true });
      expect(String((okFetch.mock.calls[0] as unknown as [string])[0])).toBe(
        'https://api.telegram.org/botbot-token/sendMessage',
      );

      const throwFetch = jest.fn(async () => {
        throw new Error('network down');
      });
      const failing = handlersFor(env, throwFetch);
      const failed = await failing.handlers.messaging_actions(
        { action: 'send', channel: 'telegram', to: '12345', text: 'Hi' },
        failing.ctx,
      );
      expect(failed.ok).toBe(false);
      expect(failed.data).toMatchObject({ ok: false, error: 'network down', mode: 'live' });
    });
  });

  describe('OCR document scanning', () => {
    it('marks text-only scans as text mode without claiming a live provider', async () => {
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'production' });
      const result = await handlers.document_ai_actions(
        { action: 'ocr', text: 'GST invoice INV-1 total 500' },
        ctx,
      );
      expect(result.ok).toBe(true);
      expect(result.data?.document).toMatchObject({
        mode: 'text',
        provider: 'text',
        configured: false,
      });
    });

    it('returns an explicit unconfigured OCR document in production when credentials are missing', async () => {
      const fetchImpl = jest.fn();
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'production' }, fetchImpl);
      const result = await handlers.document_ai_actions(
        { action: 'ocr', imageBase64: 'aGVsbG8=', fileName: 'bill.png' },
        ctx,
      );
      expect(result.ok).toBe(false);
      expect(result.summary).toContain('OCR provider is not configured');
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('calls the configured OCR provider and does not report success on provider failure', async () => {
      const env = {
        NODE_ENV: 'production',
        OCR_API_URL: 'https://ocr.example/extract',
        OCR_API_KEY: 'ocr-secret',
        OCR_PROVIDER: 'vision',
      };
      const okFetch = jest.fn(async () =>
        response({ result: { text: 'Tax Invoice INV-9 total 900', confidence: 91 } }),
      );
      const ok = handlersFor(env, okFetch);
      const scanned = await ok.handlers.document_ai_actions(
        { action: 'ocr', imageBase64: 'aGVsbG8=', fileName: 'invoice.png' },
        ok.ctx,
      );
      expect(scanned.ok).toBe(true);
      expect(scanned.data?.document).toMatchObject({
        mode: 'live',
        provider: 'vision',
        configured: true,
        confidence: 0.91,
      });
      const [, ocrInit] = okFetch.mock.calls[0] as unknown as [string, RequestInit];
      expect(ocrInit.headers).toMatchObject({
        Authorization: 'Bearer ocr-secret',
      });

      const failFetch = jest.fn(async () => response({}, { ok: false, status: 500 }));
      const failing = handlersFor(env, failFetch);
      const failed = await failing.handlers.document_ai_actions(
        { action: 'ocr', imageBase64: 'aGVsbG8=', fileName: 'invoice.png' },
        failing.ctx,
      );
      expect(failed.ok).toBe(false);
      expect(failed.summary).toContain('OCR provider returned 500');
    });

    it('uses deterministic mock OCR only outside production', async () => {
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'test' });
      const result = await handlers.document_ai_actions(
        { action: 'ocr', imageBase64: 'aGVsbG8=', fileName: 'bill.png' },
        ctx,
      );
      expect(result.data?.document).toMatchObject({ mode: 'mock', configured: false });
    });
  });

  describe('UPI payments', () => {
    it('refuses UPI create/verify in production without UPI_VPA and UPI_PROVIDER', async () => {
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'production' });
      const created = await handlers.payments_actions(
        { action: 'upi_create', planId: 'student-daily' },
        ctx,
      );
      expect(created.ok).toBe(false);
      expect(created.summary).toContain('UPI payments are not configured');
      expect(JSON.stringify(created)).not.toContain('upi://pay');
    });

    it('reports mock mode explicitly in non-production and verifies mock payments', async () => {
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'test' });
      const created = await handlers.payments_actions(
        { action: 'upi_create', planId: 'student-daily' },
        ctx,
      );
      expect(created.ok).toBe(true);
      expect(created.data).toMatchObject({ mode: 'mock' });
      expect(created.summary).toContain('mock');
      const payment = created.data?.payment as { id: string; upiUri: string; mode: string };
      expect(payment.upiUri.startsWith('upi://pay')).toBe(true);
      expect(payment.mode).toBe('mock');

      const verified = await handlers.payments_actions(
        { action: 'upi_verify', transactionId: payment.id },
        ctx,
      );
      expect(verified.ok).toBe(true);
      expect(verified.data).toMatchObject({
        mode: 'mock',
        payment: { status: 'paid', mode: 'mock' },
      });
      expect(String((verified.data?.payment as { providerTxnId: string }).providerTxnId)).toMatch(
        /^MOCK-/,
      );
    });

    it('propagates live UPI verification provider failures and successes', async () => {
      const env = {
        NODE_ENV: 'production',
        UPI_VPA: 'baanzon@upi',
        UPI_PROVIDER: 'razorpay',
        UPI_VERIFY_URL: 'https://verify.example/upi',
      };
      const throwFetch = jest.fn(async () => {
        throw new Error('timeout');
      });
      const failing = handlersFor(env, throwFetch);
      const created = await failing.handlers.payments_actions(
        { action: 'upi_create', planId: 'student-daily' },
        failing.ctx,
      );
      expect(created.ok).toBe(true);
      expect(created.data).toMatchObject({ mode: 'live' });
      const paymentId = (created.data?.payment as { id: string }).id;

      const unreachable = await failing.handlers.payments_actions(
        { action: 'upi_verify', transactionId: paymentId },
        failing.ctx,
      );
      expect(unreachable.ok).toBe(false);
      expect(unreachable.summary).toContain('UPI provider verification request failed');

      const okFetch = jest.fn(async () => response({ paid: true, providerTxnId: 'RZP-TXN-123' }));
      const ok = handlersFor(env, okFetch);
      const okCreated = await ok.handlers.payments_actions(
        { action: 'upi_create', planId: 'student-daily' },
        ok.ctx,
      );
      const okVerified = await ok.handlers.payments_actions(
        { action: 'upi_verify', transactionId: (okCreated.data?.payment as { id: string }).id },
        ok.ctx,
      );
      expect(okVerified.ok).toBe(true);
      expect(okVerified.data).toMatchObject({
        mode: 'live',
        payment: { status: 'paid', providerTxnId: 'RZP-TXN-123' },
      });

      const notPaid = handlersFor(
        env,
        jest.fn(async () => response({ paid: false })),
      );
      const notPaidCreated = await notPaid.handlers.payments_actions(
        { action: 'upi_create', planId: 'student-daily' },
        notPaid.ctx,
      );
      const rejected = await notPaid.handlers.payments_actions(
        {
          action: 'upi_verify',
          transactionId: (notPaidCreated.data?.payment as { id: string }).id,
        },
        notPaid.ctx,
      );
      expect(rejected.ok).toBe(false);
      expect(rejected.summary).toContain('not confirmed by the UPI provider');
    });

    it('fails closed when live verification has no verify URL', async () => {
      const env = {
        NODE_ENV: 'production',
        UPI_VPA: 'baanzon@upi',
        UPI_PROVIDER: 'razorpay',
      };
      const { handlers, ctx } = handlersFor(env);
      const created = await handlers.payments_actions(
        { action: 'upi_create', planId: 'student-daily' },
        ctx,
      );
      const paymentId = (created.data?.payment as { id: string }).id;
      const missing = await handlers.payments_actions(
        { action: 'upi_verify', transactionId: paymentId },
        ctx,
      );
      expect(missing.ok).toBe(false);
      expect(missing.summary).toContain('UPI_VERIFY_URL');
      const badFormat = await handlers.payments_actions(
        { action: 'upi_verify', transactionId: paymentId, utr: 'bad!' },
        ctx,
      );
      expect(badFormat.ok).toBe(false);
      expect(badFormat.summary).toContain('UPI_VERIFY_URL');
    });
  });

  describe('India connectors', () => {
    it('reports unconfigured connectors in production and refuses connect/execute', async () => {
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'production' });
      const status = await handlers.india_connectors_actions(
        { action: 'status', provider: 'tally' },
        ctx,
      );
      expect(status.ok).toBe(true);
      expect(status.data?.connector).toMatchObject({
        provider: 'tally',
        configured: false,
        mode: 'unconfigured',
        connected: false,
        missingEnvKeys: ['TALLY_API_URL', 'TALLY_COMPANY'],
      });

      const connect = await handlers.india_connectors_actions(
        { action: 'connect', provider: 'tally' },
        ctx,
      );
      expect(connect.ok).toBe(false);
      expect(connect.summary).toContain('Tally is not configured');

      const execute = await handlers.india_connectors_actions(
        { action: 'execute', provider: 'tally', operation: 'sync_ledgers' },
        ctx,
      );
      expect(execute.ok).toBe(false);
      expect(execute.summary).toContain('Tally is not configured');
    });

    it('marks mock connector connections and executions as mock, never live', async () => {
      const { handlers, ctx } = handlersFor({ NODE_ENV: 'test' });
      const connected = await handlers.india_connectors_actions(
        { action: 'connect', provider: 'tally', accountLabel: 'Demo Co' },
        ctx,
      );
      expect(connected.ok).toBe(true);
      expect(connected.data).toMatchObject({ mode: 'mock', configured: false });
      expect(connected.data?.connector).toMatchObject({ connected: true, mode: 'mock' });

      const executed = await handlers.india_connectors_actions(
        { action: 'execute', provider: 'tally', operation: 'sync_ledgers' },
        ctx,
      );
      expect(executed.ok).toBe(true);
      expect(executed.data).toMatchObject({
        provider: 'tally',
        operation: 'sync_ledgers',
        mode: 'mock',
        configured: false,
      });
      expect(executed.data?.result).toMatchObject({ mock: true, status: 'completed' });

      const unknownOp = await handlers.india_connectors_actions(
        { action: 'execute', provider: 'tally', operation: 'drop_database' },
        ctx,
      );
      expect(unknownOp.ok).toBe(false);
      expect(unknownOp.summary).toContain('Unknown operation');
    });

    it('connects live connectors and executes through the configured provider', async () => {
      const env = {
        NODE_ENV: 'production',
        TALLY_API_URL: 'https://tally.example',
        TALLY_COMPANY: 'Demo Co',
      };
      const fetchImpl = jest.fn(async () => response({ ledgers: [{ name: 'Sales' }] }));
      const { handlers, ctx } = handlersFor(env, fetchImpl);
      const status = await handlers.india_connectors_actions(
        { action: 'status', provider: 'tally' },
        ctx,
      );
      expect(status.data?.connector).toMatchObject({
        configured: true,
        mode: 'live',
        connected: false,
      });

      const connect = await handlers.india_connectors_actions(
        { action: 'connect', provider: 'tally' },
        ctx,
      );
      expect(connect.ok).toBe(true);
      expect(connect.data).toMatchObject({ mode: 'live' });
      expect(connect.data?.connector).toMatchObject({ connected: true, mode: 'live' });

      const execute = await handlers.india_connectors_actions(
        { action: 'execute', provider: 'tally', operation: 'sync_ledgers' },
        ctx,
      );
      expect(execute.ok).toBe(true);
      expect(execute.data).toMatchObject({ mode: 'live' });
      expect(fetchImpl).toHaveBeenCalledWith(
        expect.stringContaining('https://tally.example/ledgers'),
        expect.objectContaining({ method: 'GET' }),
      );
    });
  });

  describe('LLM gateway (Opraiz)', () => {
    it('returns undefined unless both OPRAIZ_BASEURL and OPRAIZ_API_KEY are configured', () => {
      expect(createOpraizCompleter({})).toBeUndefined();
      expect(createOpraizCompleter({ OPRAIZ_BASEURL: 'https://gw.example/v1' })).toBeUndefined();
      expect(createOpraizCompleter({ OPRAIZ_API_KEY: 'secret' })).toBeUndefined();
    });

    it('calls the configured gateway with model and auth and surfaces failures', async () => {
      const fetchImpl = jest.fn(async () =>
        response({ choices: [{ message: { content: ' नमस्ते दोस्त ' } }] }),
      );
      const completer = createOpraizCompleter(
        {
          OPRAIZ_BASEURL: 'https://gw.example/v1/',
          OPRAIZ_API_KEY: 'gw-secret',
          INDIA_CORE_MODEL: 'india-model',
        },
        fetchImpl as unknown as typeof fetch,
      );
      expect(completer).toBeDefined();
      await expect(completer!.complete('translate')).resolves.toBe('नमस्ते दोस्त');
      const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('https://gw.example/v1/chat/completions');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer gw-secret');
      expect(JSON.parse(String(init.body))).toMatchObject({
        model: 'india-model',
        messages: [{ role: 'user', content: 'translate' }],
      });

      const badStatus = createOpraizCompleter(
        { OPRAIZ_BASEURL: 'https://gw.example/v1', OPRAIZ_API_KEY: 'gw-secret' },
        jest.fn(async () => response({}, { ok: false, status: 500 })) as unknown as typeof fetch,
      );
      await expect(badStatus!.complete('hi')).rejects.toThrow('Opraiz gateway returned 500');

      const empty = createOpraizCompleter(
        { OPRAIZ_BASEURL: 'https://gw.example/v1', OPRAIZ_API_KEY: 'gw-secret' },
        jest.fn(async () => response({ choices: [] })) as unknown as typeof fetch,
      );
      await expect(empty!.complete('hi')).rejects.toThrow(
        'Opraiz gateway returned an empty response',
      );
    });

    it('falls back to the deterministic language map when the gateway fails', async () => {
      const fetchImpl = jest.fn(async () => response({}, { ok: false, status: 502 }));
      const { handlers, ctx } = handlersFor(
        { OPRAIZ_BASEURL: 'https://gw.example/v1', OPRAIZ_API_KEY: 'gw-secret' },
        fetchImpl,
      );
      const result = await handlers.language_actions(
        { action: 'transform', text: 'Hello', targetLanguage: 'hi', mode: 'standard' },
        ctx,
      );
      expect(result.ok).toBe(true);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(result.data).toMatchObject({ language: 'hi', mode: 'standard' });
      expect(typeof result.data?.text).toBe('string');
    });

    it('uses gateway output when the configured gateway succeeds', async () => {
      const fetchImpl = jest.fn(async () =>
        response({ choices: [{ message: { content: 'नमस्ते' } }] }),
      );
      const { handlers, ctx } = handlersFor(
        { OPRAIZ_BASEURL: 'https://gw.example/v1', OPRAIZ_API_KEY: 'gw-secret' },
        fetchImpl,
      );
      const result = await handlers.language_actions(
        { action: 'transform', text: 'Hello', targetLanguage: 'hi', mode: 'standard' },
        ctx,
      );
      expect(result.ok).toBe(true);
      expect(result.data).toMatchObject({ text: 'नमस्ते', language: 'hi' });
    });
  });

  describe('core platform provider adapters', () => {
    it('returns NOT_CONFIGURED for unconfigured web search, code, file search and MCP', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {}, env: {} });
      const ctx = { userId: USER_ID };
      await expect(
        handlers.web_search_run({ action: 'search', query: 'gst' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        handlers.code_run({ action: 'run', code: 'print(1)' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        handlers.file_search_run({ action: 'search', query: 'invoice' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(handlers.mcp_actions({ action: 'list_servers' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(handlers.mcp_actions({ action: 'list_tools' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
      await expect(
        handlers.mcp_actions({ action: 'run_tool', serverName: 's', toolName: 't' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('propagates provider errors instead of returning success', async () => {
      const handlers = createCorePlatformActionHandlers({
        db: {},
        env: {},
        services: {
          webSearch: jest.fn(async () => ({
            ok: false,
            code: 'WEB_ERROR',
            error: 'quota exceeded',
          })),
          runCode: jest.fn(async () => ({ ok: false, error: 'sandbox unavailable' })),
          fileSearch: jest.fn(async () => ({ ok: false, code: 'RAG_DOWN', summary: 'RAG down' })),
          runMcpTool: jest.fn(async () => ({ ok: false, error: 'tool failed' })),
          getMCPServersList: jest.fn(async (_req: any, res: any) =>
            res.status(401).json({ error: 'unauthorized' }),
          ),
          getMCPTools: jest.fn(async (_req: any, res: any) => res.status(500).json({})),
        },
      });
      const ctx = { userId: USER_ID };

      await expect(
        handlers.web_search_run({ action: 'search', query: 'gst' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'WEB_ERROR', summary: 'quota exceeded' });
      await expect(
        handlers.code_run({ action: 'run', code: 'print(1)' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'CODE_EXECUTION_FAILED' });
      await expect(
        handlers.file_search_run({ action: 'search', query: 'invoice' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'RAG_DOWN' });
      await expect(
        handlers.mcp_actions({ action: 'run_tool', serverName: 's', toolName: 't' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'MCP_TOOL_ERROR' });
      await expect(handlers.mcp_actions({ action: 'list_servers' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'UNAUTHORIZED',
      });
      await expect(handlers.mcp_actions({ action: 'list_tools' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'MCP_ERROR',
      });
    });
  });
});
