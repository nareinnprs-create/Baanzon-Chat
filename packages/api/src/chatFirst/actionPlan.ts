import {
  CHAT_FIRST_ACTION_TOOL_NAMES,
  CHAT_FIRST_ROLE_IDS,
  isChatFirstRoleId,
} from 'librechat-data-provider';
import type { ChatFirstRoleId, ChatFirstToolId } from 'librechat-data-provider';

const ACTION_TOOL_BY_ID = CHAT_FIRST_ACTION_TOOL_NAMES as unknown as Record<
  string,
  string | undefined
>;

const EXTENDED_OLD_TOOL_IDS = new Set<string>(['image-editor', 'voice', 'developer']);

const PROVIDER_BY_COMMAND: Record<string, string> = {
  digilocker: 'digilocker',
  abc: 'abc',
  nptel: 'nptel',
  swayam: 'swayam',
  tally: 'tally',
  zoho: 'zoho',
  razorpay: 'razorpay',
  phonepe: 'phonepe',
  paytm: 'paytm',
  shiprocket: 'shiprocket',
  delhivery: 'delhivery',
};

export type ActionPlanOutcome =
  | { ok: true; toolName: string; input: Record<string, unknown> }
  | { ok: false; status: number; code: string; error: string };

export interface ActionPlanParams {
  command?: string;
  prompt: string;
  args: Record<string, unknown>;
  conversationId?: string;
}

const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value.trim() : fallback;

const num = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.replace(/[₹,\s]/g, ''));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const firstToken = (text: string): { first: string; rest: string } => {
  const trimmed = text.trim();
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  return { first: match?.[1] ?? '', rest: (match?.[2] ?? '').trim() };
};

const parseJson = (value: unknown): unknown => {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed || !/^[[{]/.test(trimmed)) {
    return value;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
};

const fail = (error: string, code = 'VALIDATION'): ActionPlanOutcome => ({
  ok: false,
  status: 400,
  code,
  error,
});

const input = (action: string, fields: Record<string, unknown> = {}): Record<string, unknown> => {
  const out: Record<string, unknown> = { action };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== '') {
      out[key] = value;
    }
  }
  return out;
};

const fromArgs = (args: Record<string, unknown>, omit: string[] = []): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (key === 'action' || omit.includes(key) || value === undefined) {
      continue;
    }
    out[key] = value;
  }
  return out;
};

function pickPatch(args: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const patch = asRecord(args.patch);
  if (Object.keys(patch).length > 0) {
    return patch;
  }
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (args[key] !== undefined) {
      out[key] = args[key];
    }
  }
  return out;
}

