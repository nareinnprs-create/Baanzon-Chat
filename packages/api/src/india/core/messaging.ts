import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EnvLike } from './types';
import { detectLanguage } from './language';

export type MessagingChannel = 'whatsapp' | 'telegram';
export type MessagingMode = 'live' | 'mock' | 'unconfigured';

export interface MessagingChannelStatus {
  channel: MessagingChannel;
  configured: boolean;
  mode: MessagingMode;
  webhookPath: string;
}

export interface InboundMessage {
  from: string;
  text: string;
  messageId: string | null;
  name: string | null;
  timestamp: number | null;
}

export interface SendResult {
  ok: boolean;
  messageId: string | null;
  mode: MessagingMode;
  configured: boolean;
  error?: string;
}

export interface AutoReplyContext {
  tasks?: Array<Record<string, unknown>>;
  studySets?: Array<Record<string, unknown>>;
  habits?: Array<Record<string, unknown>>;
  dateKey?: string;
}

export const MESSAGING_CHANNELS: MessagingChannel[] = ['whatsapp', 'telegram'];

export function stableHash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function isMessagingChannel(channel: unknown): channel is MessagingChannel {
  return channel === 'whatsapp' || channel === 'telegram';
}

function nodeEnv(env: EnvLike): string {
  return env.NODE_ENV ?? 'development';
}

export function resolveMessagingChannel(
  channel: MessagingChannel,
  env: EnvLike,
): { configured: boolean; mode: MessagingMode } {
  const configured =
    channel === 'whatsapp'
      ? Boolean(
          (env.WHATSAPP_ACCESS_TOKEN?.trim() || env.WHATSAPP_TOKEN?.trim()) &&
            env.WHATSAPP_PHONE_NUMBER_ID?.trim(),
        )
      : Boolean(env.TELEGRAM_BOT_TOKEN?.trim());
  const mode: MessagingMode = configured
    ? 'live'
    : nodeEnv(env) === 'production'
      ? 'unconfigured'
      : 'mock';
  return { configured, mode };
}

export function getMessagingStatus(env: EnvLike): MessagingChannelStatus[] {
  return MESSAGING_CHANNELS.map((channel) => {
    const { configured, mode } = resolveMessagingChannel(channel, env);
    return {
      channel,
      configured,
      mode,
      webhookPath: `/api/india/messaging/${channel}/webhook`,
    };
  });
}

export function webhookTokenFor(channel: MessagingChannel, env: EnvLike): string | undefined {
  const raw =
    channel === 'whatsapp'
      ? env.WHATSAPP_VERIFY_TOKEN?.trim() || env.WHATSAPP_WEBHOOK_TOKEN?.trim()
      : env.TELEGRAM_WEBHOOK_SECRET?.trim();
  return raw && raw.length > 0 ? raw : undefined;
}

