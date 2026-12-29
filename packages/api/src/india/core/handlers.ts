import { encodeCursor } from '@librechat/data-schemas';
import type { Response } from 'express';
import type {
  DocumentAction,
  DocumentType,
  ExtractedFields,
  ExtractedTable,
  WireDocument,
} from './documents';
import type { EnvLike, IndiaCoreDb, IndiaRecordLike, LlmCompleter } from './types';
import type { IndiaStore } from '../commerce/errors';
import type { MessagingChannel } from './messaging';
import type { ServerRequest } from '~/types/http';
import type { TransformMode } from './language';
import type { TrustSettings } from './trust';
import {
  MESSAGING_CHANNELS,
  buildAutoReply,
  getMessagingStatus,
  isMessagingChannel,
  parseInboundMessage,
  sendOutboundMessage,
  verifyWebhookRequest,
  webhookTokenFor,
} from './messaging';
import {
  createIndiaCreditGuard,
  type IndiaCreditCharge,
  type IndiaCreditEnforcementDeps,
  type IndiaUsageAction,
} from '../commerce/credits';
import {
  DEFAULT_TRUST_SETTINGS,
  countRedactions,
  normalizeTrustSettings,
  redactPII,
  verifyCitations,
} from './trust';
import { getLanguages, isSupportedLanguage, detectLanguage, transformLanguage } from './language';
import { applyHabitCheckin, normalizeHabitInput, serializeHabit } from './habits';
import { getLocalDateKey, isValidTaskTimezone } from '../../tasks/time';
import { buildTransformPrompt, createOpraizCompleter } from './llm';
import { buildDocumentAction, processDocument } from './documents';
import { buildTodayDashboard } from './today';

const KIND_DOCUMENT = 'india_document';
const KIND_HABIT = 'india_habit';
const KIND_TRUST_SETTINGS = 'india_trust_settings';
const KIND_TRUST_AUDIT = 'india_trust_audit';
const KIND_MESSAGE = 'india_messaging_message';
const KIND_CONVERSATION = 'india_messaging_conversation';
const KIND_INVOICE = 'india_invoice';
const KIND_UDHAAR = 'india_udhaar_entry';
const KIND_EXPENSE = 'india_expense';
const KIND_REMINDER = 'india_reminder';
const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const DOCUMENT_ACTIONS: DocumentAction[] = ['study', 'expense', 'task', 'invoice'];

export interface IndiaCoreHandlerDeps {
  db: IndiaCoreDb;
  env?: EnvLike;
  now?: () => Date;
  fetchImpl?: typeof fetch;
  llm?: LlmCompleter;
  enforcement?: IndiaCreditEnforcementDeps;
}

export interface IndiaCoreHandlers {
  getLanguages: (req: ServerRequest, res: Response) => Promise<void>;
  detectLanguage: (req: ServerRequest, res: Response) => Promise<void>;
  transformLanguage: (req: ServerRequest, res: Response) => Promise<void>;
  getMessagingStatus: (req: ServerRequest, res: Response) => Promise<void>;
  messagingWebhookVerify: (req: ServerRequest, res: Response) => Promise<void>;
  messagingWebhook: (req: ServerRequest, res: Response) => Promise<void>;
  sendMessage: (req: ServerRequest, res: Response) => Promise<void>;
  listConversations: (req: ServerRequest, res: Response) => Promise<void>;
  listConversationMessages: (req: ServerRequest, res: Response) => Promise<void>;
  getToday: (req: ServerRequest, res: Response) => Promise<void>;
  listHabits: (req: ServerRequest, res: Response) => Promise<void>;
  createHabit: (req: ServerRequest, res: Response) => Promise<void>;
  checkinHabit: (req: ServerRequest, res: Response) => Promise<void>;
  listDocuments: (req: ServerRequest, res: Response) => Promise<void>;
  deleteDocument: (req: ServerRequest, res: Response) => Promise<void>;
  ocrDocument: (req: ServerRequest, res: Response) => Promise<void>;
  documentAction: (req: ServerRequest, res: Response) => Promise<void>;
  getTrustSettings: (req: ServerRequest, res: Response) => Promise<void>;
  updateTrustSettings: (req: ServerRequest, res: Response) => Promise<void>;
  redactText: (req: ServerRequest, res: Response) => Promise<void>;
  listTrustAudit: (req: ServerRequest, res: Response) => Promise<void>;
  verifyCitations: (req: ServerRequest, res: Response) => Promise<void>;
}

