import type {
  ChatFirstActionContext,
  ChatFirstActionHandler,
  ChatFirstActionHandlerMap,
  ChatFirstActionResult,
} from './types';
import { createIndiaResearchHandlers } from '~/india/research';
import { createBusinessHandlers } from '~/india/business';
import {
  createIndiaCreditEnforcement,
  runIndiaCreditedAction,
  type IndiaUsageAction,
} from '~/india/commerce/credits';

const MAX_EXPORT_CHARS = 50_000;

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const truncate = (value: unknown, max: number): string => {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
};

const omitAction = (input: Record<string, unknown>): Record<string, unknown> => {
  const { action: _action, ...rest } = input;
  return rest;
};

const patchBody = (input: Record<string, unknown>, idKey: string): Record<string, unknown> => {
  if (isRecord(input.patch)) {
    return input.patch;
  }
  const { action: _action, [idKey]: _id, ...rest } = input;
  return rest;
};

const queryStrings = (input: Record<string, unknown>, keys: string[]): Record<string, string> => {
  const query: Record<string, string> = {};
  for (const key of keys) {
    const value = input[key];
    if (value !== undefined && value !== null && value !== '') {
      query[key] = String(value);
    }
  }
  return query;
};

interface HandlerOutcome {
  status: number;
  body: any;
  text?: string;
  headers: Record<string, string>;
  thrown?: { status?: number; code?: string; message?: string };
}

type ExpressHandler = (req: any, res: any) => Promise<unknown>;

async function invokeHandler(
  handler: ExpressHandler,
  userId: string,
  options: {
    body?: Record<string, unknown>;
    params?: Record<string, string>;
    query?: Record<string, unknown>;
  } = {},
): Promise<HandlerOutcome> {
  const captured = {
    status: 200,
    body: undefined as any,
    text: undefined as string | undefined,
    headers: {} as Record<string, string>,
  };
  const res: any = {
    status(code: number) {
      captured.status = code;
      return res;
    },
    json(payload: unknown) {
      captured.body = payload;
      return res;
    },
    send(payload: unknown) {
      if (typeof payload === 'string') {
        captured.text = payload;
      } else {
        captured.body = payload;
      }
      return res;
    },
    setHeader(name: string, value: unknown) {
      captured.headers[name.toLowerCase()] = String(value);
      return res;
    },
    on() {
      return res;
    },
    end() {
      return res;
    },
    headersSent: false,
  };
  const req = {
    user: { id: userId, _id: userId },
    body: options.body ?? {},
    params: options.params ?? {},
    query: options.query ?? {},
  };
  try {
    await handler(req, res);
  } catch (error) {
    const err = error as { status?: number; code?: string; message?: string };
    return {
      status: typeof err?.status === 'number' ? err.status : 500,
      body: undefined,
      headers: captured.headers,
      thrown: err,
    };
  }
  return {
    status: captured.status,
    body: captured.body,
    text: captured.text,
    headers: captured.headers,
  };
}

function failure(outcome: HandlerOutcome, fallback: string): ChatFirstActionResult | null {
  if (!outcome.thrown && outcome.status < 400) {
    return null;
  }
  const err = outcome.thrown;
  const status = err?.status ?? outcome.status;
  const summary =
    str(err?.message) || str(outcome.body?.message) || str(outcome.body?.error) || fallback;
  const code =
    status === 404
      ? 'NOT_FOUND'
      : typeof err?.code === 'string' && err.code
        ? err.code
        : 'VALIDATION';
  return {
    ok: false,
    code,
    summary,
    ...(outcome.body != null ? { data: asRecord(outcome.body) } : {}),
  };
}

type ActionFn = (
  input: Record<string, unknown>,
  ctx: ChatFirstActionContext,
) => Promise<ChatFirstActionResult>;

function createToolHandler(
  toolName: string,
  actions: Record<string, ActionFn>,
): ChatFirstActionHandler {
  return async (input, ctx) => {
    const action = str(input?.action).toLowerCase();
    const run = actions[action];
    if (!run) {
      return {
        ok: false,
        code: 'VALIDATION',
        summary: `Unknown action '${action || '(missing)'}' for ${toolName}.`,
      };
    }
    try {
      return await run(isRecord(input) ? input : {}, ctx);
    } catch (error) {
      const err = error as { status?: number; code?: string; message?: string };
      return {
        ok: false,
        code: err?.status === 404 ? 'NOT_FOUND' : err?.code || 'VALIDATION',
        summary: err?.message || `Action '${action}' failed.`,
      };
    }
  };
}