function planInvoice(prompt: string, args: Record<string, unknown>, docType: string) {
  const lineItems = Array.isArray(args.lineItems) ? args.lineItems : undefined;
  if (lineItems && lineItems.length > 0) {
    return input('invoice_create', {
      ...fromArgs(args, ['lineItems']),
      docType,
      lineItems,
    });
  }
  const pair = /(\d+(?:\.\d+)?)\s*[x×*]\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)/i.exec(prompt);
  const single = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)/i.exec(prompt);
  const qty = pair ? Number(pair[1]) : 1;
  let rate = num(args.amount);
  if (pair) {
    rate = Number(pair[2]);
  } else if (single) {
    rate = Number(single[1]);
  }
  if (!Number.isFinite(rate) || (rate as number) <= 0) {
    return fail('Include an amount, for example /invoice 2 x 500 to Sharma.');
  }
  const customerMatch =
    /\bto\s+([A-Za-z][A-Za-z0-9 .&'-]{0,60})/i.exec(prompt) ??
    /\bfor\s+([A-Za-z][A-Za-z0-9 .&'-]{0,60})/i.exec(prompt);
  const customerName =
    str(args.customerName) || (customerMatch ? customerMatch[1].trim().replace(/[.,]$/, '') : '');
  return input('invoice_create', {
    ...fromArgs(args, ['lineItems', 'amount', 'customerName']),
    docType,
    ...(customerName ? { customerName } : {}),
    lineItems: [
      {
        description: str(args.description) || prompt || `${docType} item`,
        qty,
        rate,
        gstRate: args.gstRate ?? 18,
      },
    ],
  });
}

function planToday(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'habit_create') {
      return input('habit_create', {
        title: str(args.title) || prompt,
        cadence: args.cadence,
        targetPerWeek: args.targetPerWeek,
      });
    }
    if (explicit === 'habit_checkin') {
      return input('habit_checkin', {
        habitId: args.habitId,
        title: args.title || prompt,
        date: args.date,
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'habit') {
    if (!prompt) {
      return input('habit_list', { timezone: args.timezone });
    }
    const lower = prompt.toLowerCase();
    if (/^(add|create|new)\b/.test(lower)) {
      const title = prompt.replace(/^(add|create|new)\s+/i, '').trim();
      return title ? input('habit_create', { title }) : fail('Habit title is required.');
    }
    if (/^(done|check|checkin|check-in|complete)\b/.test(lower)) {
      const target = prompt.replace(/^(done|check|checkin|check-in|complete)\s*/i, '').trim();
      if (!target) {
        return fail('Provide a habit id or title to check in.');
      }
      return /^[a-f0-9]{24}$/i.test(target)
        ? input('habit_checkin', { habitId: target })
        : input('habit_checkin', { title: target });
    }
    return input('habit_create', { title: prompt });
  }
  return input('summary', { timezone: args.timezone });
}

function planDocumentAi(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
) {
  const explicit = str(args.action);
  let action = explicit;
  if (!action) {
    if (command === 'scan') action = 'ocr';
    else if (command === 'documents') action = 'list';
    else if (command === 'document-action') action = 'action';
    else if (command === 'document-delete') action = 'delete';
  }
  if (!action) {
    if (/^list|show|documents$/i.test(prompt)) action = 'list';
    else action = 'ocr';
  }
  if (action === 'ocr') {
    const text = str(args.text) || prompt;
    if (!text && !str(args.imageBase64)) {
      return fail('Paste document text or provide imageBase64 to scan.');
    }
    return input('ocr', {
      text,
      imageBase64: args.imageBase64,
      fileName: args.fileName,
      title: args.title,
      redactPii: args.redactPii,
    });
  }
  if (action === 'action') {
    let documentId = str(args.documentId);
    let documentAction = str(args.documentAction);
    if (command === 'document-action' || (!documentId && prompt)) {
      const { first, rest } = firstToken(prompt);
      documentId = documentId || first;
      documentAction = documentAction || rest;
    }
    if (!documentId || !documentAction) {
      return fail('Provide a document id and action (study, expense, task or invoice).');
    }
    return input('action', { documentId, documentAction });
  }
  if (action === 'delete') {
    const documentId = str(args.documentId) || firstToken(prompt).first;
    return documentId ? input('delete', { documentId }) : fail('Provide a document id to delete.');
  }
  if (action === 'list') {
    return input('list', { limit: args.limit });
  }
  return input(action, fromArgs(args));
}

function planTrust(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  let action = str(args.action);
  if (!action) {
    if (command === 'redact') action = 'redact';
    else if (command === 'verify-citations') action = 'verify_citations';
    else if (command === 'trust-audit') action = 'audit';
    else if (command === 'trust') {
      if (/^redact\b/i.test(prompt)) action = 'redact';
      else if (/^verify\b/i.test(prompt)) action = 'verify_citations';
      else action = 'get_settings';
    }
  }
  if (!action) {
    action = 'get_settings';
  }
  if (action === 'redact') {
    const text = str(args.text) || prompt.replace(/^redact\s+/i, '');
    return text ? input('redact', { text }) : fail('Provide text to redact.');
  }
  if (action === 'verify_citations') {
    const text = str(args.text) || prompt.replace(/^verify\s+/i, '');
    return text
      ? input('verify_citations', { text, sources: args.sources })
      : fail('Provide text to verify.');
  }
  if (action === 'audit') {
    return input('audit', { limit: args.limit });
  }
  if (action === 'update_settings') {
    return input('update_settings', fromArgs(args));
  }
  return input(action, fromArgs(args));
}

function planLanguage(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit === 'languages') return input('languages');
  if (explicit === 'detect') {
    const text = str(args.text) || prompt;
    return text ? input('detect', { text }) : fail('Provide text to detect language.');
  }
  if (
    explicit === 'transform' ||
    command === 'translate' ||
    command === 'hinglish' ||
    command === 'transliterate'
  ) {
    let text = str(args.text) || prompt;
    let targetLanguage = str(args.targetLanguage) || str(args.language);
    let mode = str(args.mode);
    if (!mode) {
      if (command === 'hinglish') {
        mode = 'hinglish';
      } else if (command === 'transliterate') {
        mode = 'transliterate';
      } else {
        mode = 'standard';
      }
    }
    if (!targetLanguage && command !== 'hinglish' && command !== 'transliterate') {
      const match = /^(?:to\s+)?([a-z]{2,3}(?:-[A-Za-z]{2,4})?)\s*:\s*([\s\S]+)$/i.exec(text);
      if (match) {
        targetLanguage = match[1];
        text = match[2].trim();
      }
    }
    targetLanguage = targetLanguage || 'hi';
    if (!text) {
      return fail('Provide text to translate or transliterate.');
    }
    return input('transform', { text, targetLanguage, mode });
  }
  if (command === 'language' || !prompt) {
    const text = str(args.text) || prompt;
    return text ? input('detect', { text }) : input('languages');
  }
  return input('detect', { text: str(args.text) || prompt });
}

function planMessaging(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'messages') {
      const conversationId = str(args.conversationId) || firstToken(prompt).first;
      return conversationId
        ? input('messages', { conversationId })
        : fail('Provide a conversation id.');
    }
    if (explicit === 'send') {
      const channel = str(args.channel) || (command === 'send-telegram' ? 'telegram' : 'whatsapp');
      const to = str(args.to) || firstToken(prompt).first;
      const text = str(args.text) || firstToken(prompt).rest;
      if (!to || !text) {
        return fail(
          'Provide a recipient and message text, for example /send-whatsapp 9876543210 Hello.',
        );
      }
      return input('send', { channel, to, text });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'send-whatsapp' || command === 'send-telegram') {
    const { first, rest } = firstToken(prompt);
    if (!first || !rest) {
      return fail('Provide a recipient and message text.');
    }
    return input('send', {
      channel: command === 'send-telegram' ? 'telegram' : 'whatsapp',
      to: str(args.to) || first,
      text: str(args.text) || rest,
    });
  }
  if (command === 'conversations') {
    return input('conversations', { limit: args.limit });
  }
  if (command === 'messages') {
    const conversationId = str(args.conversationId) || firstToken(prompt).first;
    return conversationId
      ? input('messages', { conversationId })
      : fail('Provide a conversation id.');
  }
  return input('status');
}

function planPayments(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'upi_create') {
      const planId = str(args.planId) || firstToken(prompt).first;
      if (!planId) return fail('Provide a plan id, for example /upi student-weekly.');
      return input('upi_create', { planId, amount: num(args.amount) });
    }
    if (explicit === 'upi_verify') {
      const transactionId = str(args.transactionId) || firstToken(prompt).first;
      if (!transactionId) return fail('Provide a transaction id to verify.');
      return input('upi_verify', {
        transactionId,
        utr: str(args.utr) || firstToken(prompt).rest || undefined,
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'plans') return input('plans', { audience: args.audience });
  if (command === 'credits') return input('credits');
  if (command === 'transactions') return input('transactions');
  if (command === 'upi-verify') {
    const { first, rest } = firstToken(prompt);
    if (!first) return fail('Provide a transaction id to verify.');
    return input('upi_verify', { transactionId: first, utr: str(args.utr) || rest || undefined });
  }
  if (command === 'upi') {
    if (/^verify\b/i.test(prompt)) {
      const { first, rest } = firstToken(prompt.replace(/^verify\s+/i, ''));
      if (!first) return fail('Provide a transaction id to verify.');
      return input('upi_verify', { transactionId: first, utr: rest || undefined });
    }
    const planId = str(args.planId) || firstToken(prompt).first;
    if (!planId) return fail('Provide a plan id, for example /upi student-weekly.');
    return input('upi_create', {
      planId,
      amount: num(args.amount) ?? num(firstToken(firstToken(prompt).rest).first),
    });
  }
  return input('plans', { audience: args.audience });
}

function planTemplates(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const rawAction = str(args.action);
  let explicit = rawAction;
  if (rawAction === 'template_update') {
    explicit = 'update';
  } else if (rawAction === 'template_delete') {
    explicit = 'delete';
  }
  if (explicit) {
    if (explicit === 'update' || explicit === 'delete') {
      const templateId = str(args.templateId) || str(args.id) || firstToken(prompt).first;
      if (!templateId) {
        return fail(
          explicit === 'update'
            ? 'Provide a template id to update.'
            : 'Provide a template id to delete.',
        );
      }
      if (explicit === 'delete') {
        return input('delete', { templateId });
      }
      const patch = asRecord(args.patch);
      return input(
        'update',
        Object.keys(patch).length > 0
          ? { templateId, patch }
          : { templateId, ...fromArgs(args, ['templateId', 'id']) },
      );
    }
    if (explicit === 'get' || explicit === 'apply') {
      const templateId = str(args.templateId) || firstToken(prompt).first;
      if (!templateId) return fail('Provide a template id.');
      return input(explicit, {
        templateId,
        title: args.title,
        prompt: args.prompt,
        ...(explicit === 'apply' ? fromArgs(args, ['templateId']) : {}),
      });
    }
    if (explicit === 'save') {
      const title = str(args.title) || prompt.slice(0, 80);
      const content = str(args.content) || prompt;
      if (!title || !content) return fail('Provide a template title and content.');
      return input('save', { title, content, category: args.category, role: args.role });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'template-apply') {
    const { first, rest } = firstToken(prompt);
    if (!first) return fail('Provide a template id to apply.');
    return input('apply', { templateId: str(args.templateId) || first, prompt: rest || undefined });
  }
  if (command === 'template-save') {
    let title = str(args.title);
    let content = str(args.content);
    if (!content) {
      const newline = prompt.indexOf('\n');
      if (newline > 0) {
        title = title || prompt.slice(0, newline).trim();
        content = prompt.slice(newline + 1).trim();
      } else if (prompt.includes('|')) {
        const parts = prompt.split('|');
        title = title || parts[0].trim();
        content = parts.slice(1).join('|').trim();
      } else {
        title = title || prompt.slice(0, 80).trim();
        content = prompt;
      }
    }
    if (!content) return fail('Provide template content to save.');
    return input('save', {
      title: title || 'Saved template',
      content,
      category: args.category,
      role: args.role,
    });
  }
  if (command === 'template-update' || command === 'template-delete') {
    const templateId = str(args.templateId) || str(args.id) || firstToken(prompt).first;
    if (command === 'template-delete') {
      return templateId
        ? input('delete', { templateId })
        : fail('Provide a template id to delete.');
    }
    if (!templateId) return fail('Provide a template id to update.');
    const patch = asRecord(args.patch);
    return input(
      'update',
      Object.keys(patch).length > 0
        ? { templateId, patch }
        : { templateId, ...fromArgs(args, ['templateId', 'id']) },
    );
  }
  if (command === 'template') {
    if (/^apply\s+/i.test(prompt)) {
      const { first, rest } = firstToken(prompt.replace(/^apply\s+/i, ''));
      return first
        ? input('apply', { templateId: first, prompt: rest || undefined })
        : fail('Provide a template id.');
    }
    if (/^save\s+/i.test(prompt)) {
      const rest = prompt.replace(/^save\s+/i, '').trim();
      return rest
        ? input('save', {
            title: rest.slice(0, 80),
            content: rest,
            category: args.category,
            role: args.role,
          })
        : fail('Provide template content to save.');
    }
    return input('search', { q: prompt || str(args.q), category: args.category, role: args.role });
  }
  return input('search', { q: prompt || str(args.q), category: args.category, role: args.role });
}

function planExperts(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'get' || explicit === 'book' || explicit === 'rate') {
      const expertId = str(args.expertId) || firstToken(prompt).first;
      if (!expertId) return fail('Provide an expert id.');
      if (explicit === 'book') {
        return input('book', {
          expertId,
          slot: str(args.slot) || firstToken(prompt).rest || undefined,
          notes: args.notes,
        });
      }
      if (explicit === 'rate') {
        const rating = num(args.rating) ?? num(firstToken(firstToken(prompt).rest).first);
        if (!rating) return fail('Provide a rating from 1 to 5.');
        return input('rate', { expertId, rating, review: args.review });
      }
      return input('get', { expertId });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'expert-book') {
    const { first, rest } = firstToken(prompt);
    if (!first) return fail('Provide an expert id to book.');
    return input('book', {
      expertId: str(args.expertId) || first,
      slot: rest || undefined,
      notes: args.notes,
    });
  }
  if (command === 'expert-rate') {
    const { first, rest } = firstToken(prompt);
    const rating = num(args.rating) ?? num(firstToken(rest).first);
    if (!first || !rating) return fail('Provide an expert id and a rating from 1 to 5.');
    return input('rate', { expertId: first, rating, review: args.review });
  }
  if (command === 'expert' && /^book\s+/i.test(prompt)) {
    const { first, rest } = firstToken(prompt.replace(/^book\s+/i, ''));
    return first
      ? input('book', { expertId: first, slot: rest || undefined })
      : fail('Provide an expert id.');
  }
  return input('search', { q: prompt || str(args.q), role: args.role });
}

function planIndiaConnectors(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
) {
  const explicit = str(args.action);
  const commandProvider = command ? PROVIDER_BY_COMMAND[command] : undefined;
  if (command === 'india-connectors' && !explicit) {
    return input('list');
  }
  const provider = str(args.provider) || commandProvider;
  if (explicit) {
    if (explicit === 'status' || explicit === 'disconnect') {
      return provider ? input(explicit, { provider }) : fail('Provide a connector provider.');
    }
    if (explicit === 'connect') {
      return provider
        ? input('connect', { provider, credentials: asRecord(args.credentials) })
        : fail('Provide a connector provider.');
    }
    if (explicit === 'execute') {
      if (!provider) return fail('Provide a connector provider.');
      return input('execute', {
        provider,
        operation: str(args.operation) || str(args.connectorAction) || 'status',
        input: asRecord(args.input ?? args.args),
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (provider) {
    const lower = prompt.toLowerCase();
    if (/^disconnect\b/.test(lower)) return input('disconnect', { provider });
    if (/^connect\b/.test(lower)) {
      return input('connect', { provider, credentials: asRecord(args.credentials) });
    }
    if (/^execute\b/.test(lower)) {
      const rest = prompt.replace(/^execute\s*/i, '');
      const { first, rest: tail } = firstToken(rest);
      return input('execute', {
        provider,
        operation: first || 'status',
        input: asRecord(parseJson(tail) ?? {}),
      });
    }
    return input('status', { provider });
  }
  return input('list');
}

function planStudent(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'course_add') {
      const name = str(args.name) || prompt.replace(/^(add|create)\s+/i, '').trim();
      if (!name) return fail('Provide a course name.');
      return input('course_add', { ...fromArgs(args, ['name']), name });
    }
    if (explicit === 'course_update') {
      const courseId = str(args.courseId) || firstToken(prompt).first;
      if (!courseId) return fail('Provide a course id.');
      return input('course_update', {
        courseId,
        patch: pickPatch(args, [
          'name',
          'code',
          'credits',
          'attendancePresent',
          'attendanceTotal',
          'marks',
        ]),
      });
    }
    if (explicit === 'course_delete') {
      const courseId = str(args.courseId) || firstToken(prompt).first;
      return courseId ? input('course_delete', { courseId }) : fail('Provide a course id.');
    }
    if (explicit === 'exam_generate') {
      const { first, rest } = firstToken(prompt);
      const exam = str(args.exam) || first;
      const subject = str(args.subject) || rest || exam;
      if (!exam) return fail('Provide an exam and subject, for example /exam JEE Physics.');
      return input('exam_generate', { ...fromArgs(args, ['exam', 'subject']), exam, subject });
    }
    if (explicit === 'exam_attempt') {
      const setId = str(args.setId) || firstToken(prompt).first;
      const answers = parseJson(args.answers) ?? parseJson(firstToken(prompt).rest);
      if (!setId || answers == null) return fail('Provide a set id and answers.');
      return input('exam_attempt', { setId, answers });
    }
    if (explicit === 'job_add') {
      const { first, rest } = firstToken(prompt);
      const company = str(args.company) || first;
      const role = str(args.role) || rest || company;
      if (!company) return fail('Provide a company and role, for example /job-add TCS Engineer.');
      return input('job_add', { ...fromArgs(args, ['company', 'role']), company, role });
    }
    if (explicit === 'job_update') {
      const jobId = str(args.jobId) || firstToken(prompt).first;
      if (!jobId) return fail('Provide a job id.');
      return input('job_update', {
        jobId,
        patch: pickPatch(args, [
          'company',
          'role',
          'status',
          'location',
          'salary',
          'notes',
          'appliedAt',
          'nextStep',
        ]),
      });
    }
    if (explicit === 'resume_build') {
      return input('resume_build', { ...fromArgs(args), text: str(args.text) || prompt });
    }
    if (explicit === 'mock_interview') {
      return input('mock_interview', { ...fromArgs(args), role: str(args.role) || prompt });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'semester' || command === 'attendance') return input('semester_summary');
  if (command === 'course') {
    const lower = prompt.toLowerCase();
    if (/^(add|create|new)\b/.test(lower)) {
      const name = prompt.replace(/^(add|create|new)\s+/i, '').trim();
      return name ? input('course_add', { name }) : fail('Provide a course name.');
    }
    if (/^(delete|remove)\b/.test(lower)) {
      const courseId = firstToken(prompt.replace(/^(delete|remove)\s+/i, '')).first;
      return courseId ? input('course_delete', { courseId }) : fail('Provide a course id.');
    }
    if (!prompt) return input('course_list');
    return input('course_add', { name: prompt });
  }
  if (command === 'course-list') return input('course_list');
  if (command === 'course-delete') {
    const courseId = str(args.courseId) || firstToken(prompt).first;
    return courseId ? input('course_delete', { courseId }) : fail('Provide a course id.');
  }
  if (command === 'exam') {
    const { first, rest } = firstToken(prompt);
    const exam = str(args.exam) || first;
    const subject = str(args.subject) || rest || exam;
    return exam
      ? input('exam_generate', { exam, subject, count: args.count, difficulty: args.difficulty })
      : fail('Provide an exam and subject, for example /exam JEE Physics.');
  }
  if (command === 'exam-list') return input('exam_list');
  if (command === 'exam-attempt') {
    const { first, rest } = firstToken(prompt);
    const setId = str(args.setId) || first;
    const answers = parseJson(args.answers) ?? parseJson(rest);
    if (!setId || answers == null) return fail('Provide a set id and answers.');
    return input('exam_attempt', { setId, answers });
  }
  if (command === 'exam-analytics') return input('exam_analytics');
  if (command === 'jobs') return input('job_list');
  if (command === 'job-add') {
    const { first, rest } = firstToken(prompt);
    if (!first) return fail('Provide a company and role.');
    return input('job_add', { company: first, role: rest || first });
  }
  if (command === 'resume') {
    return input('resume_build', { ...fromArgs(args), text: prompt || str(args.text) });
  }
  if (command === 'mock-interview') {
    return input('mock_interview', {
      ...fromArgs(args),
      role: prompt || str(args.role) || 'Software Engineer',
    });
  }
  return input('semester_summary');
}

function planMedical(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'viva_start') {
      const caseId = str(args.caseId) || firstToken(prompt).first;
      return caseId ? input('viva_start', { caseId }) : fail('Provide a medical case id.');
    }
    if (explicit === 'viva_grade') {
      const caseId = str(args.caseId) || firstToken(prompt).first;
      const answers = parseJson(args.answers) ?? parseJson(firstToken(prompt).rest);
      if (!caseId || answers == null) return fail('Provide a case id and answers.');
      return input('viva_grade', { caseId, answers });
    }
    if (explicit === 'reference') {
      const q = str(args.q) || prompt;
      return q ? input('reference', { q }) : fail('Provide a medical reference topic.');
    }
    if (explicit === 'case_add') {
      return input('case_add', { ...fromArgs(args), title: str(args.title) || prompt });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'viva-start') {
    const caseId = str(args.caseId) || firstToken(prompt).first;
    return caseId ? input('viva_start', { caseId }) : fail('Provide a medical case id.');
  }
  if (command === 'viva-grade') {
    const { first, rest } = firstToken(prompt);
    const caseId = str(args.caseId) || first;
    const answers = parseJson(args.answers) ?? parseJson(rest);
    if (!caseId || answers == null) return fail('Provide a case id and answers.');
    return input('viva_grade', { caseId, answers });
  }
  if (command === 'medical-reference') {
    const q = str(args.q) || prompt;
    return q ? input('reference', { q }) : fail('Provide a medical reference topic.');
  }
  if (command === 'clinical-case') {
    return input('cases', { q: prompt || str(args.q), program: args.program });
  }
  if (command === 'viva' && prompt) {
    const { first, rest } = firstToken(prompt);
    if (rest && /^[a-z0-9-]{4,}$/i.test(first)) {
      const answers = parseJson(rest);
      if (answers != null) return input('viva_grade', { caseId: first, answers });
    }
  }
  return input('cases', { q: prompt || str(args.q), program: args.program });
}

function planEngineering(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'lab_report') {
      const experiment = str(args.experiment) || str(args.title) || prompt;
      return experiment
        ? input('lab_report', { ...fromArgs(args, ['experiment']), experiment })
        : fail('Provide an experiment.');
    }
    if (explicit === 'viva') {
      const subject = str(args.subject) || str(args.topic) || prompt;
      return subject
        ? input('viva', { ...fromArgs(args, ['subject']), subject })
        : fail('Provide a subject or topic.');
    }
    if (explicit === 'solve') {
      const problem = str(args.problem) || str(args.expression) || prompt;
      return problem
        ? input('solve', { ...fromArgs(args, ['problem']), problem })
        : fail('Provide a problem or expression to solve.');
    }
    if (explicit === 'coding_practice') {
      return input('coding_practice', { ...fromArgs(args), topic: str(args.topic) || prompt });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'lab-report') {
    return prompt
      ? input('lab_report', { ...fromArgs(args), experiment: str(args.experiment) || prompt })
      : fail('Provide an experiment for the lab report.');
  }
  if (command === 'eng-viva') {
    return prompt
      ? input('viva', { ...fromArgs(args), subject: str(args.subject) || prompt })
      : fail('Provide a subject for viva questions.');
  }
  if (command === 'solve') {
    return prompt
      ? input('solve', { ...fromArgs(args), problem: str(args.problem) || prompt })
      : fail('Provide a problem to solve.');
  }
  if (command === 'dsa') {
    return input('coding_practice', { ...fromArgs(args), topic: prompt || str(args.topic) });
  }
  return input('coding_practice', { ...fromArgs(args), topic: prompt || str(args.topic) });
}

function planResearch(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'paper_add') {
      const title = str(args.title) || prompt.replace(/^(add|create)\s+/i, '').trim();
      return title
        ? input('paper_add', { ...fromArgs(args, ['title']), title })
        : fail('Provide a paper title.');
    }
    if (explicit === 'paper_update') {
      const paperId = str(args.paperId) || firstToken(prompt).first;
      if (!paperId) return fail('Provide a paper id.');
      return input('paper_update', {
        paperId,
        patch: pickPatch(args, [
          'title',
          'authors',
          'year',
          'venue',
          'doi',
          'url',
          'abstract',
          'tags',
          'status',
          'notes',
        ]),
      });
    }
    if (explicit === 'paper_delete') {
      const paperId = str(args.paperId) || firstToken(prompt).first;
      return paperId ? input('paper_delete', { paperId }) : fail('Provide a paper id.');
    }
    if (explicit === 'bibtex_import') {
      const text = str(args.text) || prompt;
      return text
        ? input('bibtex_import', { ...fromArgs(args, ['text']), text })
        : fail('Provide BibTeX or RIS text to import.');
    }
    if (explicit === 'bibtex_export') {
      return input('bibtex_export', { format: str(args.format) || 'bibtex' });
    }
    if (explicit === 'chapter_add') {
      const title = str(args.title) || prompt.replace(/^(add|create)\s+/i, '').trim();
      return title
        ? input('chapter_add', { ...fromArgs(args, ['title']), title })
        : fail('Provide a chapter title.');
    }
    if (explicit === 'chapter_update') {
      const chapterId = str(args.chapterId) || firstToken(prompt).first;
      if (!chapterId) return fail('Provide a chapter id.');
      return input('chapter_update', {
        chapterId,
        patch: pickPatch(args, ['title', 'content', 'order', 'status', 'notes']),
      });
    }
    if (explicit === 'chapter_delete') {
      const chapterId = str(args.chapterId) || firstToken(prompt).first;
      return chapterId ? input('chapter_delete', { chapterId }) : fail('Provide a chapter id.');
    }
    if (explicit === 'comment_add') {
      const chapterId = str(args.chapterId) || firstToken(prompt).first;
      const text = str(args.text) || str(args.body) || firstToken(prompt).rest;
      if (!chapterId || !text) return fail('Provide a chapter id and comment text.');
      return input('comment_add', {
        ...fromArgs(args, ['chapterId', 'text', 'body']),
        chapterId,
        text,
      });
    }
    if (explicit === 'originality') {
      const text = str(args.text) || prompt;
      return text
        ? input('originality', { ...fromArgs(args, ['text']), text })
        : fail('Provide thesis text to check.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'paper') {
    if (/^(add|create)\b/i.test(prompt)) {
      const title = prompt.replace(/^(add|create)\s+/i, '').trim();
      return title
        ? input('paper_add', { ...fromArgs(args), title })
        : fail('Provide a paper title.');
    }
    return input('paper_list', { limit: args.limit });
  }
  if (command === 'paper-delete') {
    const paperId = str(args.paperId) || firstToken(prompt).first;
    return paperId ? input('paper_delete', { paperId }) : fail('Provide a paper id.');
  }
  if (command === 'matrix') return input('matrix', { topic: prompt || str(args.topic) });
  if (command === 'bibtex') {
    if (/^import\b/i.test(prompt)) {
      const text = prompt.replace(/^import\s*/i, '').trim() || str(args.text);
      return text
        ? input('bibtex_import', { text, format: args.format })
        : fail('Provide BibTeX or RIS text to import.');
    }
    const format = /^export\b/i.test(prompt)
      ? prompt.replace(/^export\s*/i, '').trim() || 'bibtex'
      : prompt || 'bibtex';
    return input('bibtex_export', { format: str(args.format) || format });
  }
  if (command === 'thesis') {
    if (/^(add|create)\b/i.test(prompt)) {
      const title = prompt.replace(/^(add|create)\s+/i, '').trim();
      return title
        ? input('chapter_add', { ...fromArgs(args), title })
        : fail('Provide a chapter title.');
    }
    return input('chapter_list');
  }
  if (command === 'thesis-comment') {
    const { first, rest } = firstToken(prompt);
    const chapterId = str(args.chapterId) || first;
    const text = str(args.text) || rest;
    if (!chapterId || !text) return fail('Provide a chapter id and comment text.');
    return input('comment_add', { chapterId, text });
  }
  if (command === 'originality') {
    const text = str(args.text) || prompt;
    return text
      ? input('originality', { ...fromArgs(args), text })
      : fail('Provide thesis text to check.');
  }
  if (command === 'format-thesis') return input('thesis_format', fromArgs(args));
  return input('paper_list', { limit: args.limit });
}

function planFounder(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'validate') {
      const idea = str(args.idea) || prompt;
      return idea
        ? input('validate', { ...fromArgs(args, ['idea']), idea })
        : fail('Describe the startup idea to validate.');
    }
    if (explicit === 'business_plan') {
      const idea = str(args.idea) || str(args.businessName) || prompt;
      return idea
        ? input('business_plan', {
            ...fromArgs(args, ['idea']),
            idea,
            businessName: str(args.businessName) || prompt.slice(0, 80),
          })
        : fail('Describe the business idea.');
    }
    if (explicit === 'scheme_match') {
      return input('scheme_match', { ...fromArgs(args), profile: str(args.profile) || prompt });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'validate-idea') {
    const idea = str(args.idea) || prompt;
    return idea
      ? input('validate', { ...fromArgs(args), idea })
      : fail('Describe the startup idea to validate.');
  }
  if (command === 'business-plan' || command === 'dpr') {
    const idea = str(args.idea) || prompt;
    return idea
      ? input('business_plan', {
          ...fromArgs(args),
          idea,
          businessName: str(args.businessName) || prompt.slice(0, 80),
        })
      : fail('Describe the business idea.');
  }
  if (command === 'schemes') {
    if (prompt || args.profile) {
      return input('scheme_match', { ...fromArgs(args), profile: str(args.profile) || prompt });
    }
    return input('schemes');
  }
  return input('schemes');
}

function planBusiness(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'invoice_create') {
      return planInvoice(prompt, args, str(args.docType) || 'invoice');
    }
    if (explicit === 'invoice_payment') {
      const invoiceId = str(args.invoiceId) || firstToken(prompt).first;
      const amount = num(args.amount) ?? num(firstToken(firstToken(prompt).rest).first);
      if (!invoiceId || !amount)
        return fail('Provide an invoice id and amount, for example /invoice-pay <id> 500.');
      return input('invoice_payment', {
        invoiceId,
        amount,
        method: args.method,
        reference: args.reference,
      });
    }
    if (explicit === 'invoice_update') {
      const invoiceId = str(args.invoiceId) || firstToken(prompt).first;
      if (!invoiceId) return fail('Provide an invoice id.');
      return input('invoice_update', {
        invoiceId,
        patch: pickPatch(args, ['status', 'notes', 'dueDate', 'customerName']),
      });
    }
    if (explicit === 'invoice_get' || explicit === 'invoice_export') {
      const invoiceId = str(args.invoiceId) || firstToken(prompt).first;
      if (!invoiceId) return fail('Provide an invoice id.');
      return input(explicit, {
        invoiceId,
        ...(explicit === 'invoice_export'
          ? { format: str(args.format) || firstToken(prompt).rest || 'csv' }
          : {}),
      });
    }
    if (explicit === 'udhaar_add') {
      const { first, rest } = firstToken(prompt);
      const customerId = str(args.customerId) || first;
      const amount = num(args.amount) ?? num(firstToken(rest).first);
      if (!customerId || !amount)
        return fail('Provide a customer id and amount, for example /udhaar add <customerId> 500.');
      return input('udhaar_add', {
        customerId,
        type: str(args.type) || 'credit',
        amount,
        note: str(args.note) || firstToken(rest).rest || undefined,
        dueAt: args.dueAt,
      });
    }
    if (explicit === 'udhaar_reminder') {
      const customerId = str(args.customerId) || firstToken(prompt).first;
      if (!customerId) return fail('Provide a customer id for the reminder.');
      return input('udhaar_reminder', {
        customerId,
        language: args.language,
        businessName: args.businessName,
      });
    }
    if (explicit === 'expense_add') {
      return planExpense(prompt, args);
    }
    if (explicit === 'bill_scan') {
      const text = str(args.text) || prompt;
      if (!text && !str(args.imageBase64))
        return fail('Paste bill text or provide imageBase64 to scan.');
      return input('bill_scan', { ...fromArgs(args), text });
    }
    if (explicit === 'wa_copilot') {
      const message = str(args.message) || prompt;
      return message
        ? input('wa_copilot', { ...fromArgs(args), message })
        : fail('Provide the customer message.');
    }
    if (explicit === 'customer_add') {
      const name = str(args.name) || prompt;
      return name
        ? input('customer_add', { ...fromArgs(args, ['name']), name })
        : fail('Provide a customer name.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'invoice' || command === 'quotation' || command === 'po') {
    let docType = 'invoice';
    if (command === 'quotation') {
      docType = 'quotation';
    } else if (command === 'po') {
      docType = 'po';
    }
    return planInvoice(prompt, args, docType);
  }
  if (command === 'invoices') return input('invoice_list', { limit: args.limit });
  if (command === 'invoice-pay') {
    const { first, rest } = firstToken(prompt);
    const invoiceId = str(args.invoiceId) || first;
    const amount = num(args.amount) ?? num(firstToken(rest).first);
    if (!invoiceId || !amount)
      return fail('Provide an invoice id and amount, for example /invoice-pay <id> 500.');
    return input('invoice_payment', {
      invoiceId,
      amount,
      method: str(args.method) || firstToken(rest).rest || undefined,
      reference: args.reference,
    });
  }
  if (command === 'invoice-export') {
    const { first, rest } = firstToken(prompt);
    const invoiceId = str(args.invoiceId) || first;
    if (!invoiceId) return fail('Provide an invoice id to export.');
    return input('invoice_export', { invoiceId, format: str(args.format) || rest || 'csv' });
  }
  if (command === 'udhaar') {
    if (/^(add|create|new)\b/i.test(prompt)) {
      const { first, rest } = firstToken(prompt.replace(/^(add|create|new)\s+/i, ''));
      const customerId = str(args.customerId) || first;
      const amount = num(args.amount) ?? num(firstToken(rest).first);
      if (!customerId || !amount)
        return fail('Provide a customer id and amount, for example /udhaar add <customerId> 500.');
      return input('udhaar_add', {
        customerId,
        type: str(args.type) || 'credit',
        amount,
        note: str(args.note) || firstToken(rest).rest || undefined,
        dueAt: args.dueAt,
      });
    }
    return input('udhaar_list');
  }
  if (command === 'udhaar-reminder') {
    const customerId = str(args.customerId) || firstToken(prompt).first;
    return customerId
      ? input('udhaar_reminder', {
          customerId,
          language: args.language,
          businessName: args.businessName,
        })
      : fail('Provide a customer id for the reminder.');
  }
  if (command === 'expense') return planExpense(prompt, args);
  if (command === 'expenses') return input('expense_list', { limit: args.limit });
  if (command === 'bill-scan') {
    const text = str(args.text) || prompt;
    return text || str(args.imageBase64)
      ? input('bill_scan', { ...fromArgs(args), text })
      : fail('Paste bill text or provide imageBase64 to scan.');
  }
  if (command === 'cashflow')
    return input('cashflow', { period: str(args.period) || prompt || undefined });
  if (command === 'gst-report')
    return input('reports', { period: str(args.period) || prompt || undefined });
  if (command === 'wa-reply' || command === 'wa-campaign' || command === 'wa-product') {
    let intent = 'product';
    if (command === 'wa-reply') {
      intent = 'reply';
    } else if (command === 'wa-campaign') {
      intent = 'campaign';
    }
    const message = str(args.message) || prompt;
    if (!message) return fail('Provide the customer message or product details.');
    return input('wa_copilot', { ...fromArgs(args), intent, message });
  }
  if (/invoice|quotation|bill/i.test(prompt)) {
    return planInvoice(prompt, args, 'invoice');
  }
  if (/udhaar|credit/i.test(prompt)) return input('udhaar_list');
  if (/expense/i.test(prompt)) return input('expense_list');
  if (/cashflow/i.test(prompt)) return input('cashflow');
  return input('invoice_list', { limit: args.limit });
}

function planExpense(prompt: string, args: Record<string, unknown>) {
  let vendor = str(args.vendor);
  let amount = num(args.amount);
  if (!vendor || !amount) {
    const match = /^(.*?)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*$/i.exec(prompt.trim());
    if (match) {
      vendor = vendor || match[1].trim();
      amount = amount ?? num(match[2]);
    }
  }
  if (!vendor) vendor = prompt;
  if (!vendor || !amount) {
    return fail('Provide a vendor and amount, for example /expense Sharma 500.');
  }
  return input('expense_add', { ...fromArgs(args, ['vendor', 'amount']), vendor, amount });
}

function planOffline(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) return input(explicit, fromArgs(args));
  if (command === 'low-data') {
    const raw = prompt.trim().toLowerCase();
    const enabled =
      args.enabled !== undefined ? args.enabled === true : !/^(off|false|0|disable|no)\b/.test(raw);
    return input('low_data_set', { enabled });
  }
  if (command === 'clear-cache') return input('cache_clear');
  return input('status');
}

function planProjects(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
  conversationId?: string,
) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'assign_conversation') {
      const { first, rest } = firstToken(prompt);
      const projectId = str(args.projectId) || first;
      const convId = str(args.conversationId) || rest || conversationId;
      if (!projectId || !convId) return fail('Provide a project id and conversation id.');
      return input('assign_conversation', { projectId, conversationId: convId });
    }
    if (explicit === 'delete' || explicit === 'get') {
      const projectId = str(args.projectId) || firstToken(prompt).first;
      return projectId ? input(explicit, { projectId }) : fail('Provide a project id.');
    }
    if (explicit === 'update') {
      const projectId = str(args.projectId) || firstToken(prompt).first;
      if (!projectId) return fail('Provide a project id.');
      return input('update', { projectId, patch: pickPatch(args, ['name', 'description']) });
    }
    if (explicit === 'add_decision') {
      const { first, rest } = firstToken(prompt);
      const projectId = str(args.projectId) || first;
      const text = str(args.text) || rest;
      if (!projectId || !text) return fail('Provide a project id and decision text.');
      return input('add_decision', { projectId, text });
    }
    if (explicit === 'create') {
      const name = str(args.name) || prompt;
      return name
        ? input('create', { name, description: args.description })
        : fail('Provide a project name.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'project-assign') {
    const { first, rest } = firstToken(prompt);
    const projectId = str(args.projectId) || first;
    const convId = str(args.conversationId) || rest || conversationId;
    if (!projectId || !convId) return fail('Provide a project id and conversation id.');
    return input('assign_conversation', { projectId, conversationId: convId });
  }
  if (command === 'project-delete') {
    const projectId = str(args.projectId) || firstToken(prompt).first;
    return projectId ? input('delete', { projectId }) : fail('Provide a project id.');
  }
  if (command === 'project') {
    const lower = prompt.toLowerCase();
    if (!prompt || /^(list|show|my|all)\b/.test(lower)) return input('list');
    if (/^(delete|remove)\b/.test(lower)) {
      const projectId = firstToken(prompt.replace(/^(delete|remove)\s+/i, '')).first;
      return projectId ? input('delete', { projectId }) : fail('Provide a project id.');
    }
    return input('create', { name: str(args.name) || prompt, description: args.description });
  }
  return input('list');
}

function planKnowledge(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'get' || explicit === 'delete') {
      const collectionId = str(args.collectionId) || firstToken(prompt).first;
      return collectionId ? input(explicit, { collectionId }) : fail('Provide a collection id.');
    }
    if (explicit === 'add_document') {
      const collectionId = str(args.collectionId) || firstToken(prompt).first;
      if (!collectionId) return fail('Provide a collection id.');
      return input('add_document', {
        collectionId,
        fileId: args.fileId,
        text: args.text,
        ...fromArgs(args, ['collectionId', 'fileId', 'text']),
      });
    }
    if (explicit === 'retrieve') {
      const { first, rest } = firstToken(prompt);
      const collectionId = str(args.collectionId) || first;
      const query = str(args.query) || rest;
      if (!collectionId || !query) return fail('Provide a collection id and query.');
      return input('retrieve', { collectionId, query });
    }
    if (explicit === 'create') {
      const name = str(args.name) || prompt;
      return name
        ? input('create', { name, description: args.description })
        : fail('Provide a collection name.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'knowledge-search') {
    const { first, rest } = firstToken(prompt);
    const collectionId = str(args.collectionId) || first;
    const query = str(args.query) || rest;
    if (!collectionId || !query) return fail('Provide a collection id and query.');
    return input('retrieve', { collectionId, query });
  }
  if (command === 'knowledge-delete') {
    const collectionId = str(args.collectionId) || firstToken(prompt).first;
    return collectionId ? input('delete', { collectionId }) : fail('Provide a collection id.');
  }
  if (command === 'knowledge') {
    const lower = prompt.toLowerCase();
    if (!prompt || /^(list|show|my|all)\b/.test(lower)) return input('list');
    if (/^(delete|remove)\b/.test(lower)) {
      const collectionId = firstToken(prompt.replace(/^(delete|remove)\s+/i, '')).first;
      return collectionId ? input('delete', { collectionId }) : fail('Provide a collection id.');
    }
    return input('create', {
      name: str(args.name) || prompt.replace(/^(add|create)\s+/i, ''),
      description: args.description,
    });
  }
  return input('list');
}

function planPrompts(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'use') {
      const { first, rest } = firstToken(prompt);
      const promptId = str(args.promptId) || first;
      const name = str(args.name) || rest;
      if (!promptId && !name) return fail('Provide a prompt id or name.');
      return input('use', { promptId, name });
    }
    if (explicit === 'delete') {
      const { first, rest } = firstToken(prompt);
      const promptId = str(args.promptId) || first;
      const groupId = str(args.groupId) || rest;
      if (!promptId && !groupId) return fail('Provide a prompt or group id.');
      return input('delete', { promptId, groupId });
    }
    if (explicit === 'save') {
      const promptText = str(args.prompt) || prompt;
      if (!promptText) return fail('Provide prompt text to save.');
      return input('save', {
        name: str(args.name) || promptText.slice(0, 80),
        prompt: promptText,
        description: args.description,
        category: args.category,
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'prompt-use') {
    const { first, rest } = firstToken(prompt);
    const promptId = str(args.promptId) || first;
    const name = str(args.name) || rest;
    if (!promptId && !name) return fail('Provide a prompt id or name.');
    return input('use', { promptId, name });
  }
  if (command === 'prompt-delete') {
    const { first, rest } = firstToken(prompt);
    const promptId = str(args.promptId) || first;
    const groupId = str(args.groupId) || rest;
    if (!promptId && !groupId) return fail('Provide a prompt or group id.');
    return input('delete', { promptId, groupId });
  }
  if (command === 'prompt') {
    if (!prompt || /^(list|show|my|all)\b/i.test(prompt))
      return input('list', { limit: args.limit });
    const promptText = str(args.prompt) || prompt;
    return input('save', {
      name: str(args.name) || promptText.slice(0, 80),
      prompt: promptText,
      description: args.description,
      category: args.category,
    });
  }
  return input('list', { limit: args.limit });
}

function planBookmarks(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
  conversationId?: string,
) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'remove') {
      const bookmarkId = str(args.bookmarkId) || firstToken(prompt).first;
      const convId = str(args.conversationId) || conversationId;
      const messageId = str(args.messageId) || firstToken(prompt).rest || undefined;
      if (!bookmarkId && !convId) return fail('Provide a bookmark id or conversation id.');
      return input('remove', {
        bookmarkId: bookmarkId || undefined,
        conversationId: convId,
        messageId,
      });
    }
    if (explicit === 'add') {
      const convId = str(args.conversationId) || conversationId;
      if (!convId) return fail('Open a conversation or provide a conversationId.');
      return input('add', {
        conversationId: convId,
        messageId: str(args.messageId) || undefined,
        label: str(args.label) || prompt || undefined,
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'bookmark-remove') {
    const bookmarkId = str(args.bookmarkId) || firstToken(prompt).first;
    const convId = str(args.conversationId) || conversationId;
    if (!bookmarkId && !convId) return fail('Provide a bookmark id or conversation id.');
    return input('remove', {
      bookmarkId: bookmarkId || undefined,
      conversationId: convId,
      messageId: str(args.messageId) || undefined,
    });
  }
  if (command === 'bookmarks' || /^list\b/i.test(prompt)) return input('list');
  if (command === 'bookmark') {
    const convId = str(args.conversationId) || conversationId;
    if (!convId) return fail('Open a conversation or provide a conversationId.');
    return input('add', {
      conversationId: convId,
      messageId: str(args.messageId) || undefined,
      label: str(args.label) || prompt || undefined,
    });
  }
  return input('list');
}

function planMemories(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'remember') {
      const text = str(args.text) || prompt;
      if (!text) return fail('Provide something to remember.');
      return input('remember', { key: args.key, text });
    }
    if (explicit === 'forget') {
      const key = str(args.key) || firstToken(prompt).first;
      return key ? input('forget', { key }) : fail('Provide the memory key to forget.');
    }
    if (explicit === 'update_preferences') {
      return input('update_preferences', { enabled: args.enabled });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'remember') {
    const text = str(args.text) || prompt;
    return text
      ? input('remember', { key: args.key, text })
      : fail('Provide something to remember.');
  }
  if (command === 'forget') {
    const key = str(args.key) || firstToken(prompt).first;
    return key ? input('forget', { key }) : fail('Provide the memory key to forget.');
  }
  return input('list');
}

function planSchedules(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
  conversationId?: string,
) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'delete' || explicit === 'run_now') {
      const scheduleId = str(args.scheduleId) || firstToken(prompt).first;
      return scheduleId ? input(explicit, { scheduleId }) : fail('Provide a schedule id.');
    }
    if (explicit === 'update') {
      const scheduleId = str(args.scheduleId) || firstToken(prompt).first;
      if (!scheduleId) return fail('Provide a schedule id.');
      return input('update', {
        scheduleId,
        patch: pickPatch(args, ['name', 'prompt', 'schedule', 'cron', 'runAt', 'enabled']),
      });
    }
    if (explicit === 'create') {
      const promptText = str(args.prompt) || prompt;
      if (!promptText) return fail('Provide the prompt to schedule.');
      return input('create', {
        ...fromArgs(args, ['prompt']),
        prompt: promptText,
        conversationId: str(args.conversationId) || conversationId,
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'schedule-delete') {
    const scheduleId = str(args.scheduleId) || firstToken(prompt).first;
    return scheduleId ? input('delete', { scheduleId }) : fail('Provide a schedule id.');
  }
  if (command === 'schedule-run') {
    const scheduleId = str(args.scheduleId) || firstToken(prompt).first;
    return scheduleId ? input('run_now', { scheduleId }) : fail('Provide a schedule id.');
  }
  if (command === 'schedule') {
    if (!prompt || /^(list|show|my|all)\b/i.test(prompt)) return input('list');
    if (/^(delete|remove)\b/i.test(prompt)) {
      const scheduleId = firstToken(prompt.replace(/^(delete|remove)\s+/i, '')).first;
      return scheduleId ? input('delete', { scheduleId }) : fail('Provide a schedule id.');
    }
    return input('create', {
      ...fromArgs(args),
      prompt,
      conversationId: str(args.conversationId) || conversationId,
    });
  }
  return input('list');
}

function planShare(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
  conversationId?: string,
) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'get_link') {
      const convId = str(args.conversationId) || firstToken(prompt).first || conversationId;
      return convId
        ? input('get_link', { conversationId: convId })
        : fail('Provide a conversation id.');
    }
    if (explicit === 'create') {
      const convId = str(args.conversationId) || conversationId;
      if (!convId) return fail('Open a conversation or provide a conversationId.');
      return input('create', {
        ...fromArgs(args, ['conversationId']),
        conversationId: convId,
      });
    }
    if (explicit === 'update' || explicit === 'revoke') {
      const shareId = str(args.shareId) || firstToken(prompt).first;
      if (!shareId) return fail('Provide a share id.');
      return input(explicit, {
        shareId,
        ...(explicit === 'update'
          ? { patch: pickPatch(args, ['expiryHours', 'password', 'permissions']) }
          : {}),
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'share-link') {
    const convId = str(args.conversationId) || firstToken(prompt).first || conversationId;
    return convId
      ? input('get_link', { conversationId: convId })
      : fail('Provide a conversation id.');
  }
  if (command === 'share-revoke') {
    const shareId = str(args.shareId) || firstToken(prompt).first;
    return shareId ? input('revoke', { shareId }) : fail('Provide a share id.');
  }
  if (command === 'share') {
    if (/^list\b/i.test(prompt)) return input('list');
    if (/^link\s+/i.test(prompt)) {
      const convId =
        str(args.conversationId) ||
        firstToken(prompt.replace(/^link\s+/i, '')).first ||
        conversationId;
      return convId
        ? input('get_link', { conversationId: convId })
        : fail('Provide a conversation id.');
    }
    const convId = str(args.conversationId) || conversationId;
    if (!convId) return fail('Open a conversation or provide a conversationId.');
    return input('create', { ...fromArgs(args), conversationId: convId });
  }
  return input('list');
}

function planFiles(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'attach') {
      const name = str(args.name) || prompt;
      const fileId = str(args.fileId);
      if (!name && !fileId) return fail('Provide a file name or id to attach.');
      return input('attach', { fileId: fileId || undefined, name: name || undefined });
    }
    if (explicit === 'delete') {
      const fileId = str(args.fileId) || firstToken(prompt).first;
      return fileId ? input('delete', { fileId }) : fail('Provide a file id to delete.');
    }
    if (explicit === 'search') {
      const q = str(args.q) || prompt;
      return q ? input('search', { q }) : fail('Provide a file search query.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'file-attach') {
    const name = str(args.name) || prompt;
    const fileId = str(args.fileId);
    if (!name && !fileId) return fail('Provide a file name or id to attach.');
    return input('attach', { fileId: fileId || undefined, name: name || undefined });
  }
  if (command === 'file-delete') {
    const fileId = str(args.fileId) || firstToken(prompt).first;
    return fileId ? input('delete', { fileId }) : fail('Provide a file id to delete.');
  }
  if (command === 'file') {
    if (/^attach\s+/i.test(prompt)) {
      const name = prompt.replace(/^attach\s+/i, '').trim();
      return name ? input('attach', { name }) : fail('Provide a file name to attach.');
    }
    return input('search', { q: prompt || str(args.q) });
  }
  if (command === 'files') return input('list', { limit: args.limit });
  return input('list', { limit: args.limit });
}

function planNotifications(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'mark_read' || explicit === 'delete') {
      const notificationId = str(args.notificationId) || firstToken(prompt).first;
      return notificationId
        ? input(explicit, { notificationId })
        : fail('Provide a notification id.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'notifications-read') return input('mark_all_read');
  if (command === 'notification-delete') {
    const notificationId = str(args.notificationId) || firstToken(prompt).first;
    return notificationId
      ? input('delete', { notificationId })
      : fail('Provide a notification id.');
  }
  if (command === 'notifications') {
    if (/^(read-all|mark-all|mark all)\b/i.test(prompt)) return input('mark_all_read');
    if (/^delete\b/i.test(prompt)) {
      const notificationId = firstToken(prompt.replace(/^delete\s+/i, '')).first;
      return notificationId
        ? input('delete', { notificationId })
        : fail('Provide a notification id.');
    }
    return input('list', { limit: args.limit });
  }
  return input('list', { limit: args.limit });
}

function planInsights(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit === 'usage' || explicit === 'breakdown') {
    return input(explicit, { range: str(args.range) || prompt || undefined });
  }
  if (command === 'usage' || command === 'insights') {
    return input('usage', { range: str(args.range) || prompt || undefined });
  }
  return input('usage', { range: str(args.range) || prompt || undefined });
}

function planPersonalization(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'update_profile') {
      return input('update_profile', {
        ...fromArgs(args),
        ...(prompt && !str(args.customInstructions) ? { customInstructions: prompt } : {}),
      });
    }
    if (explicit === 'create_style') {
      const name = str(args.name) || prompt.slice(0, 60);
      const promptText = str(args.prompt) || str(args.instructions) || prompt;
      if (!name || !promptText) return fail('Provide a style name and instructions.');
      return input('create_style', {
        ...fromArgs(args, ['name', 'prompt', 'instructions']),
        name,
        prompt: promptText,
      });
    }
    if (explicit === 'preview') {
      const text = str(args.text) || prompt;
      return text ? input('preview', { text }) : fail('Provide text to preview.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'personalize-set') {
    return input('update_profile', {
      ...fromArgs(args),
      customInstructions: str(args.customInstructions) || prompt,
    });
  }
  if (command === 'personalize') {
    if (!prompt) return input('get_profile');
    return input('update_profile', {
      ...fromArgs(args),
      customInstructions: str(args.customInstructions) || prompt,
    });
  }
  return input('get_profile');
}

function planAgents(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'get_agent' || explicit === 'run_agent') {
      const agentId = str(args.agentId) || firstToken(prompt).first;
      if (!agentId) return fail('Provide an agent id.');
      if (explicit === 'run_agent') {
        return input('run_agent', {
          agentId,
          prompt: str(args.prompt) || firstToken(prompt).rest || undefined,
        });
      }
      return input('get_agent', { agentId });
    }
    if (explicit === 'create_agent') {
      const name = str(args.name) || prompt.slice(0, 80);
      const instructions = str(args.instructions) || prompt;
      if (!name || !instructions) return fail('Provide an agent name and instructions.');
      return input('create_agent', {
        ...fromArgs(args, ['name', 'instructions']),
        name,
        instructions,
      });
    }
    if (explicit === 'enable_skill') {
      const skillId = str(args.skillId) || firstToken(prompt).first;
      return skillId
        ? input('enable_skill', { skillId, enabled: args.enabled !== false })
        : fail('Provide a skill id.');
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'skills') return input('list_skills');
  if (command === 'skill-enable') {
    const skillId = str(args.skillId) || firstToken(prompt).first;
    return skillId
      ? input('enable_skill', { skillId, enabled: args.enabled !== false })
      : fail('Provide a skill id.');
  }
  if (command === 'agents') return input('list_agents');
  if (command === 'agent') {
    if (!prompt || /^list\b/i.test(prompt)) return input('list_agents');
    if (/^run\s+/i.test(prompt)) {
      const { first, rest } = firstToken(prompt.replace(/^run\s+/i, ''));
      return first
        ? input('run_agent', { agentId: first, prompt: rest || undefined })
        : fail('Provide an agent id to run.');
    }
    const name = prompt.replace(/^create\s+/i, '').trim();
    return input('create_agent', {
      ...fromArgs(args),
      name: name.slice(0, 80),
      instructions: str(args.instructions) || name,
    });
  }
  return input('list_agents');
}

