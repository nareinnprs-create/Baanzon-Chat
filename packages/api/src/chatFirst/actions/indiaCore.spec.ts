import type { IndiaCoreDb, IndiaRecordLike } from '~/india/core';
import { createIndiaCoreActionHandlers } from './indiaCore';

const USER_ID = '507f1f77bcf86cd799439011';
const FIXED_NOW = new Date('2026-12-25T03:30:00.000Z'); // 09:00 IST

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
    listTasks: jest.fn(async () => []),
    listStudySets: jest.fn(async () => []),
    listNotifications: jest.fn(async () => []),
  };
  return db;
}

function createHandlers(env: Record<string, string | undefined> = { NODE_ENV: 'test' }) {
  const db = createFakeDb();
  const handlers = createIndiaCoreActionHandlers({
    db: db as unknown as IndiaCoreDb,
    env,
    now: () => FIXED_NOW,
  });
  const ctx = { userId: USER_ID, now: () => FIXED_NOW };
  return { db, handlers, ctx };
}

describe('createIndiaCoreActionHandlers', () => {
  it('exposes every India core tool name', () => {
    const { handlers } = createHandlers();
    expect(Object.keys(handlers).sort()).toEqual(
      [
        'document_ai_actions',
        'experts_actions',
        'india_connectors_actions',
        'language_actions',
        'messaging_actions',
        'offline_actions',
        'payments_actions',
        'templates_actions',
        'today_actions',
        'trust_actions',
      ].sort(),
    );
  });

  it('runs today summary, habit create, checkin by title and list', async () => {
    const { handlers, ctx } = createHandlers();

    const summary = await handlers.today_actions({ action: 'summary' }, ctx);
    expect(summary.ok).toBe(true);
    expect(summary.url).toBe('/today');
    expect(typeof summary.summary).toBe('string');

    const created = await handlers.today_actions(
      { action: 'habit_create', title: 'Read', cadence: 'daily' },
      ctx,
    );
    expect(created.ok).toBe(true);
    expect(created.data?.habit).toMatchObject({ title: 'Read', cadence: 'daily', streak: 0 });
    const habitId = (created.data?.habit as { id: string }).id;

    const checked = await handlers.today_actions({ action: 'habit_checkin', title: 'read' }, ctx);
    expect(checked.ok).toBe(true);
    expect(checked.data?.habit).toMatchObject({
      id: habitId,
      streak: 1,
      doneToday: true,
      totalCheckins: 1,
    });

    const byId = await handlers.today_actions({ action: 'habit_checkin', habitId }, ctx);
    expect(byId.ok).toBe(true);
    expect((byId.data?.habit as { totalCheckins: number }).totalCheckins).toBe(1);

    const listed = await handlers.today_actions({ action: 'habit_list' }, ctx);
    expect(listed.ok).toBe(true);
    expect(listed.summary).toContain('1 habit');
    expect(listed.data?.habits).toHaveLength(1);

    const missing = await handlers.today_actions(
      { action: 'habit_checkin', title: 'Nonexistent' },
      ctx,
    );
    expect(missing).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(missing.summary).toContain('Habit not found');

    const unknown = await handlers.today_actions({ action: 'nope' }, ctx);
    expect(unknown).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(unknown.summary).toContain('Unknown action');
  });

  it('runs document OCR, action, list and delete', async () => {
    const { handlers, ctx } = createHandlers();

    const ocr = await handlers.document_ai_actions(
      {
        action: 'ocr',
        text: 'TAX INVOICE\nGSTIN: 27ABCDE1234F1Z5\nInvoice No: INV-1\nTotal: ₹1,180.00\nPhone 9876543210',
        fileName: 'bill.pdf',
      },
      ctx,
    );
    expect(ocr.ok).toBe(true);
    expect(ocr.url).toBe('/document-ai');
    const document = ocr.data?.document as { id: string; type: string; piiRedacted: boolean };
    expect(document).toMatchObject({ type: 'invoice', piiRedacted: true });

    const action = await handlers.document_ai_actions(
      { action: 'action', documentId: document.id, documentAction: 'invoice' },
      ctx,
    );
    expect(action.ok).toBe(true);
    expect(action.data?.result).toMatchObject({
      action: 'invoice',
      invoice: { invoiceNo: 'INV-1', amount: 1180 },
    });

    const list = await handlers.document_ai_actions({ action: 'list' }, ctx);
    expect(list.ok).toBe(true);
    expect(list.summary).toContain('1 document');

    const removed = await handlers.document_ai_actions(
      { action: 'delete', documentId: document.id },
      ctx,
    );
    expect(removed.ok).toBe(true);

    const removedAgain = await handlers.document_ai_actions(
      { action: 'delete', documentId: document.id },
      ctx,
    );
    expect(removedAgain).toMatchObject({
      ok: false,
      code: 'HTTP_404',
      error: 'Document not found',
    });
  });

  it('runs trust redact, settings and audit', async () => {
    const { handlers, ctx } = createHandlers();

    const redacted = await handlers.trust_actions(
      { action: 'redact', text: 'PAN ABCDE1234F phone 9876543210' },
      ctx,
    );
    expect(redacted.ok).toBe(true);
    expect(redacted.url).toBe('/trust');
    expect(redacted.summary).toContain('2 PII');
    expect(redacted.data?.redactions).toEqual({ aadhaar: 0, pan: 1, phone: 1, email: 0 });

    const settings = await handlers.trust_actions({ action: 'get_settings' }, ctx);
    expect(settings.ok).toBe(true);
    expect(settings.data).toMatchObject({ dataResidency: 'IN', piiRedaction: true });

    const updated = await handlers.trust_actions(
      { action: 'update_settings', noTraining: false, dataResidency: 'GLOBAL' },
      ctx,
    );
    expect(updated.ok).toBe(true);
    expect(updated.data).toMatchObject({ noTraining: false, dataResidency: 'GLOBAL' });

    const audit = await handlers.trust_actions({ action: 'audit' }, ctx);
    expect(audit.ok).toBe(true);
    expect((audit.data?.entries as unknown[]).length).toBeGreaterThanOrEqual(2);

    const invalid = await handlers.trust_actions({ action: 'update_settings', auditLog: 'x' }, ctx);
    expect(invalid).toMatchObject({ ok: false, code: 'HTTP_400' });
  });

  it('runs language list, detect and transform', async () => {
    const { handlers, ctx } = createHandlers();

    const languages = await handlers.language_actions({ action: 'languages' }, ctx);
    expect(languages.ok).toBe(true);
    expect(languages.url).toBe('/language');
    expect(languages.data?.languages).toHaveLength(22);

    const detected = await handlers.language_actions(
      { action: 'detect', text: 'aaj mera kaam kya hai' },
      ctx,
    );
    expect(detected.ok).toBe(true);
    expect(detected.data).toMatchObject({ language: 'hinglish', hinglish: true });

    const transformed = await handlers.language_actions(
      { action: 'transform', text: 'hello', targetLanguage: 'hi', mode: 'standard' },
      ctx,
    );
    expect(transformed.ok).toBe(true);
    expect(transformed.data).toMatchObject({ text: 'नमस्ते', language: 'hi', mode: 'standard' });

    const invalid = await handlers.language_actions(
      { action: 'transform', text: 'hello', targetLanguage: 'zz' },
      ctx,
    );
    expect(invalid).toMatchObject({ ok: false, code: 'HTTP_400' });
  });

  it('runs messaging status, send, conversations and messages', async () => {
    const { handlers, ctx } = createHandlers();

    const status = await handlers.messaging_actions({ action: 'status' }, ctx);
    expect(status.ok).toBe(true);
    expect(status.url).toBe('/messaging');
    expect(status.summary).toContain('whatsapp: mock');
    expect(status.data?.channels).toHaveLength(2);

    const sent = await handlers.messaging_actions(
      { action: 'send', channel: 'whatsapp', to: '9876543210', text: 'Hello' },
      ctx,
    );
    expect(sent.ok).toBe(true);
    expect(sent.summary).toContain('whatsapp');
    expect(sent.data).toMatchObject({ ok: true, mode: 'mock' });

    const conversations = await handlers.messaging_actions({ action: 'conversations' }, ctx);
    expect(conversations.ok).toBe(true);
    expect(conversations.summary).toContain('1 conversation');
    const conversationId = (conversations.data?.conversations as Array<{ id: string }>)[0].id;

    const messages = await handlers.messaging_actions({ action: 'messages', conversationId }, ctx);
    expect(messages.ok).toBe(true);
    expect(messages.data?.messages).toHaveLength(1);

    const badChannel = await handlers.messaging_actions(
      { action: 'send', channel: 'sms', to: '1', text: 'Hi' },
      ctx,
    );
    expect(badChannel).toMatchObject({ ok: false, code: 'HTTP_400' });
  });

  it('runs payments plans, upi create mock, verify, transactions and credits', async () => {
    const { handlers, ctx } = createHandlers();

    const plans = await handlers.payments_actions({ action: 'plans', audience: 'student' }, ctx);
    expect(plans.ok).toBe(true);
    expect(plans.url).toBe('/payments');
    expect(
      (plans.data?.plans as Array<{ audience: string }>).every((p) => p.audience === 'student'),
    ).toBe(true);
    expect((plans.data?.plans as unknown[]).length).toBeGreaterThan(0);

    const created = await handlers.payments_actions(
      { action: 'upi_create', planId: 'student-daily' },
      ctx,
    );
    expect(created.ok).toBe(true);
    expect(created.summary).toContain('₹9');
    const payment = created.data?.payment as { id: string; status: string; amountInr: number };
    expect(payment).toMatchObject({ status: 'pending', amountInr: 9 });

    const verified = await handlers.payments_actions(
      { action: 'upi_verify', transactionId: payment.id },
      ctx,
    );
    expect(verified.ok).toBe(true);
    expect((verified.data?.payment as { status: string }).status).toBe('paid');

    const transactions = await handlers.payments_actions({ action: 'transactions' }, ctx);
    expect(transactions.ok).toBe(true);
    expect(transactions.data?.transactions).toHaveLength(1);

    const credits = await handlers.payments_actions({ action: 'credits' }, ctx);
    expect(credits.ok).toBe(true);
    expect(credits.data).toMatchObject({ balance: 30, currency: 'INR', totalSpentInr: 9 });

    const badPlan = await handlers.payments_actions(
      { action: 'upi_create', planId: 'does-not-exist' },
      ctx,
    );
    expect(badPlan).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(badPlan.summary).toContain('Unknown planId');
  });

  it('runs templates search, save, get, builtin apply and custom apply', async () => {
    const { handlers, ctx } = createHandlers();

    const builtinSearch = await handlers.templates_actions(
      { action: 'search', q: 'gst invoice' },
      ctx,
    );
    expect(builtinSearch.ok).toBe(true);
    expect(builtinSearch.url).toBe('/templates');
    expect(
      (builtinSearch.data?.templates as Array<{ id: string }>).some(
        (template) => template.id === 'sme-gst-invoice',
      ),
    ).toBe(true);

    const saved = await handlers.templates_actions(
      {
        action: 'save',
        title: 'Shop Rent Receipt',
        content: 'Received from {{name}} rent of INR {{amount}}.',
        category: 'sme',
        role: 'SME Owner',
      },
      ctx,
    );
    expect(saved.ok).toBe(true);
    const customId = (saved.data?.template as { id: string }).id;

    const customSearch = await handlers.templates_actions(
      { action: 'search', q: 'shop rent' },
      ctx,
    );
    expect(customSearch.ok).toBe(true);
    expect(
      (customSearch.data?.templates as Array<{ id: string; custom?: boolean }>).some(
        (template) => template.id === customId && template.custom === true,
      ),
    ).toBe(true);

    const customGet = await handlers.templates_actions(
      { action: 'get', templateId: customId },
      ctx,
    );
    expect(customGet.ok).toBe(true);
    expect(customGet.data?.template).toMatchObject({
      id: customId,
      title: 'Shop Rent Receipt',
      custom: true,
    });

    const customApply = await handlers.templates_actions(
      { action: 'apply', templateId: customId },
      ctx,
    );
    expect(customApply.ok).toBe(true);
    expect(customApply.data?.rendered).toBe('Received from {{name}} rent of INR {{amount}}.');
    expect(customApply.data?.application).toMatchObject({ templateId: customId, custom: true });

    const builtinApply = await handlers.templates_actions(
      {
        action: 'apply',
        templateId: 'student-assignment',
        fields: {
          studentName: 'Asha',
          rollNumber: '21',
          college: 'Delhi University',
          course: 'BSc CS',
          subject: 'DBMS',
          topic: 'Normalization',
          submissionDate: '2026-12-30',
          wordCount: '1500',
        },
      },
      ctx,
    );
    expect(builtinApply.ok).toBe(true);
    expect(String(builtinApply.data?.rendered)).toContain('Normalization');

    const missing = await handlers.templates_actions(
      { action: 'get', templateId: 'missing-id' },
      ctx,
    );
    expect(missing).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('updates and deletes custom templates with validation and ownership', async () => {
    const { handlers, ctx } = createHandlers();

    const saved = await handlers.templates_actions(
      {
        action: 'save',
        title: 'Rent Receipt',
        content: 'Received INR {{amount}} from {{name}}.',
        category: 'sme',
        role: 'SME Owner',
      },
      ctx,
    );
    expect(saved.ok).toBe(true);
    const customId = (saved.data?.template as { id: string }).id;

    const updated = await handlers.templates_actions(
      {
        action: 'update',
        templateId: customId,
        title: 'Shop Rent Receipt',
        content: 'Received INR {{amount}} as shop rent from {{name}}.',
        category: 'founder',
        role: 'Founder',
      },
      ctx,
    );
    expect(updated.ok).toBe(true);
    expect(updated.data?.template).toMatchObject({
      id: customId,
      title: 'Shop Rent Receipt',
      category: 'founder',
      role: 'Founder',
      body: 'Received INR {{amount}} as shop rent from {{name}}.',
      custom: true,
    });

    const search = await handlers.templates_actions({ action: 'search', q: 'shop rent' }, ctx);
    expect(
      (search.data?.templates as Array<{ id: string; title: string }>).some(
        (template) => template.id === customId && template.title === 'Shop Rent Receipt',
      ),
    ).toBe(true);

    const applied = await handlers.templates_actions(
      { action: 'apply', templateId: customId },
      ctx,
    );
    expect(applied.ok).toBe(true);
    expect(applied.data?.rendered).toBe('Received INR {{amount}} as shop rent from {{name}}.');

    const patchUpdate = await handlers.templates_actions(
      { action: 'template_update', templateId: customId, patch: { title: 'Patched Receipt' } },
      ctx,
    );
    expect(patchUpdate.ok).toBe(true);
    expect(patchUpdate.data?.template).toMatchObject({
      title: 'Patched Receipt',
      body: 'Received INR {{amount}} as shop rent from {{name}}.',
    });

    const otherUser = { ...ctx, userId: 'another-user' };
    const foreignUpdate = await handlers.templates_actions(
      { action: 'update', templateId: customId, title: 'Hijacked' },
      otherUser,
    );
    expect(foreignUpdate).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const foreignDelete = await handlers.templates_actions(
      { action: 'delete', templateId: customId },
      otherUser,
    );
    expect(foreignDelete).toMatchObject({ ok: false, code: 'NOT_FOUND' });

    const noFields = await handlers.templates_actions(
      { action: 'update', templateId: customId },
      ctx,
    );
    expect(noFields).toMatchObject({ ok: false, code: 'VALIDATION' });
    const emptyTitle = await handlers.templates_actions(
      { action: 'update', templateId: customId, title: '   ' },
      ctx,
    );
    expect(emptyTitle).toMatchObject({ ok: false, code: 'VALIDATION' });
    const emptyContent = await handlers.templates_actions(
      { action: 'update', templateId: customId, content: '' },
      ctx,
    );
    expect(emptyContent).toMatchObject({ ok: false, code: 'VALIDATION' });
    const missingId = await handlers.templates_actions({ action: 'update' }, ctx);
    expect(missingId).toMatchObject({ ok: false, code: 'VALIDATION' });

    const builtinUpdate = await handlers.templates_actions(
      { action: 'update', templateId: 'student-assignment', title: 'Edited' },
      ctx,
    );
    expect(builtinUpdate).toMatchObject({ ok: false, code: 'VALIDATION' });
    const builtinDelete = await handlers.templates_actions(
      { action: 'delete', templateId: 'student-assignment' },
      ctx,
    );
    expect(builtinDelete).toMatchObject({ ok: false, code: 'VALIDATION' });

    const deleted = await handlers.templates_actions(
      { action: 'delete', templateId: customId },
      ctx,
    );
    expect(deleted.ok).toBe(true);
    expect(deleted.data).toEqual({ deleted: true, templateId: customId });

    const afterDelete = await handlers.templates_actions(
      { action: 'get', templateId: customId },
      ctx,
    );
    expect(afterDelete).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const deleteAgain = await handlers.templates_actions(
      { action: 'template_delete', templateId: customId },
      ctx,
    );
    expect(deleteAgain).toMatchObject({ ok: false, code: 'NOT_FOUND' });

    const searchAfterDelete = await handlers.templates_actions(
      { action: 'search', q: 'Patched Receipt' },
      ctx,
    );
    expect(
      (searchAfterDelete.data?.templates as Array<{ id: string }>).some(
        (template) => template.id === customId,
      ),
    ).toBe(false);
  });

  it('runs experts search, get, rate and book', async () => {
    const { handlers, ctx } = createHandlers();

    const search = await handlers.experts_actions({ action: 'search', q: 'gst' }, ctx);
    expect(search.ok).toBe(true);
    expect(search.url).toBe('/experts');
    expect(
      (search.data?.experts as Array<{ id: string }>).some(
        (expert) => expert.id === 'ca-gst-advisor',
      ),
    ).toBe(true);

    const expert = await handlers.experts_actions(
      { action: 'get', expertId: 'ca-gst-advisor' },
      ctx,
    );
    expect(expert.ok).toBe(true);
    expect(expert.data?.expert).toMatchObject({ id: 'ca-gst-advisor', name: 'CA Priya Sharma' });

    const rated = await handlers.experts_actions(
      { action: 'rate', expertId: 'ca-gst-advisor', rating: 5, review: 'Very helpful' },
      ctx,
    );
    expect(rated.ok).toBe(true);
    expect(rated.data?.rating).toMatchObject({ expertId: 'ca-gst-advisor', rating: 5 });

    const booked = await handlers.experts_actions(
      { action: 'book', expertId: 'ca-gst-advisor', slot: '2026-12-26 11:00', notes: 'GST notice' },
      ctx,
    );
    expect(booked.ok).toBe(true);
    expect(booked.data?.booking).toMatchObject({
      expertId: 'ca-gst-advisor',
      topic: 'GST notice',
      slot: '2026-12-26 11:00',
      status: 'requested',
      priceInr: 499,
    });

    const unknownExpert = await handlers.experts_actions({ action: 'get', expertId: 'nope' }, ctx);
    expect(unknownExpert).toMatchObject({ ok: false, code: 'VALIDATION' });
  });

  it('manages expert booking lifecycle: list, status, reschedule and cancel', async () => {
    const { handlers, ctx } = createHandlers();

    const booked = await handlers.experts_actions(
      {
        action: 'book',
        expertId: 'ca-gst-advisor',
        topic: 'GST filing',
        slot: '2026-12-26 11:00',
        notes: 'First return',
      },
      ctx,
    );
    expect(booked.ok).toBe(true);
    const bookingId = (booked.data?.booking as { id: string }).id;
    expect(booked.data?.booking).toMatchObject({
      status: 'requested',
      paymentStatus: 'unpaid',
      leadStatus: 'new',
      notes: 'First return',
    });

    const listed = await handlers.experts_actions({ action: 'bookings', status: 'requested' }, ctx);
    expect(listed.ok).toBe(true);
    expect((listed.data?.bookings as unknown[]).length).toBe(1);

    const confirmed = await handlers.experts_actions(
      {
        action: 'booking_status',
        bookingId,
        status: 'confirmed',
        paymentStatus: 'pending',
        leadStatus: 'contacted',
      },
      ctx,
    );
    expect(confirmed.ok).toBe(true);
    expect(confirmed.data?.booking).toMatchObject({
      status: 'confirmed',
      paymentStatus: 'pending',
      leadStatus: 'contacted',
    });

    const rescheduled = await handlers.experts_actions(
      { action: 'booking_reschedule', bookingId, slot: '2026-12-27 16:00' },
      ctx,
    );
    expect(rescheduled.ok).toBe(true);
    expect(rescheduled.data?.booking).toMatchObject({ slot: '2026-12-27 16:00' });

    const completed = await handlers.experts_actions(
      {
        action: 'booking_status',
        bookingId,
        status: 'completed',
        paymentStatus: 'paid',
        leadStatus: 'converted',
      },
      ctx,
    );
    expect(completed.ok).toBe(true);
    expect(completed.data?.booking).toMatchObject({
      status: 'completed',
      paymentStatus: 'paid',
      leadStatus: 'converted',
    });

    const cancelCompleted = await handlers.experts_actions(
      { action: 'booking_cancel', bookingId, reason: 'Too late' },
      ctx,
    );
    expect(cancelCompleted).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(cancelCompleted.summary).toContain('Cannot cancel a completed booking');

    const second = await handlers.experts_actions(
      { action: 'book', expertId: 'dsa-coach', topic: 'Mock interview' },
      ctx,
    );
    const secondId = (second.data?.booking as { id: string }).id;
    const cancelled = await handlers.experts_actions(
      { action: 'booking_cancel', bookingId: secondId, reason: 'Schedule clash' },
      ctx,
    );
    expect(cancelled.ok).toBe(true);
    expect(cancelled.data?.booking).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Schedule clash',
    });

    const filtered = await handlers.experts_actions(
      { action: 'bookings', status: 'cancelled' },
      ctx,
    );
    expect((filtered.data?.bookings as Array<{ id: string }>).map((booking) => booking.id)).toEqual(
      [secondId],
    );

    const missing = await handlers.experts_actions(
      { action: 'booking_status', bookingId: 'missing', status: 'confirmed' },
      ctx,
    );
    expect(missing).toMatchObject({ ok: false, code: 'VALIDATION' });
  });

  it('runs india connectors list, status, connect, execute and disconnect', async () => {
    const { handlers, ctx } = createHandlers();

    const list = await handlers.india_connectors_actions({ action: 'list' }, ctx);
    expect(list.ok).toBe(true);
    expect(list.url).toBe('/india-connectors');
    expect(list.summary).toContain('13 connector');

    const status = await handlers.india_connectors_actions(
      { action: 'status', provider: 'tally' },
      ctx,
    );
    expect(status.ok).toBe(true);
    expect(status.data?.connector).toMatchObject({
      provider: 'tally',
      mode: 'mock',
      configured: false,
      connected: false,
    });

    const connected = await handlers.india_connectors_actions(
      { action: 'connect', provider: 'tally' },
      ctx,
    );
    expect(connected.ok).toBe(true);
    expect(connected.data?.connector).toMatchObject({ provider: 'tally', connected: true });
    expect(connected.data?.mode).toBe('mock');

    const executedMissingOperation = await handlers.india_connectors_actions(
      { action: 'execute', provider: 'tally' },
      ctx,
    );
    expect(executedMissingOperation).toMatchObject({ ok: false, code: 'VALIDATION' });

    const executedOk = await handlers.india_connectors_actions(
      {
        action: 'execute',
        provider: 'tally',
        operation: 'sync_ledgers',
        input: { company: 'Demo' },
      },
      ctx,
    );
    expect(executedOk.ok).toBe(true);
    expect(executedOk.data).toMatchObject({
      provider: 'tally',
      operation: 'sync_ledgers',
      mode: 'mock',
      result: { status: 'completed', mock: true, params: { company: 'Demo' } },
    });

    const disconnected = await handlers.india_connectors_actions(
      { action: 'disconnect', provider: 'tally' },
      ctx,
    );
    expect(disconnected.ok).toBe(true);
    expect(disconnected.data?.connector).toMatchObject({ connected: false });

    const unknownProvider = await handlers.india_connectors_actions(
      { action: 'status', provider: 'unknown' },
      ctx,
    );
    expect(unknownProvider).toMatchObject({ ok: false, code: 'VALIDATION' });
  });

  it('runs offline status, low_data_set and cache_clear', async () => {
    const { handlers, ctx } = createHandlers();

    const status = await handlers.offline_actions({ action: 'status' }, ctx);
    expect(status.ok).toBe(true);
    expect(status.summary).toContain('/offline');
    expect(status.data).toMatchObject({
      route: '/offline',
      supportedCommands: ['status', 'low_data_set', 'cache_clear'],
    });

    const enabled = await handlers.offline_actions({ action: 'low_data_set', enabled: true }, ctx);
    expect(enabled).toMatchObject({
      ok: true,
      summary: 'Low-data mode enabled.',
      data: { enabled: true },
      clientAction: { type: 'setLowData', enabled: true },
    });

    const disabled = await handlers.offline_actions(
      { action: 'low_data_set', enabled: false },
      ctx,
    );
    expect(disabled).toMatchObject({
      ok: true,
      summary: 'Low-data mode disabled.',
      data: { enabled: false },
      clientAction: { type: 'setLowData', enabled: false },
    });

    const cleared = await handlers.offline_actions({ action: 'cache_clear' }, ctx);
    expect(cleared).toMatchObject({
      ok: true,
      summary: 'Offline cache will be cleared on this device.',
      clientAction: { type: 'clearCache' },
    });

    const unknown = await handlers.offline_actions({ action: 'nope' }, ctx);
    expect(unknown).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(unknown.summary).toContain('Unknown action');
  });

  it('returns ok:false instead of throwing on provider errors', async () => {
    const { handlers, ctx } = createHandlers({ NODE_ENV: 'production' });

    const unconfigured = await handlers.payments_actions(
      { action: 'upi_create', planId: 'student-daily' },
      ctx,
    );
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.code).toBe('VALIDATION');
    expect(unconfigured.summary).toContain('UPI payments are not configured');
  });
});