export function createIndiaResearchBusinessActionHandlers(deps: {
  db: any;
  llm?: any;
  ocr?: any;
  env?: Record<string, string | undefined>;
  upiVpa?: string;
  businessName?: string;
}): ChatFirstActionHandlerMap {
  const research = createIndiaResearchHandlers({ db: deps.db, llm: deps.llm });
  const enforcement = createIndiaCreditEnforcement({ db: deps.db, env: deps.env });
  const business = createBusinessHandlers({
    store: {
      createIndiaRecord: deps.db.createIndiaRecord,
      listIndiaRecords: deps.db.listIndiaRecords,
      getIndiaRecord: deps.db.getIndiaRecord,
      updateIndiaRecord: deps.db.updateIndiaRecord,
      deleteIndiaRecord: deps.db.deleteIndiaRecord,
    },
    llm: deps.llm,
    ocr: deps.ocr,
    upiVpa: deps.upiVpa ?? deps.env?.UPI_VPA,
    businessName: deps.businessName ?? deps.env?.BUSINESS_NAME,
    env: deps.env,
    enforcement,
  });

  const creditedAction =
    (action: IndiaUsageAction, run: ActionFn): ActionFn =>
    async (input, ctx) => {
      try {
        return await runIndiaCreditedAction({
          db: deps.db,
          userId: ctx.userId,
          action,
          enforcement,
          metadata: {},
          execute: () => run(input, ctx),
        });
      } catch (error) {
        const err = error as {
          status?: number;
          code?: string;
          message?: string;
          details?: Record<string, unknown>;
        };
        const details = isRecord(err?.details) ? err.details : {};
        return {
          ok: false,
          code:
            str(details.code) ||
            str(err?.code) ||
            (err?.status === 402 ? 'INSUFFICIENT_CREDITS' : 'VALIDATION'),
          summary: str(err?.message) || `Action '${action}' failed.`,
        };
      }
    };

  const researchActions: Record<string, ActionFn> = {
    paper_list: async (input, ctx) => {
      const outcome = await invokeHandler(research.listPapers, ctx.userId, {
        query: queryStrings(input, ['limit']),
      });
      const failed = failure(outcome, 'Failed to list papers.');
      if (failed) return failed;
      const papers = asArray(outcome.body?.papers);
      return {
        ok: true,
        title: 'Research papers',
        summary: `Found ${papers.length} paper(s).`,
        data: { papers },
        url: '/research',
      };
    },
    paper_add: creditedAction('research.paper.create', async (input, ctx) => {
      const outcome = await invokeHandler(research.createPaper, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to add paper.');
      if (failed) return failed;
      const paper = outcome.body?.paper;
      return {
        ok: true,
        title: 'Paper added',
        summary: `Added paper: ${paper?.title ?? 'Untitled'}.`,
        data: { paper },
        url: '/research',
      };
    }),
    paper_update: async (input, ctx) => {
      const outcome = await invokeHandler(research.updatePaper, ctx.userId, {
        params: { id: str(input.paperId) },
        body: patchBody(input, 'paperId'),
      });
      const failed = failure(outcome, 'Failed to update paper.');
      if (failed) return failed;
      const paper = outcome.body?.paper;
      return {
        ok: true,
        title: 'Paper updated',
        summary: `Updated paper: ${paper?.title ?? str(input.paperId)}.`,
        data: { paper },
        url: '/research',
      };
    },
    paper_delete: async (input, ctx) => {
      const outcome = await invokeHandler(research.deletePaper, ctx.userId, {
        params: { id: str(input.paperId) },
      });
      const failed = failure(outcome, 'Failed to delete paper.');
      if (failed) return failed;
      return {
        ok: true,
        title: 'Paper deleted',
        summary: 'Paper deleted.',
        data: { paperId: str(input.paperId) },
        url: '/research',
      };
    },
    matrix: async (_input, ctx) => {
      const outcome = await invokeHandler(research.getMatrix, ctx.userId);
      const failed = failure(outcome, 'Failed to build literature matrix.');
      if (failed) return failed;
      const matrix = asRecord(outcome.body?.matrix);
      return {
        ok: true,
        title: 'Literature matrix',
        summary: `Matrix covers ${Number(matrix.totalPapers ?? 0)} paper(s) across ${asArray(matrix.themes).length} theme(s).`,
        data: { matrix },
        url: '/research',
      };
    },
    bibtex_import: async (input, ctx) => {
      const format = str(input.format).toLowerCase() || 'bibtex';
      const content =
        typeof input.text === 'string'
          ? input.text
          : typeof input.content === 'string'
            ? input.content
            : '';
      const outcome = await invokeHandler(research.importPapers, ctx.userId, {
        body: { format, content },
      });
      const failed = failure(outcome, 'Failed to import references.');
      if (failed) return failed;
      const imported = Number(outcome.body?.imported ?? 0);
      const skipped = Number(outcome.body?.skipped ?? 0);
      return {
        ok: true,
        title: 'References imported',
        summary: `Imported ${imported} reference(s)${skipped > 0 ? `, skipped ${skipped}` : ''}.`,
        data: {
          imported,
          skipped,
          papers: asArray(outcome.body?.papers),
        },
        url: '/research',
      };
    },
    bibtex_export: async (input, ctx) => {
      const format = str(input.format).toLowerCase() || 'bibtex';
      const outcome = await invokeHandler(research.exportPapers, ctx.userId, {
        query: { format },
      });
      const failed = failure(outcome, 'Failed to export references.');
      if (failed) return failed;
      const body = asRecord(outcome.body);
      const content = typeof body.content === 'string' ? body.content : '';
      return {
        ok: true,
        title: 'References exported',
        summary: `Exported ${Number(body.count ?? 0)} paper(s) as ${str(body.format) || format}.`,
        data: {
          format: str(body.format) || format,
          count: Number(body.count ?? 0),
          content: content.length > MAX_EXPORT_CHARS ? content.slice(0, MAX_EXPORT_CHARS) : content,
        },
        url: '/research',
      };
    },
    chapter_list: async (input, ctx) => {
      const outcome = await invokeHandler(research.listChapters, ctx.userId, {
        query: queryStrings(input, ['limit']),
      });
      const failed = failure(outcome, 'Failed to list thesis chapters.');
      if (failed) return failed;
      const chapters = asArray(outcome.body?.chapters);
      return {
        ok: true,
        title: 'Thesis chapters',
        summary: `Found ${chapters.length} chapter(s).`,
        data: { chapters },
        url: '/research',
      };
    },
    chapter_add: async (input, ctx) => {
      const outcome = await invokeHandler(research.createChapter, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to add thesis chapter.');
      if (failed) return failed;
      const chapter = outcome.body?.chapter;
      return {
        ok: true,
        title: 'Chapter added',
        summary: `Added chapter: ${chapter?.title ?? 'Untitled'}.`,
        data: { chapter },
        url: '/research',
      };
    },
    chapter_update: async (input, ctx) => {
      const outcome = await invokeHandler(research.updateChapter, ctx.userId, {
        params: { id: str(input.chapterId) },
        body: patchBody(input, 'chapterId'),
      });
      const failed = failure(outcome, 'Failed to update thesis chapter.');
      if (failed) return failed;
      const chapter = outcome.body?.chapter;
      return {
        ok: true,
        title: 'Chapter updated',
        summary: `Updated chapter: ${chapter?.title ?? str(input.chapterId)}.`,
        data: { chapter },
        url: '/research',
      };
    },
    chapter_delete: async (input, ctx) => {
      const outcome = await invokeHandler(research.deleteChapter, ctx.userId, {
        params: { id: str(input.chapterId) },
      });
      const failed = failure(outcome, 'Failed to delete thesis chapter.');
      if (failed) return failed;
      return {
        ok: true,
        title: 'Chapter deleted',
        summary: 'Thesis chapter deleted.',
        data: { chapterId: str(input.chapterId) },
        url: '/research',
      };
    },
    comment_add: async (input, ctx) => {
      const body = omitAction(input);
      if (body.text === undefined && body.body !== undefined) {
        body.text = body.body;
      }
      const outcome = await invokeHandler(research.addComment, ctx.userId, {
        params: { id: str(input.chapterId) },
        body,
      });
      const failed = failure(outcome, 'Failed to add thesis comment.');
      if (failed) return failed;
      const comment = outcome.body?.comment;
      return {
        ok: true,
        title: 'Comment added',
        summary: `Added comment on chapter ${str(input.chapterId)}.`,
        data: { comment },
        url: '/research',
      };
    },
    originality: creditedAction('research.thesis.originality', async (input, ctx) => {
      const outcome = await invokeHandler(research.checkOriginality, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to check originality.');
      if (failed) return failed;
      const result = asRecord(outcome.body);
      const metrics = asRecord(result.metrics);
      return {
        ok: true,
        title: 'Originality check',
        summary: `Originality check complete: ${Number(metrics.words ?? 0)} word(s), similarity risk ${result.similarityRisk ?? 0}.`,
        data: result,
        url: '/research',
      };
    }),
    thesis_format: creditedAction('research.thesis.format', async (input, ctx) => {
      const outcome = await invokeHandler(research.formatThesis, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to format thesis.');
      if (failed) return failed;
      const result = asRecord(outcome.body);
      const stats = asRecord(result.stats);
      return {
        ok: true,
        title: 'Thesis formatted',
        summary: `Formatted thesis in ${str(result.style) || 'standard'} style (${Number(stats.wordCount ?? 0)} word(s), ${Number(stats.chapterCount ?? 0)} chapter(s)).`,
        data: result,
        url: '/research',
      };
    }),
  };

  const founderActions: Record<string, ActionFn> = {
    validate: async (input, ctx) => {
      const outcome = await invokeHandler(research.validateIdea, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to validate idea.');
      if (failed) return failed;
      const result = asRecord(outcome.body);
      const scorecard = asRecord(result.scorecard);
      const recommendation = asRecord(result.recommendation);
      return {
        ok: true,
        title: 'Idea validation',
        summary: `Idea scored ${Number(scorecard.total ?? 0)}/100 (${str(recommendation.verdict) || 'review'}).`,
        data: result,
        url: '/founder',
      };
    },
    business_plan: creditedAction('research.business_plan', async (input, ctx) => {
      const outcome = await invokeHandler(research.createBusinessPlan, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to create business plan.');
      if (failed) return failed;
      const result = asRecord(outcome.body);
      return {
        ok: true,
        title: 'Business plan',
        summary: `Generated business plan: ${str(result.title) || 'Untitled'}.`,
        data: result,
        url: '/founder',
      };
    }),
    scheme_match: async (input, ctx) => {
      const profile = isRecord(input.profile) ? input.profile : omitAction(input);
      const outcome = await invokeHandler(research.matchSchemes, ctx.userId, {
        body: { profile },
      });
      const failed = failure(outcome, 'Failed to match schemes.');
      if (failed) return failed;
      const result = asRecord(outcome.body);
      const summary = asRecord(result.summary);
      const matches = asArray(result.matches);
      return {
        ok: true,
        title: 'Scheme match',
        summary: `${Number(summary.eligible ?? 0)} eligible, ${Number(summary.likely ?? 0)} likely, ${Number(summary.needsInfo ?? 0)} need info of ${matches.length} scheme(s).`,
        data: result,
        url: '/founder',
      };
    },
    schemes: async (_input, ctx) => {
      const outcome = await invokeHandler(research.listSchemes, ctx.userId);
      const failed = failure(outcome, 'Failed to list schemes.');
      if (failed) return failed;
      const schemes = asArray(outcome.body?.schemes);
      return {
        ok: true,
        title: 'Government schemes',
        summary: `Found ${Number(outcome.body?.count ?? schemes.length)} scheme(s).`,
        data: { schemes, count: Number(outcome.body?.count ?? schemes.length) },
        url: '/founder',
      };
    },
  };

  const businessActions: Record<string, ActionFn> = {
    wa_copilot: async (input, ctx) => {
      const outcome = await invokeHandler(business.whatsappCopilot, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to generate WhatsApp reply.');
      if (failed) return failed;
      const result = asRecord(outcome.body);
      return {
        ok: true,
        title: 'WhatsApp copilot',
        summary: `WhatsApp reply (${str(result.generatedBy) || 'template'}): ${truncate(result.text, 240)}`,
        data: result,
        url: '/business',
      };
    },
    invoice_list: async (input, ctx) => {
      const outcome = await invokeHandler(business.listInvoices, ctx.userId, {
        query: queryStrings(input, ['docType', 'status', 'limit']),
      });
      const failed = failure(outcome, 'Failed to list invoices.');
      if (failed) return failed;
      const invoices = asArray(outcome.body?.invoices);
      return {
        ok: true,
        title: 'Invoices',
        summary: `Found ${invoices.length} invoice(s).`,
        data: { invoices },
        url: '/business',
      };
    },
    invoice_create: async (input, ctx) => {
      if (!Array.isArray(input.lineItems) || input.lineItems.length === 0) {
        return {
          ok: false,
          code: 'VALIDATION',
          summary: 'lineItems are required to create an invoice.',
        };
      }
      const outcome = await invokeHandler(business.createInvoice, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to create invoice.');
      if (failed) return failed;
      const invoice = asRecord(outcome.body?.invoice);
      return {
        ok: true,
        title: 'Invoice created',
        summary: `Created ${str(invoice.docType) || 'invoice'} ${str(invoice.invoiceNumber)} (total ${Number(invoice.grandTotal ?? 0)}).`,
        data: { invoice },
        url: '/business',
      };
    },
    invoice_get: async (input, ctx) => {
      const outcome = await invokeHandler(business.getInvoice, ctx.userId, {
        params: { id: str(input.invoiceId) },
      });
      const failed = failure(outcome, 'Failed to load invoice.');
      if (failed) return failed;
      const invoice = asRecord(outcome.body?.invoice);
      return {
        ok: true,
        title: 'Invoice',
        summary: `Loaded invoice ${str(invoice.invoiceNumber) || str(input.invoiceId)}.`,
        data: { invoice },
        url: '/business',
      };
    },
    invoice_update: async (input, ctx) => {
      const outcome = await invokeHandler(business.updateInvoice, ctx.userId, {
        params: { id: str(input.invoiceId) },
        body: patchBody(input, 'invoiceId'),
      });
      const failed = failure(outcome, 'Failed to update invoice.');
      if (failed) return failed;
      const invoice = asRecord(outcome.body?.invoice);
      return {
        ok: true,
        title: 'Invoice updated',
        summary: `Updated invoice ${str(invoice.invoiceNumber) || str(input.invoiceId)}.`,
        data: { invoice },
        url: '/business',
      };
    },
    invoice_payment: async (input, ctx) => {
      const outcome = await invokeHandler(business.recordPayment, ctx.userId, {
        params: { id: str(input.invoiceId) },
        body: {
          amount: input.amount,
          method: input.method,
          reference: input.reference,
        },
      });
      const failed = failure(outcome, 'Failed to record payment.');
      if (failed) return failed;
      const payment = asRecord(outcome.body?.payment);
      return {
        ok: true,
        title: 'Payment recorded',
        summary: `Recorded payment of ${Number(payment.amount ?? input.amount ?? 0)}; outstanding ${Number(outcome.body?.outstanding ?? 0)}.`,
        data: asRecord(outcome.body),
        url: '/business',
      };
    },
    invoice_export: async (input, ctx) => {
      const format = str(input.format).toLowerCase() || 'csv';
      const query: Record<string, unknown> = { format };
      if (input.system !== undefined) {
        query.system = str(input.system);
      }
      const outcome = await invokeHandler(business.exportInvoice, ctx.userId, {
        params: { id: str(input.invoiceId) },
        query,
      });
      const failed = failure(outcome, 'Failed to export invoice.');
      if (failed) return failed;
      const content =
        typeof outcome.text === 'string'
          ? outcome.text
          : typeof outcome.body?.content === 'string'
            ? outcome.body.content
            : '';
      return {
        ok: true,
        title: 'Invoice export',
        summary: `Exported invoice ${str(input.invoiceId)} as ${format}.`,
        data: {
          format,
          content: content.length > MAX_EXPORT_CHARS ? content.slice(0, MAX_EXPORT_CHARS) : content,
        },
        url: '/business',
      };
    },
    customer_list: async (input, ctx) => {
      const outcome = await invokeHandler(business.listCustomers, ctx.userId, {
        query: queryStrings(input, ['limit']),
      });
      const failed = failure(outcome, 'Failed to list customers.');
      if (failed) return failed;
      const customers = asArray(outcome.body?.customers);
      return {
        ok: true,
        title: 'Customers',
        summary: `Found ${customers.length} customer(s).`,
        data: { customers },
        url: '/business',
      };
    },
    customer_add: async (input, ctx) => {
      const outcome = await invokeHandler(business.createCustomer, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to add customer.');
      if (failed) return failed;
      const customer = asRecord(outcome.body?.customer);
      return {
        ok: true,
        title: 'Customer added',
        summary: `Added customer ${str(customer.name) || 'unnamed'}.`,
        data: { customer },
        url: '/business',
      };
    },
    udhaar_list: async (_input, ctx) => {
      const outcome = await invokeHandler(business.listUdhaar, ctx.userId);
      const failed = failure(outcome, 'Failed to load udhaar ledger.');
      if (failed) return failed;
      const ledgers = asArray(outcome.body?.ledgers);
      return {
        ok: true,
        title: 'Udhaar ledger',
        summary: `Outstanding ${Number(outcome.body?.totalOutstanding ?? 0)} across ${ledgers.length} customer(s).`,
        data: asRecord(outcome.body),
        url: '/business',
      };
    },
    udhaar_add: async (input, ctx) => {
      const body: Record<string, unknown> = {
        customerId: input.customerId,
        type: str(input.type) || 'credit',
        amount: input.amount,
      };
      if (input.note !== undefined) body.note = input.note;
      if (input.dueAt !== undefined) body.dueAt = input.dueAt;
      const outcome = await invokeHandler(business.createUdhaarEntry, ctx.userId, { body });
      const failed = failure(outcome, 'Failed to record udhaar entry.');
      if (failed) return failed;
      const entry = asRecord(outcome.body?.entry);
      const ledger = asRecord(outcome.body?.ledger);
      return {
        ok: true,
        title: 'Udhaar entry added',
        summary: `Added ${str(entry.type) || 'credit'} entry of ${Number(entry.amount ?? 0)} for ${str(ledger.customerName) || str(input.customerId)}.`,
        data: { entry, ledger },
        url: '/business',
      };
    },
    udhaar_reminder: async (input, ctx) => {
      const body: Record<string, unknown> = { customerId: input.customerId };
      if (input.language !== undefined) body.language = input.language;
      if (input.businessName !== undefined) body.businessName = input.businessName;
      const outcome = await invokeHandler(business.generateReminders, ctx.userId, { body });
      const failed = failure(outcome, 'Failed to generate payment reminder.');
      if (failed) return failed;
      const reminder = asRecord(outcome.body?.reminder);
      return {
        ok: true,
        title: 'Payment reminder',
        summary: `Reminder for ${str(reminder.customerName) || str(input.customerId)}: ${truncate(reminder.text, 240)}`,
        data: asRecord(outcome.body),
        url: '/business',
      };
    },
    expense_list: async (input, ctx) => {
      const outcome = await invokeHandler(business.listExpenses, ctx.userId, {
        query: queryStrings(input, ['limit', 'category', 'from', 'to']),
      });
      const failed = failure(outcome, 'Failed to list expenses.');
      if (failed) return failed;
      const expenses = asArray(outcome.body?.expenses);
      return {
        ok: true,
        title: 'Expenses',
        summary: `Found ${expenses.length} expense(s).`,
        data: { expenses },
        url: '/business',
      };
    },
    expense_add: async (input, ctx) => {
      const outcome = await invokeHandler(business.createExpense, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to create expense.');
      if (failed) return failed;
      const expense = asRecord(outcome.body?.expense);
      return {
        ok: true,
        title: 'Expense recorded',
        summary: `Recorded expense of ${Number(expense.amount ?? 0)} from ${str(expense.vendor) || 'vendor'}.`,
        data: { expense },
        url: '/business',
      };
    },
    bill_scan: async (input, ctx) => {
      const outcome = await invokeHandler(business.createExpenseFromBill, ctx.userId, {
        body: omitAction(input),
      });
      const failed = failure(outcome, 'Failed to scan bill.');
      if (failed) return failed;
      const expense = asRecord(outcome.body?.expense);
      return {
        ok: true,
        title: 'Bill scanned',
        summary: `Scanned bill from ${str(expense.vendor) || 'vendor'} for ${Number(expense.amount ?? 0)}.`,
        data: asRecord(outcome.body),
        url: '/business',
      };
    },
    cashflow: async (input, ctx) => {
      const monthsRaw = input.months ?? input.period;
      const query =
        monthsRaw !== undefined && monthsRaw !== null && monthsRaw !== ''
          ? { months: String(monthsRaw) }
          : {};
      const outcome = await invokeHandler(business.getCashflow, ctx.userId, { query });
      const failed = failure(outcome, 'Failed to build cashflow summary.');
      if (failed) return failed;
      const cashflow = asRecord(outcome.body?.cashflow);
      return {
        ok: true,
        title: 'Cashflow',
        summary: `Income ${Number(cashflow.income ?? 0)}, expenses ${Number(cashflow.expenses ?? 0)}, net ${Number(cashflow.net ?? 0)}.`,
        data: { cashflow },
        url: '/business',
      };
    },
    reports: async (_input, ctx) => {
      const outcome = await invokeHandler(business.getReports, ctx.userId);
      const failed = failure(outcome, 'Failed to build reports.');
      if (failed) return failed;
      const report = asRecord(outcome.body?.report);
      const sales = asRecord(report.sales);
      const outstanding = asRecord(report.outstanding);
      return {
        ok: true,
        title: 'Business reports',
        summary: `Sales ${Number(sales.total ?? 0)}, outstanding ${Number(outstanding.total ?? 0)}.`,
        data: { report },
        url: '/business',
      };
    },
    gst_report: async (input, ctx) => {
      const query = queryStrings(input, ['from', 'to']);
      const outcome = await invokeHandler(business.exportGstCsv, ctx.userId, { query });
      const failed = failure(outcome, 'Failed to export GST report.');
      if (failed) return failed;
      const content = typeof outcome.text === 'string' ? outcome.text : '';
      return {
        ok: true,
        title: 'GST report',
        summary: `Exported GSTR summary CSV (${content.split('\n').length - 1} row(s)).`,
        data: {
          format: 'csv',
          content: content.length > MAX_EXPORT_CHARS ? content.slice(0, MAX_EXPORT_CHARS) : content,
        },
        url: '/business',
      };
    },
    accounting_report: async (input, ctx) => {
      const query = queryStrings(input, ['from', 'to']);
      const outcome = await invokeHandler(business.exportAccountingCsv, ctx.userId, { query });
      const failed = failure(outcome, 'Failed to export accounting report.');
      if (failed) return failed;
      const content = typeof outcome.text === 'string' ? outcome.text : '';
      return {
        ok: true,
        title: 'Accounting export',
        summary: `Exported accounting CSV (${content.split('\n').length - 1} row(s)).`,
        data: {
          format: 'csv',
          content: content.length > MAX_EXPORT_CHARS ? content.slice(0, MAX_EXPORT_CHARS) : content,
        },
        url: '/business',
      };
    },
    invoice_sync_accounting: async (input, ctx) => {
      const outcome = await invokeHandler(business.syncInvoiceAccounting, ctx.userId, {
        params: { id: str(input.invoiceId) },
      });
      const failed = failure(outcome, 'Failed to sync invoice to accounting.');
      if (failed) return failed;
      return {
        ok: true,
        title: 'Invoice synced',
        summary: `Synced invoice ${str(input.invoiceId)} to ${str(outcome.body?.provider) || 'accounting'}.`,
        data: asRecord(outcome.body),
        url: '/business',
      };
    },
  };

  return {
    research_actions: createToolHandler('research_actions', researchActions),
    founder_actions: createToolHandler('founder_actions', founderActions),
    business_actions: createToolHandler('business_actions', businessActions),
  };
}
