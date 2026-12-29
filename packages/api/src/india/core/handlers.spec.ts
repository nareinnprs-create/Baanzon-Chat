import express from 'express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import type { IndiaCoreDb, IndiaRecordLike, EnvLike, LlmCompleter } from './types';
import { createIndiaCoreHandlers } from './handlers';

const USER_ID = '507f1f77bcf86cd799439011';
const FIXED_NOW = new Date('2026-12-22T03:30:00.000Z'); // 09:00 IST

function createFakeDb() {
  const records = new Map<string, IndiaRecordLike>();
  let counter = 0;
  const stamp = () => new Date(FIXED_NOW.getTime() + counter * 1000).toISOString();

  const db = {
    records,
    async createIndiaRecord(userId: string, kind: string, data: Record<string, unknown>) {
      counter += 1;
      const id = `rec-${String(counter).padStart(4, '0')}`;
      const createdAt = stamp();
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
      options?: { limit?: number; filter?: Record<string, unknown>; sort?: 'asc' | 'desc' },
    ) {
      let rows = [...records.values()].filter((row) => row.user === userId && row.kind === kind);
      if (options?.filter) {
        rows = rows.filter((row) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => row.data[key] === value,
          ),
        );
      }
      rows.sort((a, b) =>
        options?.sort === 'asc'
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt),
      );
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
      counter += 1;
      row.data = { ...row.data, ...patch };
      row.updatedAt = stamp();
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
    listTasks: jest.fn(async () => [
      {
        id: 't1',
        title: 'Pay GST',
        status: 'open',
        dueAt: '2026-12-22T10:00:00.000Z',
        remindAt: '2026-12-22T04:00:00.000Z',
      },
    ]),
    listStudySets: jest.fn(async () => [{ id: 's1', title: 'Physics', topic: 'Optics' }]),
    listNotifications: jest.fn(async () => [
      { id: 'n1', type: 'system', title: 'Welcome', body: 'Hi', read: false },
    ]),
    getSchedulesByUser: jest.fn(async () => [
      { id: 'sc1', name: 'Daily standup', nextRunAt: '2026-12-22T04:30:00.000Z', enabled: true },
      { id: 'sc2', name: 'Tomorrow', nextRunAt: '2026-12-23T04:30:00.000Z', enabled: true },
    ]),
  };
  return db;
}

function createApp(
  db: ReturnType<typeof createFakeDb>,
  options: { env?: EnvLike; llm?: LlmCompleter; enforcement?: Record<string, unknown> } = {},
) {
  const handlers = createIndiaCoreHandlers({
    db: db as unknown as IndiaCoreDb,
    env: options.env ?? { NODE_ENV: 'test' },
    now: () => FIXED_NOW,
    ...(options.llm ? { llm: options.llm } : {}),
    ...(options.enforcement ? { enforcement: options.enforcement as never } : {}),
  });
  const h = handlers as unknown as Record<string, express.RequestHandler>;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-no-auth'] !== '1') {
      (req as unknown as { user: { id: string } }).user = { id: USER_ID };
    }
    next();
  });
  app.get('/api/india/messaging/:channel/webhook', h.messagingWebhookVerify);
  app.post('/api/india/messaging/:channel/webhook', h.messagingWebhook);
  app.get('/api/india/language/languages', h.getLanguages);
  app.post('/api/india/language/detect', h.detectLanguage);
  app.post('/api/india/language/transform', h.transformLanguage);
  app.get('/api/india/messaging/status', h.getMessagingStatus);
  app.post('/api/india/messaging/send', h.sendMessage);
  app.get('/api/india/messaging/conversations', h.listConversations);
  app.get('/api/india/messaging/conversations/:id/messages', h.listConversationMessages);
  app.get('/api/india/today', h.getToday);
  app.get('/api/india/habits', h.listHabits);
  app.post('/api/india/habits', h.createHabit);
  app.post('/api/india/habits/:id/checkin', h.checkinHabit);
  app.get('/api/india/documents', h.listDocuments);
  app.post('/api/india/documents/ocr', h.ocrDocument);
  app.delete('/api/india/documents/:id', h.deleteDocument);
  app.post('/api/india/documents/:id/actions', h.documentAction);
  app.get('/api/india/trust/settings', h.getTrustSettings);
  app.put('/api/india/trust/settings', h.updateTrustSettings);
  app.post('/api/india/trust/redact', h.redactText);
  app.get('/api/india/trust/audit', h.listTrustAudit);
  app.post('/api/india/trust/citations/verify', h.verifyCitations);
  return app;
}