function planImageGenerate(prompt: string, args: Record<string, unknown>) {
  const text = str(args.prompt) || prompt;
  if (!text) return fail('Describe the image to generate.');
  return input('generate', {
    ...fromArgs(args, ['prompt']),
    prompt: text,
  });
}

function planWebSearch(prompt: string, args: Record<string, unknown>) {
  const query = str(args.query) || prompt;
  if (!query) return fail('Provide a search query.');
  return input('search', { query, limit: args.limit });
}

function planCode(prompt: string, args: Record<string, unknown>) {
  const code = str(args.code) || prompt;
  if (!code) return fail('Provide code to run.');
  return input('run', { code, language: args.language, input: args.input });
}

function planFileSearch(prompt: string, args: Record<string, unknown>) {
  const query = str(args.query) || prompt;
  if (!query) return fail('Provide a file search query.');
  return input('search', { query, fileIds: args.fileIds, limit: args.limit });
}

function planVoice(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit === 'status') return input('status');
  if (explicit === 'start' || command === 'call') {
    return input('start', { topic: str(args.topic) || prompt || undefined });
  }
  return null;
}

function planBilling(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit === 'plans' || /^plans?\b/i.test(prompt)) return input('plans');
  if (explicit === 'status' || command === 'billing') return input('status');
  return input('status');
}