function safeEqualString(left: unknown, right: string): boolean {
  if (typeof left !== 'string' || left.length === 0) {
    return false;
  }
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Verifies Meta's `X-Hub-Signature-256: sha256=<hex>` over the raw body. */
export function verifyWhatsAppSignature(
  rawBody: string | Buffer | undefined,
  signatureHeader: unknown,
  appSecret: string,
): boolean {
  if (!appSecret || rawBody == null || typeof signatureHeader !== 'string') {
    return false;
  }
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  return safeEqualString(signatureHeader, expected);
}

export function verifyWebhookRequest(
  channel: MessagingChannel,
  req: {
    headers?: Record<string, unknown>;
    query?: Record<string, unknown>;
    body?: Record<string, unknown>;
  },
  env: EnvLike,
  options: { rawBody?: string | Buffer } = {},
): boolean {
  const headers = req.headers ?? {};
  if (channel === 'whatsapp') {
    const appSecret = env.WHATSAPP_APP_SECRET?.trim();
    if (appSecret) {
      const rawBody =
        options.rawBody !== undefined ? options.rawBody : JSON.stringify(req.body ?? {});
      return verifyWhatsAppSignature(rawBody, headers['x-hub-signature-256'], appSecret);
    }
    // Production requires the Meta app-secret signature; a bare verify token is
    // not proof the POST came from Meta. Fail closed when nothing is configured.
    if (env.NODE_ENV === 'production') {
      return false;
    }
    const expected = webhookTokenFor('whatsapp', env);
    if (!expected) {
      return false;
    }
    const query = req.query ?? {};
    const body = req.body ?? {};
    const candidates = [
      headers['x-webhook-token'],
      query.token,
      query['hub.verify_token'],
      body.token,
      body.verifyToken,
    ];
    return candidates.some((candidate) => safeEqualString(candidate, expected));
  }
  const expected = webhookTokenFor('telegram', env);
  if (!expected) {
    return false;
  }
  return safeEqualString(headers['x-telegram-bot-api-secret-token'], expected);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

export function parseInboundMessage(
  channel: MessagingChannel,
  payload: unknown,
): InboundMessage | null {
  const root = asRecord(payload);
  if (!root) {
    return null;
  }
  if (channel === 'whatsapp') {
    const entry = Array.isArray(root.entry) ? asRecord(root.entry[0]) : null;
    const changes = entry && Array.isArray(entry.changes) ? asRecord(entry.changes[0]) : null;
    const value = changes ? asRecord(changes.value) : null;
    const messages = value && Array.isArray(value.messages) ? value.messages : [];
    const message = asRecord(messages[0]);
    if (message) {
      const from = asString(message.from);
      if (!from) {
        return null;
      }
      const textBody = asRecord(message.text);
      const button = asRecord(message.button);
      const interactive = asRecord(message.interactive);
      const interactiveReply = interactive ? asRecord(interactive.button_reply) : null;
      const text =
        asString(textBody?.body) ??
        asString(button?.text) ??
        asString(interactiveReply?.title) ??
        '';
      const contacts = value && Array.isArray(value.contacts) ? value.contacts : [];
      const contact = asRecord(contacts[0]);
      const profile = contact ? asRecord(contact.profile) : null;
      const timestamp = message.timestamp != null ? Number(message.timestamp) : null;
      return {
        from,
        text,
        messageId: asString(message.id),
        name: asString(profile?.name),
        timestamp: Number.isFinite(timestamp) ? timestamp : null,
      };
    }
    const from = asString(root.from);
    const text = asString(root.text) ?? asString(asRecord(root.message)?.text);
    if (from && text) {
      return { from, text, messageId: asString(root.id), name: null, timestamp: null };
    }
    return null;
  }

  const telegramMessage =
    asRecord(root.message) ?? asRecord(root.edited_message) ?? asRecord(root.channel_post);
  if (telegramMessage) {
    const chat = asRecord(telegramMessage.chat);
    const sender = asRecord(telegramMessage.from);
    const from = asString(chat?.id) ?? asString(sender?.id);
    if (!from) {
      return null;
    }
    const name =
      [asString(sender?.first_name), asString(sender?.last_name)].filter(Boolean).join(' ') ||
      asString(sender?.username) ||
      asString(chat?.title);
    const text = asString(telegramMessage.text) ?? asString(telegramMessage.caption) ?? '';
    const date = telegramMessage.date != null ? Number(telegramMessage.date) : null;
    return {
      from,
      text,
      messageId: asString(telegramMessage.message_id),
      name: name || null,
      timestamp: Number.isFinite(date) ? date : null,
    };
  }
  const callback = asRecord(root.callback_query);
  if (callback) {
    const sender = asRecord(callback.from);
    const from = asString(sender?.id);
    const data = asString(callback.data);
    if (from) {
      return {
        from,
        text: data ?? '',
        messageId: asString(callback.id),
        name: asString(sender?.first_name),
        timestamp: null,
      };
    }
  }
  const genericFrom = asString(root.from);
  const genericText = asString(root.text);
  if (genericFrom && genericText) {
    return {
      from: genericFrom,
      text: genericText,
      messageId: asString(root.id),
      name: null,
      timestamp: null,
    };
  }
  return null;
}

function openTasks(context: AutoReplyContext): Array<Record<string, unknown>> {
  return (context.tasks ?? []).filter((task) => task.status !== 'completed');
}

function taskTitle(task: Record<string, unknown>): string {
  return typeof task.title === 'string' && task.title.trim() ? task.title.trim() : 'Untitled task';
}

export function buildAutoReply(input: { text: string; context?: AutoReplyContext }): string {
  const text = String(input.text ?? '').trim();
  const context = input.context ?? {};
  const detection = detectLanguage(text);
  const hinglish = detection.hinglish || detection.language === 'hi';
  const lower = text.toLowerCase();
  const tasks = openTasks(context);
  const habits = context.habits ?? [];
  const studySets = context.studySets ?? [];

  if (!text) {
    return hinglish
      ? 'नमस्ते! आज का प्लान, काम, आदतें या पढ़ाई पूछने के लिए TODAY, TASKS, HABITS या STUDY लिखें।'
      : 'Hello! Reply TODAY, TASKS, HABITS, STUDY or HELP to get started.';
  }

  if (
    /^(hi|hello|hey|namaste|namaskar|vanakkam|namaskaram|sat sri akal|good (morning|afternoon|evening)|नमस्ते|नमस्कार)\b/i.test(
      text,
    )
  ) {
    return hinglish
      ? 'नमस्ते! मैं आपका सहायक हूँ। आज का प्लान, काम, आदतें या पढ़ाई जानने के लिए TODAY, TASKS, HABITS या STUDY लिखें।'
      : 'Hello! I am your assistant. Reply TODAY, TASKS, HABITS or STUDY to check your day.';
  }

  if (/\b(help|madad|menu|start)\b|मदद|सहायता/.test(lower)) {
    return hinglish
      ? 'कमांड: TODAY (आज का सार), TASKS (बाकी काम), HABITS (स्ट्रीक), STUDY (पढ़ाई सेट)।'
      : 'Commands: TODAY (daily summary), TASKS (open tasks), HABITS (streaks), STUDY (study sets).';
  }

  if (/\b(today|aaj|summary)\b|आज/.test(lower)) {
    const dueToday = tasks.filter((task) => task.dueToday === true).length;
    const habitsDone = habits.filter((habit) => habit.doneToday === true).length;
    if (hinglish) {
      return `आज: ${tasks.length} बाकी काम (${dueToday} आज देय), ${habitsDone}/${habits.length} आदतें पूरी, ${studySets.length} स्टडी सेट।`;
    }
    return `Today: ${tasks.length} open task${tasks.length === 1 ? '' : 's'} (${dueToday} due today), ${habitsDone}/${habits.length} habits done, ${studySets.length} study set${studySets.length === 1 ? '' : 's'}.`;
  }

  if (/\b(tasks?|kaam|todo)\b|काम/.test(lower)) {
    if (tasks.length === 0) {
      return hinglish ? 'कोई बाकी काम नहीं है।' : 'You have no open tasks.';
    }
    const lines = tasks.slice(0, 3).map((task, index) => `${index + 1}. ${taskTitle(task)}`);
    return hinglish
      ? `बाकी काम (${tasks.length}):\n${lines.join('\n')}`
      : `Open tasks (${tasks.length}):\n${lines.join('\n')}`;
  }

  if (/\b(habits?|streak)\b|आदत/.test(lower)) {
    if (habits.length === 0) {
      return hinglish ? 'अभी कोई आदत नहीं जोड़ी गई है।' : 'No habits added yet.';
    }
    const lines = habits.slice(0, 5).map((habit) => {
      const title = typeof habit.title === 'string' ? habit.title : 'Habit';
      const streak = Number(habit.streak ?? 0);
      const done = habit.doneToday === true ? '✓' : '○';
      return `${done} ${title} — ${streak} day streak`;
    });
    return `${hinglish ? 'आदतें' : 'Habits'}:\n${lines.join('\n')}`;
  }

  if (/\b(study|padhai|exam|revision)\b|पढ़ाई|परीक्षा/.test(lower)) {
    if (studySets.length === 0) {
      return hinglish ? 'अभी कोई स्टडी सेट नहीं है।' : 'No study sets yet.';
    }
    const lines = studySets.slice(0, 3).map((set, index) => {
      const title = typeof set.title === 'string' ? set.title : 'Study set';
      const topic = typeof set.topic === 'string' && set.topic ? ` (${set.topic})` : '';
      return `${index + 1}. ${title}${topic}`;
    });
    return `${hinglish ? 'स्टडी सेट' : 'Study sets'} (${studySets.length}):\n${lines.join('\n')}`;
  }

  return hinglish
    ? 'मैं आज का प्लान, काम, आदतें और पढ़ाई में मदद कर सकता हूँ। TODAY, TASKS, HABITS, STUDY या HELP लिखें।'
    : "I can help with today's plan, tasks, habits and study. Reply TODAY, TASKS, HABITS, STUDY or HELP.";
}

export async function sendOutboundMessage(params: {
  channel: MessagingChannel;
  to: string;
  text: string;
  env: EnvLike;
  fetchImpl?: typeof fetch;
}): Promise<SendResult> {
  const { channel, to, text, env } = params;
  if (!isMessagingChannel(channel)) {
    throw new Error('Unsupported messaging channel');
  }
  if (!to || !to.trim()) {
    throw new Error('to is required');
  }
  if (!text || !text.trim()) {
    throw new Error('text is required');
  }
  const { configured, mode } = resolveMessagingChannel(channel, env);
  if (mode === 'mock') {
    return {
      ok: true,
      messageId: `mock-${channel}-${stableHash(`${channel}:${to}:${text}`)}`,
      mode,
      configured,
    };
  }
  if (mode === 'unconfigured') {
    return {
      ok: false,
      messageId: null,
      mode,
      configured,
      error: 'not_configured',
    };
  }
  const doFetch = params.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== 'function') {
    return { ok: false, messageId: null, mode, configured, error: 'fetch_unavailable' };
  }
  try {
    let url: string;
    let headers: Record<string, string>;
    let body: Record<string, unknown>;
    if (channel === 'whatsapp') {
      const token = env.WHATSAPP_ACCESS_TOKEN?.trim() || env.WHATSAPP_TOKEN?.trim();
      const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
      const baseUrl = (env.WHATSAPP_API_URL?.trim() || 'https://graph.facebook.com/v20.0').replace(
        /\/+$/,
        '',
      );
      url = `${baseUrl}/${phoneNumberId}/messages`;
      headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
      body = {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: text },
      };
    } else {
      const token = env.TELEGRAM_BOT_TOKEN?.trim();
      const baseUrl = (env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org').replace(
        /\/+$/,
        '',
      );
      url = `${baseUrl}/bot${token}/sendMessage`;
      headers = { 'Content-Type': 'application/json' };
      body = { chat_id: to, text };
    }
    const response = await doFetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return {
        ok: false,
        messageId: null,
        mode,
        configured,
        error: `provider_error_${response.status}`,
      };
    }
    const payload = (await response.json()) as Record<string, unknown>;
    let messageId: string | null = null;
    if (channel === 'whatsapp') {
      const messages = Array.isArray(payload.messages) ? payload.messages : [];
      messageId = asString(asRecord(messages[0])?.id);
    } else {
      messageId = asString(asRecord(payload.result)?.message_id);
    }
    return { ok: true, messageId, mode, configured };
  } catch (error) {
    return {
      ok: false,
      messageId: null,
      mode,
      configured,
      error: error instanceof Error ? error.message : 'send_failed',
    };
  }
}
