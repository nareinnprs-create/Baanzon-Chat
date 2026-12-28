import type {
  ChatFirstActionHandler,
  ChatFirstActionHandlerMap,
  ChatFirstActionResult,
} from './types';
import {
  applyIndiaTemplate,
  bookIndiaExpert,
  cancelIndiaExpertBooking,
  connectIndiaConnector,
  createIndiaUpiPayment,
  disconnectIndiaConnector,
  executeIndiaConnector,
  getIndiaConnectorStatus,
  getIndiaExpert,
  getIndiaPaymentCredits,
  getIndiaTemplate,
  listIndiaConnectors,
  listIndiaExpertBookings,
  listIndiaExperts,
  listIndiaPaymentPlans,
  listIndiaPaymentTransactions,
  listIndiaTemplates,
  rateIndiaExpert,
  rescheduleIndiaExpertBooking,
  updateIndiaExpertBookingStatus,
  verifyIndiaUpiPayment,
} from '~/india/commerce';
import { createIndiaCoreHandlers } from '~/india/core';

export interface IndiaCoreActionDeps {
  db: any;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  fetchImpl?: typeof fetch;
  llm?: any;
}

type CoreHandler = (req: any, res: any) => Promise<void>;
type CoreOutcome = { ok: true; data: any } | ChatFirstActionResult;

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function pickBody(input: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const key of keys) {
    if (input[key] !== undefined) {
      body[key] = input[key];
    }
  }
  return body;
}

function toQuery(input: Record<string, unknown>, keys: string[]): Record<string, string> {
  const query: Record<string, string> = {};
  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'string' && value.trim() !== '') {
      query[key] = value.trim();
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      query[key] = String(value);
    }
  }
  return query;
}

function validationError(message: string): ChatFirstActionResult {
  return { ok: false, code: 'VALIDATION', error: message, summary: message };
}

function unknownAction(action: unknown): ChatFirstActionResult {
  return {
    ok: false,
    code: 'VALIDATION',
    summary: `Unknown action ${String(action ?? '')}`.trim(),
  };
}

function guarded(fn: ChatFirstActionHandler): ChatFirstActionHandler {
  return async (input, ctx) => {
    try {
      return await fn(input, ctx);
    } catch (error: any) {
      const message = error?.message || 'Request failed';
      return { ok: false, code: error?.code || 'VALIDATION', error: message, summary: message };
    }
  };
}

async function callCore(
  handler: CoreHandler,
  userId: string,
  request: {
    body?: Record<string, unknown>;
    params?: Record<string, unknown>;
    query?: Record<string, unknown>;
  } = {},
): Promise<CoreOutcome> {
  let status = 200;
  let payload: any;
  let sent = false;
  const res: any = {
    headersSent: false,
    status(code: number) {
      status = code;
      return res;
    },
    json(value: unknown) {
      payload = value;
      sent = true;
      res.headersSent = true;
      return res;
    },
    send(value: unknown) {
      payload = value;
      sent = true;
      res.headersSent = true;
      return res;
    },
    setHeader() {
      return res;
    },
    end() {
      sent = true;
      res.headersSent = true;
      return res;
    },
  };
  const req: any = {
    user: { id: userId, _id: userId },
    body: request.body ?? {},
    params: request.params ?? {},
    query: request.query ?? {},
    headers: {},
  };
  await handler(req, res);
  if (!sent) {
    payload = undefined;
  }
  if (status < 200 || status >= 300) {
    const message =
      payload != null && typeof payload === 'object' && typeof payload.error === 'string'
        ? payload.error
        : 'Request failed';
    return {
      ok: false,
      code: `HTTP_${status}`,
      error: message,
      summary: message,
      ...(payload != null && typeof payload === 'object'
        ? { data: payload as Record<string, unknown> }
        : {}),
    };
  }
  return { ok: true, data: payload };
}

interface CustomTemplate {
  id: string;
  title: string;
  category: string;
  role: string;
  description: string;
  tags: string[];
  fields: unknown[];
  body: string;
  custom: true;
  createdAt?: string;
}

function customTemplateFromRecord(record: any): CustomTemplate {
  const data = record?.data ?? {};
  const content = typeof data.content === 'string' ? data.content : '';
  const title = str(data.title) || 'Custom template';
  const category = str(data.category) || 'custom';
  const role = str(data.role) || 'general';
  return {
    id: String(record?.id ?? ''),
    title,
    category,
    role,
    description: content.slice(0, 160),
    tags: ['custom'],
    fields: [],
    body: content,
    custom: true,
    ...(record?.createdAt ? { createdAt: record.createdAt } : {}),
  };
}