function userIdOf(req: ServerRequest): string | null {
  const user = req.user as { id?: string; _id?: { toString?: () => string } } | undefined;
  if (!user) {
    return null;
  }
  const id = user._id?.toString?.() ?? user.id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function paramOf(req: ServerRequest, key: string): string {
  const params = req.params as Record<string, string | undefined> | undefined;
  return String(params?.[key] ?? '');
}

function queryOf(req: ServerRequest, key: string): string | undefined {
  const query = req.query as Record<string, unknown> | undefined;
  const value = query?.[key];
  if (typeof value === 'string') {
    return value;
  }
  return undefined;
}

function bodyOf(req: ServerRequest): Record<string, unknown> {
  const body = req.body as unknown;
  return body != null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function parseLimit(raw: string | undefined, fallback: number, max: number): number {
  if (raw == null || raw === '') {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(value), max);
}

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

const EMPTY_FIELDS: ExtractedFields = {
  dates: [],
  amounts: [],
  totalAmount: null,
  gstin: null,
  invoiceNo: null,
  rollNo: null,
  marks: [],
  name: null,
};

function toWireDocument(record: IndiaRecordLike): WireDocument {
  const data = record.data ?? {};
  const fields =
    data.fields != null && typeof data.fields === 'object'
      ? (data.fields as ExtractedFields)
      : EMPTY_FIELDS;
  return {
    id: record.id,
    type: (typeof data.type === 'string' ? data.type : 'other') as DocumentType,
    title: typeof data.title === 'string' ? data.title : 'Document',
    text: typeof data.text === 'string' ? data.text : '',
    fields,
    tables: Array.isArray(data.tables) ? (data.tables as ExtractedTable[]) : [],
    piiRedacted: data.piiRedacted === true,
    confidence: typeof data.confidence === 'number' ? data.confidence : 0,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : record.createdAt,
    updatedAt: record.updatedAt,
    fileName: typeof data.fileName === 'string' ? data.fileName : null,
    language: typeof data.language === 'string' ? data.language : null,
    provider: typeof data.provider === 'string' ? data.provider : undefined,
    mode: typeof data.mode === 'string' ? (data.mode as WireDocument['mode']) : undefined,
    configured: data.configured === true,
  };
}

function wrap(
  fn: (req: ServerRequest, res: Response) => Promise<void>,
): (req: ServerRequest, res: Response) => Promise<void> {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (res.headersSent) {
        return;
      }
      const err = error as { message?: string; status?: number; details?: Record<string, unknown> };
      const status =
        typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      const message = error instanceof Error ? error.message : 'Internal error';
      res.status(status).json({ error: message, ...(err?.details ?? {}) });
    }
  };
}

function requestIndiaConfig(req: ServerRequest): unknown {
  const config = (req as unknown as { config?: { india?: unknown; config?: { india?: unknown } } })
    .config;
  return config?.india ?? config?.config?.india;
}