function planDeveloperExtended(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
) {
  const explicit = str(args.action);
  const extendedActions = new Set([
    'create_api_key',
    'revoke_api_key',
    'list_webhooks',
    'create_webhook',
    'submit_batch',
  ]);
  if (explicit && extendedActions.has(explicit)) {
    if (explicit === 'create_api_key') {
      return input('create_api_key', { name: str(args.name) || prompt || 'Default' });
    }
    if (explicit === 'revoke_api_key') {
      const apiKeyId = str(args.apiKeyId) || firstToken(prompt).first;
      return apiKeyId
        ? input('revoke_api_key', { apiKeyId })
        : fail('Provide an API key id to revoke.');
    }
    if (explicit === 'create_webhook') {
      const url = str(args.url) || firstToken(prompt).first;
      return url
        ? input('create_webhook', { url, events: args.events })
        : fail('Provide a webhook URL.');
    }
    if (explicit === 'submit_batch') {
      return input('submit_batch', { input: args.input ?? prompt });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'api-key') {
    return input('create_api_key', { name: str(args.name) || prompt || 'Default' });
  }
  if (command === 'api-revoke') {
    const apiKeyId = str(args.apiKeyId) || firstToken(prompt).first;
    return apiKeyId
      ? input('revoke_api_key', { apiKeyId })
      : fail('Provide an API key id to revoke.');
  }
  if (command === 'webhook') {
    const url = str(args.url) || firstToken(prompt).first;
    return url
      ? input('create_webhook', { url, events: args.events })
      : fail('Provide a webhook URL.');
  }
  if (command === 'webhooks') return input('list_webhooks');
  if (command === 'batch') return input('submit_batch', { input: args.input ?? prompt });
  return null;
}

function planMcp(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) {
    if (explicit === 'run_tool') {
      const serverName = str(args.serverName);
      const toolName = str(args.toolName);
      if (!serverName || !toolName) return fail('Provide a server name and tool name.');
      return input('run_tool', {
        serverName,
        toolName,
        args: asRecord(parseJson(args.args) ?? args.args),
      });
    }
    return input(explicit, fromArgs(args));
  }
  if (command === 'mcp-run') {
    const { first, rest } = firstToken(prompt);
    const { first: second, rest: tail } = firstToken(rest);
    if (!first || !second)
      return fail('Provide a server name and tool name, for example /mcp-run files list_files.');
    return input('run_tool', {
      serverName: first,
      toolName: second,
      args: asRecord(parseJson(tail) ?? {}),
    });
  }
  if (command === 'mcp') {
    if (/^servers?\b/i.test(prompt)) return input('list_servers');
    if (/^run\b/i.test(prompt)) {
      const { first, rest } = firstToken(prompt.replace(/^run\s+/i, ''));
      const { first: second, rest: tail } = firstToken(rest);
      if (!first || !second) return fail('Provide a server name and tool name.');
      return input('run_tool', {
        serverName: first,
        toolName: second,
        args: asRecord(parseJson(tail) ?? {}),
      });
    }
    return input('list_tools');
  }
  return input('list_tools');
}

