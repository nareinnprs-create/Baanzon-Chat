import { createIndiaResearchBusinessActionHandlers } from './indiaResearchBusiness';

interface StoredRecord {
  id: string;
  userId: string;
  kind: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

function createDb() {
  let seq = 0;
  const records: StoredRecord[] = [];
  const now = '2026-12-25T00:00:00.000Z';
  const view = (record: StoredRecord) => ({
    id: record.id,
    data: record.data,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });
  const db = {
    createIndiaRecord: jest.fn(
      async (userId: string, kind: string, data: Record<string, unknown>) => {
        seq += 1;
        const record: StoredRecord = {
          id: `rec-${seq}`,
          userId,
          kind,
          data: { ...data },
          createdAt: now,
          updatedAt: now,
        };
        records.push(record);
        return view(record);
      },
    ),
    listIndiaRecords: jest.fn(
      async (
        userId: string,
        kind: string,
        options?: { limit?: number; filter?: Record<string, unknown> },
      ) => {
        let list = records.filter((record) => record.userId === userId && record.kind === kind);
        if (options?.filter) {
          list = list.filter((record) =>
            Object.entries(options.filter!).every(([key, value]) => record.data[key] === value),
          );
        }
        const limit = options?.limit ?? 50;
        return list.slice(-limit).reverse().map(view);
      },
    ),
    getIndiaRecord: jest.fn(async (userId: string, kind: string, id: string) => {
      const record = records.find(
        (item) => item.id === id && item.userId === userId && item.kind === kind,
      );
      return record ? view(record) : null;
    }),
    updateIndiaRecord: jest.fn(
      async (userId: string, kind: string, id: string, patch: Record<string, unknown>) => {
        const record = records.find(
          (item) => item.id === id && item.userId === userId && item.kind === kind,
        );
        if (!record) return null;
        record.data = { ...record.data, ...patch };
        record.updatedAt = now;
        return view(record);
      },
    ),
    deleteIndiaRecord: jest.fn(async (userId: string, kind: string, id: string) => {
      const index = records.findIndex(
        (item) => item.id === id && item.userId === userId && item.kind === kind,
      );
      if (index === -1) return false;
      records.splice(index, 1);
      return true;
    }),
  };
  return db;
}

const BILL_TEXT = `Sharma Kirana Store
GSTIN: 27ABCDE1234F1Z5
Invoice No: INV-204
Date: 21/12/2026
Rice 5kg 500.00
GST 5% 25.00
Grand Total: ₹525.00`;

function setup(overrides: Record<string, unknown> = {}) {
  const db = createDb();
  const llm = { complete: jest.fn(async () => 'LLM narrative') };
  const ocr = {
    configured: false,
    mode: 'mock' as const,
    extractText: jest.fn(async () => ({ text: '', configured: false, mode: 'mock' as const })),
  };
  const handlers = createIndiaResearchBusinessActionHandlers({
    db,
    llm,
    ocr,
    upiVpa: 'shop@upi',
    businessName: 'Sharma Store',
    ...overrides,
  });
  return { db, llm, ocr, handlers };
}

const ctx = { userId: 'user-1' };

describe('createIndiaResearchBusinessActionHandlers', () => {
  it('exposes research_actions, founder_actions and business_actions tools', () => {
    const { handlers } = setup();
    expect(Object.keys(handlers).sort()).toEqual([
      'business_actions',
      'founder_actions',
      'research_actions',
    ]);
  });

  it('handles unknown actions and missing actions per tool', async () => {
    const { handlers } = setup();
    for (const tool of ['research_actions', 'founder_actions', 'business_actions']) {
      const result = await handlers[tool]({ action: 'nope' }, ctx);
      expect(result.ok).toBe(false);
      expect(result.code).toBe('VALIDATION');
      expect(result.summary).toContain("Unknown action 'nope'");
    }
    const missing = await handlers.research_actions({}, ctx);
    expect(missing.ok).toBe(false);
    expect(missing.code).toBe('VALIDATION');
  });

  describe('research_actions', () => {
    it('adds, lists, updates, deletes papers and builds a matrix', async () => {
      const { handlers } = setup();
      const added = await handlers.research_actions(
        {
          action: 'paper_add',
          title: 'Digital payments in rural India',
          authors: 'Asha Rao and Vikram Singh',
          year: 2022,
          journal: 'Journal of Indian Economics',
          themes: ['Financial inclusion'],
          methodology: 'Survey',
          findings: 'UPI adoption grew.',
          limitations: 'Two districts only.',
        },
        ctx,
      );
      expect(added).toMatchObject({ ok: true, url: '/research' });
      expect(added.data?.paper).toMatchObject({
        id: 'rec-1',
        title: 'Digital payments in rural India',
      });

      const list = await handlers.research_actions({ action: 'paper_list' }, ctx);
      expect(list.ok).toBe(true);
      expect(list.summary).toContain('1 paper');
      expect(list.data?.papers).toHaveLength(1);

      const updated = await handlers.research_actions(
        { action: 'paper_update', paperId: 'rec-1', patch: { title: 'Updated title', rating: 4 } },
        ctx,
      );
      expect(updated.ok).toBe(true);
      expect(updated.data?.paper).toMatchObject({ title: 'Updated title', rating: 4 });

      const matrix = await handlers.research_actions({ action: 'matrix' }, ctx);
      expect(matrix.ok).toBe(true);
      expect(matrix.data?.matrix).toMatchObject({ totalPapers: 1 });

      const deleted = await handlers.research_actions(
        { action: 'paper_delete', paperId: 'rec-1' },
        ctx,
      );
      expect(deleted.ok).toBe(true);
      const deletedAgain = await handlers.research_actions(
        { action: 'paper_delete', paperId: 'rec-1' },
        ctx,
      );
      expect(deletedAgain.ok).toBe(false);
      expect(deletedAgain.code).toBe('NOT_FOUND');
    });

    it('imports and exports BibTeX references', async () => {
      const { handlers } = setup();
      const imported = await handlers.research_actions(
        {
          action: 'bibtex_import',
          format: 'bibtex',
          text: '@article{rao2022,\n  title = {UPI Adoption},\n  author = {Rao, Asha},\n  year = {2022},\n  journal = {Journal of Payments}\n}',
        },
        ctx,
      );
      expect(imported.ok).toBe(true);
      expect(imported.data?.imported).toBe(1);
      expect(imported.data?.papers).toHaveLength(1);

      const exported = await handlers.research_actions(
        { action: 'bibtex_export', format: 'bibtex' },
        ctx,
      );
      expect(exported.ok).toBe(true);
      expect(exported.data).toMatchObject({ format: 'bibtex', count: 1 });
      expect(String(exported.data?.content)).toContain('UPI Adoption');

      const badFormat = await handlers.research_actions(
        { action: 'bibtex_export', format: 'xml' },
        ctx,
      );
      expect(badFormat.ok).toBe(false);
      expect(badFormat.code).toBe('VALIDATION');
    });

    it('handles thesis chapters, comments, originality and formatting', async () => {
      const { handlers } = setup();
      const added = await handlers.research_actions(
        { action: 'chapter_add', chapterNo: 1, title: 'Introduction', content: 'Hello world' },
        ctx,
      );
      expect(added.ok).toBe(true);
      expect(added.data?.chapter).toMatchObject({ id: 'rec-1', title: 'Introduction' });

      const list = await handlers.research_actions({ action: 'chapter_list' }, ctx);
      expect(list.ok).toBe(true);
      expect(list.data?.chapters).toHaveLength(1);

      const updated = await handlers.research_actions(
        {
          action: 'chapter_update',
          chapterId: 'rec-1',
          patch: { content: 'Hello world again' },
        },
        ctx,
      );
      expect(updated.ok).toBe(true);
      expect(updated.data?.chapter).toMatchObject({ version: 2, wordCount: 3 });

      const comment = await handlers.research_actions(
        { action: 'comment_add', chapterId: 'rec-1', body: 'Add a citation here' },
        ctx,
      );
      expect(comment.ok).toBe(true);
      expect(comment.data?.comment).toMatchObject({
        chapterId: 'rec-1',
        text: 'Add a citation here',
      });

      const originality = await handlers.research_actions(
        {
          action: 'originality',
          text: 'Digital payments grew rapidly in rural India. Digital payments grew rapidly in rural India.',
        },
        ctx,
      );
      expect(originality.ok).toBe(true);
      expect(originality.data).toHaveProperty('similarityRisk');

      const formatted = await handlers.research_actions(
        {
          action: 'thesis_format',
          text: '# Introduction\n\nDigital payments grew rapidly in rural India.',
          style: 'apa',
        },
        ctx,
      );
      expect(formatted.ok).toBe(true);
      expect(formatted.data).toHaveProperty('markdown');

      const deleted = await handlers.research_actions(
        { action: 'chapter_delete', chapterId: 'rec-1' },
        ctx,
      );
      expect(deleted.ok).toBe(true);
    });
  });

  describe('founder_actions', () => {
    it('validates an idea, builds a business plan and matches schemes', async () => {
      const { handlers, llm } = setup();
      const validated = await handlers.founder_actions(
        {
          action: 'validate',
          idea: 'A UPI-first accounting app for kirana stores',
          market: 'India',
        },
        ctx,
      );
      expect(validated.ok).toBe(true);
      expect(validated.url).toBe('/founder');
      expect(validated.data).toHaveProperty('scorecard');
      expect(validated.data?.aiNarrative).toBe('LLM narrative');
      expect(llm.complete).toHaveBeenCalled();

      const plan = await handlers.founder_actions(
        {
          action: 'business_plan',
          idea: 'A UPI-first accounting app for kirana stores',
          includeFinancials: true,
        },
        ctx,
      );
      expect(plan.ok).toBe(true);
      expect(plan.data).toHaveProperty('title');

      const matched = await handlers.founder_actions(
        {
          action: 'scheme_match',
          entityType: 'pvt_ltd',
          state: 'Maharashtra',
          sector: 'technology',
          stage: 'growth',
          udyamRegistered: true,
        },
        ctx,
      );
      expect(matched.ok).toBe(true);
      expect(Array.isArray(matched.data?.matches)).toBe(true);
      expect((matched.data?.matches as unknown[]).length).toBeGreaterThan(0);

      const schemes = await handlers.founder_actions({ action: 'schemes' }, ctx);
      expect(schemes.ok).toBe(true);
      expect(schemes.summary).toMatch(/Found \d+ scheme/);
      expect((schemes.data?.schemes as unknown[]).length).toBeGreaterThan(0);
    });
  });

  describe('business_actions', () => {
    it('generates a WhatsApp copilot reply', async () => {
      const { handlers } = setup();
      const result = await handlers.business_actions(
        {
          action: 'wa_copilot',
          intent: 'reply',
          message: 'Is delivery available?',
          context: { customerName: 'Ravi', businessName: 'Sharma Store' },
          language: 'hi',
          tone: 'formal',
        },
        ctx,
      );
      expect(result.ok).toBe(true);
      expect(result.url).toBe('/business');
      expect(result.data).toMatchObject({ text: 'LLM narrative', generatedBy: 'llm' });
    });

    it('creates, lists, updates, pays, exports and reports invoices', async () => {
      const { handlers } = setup();
      const missingItems = await handlers.business_actions(
        { action: 'invoice_create', customerName: 'Ravi' },
        ctx,
      );
      expect(missingItems.ok).toBe(false);
      expect(missingItems.code).toBe('VALIDATION');
      expect(missingItems.summary).toContain('lineItems');

      const created = await handlers.business_actions(
        {
          action: 'invoice_create',
          customerName: 'Ravi',
          customerPhone: '9876543210',
          sellerName: 'Sharma Store',
          sellerState: 'Maharashtra',
          customerState: 'Karnataka',
          lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
        },
        ctx,
      );
      expect(created.ok).toBe(true);
      const invoice = created.data?.invoice as Record<string, any>;
      expect(invoice).toMatchObject({ grandTotal: 1180, customerName: 'Ravi', status: 'draft' });
      const invoiceId = invoice.id as string;
      expect(invoiceId).toBeTruthy();

      const list = await handlers.business_actions({ action: 'invoice_list' }, ctx);
      expect(list.ok).toBe(true);
      expect(list.summary).toContain('1 invoice');
      expect(list.data?.invoices).toHaveLength(1);

      const fetched = await handlers.business_actions({ action: 'invoice_get', invoiceId }, ctx);
      expect(fetched.ok).toBe(true);
      expect(fetched.data?.invoice).toMatchObject({ id: invoiceId });

      const updated = await handlers.business_actions(
        { action: 'invoice_update', invoiceId, patch: { notes: 'Pay by Friday' } },
        ctx,
      );
      expect(updated.ok).toBe(true);
      expect(updated.data?.invoice).toMatchObject({ notes: 'Pay by Friday' });

      const paid = await handlers.business_actions(
        { action: 'invoice_payment', invoiceId, amount: 500, method: 'upi', reference: 'TXN1' },
        ctx,
      );
      expect(paid.ok).toBe(true);
      expect(paid.data).toMatchObject({ outstanding: 680 });
      expect(paid.data?.payment).toMatchObject({ amount: 500, method: 'upi' });

      const csv = await handlers.business_actions(
        { action: 'invoice_export', invoiceId, format: 'csv' },
        ctx,
      );
      expect(csv.ok).toBe(true);
      expect(csv.data?.format).toBe('csv');
      expect(String(csv.data?.content)).toContain('Service');
      expect(String(csv.data?.content)).toContain(String(invoice.invoiceNumber));

      const xml = await handlers.business_actions(
        { action: 'invoice_export', invoiceId, format: 'xml' },
        ctx,
      );
      expect(xml.ok).toBe(true);
      expect(String(xml.data?.content)).toContain('<ENVELOPE>');

      const reports = await handlers.business_actions({ action: 'reports' }, ctx);
      expect(reports.ok).toBe(true);
      const report = reports.data?.report as Record<string, any>;
      expect(report.sales.total).toBe(1180);
      expect(report.outstanding.total).toBe(680);

      const notFound = await handlers.business_actions(
        { action: 'invoice_get', invoiceId: 'missing' },
        ctx,
      );
      expect(notFound.ok).toBe(false);
      expect(notFound.code).toBe('NOT_FOUND');
    });

    it('adds customers and manages the udhaar ledger and reminders', async () => {
      const { handlers, db } = setup();
      const customer = await handlers.business_actions(
        { action: 'customer_add', name: 'Ravi', phone: '9876543210' },
        ctx,
      );
      expect(customer.ok).toBe(true);
      const customerId = (customer.data?.customer as Record<string, any>).id as string;

      const customers = await handlers.business_actions({ action: 'customer_list' }, ctx);
      expect(customers.ok).toBe(true);
      expect(customers.data?.customers).toHaveLength(1);

      const entry = await handlers.business_actions(
        {
          action: 'udhaar_add',
          customerId,
          amount: 1000,
          note: 'Groceries',
          dueAt: '2099-01-01',
        },
        ctx,
      );
      expect(entry.ok).toBe(true);
      expect(entry.data?.entry).toMatchObject({ type: 'credit', amount: 1000, customerId });

      const ledger = await handlers.business_actions({ action: 'udhaar_list' }, ctx);
      expect(ledger.ok).toBe(true);
      expect(ledger.data?.totalOutstanding).toBe(1000);
      expect(ledger.data?.ledgers).toHaveLength(1);

      const reminder = await handlers.business_actions(
        { action: 'udhaar_reminder', customerId, language: 'hi' },
        ctx,
      );
      expect(reminder.ok).toBe(true);
      const reminderData = reminder.data?.reminder as Record<string, any>;
      expect(reminderData.customerName).toBe('Ravi');
      expect(reminderData.amount).toBe(1000);
      expect(reminderData.upi).toMatchObject({ vpa: 'shop@upi' });
      expect(reminderData.text).toContain('Sharma Store');

      const envHandlers = createIndiaResearchBusinessActionHandlers({
        db,
        env: { UPI_VPA: 'env@upi', BUSINESS_NAME: 'Env Store' },
      });
      const envReminder = await envHandlers.business_actions(
        { action: 'udhaar_reminder', customerId, language: 'en' },
        ctx,
      );
      expect(envReminder.ok).toBe(true);
      expect((envReminder.data?.reminder as Record<string, any>).upi).toMatchObject({
        vpa: 'env@upi',
      });
      expect((envReminder.data?.reminder as Record<string, any>).text).toContain('Env Store');
    });

    it('records expenses, scans bills, summarizes cashflow and lists expenses', async () => {
      const { handlers } = setup();
      await handlers.business_actions(
        {
          action: 'invoice_create',
          customerName: 'Ravi',
          sellerState: 'Maharashtra',
          customerState: 'Maharashtra',
          lineItems: [{ description: 'Service', qty: 1, rate: 1000, gstRate: 18 }],
        },
        ctx,
      );
      const invoiceId = (
        (await handlers.business_actions({ action: 'invoice_list' }, ctx)).data?.invoices as Record<
          string,
          any
        >[]
      )[0].id as string;
      await handlers.business_actions(
        { action: 'invoice_payment', invoiceId, amount: 500, method: 'cash' },
        ctx,
      );

      const expense = await handlers.business_actions(
        { action: 'expense_add', vendor: 'Sharma Kirana', amount: 500, category: 'Supplies' },
        ctx,
      );
      expect(expense.ok).toBe(true);
      expect(expense.data?.expense).toMatchObject({ vendor: 'Sharma Kirana', amount: 500 });

      const scanned = await handlers.business_actions(
        { action: 'bill_scan', text: BILL_TEXT },
        ctx,
      );
      expect(scanned.ok).toBe(true);
      expect(scanned.data?.expense).toMatchObject({ vendor: 'Sharma Kirana Store', amount: 525 });

      const expenses = await handlers.business_actions({ action: 'expense_list' }, ctx);
      expect(expenses.ok).toBe(true);
      expect(expenses.data?.expenses).toHaveLength(2);

      const cashflow = await handlers.business_actions({ action: 'cashflow', period: '6' }, ctx);
      expect(cashflow.ok).toBe(true);
      const summary = cashflow.data?.cashflow as Record<string, any>;
      expect(summary.income).toBe(500);
      expect(summary.expenses).toBe(1025);
      expect(summary.net).toBe(-525);
      expect(summary.monthlyTrend).toHaveLength(6);
    });

    it('exports GST/accounting CSVs and syncs accounting fail-closed through chat actions', async () => {
      const { handlers, db } = setup();
      await handlers.business_actions(
        {
          action: 'invoice_create',
          customerName: 'Ravi',
          sellerState: 'Maharashtra',
          customerState: 'Maharashtra',
          lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
        },
        ctx,
      );
      await handlers.business_actions(
        {
          action: 'expense_add',
          vendor: 'Airtel',
          amount: 500,
          gstAmount: 90,
          cgst: 45,
          sgst: 45,
          igst: 0,
        },
        ctx,
      );
      const year = new Date().getFullYear();
      const gst = await handlers.business_actions(
        { action: 'gst_report', from: `${year}-01-01`, to: `${year}-12-31` },
        ctx,
      );
      expect(gst.ok).toBe(true);
      expect(String(gst.data?.content)).toContain('"Invoice Number"');
      expect(String(gst.data?.content)).toContain('"B2C"');

      const accounting = await handlers.business_actions(
        { action: 'accounting_report', from: `${year}-01-01`, to: `${year}-12-31` },
        ctx,
      );
      expect(accounting.ok).toBe(true);
      expect(String(accounting.data?.content)).toContain('"Voucher Type"');
      expect(String(accounting.data?.content)).toContain('"45.00","45.00","0.00","90.00"');

      const invoiceId = await handlers
        .business_actions({ action: 'invoice_list' }, ctx)
        .then((res) => (res.data?.invoices as Array<{ id: string }>)[0].id);
      const sync = await handlers.business_actions(
        { action: 'invoice_sync_accounting', invoiceId },
        ctx,
      );
      expect(sync.ok).toBe(false);
      expect(sync.summary).toContain('not configured');
      expect(db.createIndiaRecord).toHaveBeenCalled();
    });
  });
});