export function createIndiaCoreHandlers(deps: IndiaCoreHandlerDeps): IndiaCoreHandlers {
  const db = deps.db;
  const env: EnvLike = deps.env ?? (process.env as EnvLike);
  const now = deps.now ?? (() => new Date());
  const fetchImpl = deps.fetchImpl;
  const llm = deps.llm ?? createOpraizCompleter(env, fetchImpl);
  const creditGuard = createIndiaCreditGuard({
    db: db as unknown as IndiaStore,
    env: deps.enforcement?.env ?? (env as NodeJS.ProcessEnv),
    config: deps.enforcement?.config,
    resolvePlan: deps.enforcement?.resolvePlan,
    recordUsage: deps.enforcement?.recordUsage,
    now,
  });

  async function runCharged<T>(
    req: ServerRequest,
    userId: string,
    action: IndiaUsageAction,
    metadata: Record<string, unknown>,
    execute: () => Promise<T>,
  ): Promise<T> {
    const config = requestIndiaConfig(req);
    const charge: IndiaCreditCharge | null = await creditGuard.charge({
      userId,
      action,
      metadata,
      config,
    });
    try {
      const result = await execute();
      if (charge) {
        await creditGuard.recordUsage({
          userId,
          action,
          credits: charge.credits,
          chargeId: charge.id,
          metadata,
        });
      }
      return result;
    } catch (error) {
      await creditGuard.refund({
        userId,
        charge,
        reason: error instanceof Error ? error.message : 'action_failed',
      });
      throw error;
    }
  }

  function requireUser(req: ServerRequest, res: Response): string | null {
    const userId = userIdOf(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    return userId;
  }

  function resolveTimezone(raw: string | undefined, res: Response): string | null {
    const timezone = raw && raw.trim() ? raw.trim() : DEFAULT_TIMEZONE;
    if (!isValidTaskTimezone(timezone)) {
      res.status(400).json({ error: 'Invalid timezone' });
      return null;
    }
    return timezone;
  }

  async function loadTrustSettings(
    userId: string,
  ): Promise<{ record: IndiaRecordLike | null; settings: TrustSettings }> {
    const rows = await safe(
      () => db.listIndiaRecords(userId, KIND_TRUST_SETTINGS, { limit: 1 }),
      [] as IndiaRecordLike[],
    );
    const record = rows[0] ?? null;
    if (!record) {
      return { record: null, settings: { ...DEFAULT_TRUST_SETTINGS } };
    }
    try {
      return { record, settings: normalizeTrustSettings(record.data, DEFAULT_TRUST_SETTINGS) };
    } catch {
      return { record, settings: { ...DEFAULT_TRUST_SETTINGS } };
    }
  }

  async function recordAudit(
    userId: string,
    action: string,
    detail?: Record<string, unknown>,
    settingsOverride?: TrustSettings,
  ): Promise<void> {
    try {
      const settings = settingsOverride ?? (await loadTrustSettings(userId)).settings;
      if (!settings.auditLog) {
        return;
      }
      await db.createIndiaRecord(userId, KIND_TRUST_AUDIT, {
        action,
        at: now().toISOString(),
        detail: detail ?? null,
      });
    } catch {
      /* audit failures must not fail the request */
    }
  }

  async function loadAutoReplyContext(userId: string) {
    const todayKey = getLocalDateKey(now(), DEFAULT_TIMEZONE);
    const [rawTasks, studySets, habitRecords] = await Promise.all([
      typeof db.listTasks === 'function'
        ? safe(() => db.listTasks!(userId), [] as Array<Record<string, unknown>>)
        : Promise.resolve([] as Array<Record<string, unknown>>),
      typeof db.listStudySets === 'function'
        ? safe(() => db.listStudySets!(userId), [] as Array<Record<string, unknown>>)
        : Promise.resolve([] as Array<Record<string, unknown>>),
      safe(() => db.listIndiaRecords(userId, KIND_HABIT, { limit: 100 }), [] as IndiaRecordLike[]),
    ]);
    const tasks = rawTasks.map((task) => {
      const dueAt = task.dueAt;
      let dueToday = false;
      if (dueAt != null) {
        const date = new Date(dueAt as string | number | Date);
        if (!Number.isNaN(date.getTime())) {
          dueToday = getLocalDateKey(date, DEFAULT_TIMEZONE) === todayKey;
        }
      }
      return { ...task, dueToday };
    });
    const habits = habitRecords.map((record) => serializeHabit(record, todayKey));
    return {
      tasks,
      studySets,
      habits: habits as unknown as Array<Record<string, unknown>>,
      dateKey: todayKey,
    };
  }

  async function findOrCreateConversation(
    userId: string,
    channel: MessagingChannel,
    contactId: string,
    contactName: string | null,
    preview: string,
    atIso: string,
  ): Promise<IndiaRecordLike> {
    const existing = await db.listIndiaRecords(userId, KIND_CONVERSATION, {
      filter: { channel, contactId },
      limit: 1,
    });
    if (existing.length > 0) {
      const updated = await db.updateIndiaRecord(userId, KIND_CONVERSATION, existing[0].id, {
        contactName: contactName ?? existing[0].data?.contactName ?? null,
        lastMessage: preview,
        lastMessageAt: atIso,
      });
      return updated ?? existing[0];
    }
    return db.createIndiaRecord(userId, KIND_CONVERSATION, {
      channel,
      contactId,
      contactName: contactName ?? null,
      lastMessage: preview,
      lastMessageAt: atIso,
    });
  }

  return {
    getLanguages: wrap(async (_req, res) => {
      res.json({ languages: getLanguages() });
    }),

    detectLanguage: wrap(async (req, res) => {
      const body = bodyOf(req);
      const text = nonEmptyString(body.text);
      if (!text) {
        res.status(400).json({ error: 'text is required' });
        return;
      }
      res.json(detectLanguage(text));
    }),

    transformLanguage: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const body = bodyOf(req);
      const text = nonEmptyString(body.text);
      if (!text) {
        res.status(400).json({ error: 'text is required' });
        return;
      }
      const targetLanguage = nonEmptyString(body.targetLanguage);
      if (!targetLanguage || !isSupportedLanguage(targetLanguage)) {
        res.status(400).json({ error: 'Unsupported targetLanguage' });
        return;
      }
      const modeRaw = nonEmptyString(body.mode);
      if (modeRaw && !['standard', 'hinglish', 'transliterate'].includes(modeRaw)) {
        res.status(400).json({ error: 'mode must be standard, hinglish or transliterate' });
        return;
      }
      const payload = await runCharged(
        req,
        userId,
        'language.transform',
        { targetLanguage, mode: modeRaw ?? 'standard' },
        async () => {
          const result = transformLanguage({
            text,
            targetLanguage,
            ...(modeRaw ? { mode: modeRaw as TransformMode } : {}),
          });
          if (llm && result.sourceLanguage !== result.language && result.mode !== 'transliterate') {
            try {
              const transformed = await llm.complete(
                buildTransformPrompt({
                  text,
                  targetLanguage: result.language,
                  mode: result.mode,
                  sourceLanguage: result.sourceLanguage,
                }),
              );
              const cleaned = transformed?.trim();
              if (cleaned) {
                return { ...result, text: cleaned };
              }
            } catch {
              /* fall back to the deterministic map */
            }
          }
          return result;
        },
      );
      res.json(payload);
    }),

    getMessagingStatus: wrap(async (_req, res) => {
      res.json({ channels: getMessagingStatus(env) });
    }),

    messagingWebhookVerify: wrap(async (req, res) => {
      const channel = paramOf(req, 'channel');
      if (!isMessagingChannel(channel)) {
        res.status(400).json({ error: 'Unsupported channel' });
        return;
      }
      if (channel === 'telegram') {
        res.json({ ok: true });
        return;
      }
      const expected = webhookTokenFor('whatsapp', env);
      if (!expected) {
        res.status(400).json({ error: 'Webhook verify token is not configured' });
        return;
      }
      if (queryOf(req, 'hub.verify_token') !== expected) {
        res.status(403).json({ error: 'Invalid verify token' });
        return;
      }
      res.status(200).send(String(queryOf(req, 'hub.challenge') ?? 'ok'));
    }),

    messagingWebhook: wrap(async (req, res) => {
      const channel = paramOf(req, 'channel');
      if (!isMessagingChannel(channel)) {
        res.status(400).json({ error: 'Unsupported channel' });
        return;
      }
      const body = bodyOf(req);
      const rawBody = (req as unknown as { rawBody?: string | Buffer }).rawBody;
      const verified = verifyWebhookRequest(
        channel,
        {
          headers: req.headers as Record<string, unknown>,
          query: (req.query ?? {}) as Record<string, unknown>,
          body,
        },
        env,
        rawBody !== undefined ? { rawBody } : {},
      );
      if (!verified) {
        res.status(401).json({ error: 'Invalid webhook signature or token' });
        return;
      }
      const inbound = parseInboundMessage(channel, body);
      if (!inbound) {
        res.json({ ok: true, ignored: true, conversationId: null, reply: null });
        return;
      }
      const userId = userIdOf(req) ?? nonEmptyString(env.INDIA_MESSAGING_OWNER_USER_ID);
      if (userId && inbound.messageId) {
        const seen = await safe(
          () =>
            db.listIndiaRecords(userId, KIND_MESSAGE, {
              limit: 1,
              filter: { channel, messageId: inbound.messageId, direction: 'inbound' },
            }),
          [] as IndiaRecordLike[],
        );
        if (seen.length > 0) {
          res.json({
            ok: true,
            duplicate: true,
            conversationId: (seen[0].data?.conversationId as string | undefined) ?? null,
            reply: null,
          });
          return;
        }
      }
      const context = userId ? await loadAutoReplyContext(userId) : undefined;
      const reply = buildAutoReply({ text: inbound.text, context });
      let sendResult: Awaited<ReturnType<typeof sendOutboundMessage>> | null = null;
      try {
        sendResult = await sendOutboundMessage({
          channel,
          to: inbound.from,
          text: reply,
          env,
          fetchImpl,
        });
      } catch {
        sendResult = null;
      }
      let conversationId: string | null = null;
      if (userId) {
        try {
          const atIso = now().toISOString();
          const conversation = await findOrCreateConversation(
            userId,
            channel,
            inbound.from,
            inbound.name,
            reply,
            atIso,
          );
          conversationId = conversation.id;
          await db.createIndiaRecord(userId, KIND_MESSAGE, {
            conversationId,
            channel,
            direction: 'inbound',
            text: inbound.text,
            messageId: inbound.messageId,
            from: inbound.from,
            to: null,
            at: atIso,
          });
          await db.createIndiaRecord(userId, KIND_MESSAGE, {
            conversationId,
            channel,
            direction: 'outbound',
            text: reply,
            messageId: sendResult?.messageId ?? null,
            mode: sendResult?.mode ?? null,
            from: null,
            to: inbound.from,
            at: atIso,
          });
          await db.updateIndiaRecord(userId, KIND_CONVERSATION, conversationId, {
            lastMessage: reply,
            lastMessageAt: atIso,
          });
          await recordAudit(userId, 'messaging.webhook', {
            channel,
            conversationId,
            from: inbound.from,
          });
        } catch {
          /* persistence failure must not drop the auto-reply */
        }
      }
      res.json({
        ok: true,
        conversationId,
        reply,
        ...(sendResult ? { mode: sendResult.mode } : {}),
      });
    }),

    sendMessage: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const body = bodyOf(req);
      const channel = nonEmptyString(body.channel);
      const to = nonEmptyString(body.to);
      const text = nonEmptyString(body.text);
      if (!isMessagingChannel(channel)) {
        res.status(400).json({ error: 'Unsupported channel' });
        return;
      }
      if (!to) {
        res.status(400).json({ error: 'to is required' });
        return;
      }
      if (!text) {
        res.status(400).json({ error: 'text is required' });
        return;
      }
      const charge = await creditGuard.charge({
        userId,
        action: 'messaging.send',
        metadata: { channel },
        config: requestIndiaConfig(req),
      });
      let result: Awaited<ReturnType<typeof sendOutboundMessage>>;
      try {
        result = await sendOutboundMessage({ channel, to, text, env, fetchImpl });
      } catch (error) {
        await creditGuard.refund({
          userId,
          charge,
          reason: error instanceof Error ? error.message : 'send_failed',
        });
        throw error;
      }
      if (!result.ok) {
        await creditGuard.refund({
          userId,
          charge,
          reason: result.error || 'send_failed',
        });
      } else if (charge) {
        await creditGuard.recordUsage({
          userId,
          action: 'messaging.send',
          credits: charge.credits,
          chargeId: charge.id,
          metadata: { channel },
        });
      }
      if (result.ok) {
        try {
          const atIso = now().toISOString();
          const conversation = await findOrCreateConversation(
            userId,
            channel,
            to,
            null,
            text,
            atIso,
          );
          await db.createIndiaRecord(userId, KIND_MESSAGE, {
            conversationId: conversation.id,
            channel,
            direction: 'outbound',
            text,
            messageId: result.messageId,
            mode: result.mode,
            from: null,
            to,
            at: atIso,
          });
          await recordAudit(userId, 'messaging.send', {
            channel,
            conversationId: conversation.id,
            mode: result.mode,
          });
        } catch {
          /* sending succeeded; persistence is best effort */
        }
      }
      res.json({
        ok: result.ok,
        messageId: result.messageId,
        mode: result.mode,
        configured: result.configured,
        ...(result.error ? { error: result.error } : {}),
      });
    }),

    listConversations: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const channelRaw = queryOf(req, 'channel');
      if (channelRaw && !isMessagingChannel(channelRaw)) {
        res.status(400).json({ error: 'Unsupported channel' });
        return;
      }
      const limit = parseLimit(queryOf(req, 'limit'), 50, 200);
      const records = await db.listIndiaRecords(userId, KIND_CONVERSATION, {
        limit,
        ...(channelRaw ? { filter: { channel: channelRaw } } : {}),
      });
      const conversations = records.map((record) => ({
        id: record.id,
        channel: record.data?.channel ?? null,
        contactId: record.data?.contactId ?? null,
        contactName: record.data?.contactName ?? null,
        lastMessage: record.data?.lastMessage ?? null,
        lastMessageAt: record.data?.lastMessageAt ?? null,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      }));
      res.json({ conversations });
    }),

    listConversationMessages: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const id = paramOf(req, 'id');
      const conversation = await db.getIndiaRecord(userId, KIND_CONVERSATION, id);
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }
      const records = await db.listIndiaRecords(userId, KIND_MESSAGE, {
        filter: { conversationId: id },
        limit: 200,
        sort: 'asc',
      });
      const messages = records.map((record) => ({
        id: record.id,
        conversationId: record.data?.conversationId ?? id,
        channel: record.data?.channel ?? null,
        direction: record.data?.direction ?? null,
        text: record.data?.text ?? '',
        messageId: record.data?.messageId ?? null,
        mode: record.data?.mode ?? null,
        from: record.data?.from ?? null,
        to: record.data?.to ?? null,
        at: record.data?.at ?? record.createdAt,
        createdAt: record.createdAt,
      }));
      res.json({ messages });
    }),

    getToday: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const timezone = resolveTimezone(queryOf(req, 'timezone'), res);
      if (!timezone) {
        return;
      }
      const [
        tasks,
        studySets,
        habits,
        invoices,
        udhaar,
        expenses,
        documents,
        researchA,
        researchB,
        reminders,
        notifications,
        schedules,
      ] = await Promise.all([
        typeof db.listTasks === 'function'
          ? safe(() => db.listTasks!(userId), [] as Array<Record<string, unknown>>)
          : Promise.resolve([] as Array<Record<string, unknown>>),
        typeof db.listStudySets === 'function'
          ? safe(() => db.listStudySets!(userId), [] as Array<Record<string, unknown>>)
          : Promise.resolve([] as Array<Record<string, unknown>>),
        safe(
          () => db.listIndiaRecords(userId, KIND_HABIT, { limit: 200 }),
          [] as IndiaRecordLike[],
        ),
        safe(
          () => db.listIndiaRecords(userId, KIND_INVOICE, { limit: 100 }),
          [] as IndiaRecordLike[],
        ),
        safe(
          () => db.listIndiaRecords(userId, KIND_UDHAAR, { limit: 200 }),
          [] as IndiaRecordLike[],
        ),
        safe(
          () => db.listIndiaRecords(userId, KIND_EXPENSE, { limit: 200 }),
          [] as IndiaRecordLike[],
        ),
        safe(
          () => db.listIndiaRecords(userId, KIND_DOCUMENT, { limit: 50 }),
          [] as IndiaRecordLike[],
        ),
        safe(
          () => db.listIndiaRecords(userId, 'india_research_paper', { limit: 50 }),
          [] as IndiaRecordLike[],
        ),
        safe(
          () => db.listIndiaRecords(userId, 'india_paper', { limit: 50 }),
          [] as IndiaRecordLike[],
        ),
        safe(
          () => db.listIndiaRecords(userId, KIND_REMINDER, { limit: 100 }),
          [] as IndiaRecordLike[],
        ),
        typeof db.listNotifications === 'function'
          ? safe(
              () => db.listNotifications!(userId, { limit: 100 }),
              [] as Array<Record<string, unknown>>,
            )
          : Promise.resolve([] as Array<Record<string, unknown>>),
        typeof db.getSchedulesByUser === 'function'
          ? safe(() => db.getSchedulesByUser!(userId), [] as Array<Record<string, unknown>>)
          : Promise.resolve([] as Array<Record<string, unknown>>),
      ]);
      const proactiveSchedules = schedules.flatMap((schedule) => {
        const name = nonEmptyString(schedule.name);
        if (!name) {
          return [];
        }
        const rawId = schedule.id ?? schedule._id;
        const id = rawId != null ? String(rawId) : null;
        const rawNext = schedule.nextRunAt;
        const nextDate =
          rawNext instanceof Date ? rawNext : rawNext != null ? new Date(String(rawNext)) : null;
        const nextRunAt =
          nextDate != null && !Number.isNaN(nextDate.getTime()) ? nextDate.toISOString() : null;
        return [
          {
            ...(id ? { id } : {}),
            name,
            ...(nextRunAt != null ? { nextRunAt } : {}),
            ...(typeof schedule.enabled === 'boolean' ? { enabled: schedule.enabled } : {}),
          },
        ];
      });
      const dashboard = buildTodayDashboard({
        date: now(),
        timezone,
        tasks,
        studySets,
        habits,
        invoices,
        udhaar,
        expenses,
        documents,
        research: [...researchA, ...researchB],
        reminders,
        notifications,
        schedules: proactiveSchedules,
      });
      res.json(dashboard);
    }),

    listHabits: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const timezone = resolveTimezone(queryOf(req, 'timezone'), res);
      if (!timezone) {
        return;
      }
      const dateKey = getLocalDateKey(now(), timezone);
      const records = await db.listIndiaRecords(userId, KIND_HABIT, { limit: 200 });
      res.json({ habits: records.map((record) => serializeHabit(record, dateKey)) });
    }),

    createHabit: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const body = bodyOf(req);
      const timezone = resolveTimezone(nonEmptyString(body.timezone) ?? undefined, res);
      if (!timezone) {
        return;
      }
      let input;
      try {
        input = normalizeHabitInput(body);
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid habit' });
        return;
      }
      const dateKey = getLocalDateKey(now(), timezone);
      const record = await db.createIndiaRecord(userId, KIND_HABIT, {
        ...input,
        checkins: [],
        streak: 0,
        lastCheckinDate: null,
        createdAt: now().toISOString(),
      });
      res.status(201).json({ habit: serializeHabit(record, dateKey) });
    }),

    checkinHabit: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const id = paramOf(req, 'id');
      const body = bodyOf(req);
      const timezone = resolveTimezone(
        nonEmptyString(body.timezone) ?? queryOf(req, 'timezone'),
        res,
      );
      if (!timezone) {
        return;
      }
      const record = await db.getIndiaRecord(userId, KIND_HABIT, id);
      if (!record) {
        res.status(404).json({ error: 'Habit not found' });
        return;
      }
      const dateKey = getLocalDateKey(now(), timezone);
      const updatedData = applyHabitCheckin(record.data ?? {}, dateKey);
      const updated = await db.updateIndiaRecord(userId, KIND_HABIT, id, {
        checkins: updatedData.checkins,
        streak: updatedData.streak,
        lastCheckinDate: updatedData.lastCheckinDate,
      });
      if (!updated) {
        res.status(404).json({ error: 'Habit not found' });
        return;
      }
      res.json({ habit: serializeHabit(updated, dateKey) });
    }),

    listDocuments: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const typeFilter = queryOf(req, 'type');
      const limit = parseLimit(queryOf(req, 'limit'), 50, 200);
      const cursor = queryOf(req, 'cursor');
      const options = {
        limit,
        ...(cursor ? { cursor } : {}),
        ...(typeFilter ? { filter: { type: typeFilter } } : {}),
      };
      let records: IndiaRecordLike[];
      let nextCursor: string | null = null;
      if (typeof db.listIndiaRecordsPage === 'function') {
        const page = await db.listIndiaRecordsPage(userId, KIND_DOCUMENT, options);
        records = page.items;
        nextCursor = page.nextCursor;
      } else {
        const rows = await db.listIndiaRecords(userId, KIND_DOCUMENT, {
          ...options,
          limit: limit + 1,
        });
        const hasMore = rows.length > limit;
        records = hasMore ? rows.slice(0, limit) : rows;
        const last = records[records.length - 1];
        nextCursor = hasMore && last ? encodeCursor(last.createdAt, last.id) : null;
      }
      const documents = records.map(toWireDocument);
      res.json({ documents, items: documents, nextCursor, hasMore: nextCursor != null });
    }),

    deleteDocument: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const id = paramOf(req, 'id');
      const deleted = await db.deleteIndiaRecord(userId, KIND_DOCUMENT, id);
      if (!deleted) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      await recordAudit(userId, 'documents.delete', { documentId: id });
      res.json({ ok: true });
    }),

    ocrDocument: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const body = bodyOf(req);
      const text = nonEmptyString(body.text) ?? undefined;
      const imageBase64 = nonEmptyString(body.imageBase64) ?? undefined;
      const imageUrl = nonEmptyString(body.imageUrl) ?? undefined;
      const fileName = nonEmptyString(body.fileName) ?? undefined;
      const language = nonEmptyString(body.language) ?? undefined;
      if (!text && !imageBase64 && !imageUrl) {
        res.status(400).json({ error: 'text or image is required' });
        return;
      }
      const document = await runCharged(
        req,
        userId,
        'document.ocr',
        { hasText: Boolean(text), hasImage: Boolean(imageBase64 || imageUrl) },
        async () => {
          const processed = await processDocument({
            input: { text, imageBase64, imageUrl, fileName, language },
            env,
            fetchImpl,
            now,
          });
          if (processed.mode === 'unconfigured') {
            const error = new Error(
              processed.ocrError || 'OCR provider is not configured',
            ) as Error & {
              status?: number;
              details?: Record<string, unknown>;
            };
            error.status = 503;
            error.details = {
              code: 'ocr_not_configured',
              configured: processed.configured,
              mode: processed.mode,
            };
            throw error;
          }
          const record = await db.createIndiaRecord(userId, KIND_DOCUMENT, {
            ...processed,
          });
          const wire = toWireDocument(record);
          await recordAudit(userId, 'documents.ocr', {
            documentId: wire.id,
            type: wire.type,
            mode: processed.mode,
          });
          return wire;
        },
      );
      res.status(201).json({ document });
    }),

    documentAction: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const id = paramOf(req, 'id');
      const body = bodyOf(req);
      const action = nonEmptyString(body.action);
      if (!action || !DOCUMENT_ACTIONS.includes(action as DocumentAction)) {
        res.status(400).json({ error: 'action must be study, expense, task or invoice' });
        return;
      }
      const record = await db.getIndiaRecord(userId, KIND_DOCUMENT, id);
      if (!record) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      const document = toWireDocument(record);
      const result = buildDocumentAction(document, action as DocumentAction);
      await recordAudit(userId, 'documents.action', { documentId: id, action });
      res.json({ ok: true, result });
    }),

    getTrustSettings: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const { settings } = await loadTrustSettings(userId);
      res.json(settings);
    }),

    updateTrustSettings: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const body = bodyOf(req);
      const { record, settings: current } = await loadTrustSettings(userId);
      let next: TrustSettings;
      try {
        next = normalizeTrustSettings(body, current);
      } catch (error) {
        res
          .status(400)
          .json({ error: error instanceof Error ? error.message : 'Invalid settings' });
        return;
      }
      if (record) {
        const updated = await db.updateIndiaRecord(userId, KIND_TRUST_SETTINGS, record.id, {
          ...next,
        });
        if (!updated) {
          await db.createIndiaRecord(userId, KIND_TRUST_SETTINGS, { ...next });
        }
      } else {
        await db.createIndiaRecord(userId, KIND_TRUST_SETTINGS, { ...next });
      }
      await recordAudit(userId, 'trust.settings.update', { fields: Object.keys(body) }, next);
      res.json(next);
    }),

    redactText: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const body = bodyOf(req);
      const text = typeof body.text === 'string' ? body.text : null;
      if (text == null) {
        res.status(400).json({ error: 'text is required' });
        return;
      }
      const result = redactPII(text);
      await recordAudit(userId, 'trust.redact', {
        redactions: result.redactions,
        total: countRedactions(result.redactions),
      });
      res.json(result);
    }),

    listTrustAudit: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const limit = parseLimit(queryOf(req, 'limit'), 50, 200);
      const cursor = queryOf(req, 'cursor');
      let records: IndiaRecordLike[];
      let nextCursor: string | null = null;
      if (typeof db.listIndiaRecordsPage === 'function') {
        const page = await db.listIndiaRecordsPage(userId, KIND_TRUST_AUDIT, {
          limit,
          ...(cursor ? { cursor } : {}),
        });
        records = page.items;
        nextCursor = page.nextCursor;
      } else {
        const rows = await db.listIndiaRecords(userId, KIND_TRUST_AUDIT, {
          limit: limit + 1,
          ...(cursor ? { cursor } : {}),
        });
        const hasMore = rows.length > limit;
        records = hasMore ? rows.slice(0, limit) : rows;
        const last = records[records.length - 1];
        nextCursor = hasMore && last ? encodeCursor(last.createdAt, last.id) : null;
      }
      const entries = records.map((record) => ({
        id: record.id,
        action: typeof record.data?.action === 'string' ? record.data.action : 'unknown',
        at: typeof record.data?.at === 'string' ? record.data.at : record.createdAt,
        detail: record.data?.detail ?? null,
        createdAt: record.createdAt,
      }));
      res.json({ entries, items: entries, nextCursor, hasMore: nextCursor != null });
    }),

    verifyCitations: wrap(async (req, res) => {
      const userId = requireUser(req, res);
      if (!userId) {
        return;
      }
      const body = bodyOf(req);
      const text = nonEmptyString(body.text);
      if (!text) {
        res.status(400).json({ error: 'text is required' });
        return;
      }
      if (body.sources !== undefined && !Array.isArray(body.sources)) {
        res.status(400).json({ error: 'sources must be an array' });
        return;
      }
      const result = await runCharged(
        req,
        userId,
        'trust.citations.verify',
        { sourceCount: Array.isArray(body.sources) ? body.sources.length : 0 },
        async () =>
          verifyCitations({
            text,
            sources: Array.isArray(body.sources) ? body.sources : undefined,
          }),
      );
      res.json(result);
    }),
  };
}

export { MESSAGING_CHANNELS };