function planExport(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
  conversationId?: string,
) {
  const explicit = str(args.action);
  if (explicit && explicit !== 'conversation') return input(explicit, fromArgs(args));
  const { first, rest } = firstToken(prompt);
  const formats = ['markdown', 'json', 'pdf'];
  let format = str(args.format);
  let convId = str(args.conversationId);
  if (format) {
    if (!formats.includes(format.toLowerCase())) {
      return fail('Format must be markdown, json or pdf.');
    }
    format = format.toLowerCase();
    convId = convId || first || rest || conversationId || '';
  } else if (first && rest) {
    if (!formats.includes(first.toLowerCase())) {
      return fail('Format must be markdown, json or pdf.');
    }
    format = first.toLowerCase();
    convId = convId || rest;
  } else if (formats.includes(first.toLowerCase())) {
    format = first.toLowerCase();
    convId = convId || rest || conversationId || '';
  } else {
    format = 'markdown';
    convId = convId || first || conversationId || '';
  }
  if (!convId) return fail('Open a conversation or provide a conversationId to export.');
  return input('conversation', { conversationId: convId, format });
}

function planRole(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit === 'list') return input('list');
  if (explicit === 'set' || command === 'role') {
    const role = str(args.role) || firstToken(prompt).first.toLowerCase();
    if (!role) return input('list');
    if (!isChatFirstRoleId(role)) {
      return fail(`Unknown role. Choose one of: ${CHAT_FIRST_ROLE_IDS.join(', ')}.`);
    }
    return input('set', { role });
  }
  return input('list');
}