describe('India core handlers', () => {
  it('serves languages, detection and deterministic transform with optional LLM fallback', async () => {
    const db = createFakeDb();
    const app = createApp(db);
    const languages = await request(app).get('/api/india/language/languages');
    expect(languages.status).toBe(200);
    expect(languages.body.languages).toHaveLength(22);

    const detected = await request(app)
      .post('/api/india/language/detect')
      .send({ text: 'aaj mera kaam kya hai' });
    expect(detected.status).toBe(200);
    expect(detected.body).toMatchObject({ language: 'hinglish', hinglish: true });

    const transformed = await request(app)
      .post('/api/india/language/transform')
      .send({ text: 'hello', targetLanguage: 'hi' });
    expect(transformed.status).toBe(200);
    expect(transformed.body).toEqual({
      text: 'नमस्ते',
      language: 'hi',
      mode: 'standard',
      sourceLanguage: 'en',
    });

    const invalid = await request(app)
      .post('/api/india/language/transform')
      .send({ text: 'hello', targetLanguage: 'zz' });
    expect(invalid.status).toBe(400);

    const llm: LlmCompleter = { complete: jest.fn().mockResolvedValue('नमस्ते जी') };
    const llmApp = createApp(db, { llm });
    const llmResult = await request(llmApp)
      .post('/api/india/language/transform')
      .send({ text: 'hello', targetLanguage: 'hi' });
    expect(llmResult.body.text).toBe('नमस्ते जी');
    expect(llm.complete).toHaveBeenCalled();

    const failingLlm: LlmCompleter = { complete: jest.fn().mockRejectedValue(new Error('down')) };
    const fallbackApp = createApp(db, { llm: failingLlm });
    const fallback = await request(fallbackApp)
      .post('/api/india/language/transform')
      .send({ text: 'hello', targetLanguage: 'hi' });
    expect(fallback.body.text).toBe('नमस्ते');
  });

  it('creates habits, checks in idempotently and lists streaks', async () => {
    const db = createFakeDb();
    const app = createApp(db);
    const created = await request(app)
      .post('/api/india/habits')
      .send({ title: 'Read', cadence: 'daily' });
    expect(created.status).toBe(201);
    expect(created.body.habit).toMatchObject({
      title: 'Read',
      cadence: 'daily',
      targetPerWeek: 7,
      streak: 0,
      doneToday: false,
    });
    const habitId = created.body.habit.id as string;

    const checked = await request(app).post(`/api/india/habits/${habitId}/checkin`).send({});
    expect(checked.status).toBe(200);
    expect(checked.body.habit).toMatchObject({
      id: habitId,
      streak: 1,
      doneToday: true,
      totalCheckins: 1,
    });

    const again = await request(app).post(`/api/india/habits/${habitId}/checkin`).send({});
    expect(again.body.habit.totalCheckins).toBe(1);

    const listed = await request(app).get('/api/india/habits');
    expect(listed.status).toBe(200);
    expect(listed.body.habits).toHaveLength(1);
    expect(listed.body.habits[0]).toMatchObject({ id: habitId, doneToday: true, streak: 1 });

    const missing = await request(app).post('/api/india/habits/missing/checkin').send({});
    expect(missing.status).toBe(404);

    const invalid = await request(app).post('/api/india/habits').send({ title: '' });
    expect(invalid.status).toBe(400);
  });

  it('runs document OCR, actions, listing and deletion with PII redaction', async () => {
    const db = createFakeDb();
    const app = createApp(db);
    const ocr = await request(app).post('/api/india/documents/ocr').send({
      text: 'TAX INVOICE\nGSTIN: 27ABCDE1234F1Z5\nInvoice No: INV-1\nTotal: ₹1,180.00\nPhone 9876543210',
      fileName: 'bill.pdf',
    });
    expect(ocr.status).toBe(201);
    expect(ocr.body.document).toMatchObject({
      type: 'invoice',
      title: 'bill.pdf',
      piiRedacted: true,
      confidence: 0.99,
      mode: 'text',
    });
    expect(ocr.body.document.text).toContain('[PHONE_REDACTED]');
    expect(ocr.body.document.fields).toMatchObject({
      gstin: '27ABCDE1234F1Z5',
      invoiceNo: 'INV-1',
      totalAmount: 1180,
    });
    const documentId = ocr.body.document.id as string;

    const mockImage = await request(app)
      .post('/api/india/documents/ocr')
      .send({ imageBase64: 'aGVsbG8=', fileName: 'note.png' });
    expect(mockImage.status).toBe(201);
    expect(mockImage.body.document.mode).toBe('mock');

    const missingInput = await request(app).post('/api/india/documents/ocr').send({});
    expect(missingInput.status).toBe(400);

    const action = await request(app)
      .post(`/api/india/documents/${documentId}/actions`)
      .send({ action: 'invoice' });
    expect(action.status).toBe(200);
    expect(action.body).toMatchObject({
      ok: true,
      result: { action: 'invoice', invoice: { invoiceNo: 'INV-1', amount: 1180 } },
    });

    const badAction = await request(app)
      .post(`/api/india/documents/${documentId}/actions`)
      .send({ action: 'destroy' });
    expect(badAction.status).toBe(400);

    const list = await request(app).get('/api/india/documents');
    expect(list.body.documents).toHaveLength(2);

    const removed = await request(app).delete(`/api/india/documents/${documentId}`);
    expect(removed.body).toEqual({ ok: true });
    const removedAgain = await request(app).delete(`/api/india/documents/${documentId}`);
    expect(removedAgain.status).toBe(404);
  });

  it('persists trust settings, redacts, audits and verifies citations', async () => {
    const db = createFakeDb();
    const app = createApp(db);
    const initial = await request(app).get('/api/india/trust/settings');
    expect(initial.body).toEqual({
      noTraining: true,
      piiRedaction: true,
      dataResidency: 'IN',
      auditLog: true,
    });

    const updated = await request(app)
      .put('/api/india/trust/settings')
      .send({ noTraining: false, dataResidency: 'GLOBAL' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      noTraining: false,
      piiRedaction: true,
      dataResidency: 'GLOBAL',
      auditLog: true,
    });

    const invalid = await request(app).put('/api/india/trust/settings').send({ auditLog: 'x' });
    expect(invalid.status).toBe(400);

    const redacted = await request(app)
      .post('/api/india/trust/redact')
      .send({ text: 'PAN ABCDE1234F phone 9876543210' });
    expect(redacted.status).toBe(200);
    expect(redacted.body.redactions).toEqual({ aadhaar: 0, pan: 1, phone: 1, email: 0 });
    expect(redacted.body.text).toContain('[PAN_REDACTED]');

    const citations = await request(app)
      .post('/api/india/trust/citations/verify')
      .send({ text: 'According to ICMR, this medicine is safe.' });
    expect(citations.status).toBe(200);
    expect(citations.body.citations).toEqual(
      expect.arrayContaining([expect.objectContaining({ source: 'ICMR', trusted: true })]),
    );
    expect(citations.body.disclaimers.length).toBeGreaterThan(0);
    expect(citations.body.flags).toEqual([]);
    expect(citations.body.trustScore).toBe(100);

    const audit = await request(app).get('/api/india/trust/audit');
    expect(audit.status).toBe(200);
    const actions = audit.body.entries.map((entry: { action: string }) => entry.action);
    expect(actions).toEqual(expect.arrayContaining(['trust.settings.update', 'trust.redact']));
  });

  it('sends messages in mock mode and lists conversations and messages', async () => {
    const db = createFakeDb();
    const app = createApp(db);
    const status = await request(app).get('/api/india/messaging/status');
    expect(status.status).toBe(200);
    expect(status.body.channels.map((channel: { mode: string }) => channel.mode)).toEqual([
      'mock',
      'mock',
    ]);

    const sent = await request(app)
      .post('/api/india/messaging/send')
      .send({ channel: 'whatsapp', to: '919876543210', text: 'Hello Ravi' });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ ok: true, mode: 'mock', configured: false });
    expect(sent.body.messageId).toMatch(/^mock-whatsapp-/);

    const invalid = await request(app)
      .post('/api/india/messaging/send')
      .send({ channel: 'email', to: 'x', text: 'hi' });
    expect(invalid.status).toBe(400);

    const conversations = await request(app).get('/api/india/messaging/conversations');
    expect(conversations.body.conversations).toHaveLength(1);
    const conversationId = conversations.body.conversations[0].id as string;
    expect(conversations.body.conversations[0]).toMatchObject({
      channel: 'whatsapp',
      contactId: '919876543210',
      lastMessage: 'Hello Ravi',
    });

    const messages = await request(app).get(
      `/api/india/messaging/conversations/${conversationId}/messages`,
    );
    expect(messages.status).toBe(200);
    expect(messages.body.messages).toHaveLength(1);
    expect(messages.body.messages[0]).toMatchObject({
      direction: 'outbound',
      text: 'Hello Ravi',
      mode: 'mock',
    });

    const missing = await request(app).get('/api/india/messaging/conversations/nope/messages');
    expect(missing.status).toBe(404);
  });

  it('handles signed inbound webhooks with auto-reply and persistence', async () => {
    const db = createFakeDb();
    const app = createApp(db, {
      env: {
        NODE_ENV: 'test',
        WHATSAPP_VERIFY_TOKEN: 'wa-secret',
        TELEGRAM_WEBHOOK_SECRET: 'tg-secret',
        INDIA_MESSAGING_OWNER_USER_ID: USER_ID,
      },
    });
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: 'Ravi' } }],
                messages: [{ from: '919876543210', id: 'wamid.1', text: { body: 'today' } }],
              },
            },
          ],
        },
      ],
    };
    const unauth = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .send(payload);
    expect(unauth.status).toBe(401);

    const verified = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .set('x-webhook-token', 'wa-secret')
      .send(payload);
    expect(verified.status).toBe(200);
    expect(verified.body.ok).toBe(true);
    expect(verified.body.reply).toMatch(/Today: 1 open task/);
    expect(verified.body.conversationId).toBeTruthy();
    expect(verified.body.mode).toBe('mock');

    const secondPayload = {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: 'Ravi' } }],
                messages: [{ from: '919876543210', id: 'wamid.2', text: { body: 'today' } }],
              },
            },
          ],
        },
      ],
    };
    const second = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .query({ token: 'wa-secret' })
      .send(secondPayload);
    expect(second.body.conversationId).toBe(verified.body.conversationId);

    const replay = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .set('x-webhook-token', 'wa-secret')
      .send(payload);
    expect(replay.status).toBe(200);
    expect(replay.body).toMatchObject({ ok: true, duplicate: true, reply: null });
    expect(replay.body.conversationId).toBe(verified.body.conversationId);

    const messages = await request(app).get(
      `/api/india/messaging/conversations/${verified.body.conversationId}/messages`,
    );
    expect(messages.body.messages).toHaveLength(4);
    expect(messages.body.messages[0]).toMatchObject({ direction: 'inbound', text: 'today' });
    expect(messages.body.messages[1]).toMatchObject({ direction: 'outbound' });

    const telegram = await request(app)
      .post('/api/india/messaging/telegram/webhook')
      .set('x-no-auth', '1')
      .set('x-telegram-bot-api-secret-token', 'tg-secret')
      .send({
        message: {
          message_id: 9,
          from: { id: 5, first_name: 'Asha' },
          chat: { id: 55 },
          text: 'tasks',
        },
      });
    expect(telegram.status).toBe(200);
    expect(telegram.body.reply).toContain('1. Pay GST');

    const ignored = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .set('x-webhook-token', 'wa-secret')
      .send({ entry: [{ changes: [{ value: { statuses: [] } }] }] });
    expect(ignored.body).toMatchObject({ ok: true, ignored: true, conversationId: null });

    const challenge = await request(app)
      .get('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .query({ 'hub.verify_token': 'wa-secret', 'hub.challenge': 'abc123' });
    expect(challenge.status).toBe(200);
    expect(challenge.text).toBe('abc123');
    const badChallenge = await request(app)
      .get('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .query({ 'hub.verify_token': 'wrong', 'hub.challenge': 'abc123' });
    expect(badChallenge.status).toBe(403);
  });

  it('verifies WhatsApp X-Hub-Signature-256 and fails closed without a configured secret', async () => {
    const db = createFakeDb();
    const rawPayload = {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: 'Ravi' } }],
                messages: [{ from: '919876543210', id: 'wamid.sig', text: { body: 'today' } }],
              },
            },
          ],
        },
      ],
    };
    const appSecret = 'meta-secret';
    const raw = JSON.stringify(rawPayload);
    const signature = `sha256=${createHmac('sha256', appSecret).update(raw).digest('hex')}`;
    const app = createApp(db, {
      env: {
        NODE_ENV: 'production',
        WHATSAPP_APP_SECRET: appSecret,
        INDIA_MESSAGING_OWNER_USER_ID: USER_ID,
      },
    });

    const unsigned = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .set('content-type', 'application/json')
      .send(raw);
    expect(unsigned.status).toBe(401);

    const signed = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .set('content-type', 'application/json')
      .set('x-hub-signature-256', signature)
      .send(raw);
    expect(signed.status).toBe(200);
    expect(signed.body.ok).toBe(true);

    const productionUnconfigured = createApp(createFakeDb(), {
      env: { NODE_ENV: 'production', INDIA_MESSAGING_OWNER_USER_ID: USER_ID },
    });
    const rejected = await request(productionUnconfigured)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .set('x-webhook-token', 'anything')
      .send(rawPayload);
    expect(rejected.status).toBe(401);
  });

  it('aggregates today from tasks, study sets, habits, business records and notifications', async () => {
    const db = createFakeDb();
    const app = createApp(db);
    await request(app).post('/api/india/habits').send({ title: 'Read', cadence: 'daily' });
    const habits = await request(app).get('/api/india/habits');
    await request(app).post(`/api/india/habits/${habits.body.habits[0].id}/checkin`).send({});
    await db.createIndiaRecord(USER_ID, 'india_invoice', {
      invoiceNo: 'INV-1',
      total: 1000,
      status: 'unpaid',
    });
    await db.createIndiaRecord(USER_ID, 'india_udhaar_entry', {
      customerId: 'c1',
      type: 'credit',
      amount: 400,
    });
    await db.createIndiaRecord(USER_ID, 'india_expense', { amount: 120, category: 'travel' });

    const today = await request(app).get('/api/india/today?timezone=Asia/Kolkata');
    expect(today.status).toBe(200);
    expect(today.body).toMatchObject({
      dateKey: '2026-12-22',
      timezone: 'Asia/Kolkata',
      greeting: 'Good morning',
    });
    expect(today.body.sections.tasks).toMatchObject({ open: 1, dueToday: 1 });
    expect(today.body.sections.habits).toMatchObject({ total: 1, completedToday: 1 });
    expect(today.body.sections.study).toMatchObject({ totalSets: 1 });
    expect(today.body.sections.business.invoices).toMatchObject({ count: 1, outstanding: 1000 });
    expect(today.body.sections.business.udhaar).toMatchObject({ count: 1, outstanding: 400 });
    expect(today.body.sections.business.expenses).toMatchObject({ today: 120 });
    expect(today.body.sections.notifications).toMatchObject({ unread: 1 });
    expect(today.body.summary).toContain('1 open task (1 due today)');
    expect(today.body.proactive).toMatchObject({
      dateKey: '2026-12-22',
      timezone: 'Asia/Kolkata',
      greeting: 'Good morning',
      counts: {
        overdueTasks: 0,
        dueTodayTasks: 1,
        unreadNotifications: 1,
        habitsDone: 1,
        habitsPending: 0,
        schedulesToday: 1,
      },
    });
    expect(today.body.proactive.summary).toContain('1 task due today');
    expect(today.body.proactive.nextActions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'due_today_task', title: 'Pay GST' }),
        expect.objectContaining({ kind: 'notification', title: 'Welcome' }),
        expect.objectContaining({ kind: 'schedule', title: 'Daily standup' }),
      ]),
    );
    expect(today.body.proactive.text).toContain('### Due today');
    expect(db.getSchedulesByUser).toHaveBeenCalledWith(USER_ID);

    const invalid = await request(app).get('/api/india/today?timezone=Not/AZone');
    expect(invalid.status).toBe(400);

    const unauth = await request(app).get('/api/india/today').set('x-no-auth', '1');
    expect(unauth.status).toBe(401);
  });

  it('returns unconfigured mode in production without faking a live send', async () => {
    const db = createFakeDb();
    const app = createApp(db, { env: { NODE_ENV: 'production' } });
    const status = await request(app).get('/api/india/messaging/status');
    expect(
      status.body.channels.every((channel: { mode: string }) => channel.mode === 'unconfigured'),
    ).toBe(true);
    const sent = await request(app)
      .post('/api/india/messaging/send')
      .send({ channel: 'telegram', to: '55', text: 'hi' });
    expect(sent.body).toMatchObject({
      ok: false,
      messageId: null,
      mode: 'unconfigured',
      configured: false,
      error: 'not_configured',
    });

    const ocr = await request(app).post('/api/india/documents/ocr').send({ imageBase64: 'abc' });
    expect(ocr.status).toBe(503);
    expect(ocr.body).toMatchObject({ code: 'ocr_not_configured', mode: 'unconfigured' });
    expect(
      [...db.records.values()].filter((record) => record.kind === 'india_document'),
    ).toHaveLength(0);
  });

  it('meters OCR, messaging send, citation verify and language transform when enforcement is enabled', async () => {
    const db = createFakeDb();
    const createUsageRecord = jest.fn();
    const enforcedDb = Object.assign(db, {
      getUserById: jest.fn(async () => ({ subscriptionTier: 'pro', subscriptionStatus: 'active' })),
      createUsageRecord,
      updateIndiaRecordIf: async (
        userId: string,
        kind: string,
        id: string,
        expected: Record<string, unknown>,
        patch: Record<string, unknown>,
      ) => {
        const row = db.records.get(id);
        if (!row || row.user !== userId || row.kind !== kind) return null;
        for (const [key, value] of Object.entries(expected)) {
          if (row.data[key] !== value) return null;
        }
        row.data = { ...row.data, ...patch };
        return { ...row, data: { ...row.data } };
      },
    });
    const app = createApp(enforcedDb, {
      env: { NODE_ENV: 'production', INDIA_ENFORCEMENT_ENABLED: 'true' },
      enforcement: {
        env: { NODE_ENV: 'production', INDIA_ENFORCEMENT_ENABLED: 'true' },
        resolvePlan: async () => 'pro',
        recordUsage: async ({
          userId,
          action,
          credits,
          metadata,
        }: {
          userId: string;
          action: string;
          credits: number;
          metadata?: Record<string, unknown>;
        }) => {
          createUsageRecord({
            scope: 'user',
            userId,
            key: `india.${action}`,
            value: credits,
            unit: 'credit',
            metadata,
          });
        },
      },
    });
    // no credits yet -> 402 before doing work
    const denied = await request(app)
      .post('/api/india/language/transform')
      .send({ text: 'Hello', targetLanguage: 'hi' });
    expect(denied.status).toBe(402);
    expect(denied.body).toMatchObject({ code: 'insufficient_credits' });

    // grant credits and retry: charges usage and records platform usage
    await db.createIndiaRecord(USER_ID, 'india_credit_grant', {
      credits: 20,
      source: 'manual',
      status: 'granted',
      referenceId: 'test-grant',
      expiresAt: null,
    });
    const allowed = await request(app)
      .post('/api/india/language/transform')
      .send({ text: 'Hello', targetLanguage: 'hi' });
    expect(allowed.status).toBe(200);
    const usage = [...db.records.values()].filter((record) => record.kind === 'india_credit_usage');
    expect(usage.some((record) => record.data.action === 'language.transform')).toBe(true);
    expect(createUsageRecord).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'india.language.transform', unit: 'credit' }),
    );

    const citations = await request(app)
      .post('/api/india/trust/citations/verify')
      .send({ text: 'Claim [1]', sources: ['https://example.com'] });
    expect(citations.status).toBe(200);
    const send = await request(app)
      .post('/api/india/messaging/send')
      .send({ channel: 'telegram', to: '55', text: 'hi' });
    expect(send.body.ok).toBe(false);
    // failed/unconfigured send refunds its charge
    const usageAfter = [...db.records.values()].filter(
      (record) => record.kind === 'india_credit_usage',
    );
    const sendUsage = usageAfter.find((record) => record.data.action === 'messaging.send');
    expect(sendUsage?.data.status).toBe('refunded');
  });
});