function isNotFound(error: unknown): boolean {
  return (error as { status?: number } | null)?.status === 404;
}

export function createIndiaCoreActionHandlers(
  deps: IndiaCoreActionDeps,
): ChatFirstActionHandlerMap {
  const db = deps.db;
  const env = deps.env ?? (process.env as Record<string, string | undefined>);
  const nowOf = (ctxNow?: () => Date) => ctxNow ?? deps.now ?? (() => new Date());

  const buildCore = (nowOverride?: () => Date) =>
    createIndiaCoreHandlers({
      db,
      env,
      now: nowOverride ?? deps.now ?? (() => new Date()),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.llm ? { llm: deps.llm } : {}),
    });

  const core = buildCore();

  const today_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const timezoneQuery = toQuery(input, ['timezone']);

    if (action === 'summary') {
      const result = await callCore(core.getToday, ctx.userId, { query: timezoneQuery });
      if (!result.ok) return result;
      const data = result.data ?? {};
      return {
        ok: true,
        title: 'Today',
        summary:
          typeof data.summary === 'string' && data.summary ? data.summary : 'Today summary ready.',
        data,
        url: '/today',
      };
    }

    if (action === 'habit_list') {
      const result = await callCore(core.listHabits, ctx.userId, { query: timezoneQuery });
      if (!result.ok) return result;
      const habits: any[] = Array.isArray(result.data?.habits) ? result.data.habits : [];
      const done = habits.filter((habit) => habit?.doneToday === true).length;
      return {
        ok: true,
        title: 'Habits',
        summary:
          habits.length === 0 ? 'No habits yet.' : `${habits.length} habit(s), ${done} done today.`,
        data: { habits },
        url: '/today',
      };
    }

    if (action === 'habit_create') {
      const result = await callCore(core.createHabit, ctx.userId, {
        body: pickBody(input, ['title', 'cadence', 'targetPerWeek', 'timezone']),
      });
      if (!result.ok) return result;
      const habit = result.data?.habit;
      return {
        ok: true,
        title: 'Habit created',
        summary: `Created habit "${habit?.title ?? str(input.title)}".`,
        data: { habit },
        url: '/today',
      };
    }

    if (action === 'habit_checkin') {
      const timezone = toQuery(input, ['timezone']);
      let habitId = str(input.habitId);
      const title = str(input.title);
      if (!habitId && title) {
        const listed = await callCore(core.listHabits, ctx.userId, { query: timezone });
        if (!listed.ok) return listed;
        const habits: any[] = Array.isArray(listed.data?.habits) ? listed.data.habits : [];
        const match = habits.find(
          (habit) =>
            typeof habit?.title === 'string' &&
            habit.title.trim().toLowerCase() === title.toLowerCase(),
        );
        if (!match) {
          return validationError(`Habit not found: ${title}`);
        }
        habitId = String(match.id);
      }
      if (!habitId) {
        return validationError('habitId or title is required');
      }
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(str(input.date)) ? str(input.date) : null;
      const handlers = dateKey ? buildCore(() => new Date(`${dateKey}T12:00:00.000Z`)) : core;
      const result = await callCore(handlers.checkinHabit, ctx.userId, {
        params: { id: habitId },
        body: pickBody(input, ['timezone', 'date']),
      });
      if (!result.ok) return result;
      const habit = result.data?.habit;
      return {
        ok: true,
        title: 'Habit checked in',
        summary: `Checked in "${habit?.title ?? 'habit'}" (streak ${habit?.streak ?? 0}).`,
        data: { habit },
        url: '/today',
      };
    }

    return unknownAction(input.action);
  });

  const document_ai_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();

    if (action === 'list') {
      const result = await callCore(core.listDocuments, ctx.userId, {
        query: toQuery(input, ['type', 'limit']),
      });
      if (!result.ok) return result;
      const documents: any[] = Array.isArray(result.data?.documents) ? result.data.documents : [];
      return {
        ok: true,
        title: 'Documents',
        summary: `${documents.length} document(s) saved.`,
        data: { documents },
        url: '/document-ai',
      };
    }

    if (action === 'ocr') {
      const result = await callCore(core.ocrDocument, ctx.userId, {
        body: pickBody(input, [
          'text',
          'imageBase64',
          'imageUrl',
          'fileName',
          'language',
          'title',
          'redactPii',
        ]),
      });
      if (!result.ok) return result;
      const document = result.data?.document;
      return {
        ok: true,
        title: 'Document scanned',
        summary: `OCR saved ${document?.title ?? 'document'} (${document?.type ?? 'other'}, mode ${document?.mode ?? 'text'}).`,
        data: { document },
        url: '/document-ai',
      };
    }

    if (action === 'action') {
      const result = await callCore(core.documentAction, ctx.userId, {
        params: { id: input.documentId },
        body: { action: input.documentAction },
      });
      if (!result.ok) return result;
      return {
        ok: true,
        title: 'Document action',
        summary: `Built ${str(input.documentAction) || 'document'} result for document.`,
        data: result.data ?? {},
        url: '/document-ai',
      };
    }

    if (action === 'delete') {
      const result = await callCore(core.deleteDocument, ctx.userId, {
        params: { id: input.documentId },
      });
      if (!result.ok) return result;
      return {
        ok: true,
        title: 'Document deleted',
        summary: 'Document deleted.',
        data: result.data ?? { ok: true },
        url: '/document-ai',
      };
    }

    return unknownAction(input.action);
  });

  const trust_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();

    if (action === 'get_settings') {
      const result = await callCore(core.getTrustSettings, ctx.userId);
      if (!result.ok) return result;
      const settings = result.data ?? {};
      return {
        ok: true,
        title: 'Trust settings',
        summary: `Trust settings: data residency ${settings.dataResidency ?? 'IN'}, PII redaction ${settings.piiRedaction ? 'on' : 'off'}, audit log ${settings.auditLog ? 'on' : 'off'}.`,
        data: settings,
        url: '/trust',
      };
    }

    if (action === 'update_settings') {
      const settings = pickBody(input, ['noTraining', 'piiRedaction', 'dataResidency', 'auditLog']);
      const result = await callCore(core.updateTrustSettings, ctx.userId, { body: settings });
      if (!result.ok) return result;
      const next = result.data ?? {};
      return {
        ok: true,
        title: 'Trust settings updated',
        summary: `Trust settings updated: data residency ${next.dataResidency ?? 'IN'}, PII redaction ${next.piiRedaction ? 'on' : 'off'}, audit log ${next.auditLog ? 'on' : 'off'}.`,
        data: next,
        url: '/trust',
      };
    }

    if (action === 'redact') {
      const result = await callCore(core.redactText, ctx.userId, {
        body: pickBody(input, ['text']),
      });
      if (!result.ok) return result;
      const redactions = result.data?.redactions ?? {};
      const total =
        (redactions.aadhaar ?? 0) +
        (redactions.pan ?? 0) +
        (redactions.phone ?? 0) +
        (redactions.email ?? 0);
      return {
        ok: true,
        title: 'PII redacted',
        summary: `Redacted ${total} PII item(s).`,
        data: result.data ?? {},
        url: '/trust',
      };
    }

    if (action === 'audit') {
      const result = await callCore(core.listTrustAudit, ctx.userId, {
        query: toQuery(input, ['limit']),
      });
      if (!result.ok) return result;
      const entries: any[] = Array.isArray(result.data?.entries) ? result.data.entries : [];
      return {
        ok: true,
        title: 'Trust audit',
        summary: `${entries.length} audit entr${entries.length === 1 ? 'y' : 'ies'}.`,
        data: { entries },
        url: '/trust',
      };
    }

    if (action === 'verify_citations') {
      const result = await callCore(core.verifyCitations, ctx.userId, {
        body: pickBody(input, ['text', 'sources']),
      });
      if (!result.ok) return result;
      const citations: any[] = Array.isArray(result.data?.citations) ? result.data.citations : [];
      const flags: any[] = Array.isArray(result.data?.flags) ? result.data.flags : [];
      return {
        ok: true,
        title: 'Citations verified',
        summary: `Trust score ${result.data?.trustScore ?? 0}/100 with ${citations.length} citation(s) and ${flags.length} flag(s).`,
        data: result.data ?? {},
        url: '/trust',
      };
    }

    return unknownAction(input.action);
  });

  const language_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();

    if (action === 'languages') {
      const result = await callCore(core.getLanguages, ctx.userId);
      if (!result.ok) return result;
      const languages: any[] = Array.isArray(result.data?.languages) ? result.data.languages : [];
      return {
        ok: true,
        title: 'Languages',
        summary: `${languages.length} languages supported.`,
        data: { languages },
        url: '/language',
      };
    }

    if (action === 'detect') {
      const result = await callCore(core.detectLanguage, ctx.userId, {
        body: pickBody(input, ['text']),
      });
      if (!result.ok) return result;
      const detected = result.data ?? {};
      const confidence = Math.round(Number(detected.confidence ?? 0) * 100);
      return {
        ok: true,
        title: 'Language detected',
        summary: `Detected ${detected.language ?? 'unknown'} (${detected.script ?? 'Unknown'}, ${confidence}% confidence).`,
        data: detected,
        url: '/language',
      };
    }

    if (action === 'transform') {
      const result = await callCore(core.transformLanguage, ctx.userId, {
        body: pickBody(input, ['text', 'targetLanguage', 'mode']),
      });
      if (!result.ok) return result;
      const transformed = result.data ?? {};
      return {
        ok: true,
        title: 'Text transformed',
        summary: `Transformed text to ${transformed.language ?? str(input.targetLanguage)} (${transformed.mode ?? 'standard'}).`,
        data: transformed,
        url: '/language',
      };
    }

    return unknownAction(input.action);
  });

  const messaging_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();

    if (action === 'status') {
      const result = await callCore(core.getMessagingStatus, ctx.userId);
      if (!result.ok) return result;
      const channels: any[] = Array.isArray(result.data?.channels) ? result.data.channels : [];
      const summary = channels.length
        ? channels
            .map(
              (channel) =>
                `${channel.channel}: ${channel.mode}${channel.configured ? ' (configured)' : ''}`,
            )
            .join(', ')
        : 'No messaging channels configured.';
      return {
        ok: true,
        title: 'Messaging status',
        summary,
        data: { channels },
        url: '/messaging',
      };
    }

    if (action === 'conversations') {
      const result = await callCore(core.listConversations, ctx.userId, {
        query: toQuery(input, ['limit', 'channel']),
      });
      if (!result.ok) return result;
      const conversations: any[] = Array.isArray(result.data?.conversations)
        ? result.data.conversations
        : [];
      return {
        ok: true,
        title: 'Conversations',
        summary: `${conversations.length} conversation(s).`,
        data: { conversations },
        url: '/messaging',
      };
    }

    if (action === 'messages') {
      const result = await callCore(core.listConversationMessages, ctx.userId, {
        params: { id: input.conversationId },
      });
      if (!result.ok) return result;
      const messages: any[] = Array.isArray(result.data?.messages) ? result.data.messages : [];
      return {
        ok: true,
        title: 'Messages',
        summary: `${messages.length} message(s).`,
        data: { messages },
        url: '/messaging',
      };
    }

    if (action === 'send') {
      const result = await callCore(core.sendMessage, ctx.userId, {
        body: pickBody(input, ['channel', 'to', 'text']),
      });
      if (!result.ok) return result;
      const sent = result.data ?? {};
      if (sent.ok === false) {
        const message =
          typeof sent.error === 'string' && sent.error ? sent.error : 'Message could not be sent';
        return {
          ok: false,
          title: 'Message not sent',
          code: 'SEND_FAILED',
          error: message,
          summary: message,
          data: sent,
          url: '/messaging',
        };
      }
      return {
        ok: true,
        title: 'Message sent',
        summary: `Sent ${str(input.channel) || sent.channel || 'message'} message (${sent.mode ?? 'mock'}).`,
        data: sent,
        url: '/messaging',
      };
    }

    return unknownAction(input.action);
  });

  const payments_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const now = nowOf(ctx.now);

    if (action === 'plans') {
      const audience = str(input.audience).toLowerCase();
      const all = listIndiaPaymentPlans().plans;
      const plans = audience ? all.filter((plan) => plan.audience.toLowerCase() === audience) : all;
      return {
        ok: true,
        title: 'Payment plans',
        summary: `${plans.length} plan(s)${audience ? ` for ${audience}` : ''}.`,
        data: { plans },
        url: '/payments',
      };
    }

    if (action === 'transactions') {
      const result = await listIndiaPaymentTransactions({ db, userId: ctx.userId });
      const transactions = result.transactions ?? [];
      return {
        ok: true,
        title: 'Transactions',
        summary: `${transactions.length} transaction(s).`,
        data: { transactions },
        url: '/payments',
      };
    }

    if (action === 'credits') {
      const result = await getIndiaPaymentCredits({ db, userId: ctx.userId });
      return {
        ok: true,
        title: 'Credits',
        summary: `${result.balance} credits, spent ₹${result.totalSpentInr}.`,
        data: {
          balance: result.balance,
          currency: result.currency,
          totalSpentInr: result.totalSpentInr,
          credits: result.credits,
        },
        url: '/payments',
      };
    }

    if (action === 'upi_create') {
      const amountInr = input.amountInr !== undefined ? input.amountInr : input.amount;
      const body: Record<string, unknown> = {
        ...(input.planId !== undefined ? { planId: input.planId } : {}),
        ...(amountInr !== undefined ? { amountInr } : {}),
        ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
      };
      const result = await createIndiaUpiPayment({
        db,
        userId: ctx.userId,
        body,
        env,
        now: now(),
      });
      return {
        ok: true,
        title: 'UPI payment created',
        summary: `Created UPI payment for ₹${result.payment.amountInr} (${result.mode}).`,
        data: {
          payment: result.payment,
          upiUri: result.upiUri,
          qrPayload: result.qrPayload,
          mode: result.mode,
        },
        url: '/payments',
      };
    }

    if (action === 'upi_verify') {
      const paymentId = input.paymentId !== undefined ? input.paymentId : input.transactionId;
      const providerTxnId = input.providerTxnId !== undefined ? input.providerTxnId : input.utr;
      const body: Record<string, unknown> = {
        ...(paymentId !== undefined ? { paymentId } : {}),
        ...(providerTxnId !== undefined ? { providerTxnId } : {}),
      };
      const result = await verifyIndiaUpiPayment({
        db,
        userId: ctx.userId,
        body,
        env,
        now: now(),
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      });
      return {
        ok: true,
        title: 'UPI payment verified',
        summary: `Payment ${result.payment.id} is ${result.payment.status}${result.payment.providerTxnId ? ` (${result.payment.providerTxnId})` : ''}.`,
        data: { payment: result.payment, ...(result.mode ? { mode: result.mode } : {}) },
        url: '/payments',
      };
    }

    return unknownAction(input.action);
  });

  const templates_actions = guarded(async (input, ctx) => {
    const rawAction = str(input.action).toLowerCase();
    const action =
      rawAction === 'template_update'
        ? 'update'
        : rawAction === 'template_delete'
          ? 'delete'
          : rawAction;
    const now = nowOf(ctx.now);
    const isBuiltinTemplate = (templateId: string): boolean => {
      try {
        getIndiaTemplate(templateId);
        return true;
      } catch (error) {
        if (!isNotFound(error)) {
          throw error;
        }
        return false;
      }
    };

    if (action === 'search') {
      const q = str(input.q);
      const category = str(input.category);
      const role = str(input.role);
      const builtin = listIndiaTemplates({
        ...(q ? { q } : {}),
        ...(category ? { category } : {}),
        ...(role ? { role } : {}),
      }).templates;
      const records =
        typeof db.listIndiaRecords === 'function'
          ? await db.listIndiaRecords(ctx.userId, 'india_custom_template', { limit: 100 })
          : [];
      const qLower = q.toLowerCase();
      const categoryLower = category.toLowerCase();
      const roleLower = role.toLowerCase();
      const customTemplates = (Array.isArray(records) ? records : [])
        .map(customTemplateFromRecord)
        .filter((template) => {
          if (categoryLower && template.category.toLowerCase() !== categoryLower) {
            return false;
          }
          if (
            roleLower &&
            template.role.toLowerCase() !== roleLower &&
            !template.role.toLowerCase().includes(roleLower)
          ) {
            return false;
          }
          if (qLower) {
            const haystack = [
              template.id,
              template.title,
              template.category,
              template.role,
              template.description,
              template.body,
            ]
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(qLower)) {
              return false;
            }
          }
          return true;
        });
      const templates = [...builtin, ...customTemplates];
      return {
        ok: true,
        title: 'Templates',
        summary: `${templates.length} template(s) found${q ? ` for "${q}"` : ''}.`,
        data: { templates },
        url: '/templates',
      };
    }

    if (action === 'save') {
      const title = str(input.title);
      const content = str(input.content);
      if (!title) {
        return validationError('title is required');
      }
      if (!content) {
        return validationError('content is required');
      }
      const category = str(input.category) || 'custom';
      const role = str(input.role) || 'general';
      const record = await db.createIndiaRecord(ctx.userId, 'india_custom_template', {
        title,
        content,
        category,
        role,
        custom: true,
        createdAt: now().toISOString(),
      });
      const template = customTemplateFromRecord(record);
      return {
        ok: true,
        title: 'Template saved',
        summary: `Saved custom template "${template.title}".`,
        data: { template },
        url: '/templates',
      };
    }

    if (action === 'get') {
      const templateId = str(input.templateId);
      try {
        const result = getIndiaTemplate(templateId);
        return {
          ok: true,
          title: 'Template',
          summary: `Template "${result.template.title}" (${result.template.category}).`,
          data: { template: result.template },
          url: '/templates',
        };
      } catch (error) {
        if (!isNotFound(error)) {
          throw error;
        }
      }
      const record = await db.getIndiaRecord(ctx.userId, 'india_custom_template', templateId);
      if (!record) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          error: `Unknown template: ${templateId}`,
          summary: `Unknown template: ${templateId}`,
        };
      }
      const template = customTemplateFromRecord(record);
      return {
        ok: true,
        title: 'Template',
        summary: `Template "${template.title}" (${template.category}).`,
        data: { template },
        url: '/templates',
      };
    }

    if (action === 'apply') {
      const templateId = str(input.templateId);
      const fields = input.fields !== undefined ? input.fields : input.values;
      try {
        const result = await applyIndiaTemplate({
          db,
          userId: ctx.userId,
          templateId,
          body: {
            ...(fields !== undefined ? { fields } : {}),
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
          },
        });
        return {
          ok: true,
          title: 'Template applied',
          summary: `Applied template "${result.application.title}".`,
          data: { rendered: result.rendered, application: result.application },
          url: '/templates',
        };
      } catch (error) {
        if (!isNotFound(error)) {
          throw error;
        }
      }
      const record = await db.getIndiaRecord(ctx.userId, 'india_custom_template', templateId);
      if (!record) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          error: `Unknown template: ${templateId}`,
          summary: `Unknown template: ${templateId}`,
        };
      }
      const template = customTemplateFromRecord(record);
      const application = {
        id: template.id,
        templateId: template.id,
        title: template.title,
        category: template.category,
        role: template.role,
        fields: {},
        rendered: template.body,
        custom: true,
        ...(record.createdAt ? { createdAt: record.createdAt } : {}),
      };
      return {
        ok: true,
        title: 'Template applied',
        summary: `Applied custom template "${template.title}".`,
        data: { rendered: template.body, application },
        url: '/templates',
      };
    }

    if (action === 'update') {
      const templateId = str(input.templateId) || str(input.id);
      if (!templateId) {
        return validationError('templateId is required');
      }
      if (isBuiltinTemplate(templateId)) {
        return validationError('Built-in templates cannot be edited');
      }
      const record = await db.getIndiaRecord(ctx.userId, 'india_custom_template', templateId);
      if (!record) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          error: `Unknown template: ${templateId}`,
          summary: `Unknown template: ${templateId}`,
        };
      }
      const patch =
        input.patch !== undefined &&
        typeof input.patch === 'object' &&
        input.patch !== null &&
        !Array.isArray(input.patch)
          ? (input.patch as Record<string, unknown>)
          : input;
      const fields = ['title', 'content', 'category', 'role'].filter(
        (key) => patch[key] !== undefined,
      );
      if (fields.length === 0) {
        return validationError('Provide at least one of title, content, category, role');
      }
      const data = record.data ?? {};
      const title = patch.title !== undefined ? str(patch.title) : str(data.title);
      const content = patch.content !== undefined ? str(patch.content) : str(data.content);
      const category = patch.category !== undefined ? str(patch.category) : str(data.category);
      const role = patch.role !== undefined ? str(patch.role) : str(data.role);
      if (patch.title !== undefined && !title) {
        return validationError('title cannot be empty');
      }
      if (patch.content !== undefined && !content) {
        return validationError('content cannot be empty');
      }
      if (patch.category !== undefined && !category) {
        return validationError('category cannot be empty');
      }
      if (patch.role !== undefined && !role) {
        return validationError('role cannot be empty');
      }
      const updated = await db.updateIndiaRecord(ctx.userId, 'india_custom_template', templateId, {
        ...data,
        title: title || 'Custom template',
        content,
        category: category || 'custom',
        role: role || 'general',
        custom: true,
        updatedAt: now().toISOString(),
      });
      if (!updated) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          error: `Unknown template: ${templateId}`,
          summary: `Unknown template: ${templateId}`,
        };
      }
      const template = customTemplateFromRecord(updated);
      return {
        ok: true,
        title: 'Template updated',
        summary: `Updated custom template "${template.title}".`,
        data: { template },
        url: '/templates',
      };
    }

    if (action === 'delete') {
      const templateId = str(input.templateId) || str(input.id);
      if (!templateId) {
        return validationError('templateId is required');
      }
      if (isBuiltinTemplate(templateId)) {
        return validationError('Built-in templates cannot be deleted');
      }
      const deleted = await db.deleteIndiaRecord(ctx.userId, 'india_custom_template', templateId);
      if (!deleted) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          error: `Unknown template: ${templateId}`,
          summary: `Unknown template: ${templateId}`,
        };
      }
      return {
        ok: true,
        title: 'Template deleted',
        summary: `Deleted custom template "${templateId}".`,
        data: { deleted: true, templateId },
        url: '/templates',
      };
    }

    return unknownAction(input.action);
  });

  const experts_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const now = nowOf(ctx.now);

    if (action === 'search') {
      const q = str(input.q);
      const role = str(input.role);
      const result = await listIndiaExperts({
        db,
        userId: ctx.userId,
        ...(q ? { q } : {}),
        ...(role ? { role } : {}),
      });
      const experts = result.experts ?? [];
      return {
        ok: true,
        title: 'Experts',
        summary: `${experts.length} expert(s) found${q ? ` for "${q}"` : ''}.`,
        data: { experts },
        url: '/experts',
      };
    }

    if (action === 'get') {
      const result = await getIndiaExpert({
        db,
        userId: ctx.userId,
        expertId: str(input.expertId),
      });
      const expert = result.expert;
      return {
        ok: true,
        title: 'Expert',
        summary: `${expert.name} — ${expert.title}, ₹${expert.priceInr}, rating ${expert.rating}.`,
        data: { expert },
        url: '/experts',
      };
    }

    if (action === 'rate') {
      const result = await rateIndiaExpert({
        db,
        userId: ctx.userId,
        expertId: str(input.expertId),
        body: pickBody(input, ['rating', 'review']),
        now: now(),
      });
      return {
        ok: true,
        title: 'Expert rated',
        summary: `Rated ${result.expert.name} ${result.rating.rating}/5 (average ${result.expert.rating}).`,
        data: { rating: result.rating, expert: result.expert },
        url: '/experts',
      };
    }

    if (action === 'book') {
      const topic = str(input.topic) || str(input.notes) || 'General consultation';
      const result = await bookIndiaExpert({
        db,
        userId: ctx.userId,
        expertId: str(input.expertId),
        body: {
          topic,
          ...(input.slot !== undefined ? { slot: input.slot } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
        now: now(),
      });
      const booking = result.booking;
      return {
        ok: true,
        title: 'Expert booked',
        summary: `Booked ${booking.expertName} for "${booking.topic}" (${booking.status}, ₹${booking.priceInr}).`,
        data: { booking },
        url: '/experts',
      };
    }

    if (action === 'bookings' || action === 'booking_list') {
      const result = await listIndiaExpertBookings({
        db,
        userId: ctx.userId,
        ...(str(input.expertId) ? { expertId: str(input.expertId) } : {}),
        ...(str(input.status) ? { status: str(input.status) } : {}),
      });
      const bookings = result.bookings ?? [];
      return {
        ok: true,
        title: 'Expert bookings',
        summary: `${bookings.length} booking(s) found${str(input.status) ? ` with status ${str(input.status).toLowerCase()}` : ''}.`,
        data: { bookings },
        url: '/experts',
      };
    }

    if (action === 'booking_status' || action === 'status') {
      const result = await updateIndiaExpertBookingStatus({
        db,
        userId: ctx.userId,
        bookingId: str(input.bookingId),
        body: pickBody(input, ['status', 'paymentStatus', 'leadStatus']),
        now: now(),
      });
      const booking = result.booking;
      return {
        ok: true,
        title: 'Booking updated',
        summary: `Booking ${booking.id} is ${booking.status} (payment ${booking.paymentStatus}, lead ${booking.leadStatus}).`,
        data: { booking },
        url: '/experts',
      };
    }

    if (action === 'booking_cancel' || action === 'cancel') {
      const result = await cancelIndiaExpertBooking({
        db,
        userId: ctx.userId,
        bookingId: str(input.bookingId),
        body: pickBody(input, ['reason', 'paymentStatus']),
        now: now(),
      });
      const booking = result.booking;
      return {
        ok: true,
        title: 'Booking cancelled',
        summary: `Booking ${booking.id} is ${booking.status}${booking.cancelReason ? ` (${booking.cancelReason})` : ''}.`,
        data: { booking },
        url: '/experts',
      };
    }

    if (action === 'booking_reschedule' || action === 'reschedule') {
      const result = await rescheduleIndiaExpertBooking({
        db,
        userId: ctx.userId,
        bookingId: str(input.bookingId),
        body: pickBody(input, ['slot']),
        now: now(),
      });
      const booking = result.booking;
      return {
        ok: true,
        title: 'Booking rescheduled',
        summary: `Booking ${booking.id} moved to ${booking.slot ?? 'no slot'} (${booking.status}).`,
        data: { booking },
        url: '/experts',
      };
    }

    return unknownAction(input.action);
  });

  const india_connectors_actions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    const now = nowOf(ctx.now);
    const providerId = str(input.provider);

    if (action === 'list') {
      const result = await listIndiaConnectors({ db, userId: ctx.userId, env });
      const connectors = result.connectors ?? [];
      const connected = connectors.filter((connector) => connector.connected).length;
      const configured = connectors.filter((connector) => connector.configured).length;
      return {
        ok: true,
        title: 'India connectors',
        summary: `${connectors.length} connector(s), ${connected} connected, ${configured} configured.`,
        data: { connectors },
        url: '/india-connectors',
      };
    }

    if (action === 'status') {
      const result = await getIndiaConnectorStatus({
        db,
        userId: ctx.userId,
        providerId,
        env,
      });
      const connector = result.connector;
      return {
        ok: true,
        title: 'Connector status',
        summary: `${connector.name}: ${connector.mode}, ${connector.configured ? 'configured' : 'not configured'}, ${connector.connected ? 'connected' : 'not connected'}.`,
        data: { connector },
        url: '/india-connectors',
      };
    }

    if (action === 'connect') {
      const result = await connectIndiaConnector({
        db,
        userId: ctx.userId,
        providerId,
        body: pickBody(input, ['accountLabel', 'credentials']),
        env,
        now: now(),
      });
      return {
        ok: true,
        title: 'Connector connected',
        summary: `${result.connector.name} connected (${result.mode}).`,
        data: {
          connector: result.connector,
          connection: result.connection,
          configured: result.configured,
          mode: result.mode,
        },
        url: '/india-connectors',
      };
    }

    if (action === 'disconnect') {
      const result = await disconnectIndiaConnector({
        db,
        userId: ctx.userId,
        providerId,
        env,
        now: now(),
      });
      return {
        ok: true,
        title: 'Connector disconnected',
        summary: `${result.connector.name} disconnected.`,
        data: { connector: result.connector, connected: result.connected, mode: result.mode },
        url: '/india-connectors',
      };
    }

    if (action === 'execute') {
      const nestedInput =
        input.input !== undefined &&
        typeof input.input === 'object' &&
        input.input !== null &&
        !Array.isArray(input.input)
          ? (input.input as Record<string, unknown>)
          : undefined;
      const operation =
        input.operation !== undefined
          ? input.operation
          : input.connectorAction !== undefined
            ? input.connectorAction
            : input.action !== undefined && str(input.action).toLowerCase() !== 'execute'
              ? input.action
              : nestedInput?.operation;
      const params =
        input.params !== undefined
          ? input.params
          : nestedInput?.params !== undefined
            ? nestedInput.params
            : nestedInput;
      const body: Record<string, unknown> = {};
      if (operation !== undefined) {
        body.operation = operation;
      }
      if (
        params !== undefined &&
        typeof params === 'object' &&
        params !== null &&
        !Array.isArray(params)
      ) {
        body.params = params;
      }
      const result = await executeIndiaConnector({
        db,
        userId: ctx.userId,
        providerId,
        body,
        env,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      });
      return {
        ok: true,
        title: 'Connector executed',
        summary: `${result.provider} ${result.operation} completed (${result.mode}).`,
        data: {
          provider: result.provider,
          operation: result.operation,
          configured: result.configured,
          mode: result.mode,
          result: result.result,
        },
        url: '/india-connectors',
      };
    }

    return unknownAction(input.action);
  });

  const offline_actions = guarded(async (input) => {
    const action = str(input.action).toLowerCase();

    if (action === 'status') {
      return {
        ok: true,
        title: 'Offline',
        summary: 'Offline ready: /offline supports status, low_data_set and cache_clear.',
        data: {
          supportedCommands: ['status', 'low_data_set', 'cache_clear'],
          route: '/offline',
        },
        url: '/offline',
      };
    }

    if (action === 'low_data_set') {
      const enabled =
        input.enabled === true ||
        input.enabled === 'true' ||
        input.enabled === 'on' ||
        input.enabled === 1;
      return {
        ok: true,
        title: 'Low-data mode',
        summary: `Low-data mode ${enabled ? 'enabled' : 'disabled'}.`,
        data: { enabled },
        clientAction: { type: 'setLowData', enabled },
        url: '/offline',
      };
    }

    if (action === 'cache_clear') {
      return {
        ok: true,
        title: 'Clear cache',
        summary: 'Offline cache will be cleared on this device.',
        clientAction: { type: 'clearCache' },
        url: '/offline',
      };
    }

    return unknownAction(input.action);
  });

  return {
    today_actions,
    document_ai_actions,
    trust_actions,
    language_actions,
    messaging_actions,
    payments_actions,
    templates_actions,
    experts_actions,
    india_connectors_actions,
    offline_actions,
  };
}