function planAdmin(command: string | undefined, prompt: string, args: Record<string, unknown>) {
  const explicit = str(args.action);
  if (explicit) return input(explicit, fromArgs(args));
  if (command === 'admin') {
    const { first, rest } = firstToken(prompt);
    const sub = first.toLowerCase();
    if (sub === 'users' || sub === 'user') {
      if (!rest) return fail('Provide a user name, email or username to look up.');
      return input('users_lookup', { q: rest });
    }
    if (sub === 'retention') return input('retention_status');
    if (sub === 'audit' || !sub) return input('audit_summary', { limit: num(rest) || args.limit });
    return input('audit_summary', { limit: args.limit });
  }
  return input('audit_summary', { limit: args.limit });
}

function planExtendedByToolId(
  toolId: ChatFirstToolId,
  params: ActionPlanParams,
): Record<string, unknown> | ActionPlanOutcome | null {
  const { command, prompt, args, conversationId } = params;
  switch (toolId) {
    case 'today':
      return planToday(command, prompt, args);
    case 'document-ai':
      return planDocumentAi(command, prompt, args);
    case 'trust':
      return planTrust(command, prompt, args);
    case 'language':
      return planLanguage(command, prompt, args);
    case 'messaging':
      return planMessaging(command, prompt, args);
    case 'payments':
      return planPayments(command, prompt, args);
    case 'templates':
      return planTemplates(command, prompt, args);
    case 'experts':
      return planExperts(command, prompt, args);
    case 'india-connectors':
      return planIndiaConnectors(command, prompt, args);
    case 'student':
      return planStudent(command, prompt, args);
    case 'medical':
      return planMedical(command, prompt, args);
    case 'engineering':
      return planEngineering(command, prompt, args);
    case 'research-studio':
      return planResearch(command, prompt, args);
    case 'founder':
      return planFounder(command, prompt, args);
    case 'business':
      return planBusiness(command, prompt, args);
    case 'offline':
      return planOffline(command, prompt, args);
    case 'projects':
      return planProjects(command, prompt, args, conversationId);
    case 'knowledge':
      return planKnowledge(command, prompt, args);
    case 'prompts':
      return planPrompts(command, prompt, args);
    case 'bookmarks':
      return planBookmarks(command, prompt, args, conversationId);
    case 'memories':
      return planMemories(command, prompt, args);
    case 'schedules':
      return planSchedules(command, prompt, args, conversationId);
    case 'share':
      return planShare(command, prompt, args, conversationId);
    case 'files':
      return planFiles(command, prompt, args);
    case 'notifications':
      return planNotifications(command, prompt, args);
    case 'insights':
      return planInsights(command, prompt, args);
    case 'personalization':
      return planPersonalization(command, prompt, args);
    case 'agents':
      return planAgents(command, prompt, args);
    case 'image-editor': {
      const explicit = str(args.action);
      if (command === 'generate-image' || explicit === 'generate') {
        return planImageGenerate(prompt, args);
      }
      return null;
    }
    case 'web-search':
      return planWebSearch(prompt, args);
    case 'code-interpreter':
      return planCode(prompt, args);
    case 'file-search':
      return planFileSearch(prompt, args);
    case 'voice': {
      const outcome = planVoice(command, prompt, args);
      return outcome;
    }
    case 'billing':
      return planBilling(command, prompt, args);
    case 'developer': {
      const outcome = planDeveloperExtended(command, prompt, args);
      return outcome;
    }
    case 'mcp':
      return planMcp(command, prompt, args);
    case 'export':
      return planExport(command, prompt, args, conversationId);
    case 'role':
      return planRole(command, prompt, args);
    case 'admin':
      return planAdmin(command, prompt, args);
    default:
      return null;
  }
}

/**
 * Plan an action-tool call for the new generic chat-first tools. Returns null
 * when the tool id belongs to an older dedicated tool and no extended action
 * was requested.
 */
export function planActionExecution(
  toolId: ChatFirstToolId,
  params: ActionPlanParams,
): ActionPlanOutcome | null {
  const toolName = ACTION_TOOL_BY_ID[toolId];
  if (!toolName) {
    return null;
  }
  const outcome = planExtendedByToolId(toolId, params) as
    | ActionPlanOutcome
    | Record<string, unknown>
    | null;
  if (outcome == null) {
    return EXTENDED_OLD_TOOL_IDS.has(toolId) ? null : fail('Unknown chat-first tool.');
  }
  if (outcome.ok === false) {
    return outcome as ActionPlanOutcome;
  }
  if (outcome.ok === true && typeof outcome.input === 'object') {
    return { ok: true, toolName, input: outcome.input as Record<string, unknown> };
  }
  return { ok: true, toolName, input: outcome as Record<string, unknown> };
}

export function listActionToolIds(): ChatFirstToolId[] {
  return Object.keys(ACTION_TOOL_BY_ID) as ChatFirstToolId[];
}

export function roleFromInput(value: unknown): ChatFirstRoleId | null {
  return isChatFirstRoleId(value) ? value : null;
}
