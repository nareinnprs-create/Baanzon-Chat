/**
 * Pure helpers behind the Diya voice <-> chat bridge.
 *
 * Keeping final-reply selection, spoken summarisation, HITL prompt parsing and
 * the session summary here (no React) makes the bridge testable and keeps
 * `useDiyaChatTurn` focused on wiring.
 */
import { ContentTypes, routeChatFirstIntent } from 'librechat-data-provider';
import type { Agents, TMessage } from 'librechat-data-provider';
import type { VoiceTextStream, VoiceTranscript } from '~/components/Voice/types';
import { VOICE_LANGUAGES } from '~/components/Voice/languages';
import { normalizeVoiceLang } from '~/components/Voice/audio';

/** Client wait for a chat reply. Mirrors `diya.replyTimeoutMs` in baanzon.yaml. */
export const DIYA_CHAT_REPLY_TIMEOUT_MS = 180_000;
/** Client-side utterance/turn abort in `useDiyaVoice`. Mirrors `diya.clientTurnTimeoutMs` (default 180s). */
export const DIYA_CLIENT_TURN_TIMEOUT_MS = DIYA_CHAT_REPLY_TIMEOUT_MS;
/** Default cap for the spoken summary; mirrors `diya.maxSpokenChars`. */
export const DIYA_SPOKEN_MAX_CHARS = 600;
/** Legacy polling fallback interval when no message subscription exists. */
export const DIYA_FALLBACK_POLL_MS = 500;

export type DiyaSpokenLanguage = 'en' | 'hi' | 'ta' | 'ur' | 'bn';

/** English names for prompts; the supported code set stays owned by VOICE_LANGUAGES. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  bn: 'Bengali',
  gu: 'Gujarati',
  kn: 'Kannada',
  ml: 'Malayalam',
  mr: 'Marathi',
  ur: 'Urdu',
  mai: 'Maithili',
  pa: 'Punjabi',
  or: 'Odia',
  as: 'Assamese',
  es: 'Spanish',
  fr: 'French',
  it: 'Italian',
  pt: 'Portuguese',
  ja: 'Japanese',
  zh: 'Chinese',
};

const SUPPORTED_CODES = new Set(VOICE_LANGUAGES.map((entry) => entry.code));

export function resolveSpokenLanguage(language?: string | null): string | null {
  const code = normalizeVoiceLang(language);
  return code != null && SUPPORTED_CODES.has(code) ? code : null;
}

export function buildSpokenLanguageHint(language?: string | null): string {
  const code = resolveSpokenLanguage(language);
  if (code == null || code === 'en') {
    return '';
  }
  const name = LANGUAGE_NAMES[code] ?? code;
  return `The user is speaking ${name}; reply in that language and its own script.`;
}

export type DiyaChatTurnEvent =
  | { type: 'user'; text: string }
  | { type: 'assistant-delta'; text: string; messageId?: string }
  | {
      type: 'tool';
      name: string;
      status: 'pending' | 'running' | 'completed' | 'error';
      toolCallId?: string;
    }
  | { type: 'pending-action'; action: Agents.PendingAction; prompt: string }
  | { type: 'handoff'; feature: VoiceFeature; route: string; label: string; prompt: string }
  | { type: 'conversation'; conversationId: string }
  | { type: 'final'; text: string; messageId?: string; conversationId?: string }
  | { type: 'aborted' };

export interface DiyaChatTranscriptStore {
  getTranscripts: () => VoiceTranscript[];
  setTranscripts: (lines: VoiceTranscript[]) => void;
  /** Receives incremental assistant text (never tool/prompt/final events). */
  onAssistantDelta?: (delta: string) => void;
  now?: () => number;
}

/** Minimal pub/sub for chat-path assistant deltas consumed by `useDiyaVoice`. */
export interface DiyaTextStream extends VoiceTextStream {
  push: (delta: string) => void;
}

export function createDiyaTextStream(): DiyaTextStream {
  const listeners = new Set<(delta: string) => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    push: (delta) => {
      if (!delta) {
        return;
      }
      for (const listener of [...listeners]) {
        try {
          listener(delta);
        } catch {
          /* a speech listener must not break chat event handling */
        }
      }
    },
  };
}

export interface DiyaChatEventWriter {
  (event: DiyaChatTurnEvent): void;
  /** Clears in-flight streaming state (e.g. overlay closed). */
  reset: () => void;
}

/**
 * Translates chat bridge events into visible voice transcript lines.
 *
 * Streaming assistant deltas share one non-final line that is replaced by the
 * final reply; tool progress gets its own `chat-tool-` line (excluded from
 * conversation history and never spoken); pending/handoff prompts reuse the
 * assistant line that `useDiyaVoice` finalizes and speaks.
 */
export function createDiyaChatEventWriter(deps: DiyaChatTranscriptStore): DiyaChatEventWriter {
  const now = deps.now ?? Date.now;
  let seq = 0;
  let streamId: string | null = null;
  let streamText = '';

  const nextId = (prefix: string) => `${prefix}-${now()}-${++seq}`;

  const upsert = (line: VoiceTranscript) => {
    const current = deps.getTranscripts();
    const index = current.findIndex((item) => item.id === line.id);
    if (index === -1) {
      deps.setTranscripts([...current, line]);
      return;
    }
    const next = current.slice();
    next[index] = line;
    deps.setTranscripts(next);
  };

  const remove = (id: string) => {
    const current = deps.getTranscripts();
    const next = current.filter((line) => line.id !== id);
    if (next.length !== current.length) {
      deps.setTranscripts(next);
    }
  };

  const ensureStream = (): string => {
    if (streamId == null) {
      streamId = nextId('chat-assistant');
      streamText = '';
    }
    return streamId;
  };

  const setAssistantLine = (text: string, final: boolean) => {
    const id = ensureStream();
    streamText = text;
    upsert({
      id,
      role: 'assistant',
      text,
      final,
      at: now(),
    });
  };

  const writer = ((event: DiyaChatTurnEvent) => {
    switch (event.type) {
      case 'user': {
        if (streamId != null) {
          const current = deps.getTranscripts();
          const line = current.find((item) => item.id === streamId);
          if (line != null && !line.final) {
            remove(streamId);
          }
          streamId = null;
          streamText = '';
        }
        const current = deps.getTranscripts();
        const last = current[current.length - 1];
        const alreadyVisible =
          last != null &&
          last.role === 'user' &&
          last.final &&
          last.text.trim() === event.text.trim();
        if (!alreadyVisible) {
          deps.setTranscripts([
            ...current,
            {
              id: nextId('chat-user'),
              role: 'user',
              text: event.text,
              final: true,
              at: now(),
            },
          ]);
        }
        return;
      }
      case 'assistant-delta': {
        const text = `${streamText}${event.text}`;
        setAssistantLine(text, false);
        deps.onAssistantDelta?.(event.text);
        return;
      }
      case 'tool': {
        const id = `chat-tool-${event.toolCallId ?? event.name}`;
        let status: string = event.status;
        if (event.status === 'completed') {
          status = 'done';
        } else if (event.status === 'error') {
          status = 'failed';
        }
        upsert({
          id,
          role: 'assistant',
          text: `Tool: ${event.name} (${status})`,
          final: true,
          at: now(),
        });
        return;
      }
      case 'pending-action':
      case 'handoff': {
        setAssistantLine(event.prompt, true);
        return;
      }
      case 'final': {
        setAssistantLine(event.text, true);
        return;
      }
      case 'aborted': {
        if (streamId != null) {
          const current = deps.getTranscripts();
          const line = current.find((item) => item.id === streamId);
          if (line != null && !line.final) {
            remove(streamId);
          }
          streamId = null;
          streamText = '';
        }
        return;
      }
      case 'conversation':
      default:
        return;
    }
  }) as DiyaChatEventWriter;

  writer.reset = () => {
    streamId = null;
    streamText = '';
  };
  return writer;
}

type TextPart = {
  type?: string;
  text?: string | { value?: string };
  phase?: 'commentary' | 'final_answer';
};

function textValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value != null && typeof value === 'object' && 'value' in value) {
    const inner = (value as { value?: unknown }).value;
    return typeof inner === 'string' ? inner : '';
  }
  return '';
}

/** Collects user-facing text parts from a message, ignoring tool/think parts. */
export function extractMessageText(message: TMessage): string {
  const content = message.content;
  if (!Array.isArray(content) || content.length === 0) {
    return typeof message.text === 'string' ? message.text.trim() : '';
  }
  const parts = content as unknown as TextPart[];
  const finalParts = parts.filter(
    (part) => part?.type === ContentTypes.TEXT && part.phase === 'final_answer',
  );
  if (finalParts.length > 0) {
    return finalParts
      .map((part) => textValue(part.text))
      .join('\n')
      .trim();
  }
  const commentaryOnly =
    parts.some((part) => part?.type === ContentTypes.TEXT && part.phase === 'commentary') &&
    !parts.some((part) => part?.type === ContentTypes.TEXT && part.phase !== 'commentary');
  if (commentaryOnly) {
    return '';
  }
  const textParts = parts.filter(
    (part) => part?.type === ContentTypes.TEXT && part.phase !== 'commentary',
  );
  if (textParts.length === 0) {
    return '';
  }
  return textParts
    .map((part) => textValue(part.text))
    .join('\n')
    .trim();
}

export function isCompletedAssistantMessage(message: TMessage | undefined | null): boolean {
  return (
    message != null &&
    message.isCreatedByUser !== true &&
    message.unfinished !== true &&
    message.error !== true
  );
}

/**
 * Picks the completed user-facing assistant reply from the fresh messages.
 * Tool calls, reasoning parts, commentary-only and unfinished placeholders are
 * skipped.
 */
export function selectFinalReply(
  messages: readonly TMessage[],
  beforeIds: ReadonlySet<string> = new Set(),
): { message: TMessage; text: string } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (beforeIds.has(message.messageId)) {
      continue;
    }
    if (!isCompletedAssistantMessage(message)) {
      continue;
    }
    const text = extractMessageText(message);
    if (text !== '') {
      return { message, text };
    }
  }
  return null;
}

export function findFailedMessage(
  messages: readonly TMessage[],
  beforeIds: ReadonlySet<string> = new Set(),
): TMessage | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (beforeIds.has(message.messageId)) {
      continue;
    }
    if (message.error === true) {
      return message;
    }
  }
  return null;
}

/** Latest assistant message text, even while it is still streaming. */
export function latestAssistantDraft(
  messages: readonly TMessage[],
  beforeIds: ReadonlySet<string> = new Set(),
): { message: TMessage; text: string } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (beforeIds.has(message.messageId) || message.isCreatedByUser === true) {
      continue;
    }
    const text = extractMessageText(message);
    if (text !== '') {
      return { message, text };
    }
  }
  return null;
}

export interface ToolProgress {
  toolCallId: string;
  name: string;
  status: 'pending' | 'running' | 'completed' | 'error';
}

export function collectToolProgress(
  messages: readonly TMessage[],
  beforeIds: ReadonlySet<string> = new Set(),
): ToolProgress[] {
  const progress: ToolProgress[] = [];
  for (const message of messages) {
    if (beforeIds.has(message.messageId) || message.isCreatedByUser === true) {
      continue;
    }
    if (!Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content) {
      if (part?.type !== ContentTypes.TOOL_CALL) {
        continue;
      }
      const toolCall = (part as { tool_call?: Agents.ToolCall }).tool_call;
      if (toolCall?.name == null) {
        continue;
      }
      let status: ToolProgress['status'] = 'running';
      if (toolCall.approval != null) {
        status = 'pending';
      } else if (toolCall.output != null) {
        status = 'completed';
      }
      progress.push({
        toolCallId: toolCall.id ?? toolCall.stepId ?? toolCall.name,
        name: toolCall.name,
        status,
      });
    }
  }
  return progress;
}

/** Strips markdown/code so a long written answer reads naturally aloud. */
export function condenseSpokenReply(text: string, maxChars = DIYA_SPOKEN_MAX_CHARS): string {
  const cleaned = String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '' || cleaned.length <= maxChars) {
    return cleaned;
  }
  const sentences = cleaned.match(/[^.!?।]+[.!?।]?/g) ?? [];
  let summary = '';
  for (const sentence of sentences) {
    const next = `${summary}${summary === '' ? '' : ' '}${sentence.trim()}`.trim();
    if (next.length > maxChars) {
      break;
    }
    summary = next;
  }
  if (summary === '') {
    const cut = cleaned.slice(0, maxChars);
    const boundary = cut.lastIndexOf(' ');
    summary = boundary > maxChars * 0.5 ? cut.slice(0, boundary) : cut;
  }
  return summary.endsWith('…') ? summary : `${summary.trimEnd()}…`;
}

export interface StreamingSpeechBufferOptions {
  /** Cap on total condensed characters emitted, matching the spoken summary cap. */
  maxChars?: number;
  /** Minimum chars before the first incomplete clause is flushed on a comma. */
  firstClauseMinChars?: number;
}

export interface StreamingSpeechBuffer {
  /** Adds a raw delta and returns any newly completed speakable pieces. */
  push: (delta: string) => string[];
  /** Closes the stream; returns only the remaining unspoken tail of `finalText`. */
  finish: (finalText: string) => string[];
  /** True once any non-empty delta was pushed. */
  hasInput: () => boolean;
  reset: () => void;
}

const SENTENCE_CHUNK_RE = /^[^.!?…।॥]+[.!?…।॥]+["')\]]*\s+/;

/**
 * Turns incremental assistant text into speakable sentences while the reply
 * streams. Complete sentences (or an early first clause) are emitted as soon
 * as they are known; `finish` reconciles the final (possibly condensed or
 * rewritten) reply so already-spoken text is never repeated.
 */
export function createStreamingSpeechBuffer(
  options: StreamingSpeechBufferOptions = {},
): StreamingSpeechBuffer {
  const maxChars = options.maxChars ?? DIYA_SPOKEN_MAX_CHARS;
  const firstClauseMinChars = options.firstClauseMinChars ?? 24;
  let pending = '';
  let spoken: string[] = [];
  let spokenChars = 0;
  let hadInput = false;
  let capped = false;

  const clean = (text: string) => condenseSpokenReply(text, Number.MAX_SAFE_INTEGER);

  const reset = () => {
    pending = '';
    spoken = [];
    spokenChars = 0;
    hadInput = false;
    capped = false;
  };

  const push = (delta: string): string[] => {
    if (!delta) {
      return [];
    }
    hadInput = true;
    if (capped) {
      return [];
    }
    pending += delta;
    // Never speak fenced code; hold an unclosed fence until it completes.
    pending = pending.replace(/```[\s\S]*?```/g, ' ');
    const fenceStart = pending.indexOf('```');
    const safe = fenceStart === -1 ? pending : pending.slice(0, fenceStart);
    const pieces: string[] = [];
    let consumed = 0;

    const emit = (raw: string): boolean => {
      const piece = clean(raw);
      if (piece === '') {
        return true;
      }
      const addition = spoken.length === 0 ? piece.length : piece.length + 1;
      if (spokenChars + addition > maxChars) {
        capped = true;
        return false;
      }
      spoken.push(piece);
      spokenChars += addition;
      pieces.push(piece);
      return true;
    };

    while (consumed < safe.length) {
      const rest = safe.slice(consumed);
      const sentence = SENTENCE_CHUNK_RE.exec(rest);
      if (sentence != null) {
        consumed += sentence[0].length;
        if (!emit(sentence[0])) {
          consumed = safe.length;
          break;
        }
        continue;
      }
      if (spoken.length === 0 && firstClauseMinChars > 0) {
        const clause = new RegExp(`^[^,;:—–\\n.!?…।॥]{${firstClauseMinChars},}[,;:—–]\\s*`).exec(
          rest,
        );
        if (clause != null) {
          consumed += clause[0].length;
          if (!emit(clause[0])) {
            consumed = safe.length;
          }
          continue;
        }
      }
      break;
    }
    const leftover = safe.slice(consumed);
    pending = fenceStart === -1 ? leftover : `${leftover}${pending.slice(fenceStart)}`;
    return pieces;
  };

  const finish = (finalText: string): string[] => {
    const final = String(finalText ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const spokenText = spoken.join(' ').trim();
    let tail = '';
    if (final !== '' && spokenText === '') {
      tail = final;
    } else if (final !== '' && (final === spokenText || final.startsWith(spokenText))) {
      tail = final.slice(spokenText.length);
    } else if (final !== '' && !spokenText.startsWith(final)) {
      // Diverged (rewrite/condense): keep only the part past the shared prefix.
      const limit = Math.min(final.length, spokenText.length);
      let i = 0;
      while (i < limit && final[i] === spokenText[i]) {
        i += 1;
      }
      let cut = i;
      if (cut < final.length && cut < spokenText.length && !/\s/.test(final[cut])) {
        const space = spokenText.lastIndexOf(' ', cut);
        cut = space > 0 ? space : 0;
      }
      tail = final.slice(cut);
    }
    tail = tail.replace(/^[\s.,;:!?…।॥-]+/, '').trim();
    return tail === '' ? [] : [tail];
  };

  return {
    push,
    finish,
    hasInput: () => hadInput,
    reset,
  };
}

const APPROVAL_APPROVE = [
  'yes',
  'yeah',
  'yep',
  'ok',
  'okay',
  'approve',
  'approved',
  'allow',
  'allowed',
  'confirm',
  'sure',
  'go ahead',
  'do it',
  'yes please',
  'हाँ',
  'हां',
  'ठीक है',
  'हो जाए',
  'जी',
  'ஆம்',
  'சரி',
  'ஒப்புக்கொள்',
  'ہاں',
  'جی',
  'ٹھیک ہے',
  'হ্যাঁ',
  'ঠিক আছে',
  'করো',
];

const APPROVAL_REJECT = [
  'no',
  'nope',
  'nah',
  'reject',
  'rejected',
  'deny',
  'denied',
  'cancel',
  'stop',
  'dont',
  'do not',
  'नहीं',
  'ना',
  'मना',
  'नहीं करो',
  'இல்லை',
  'வேண்டாம்',
  'نہیں',
  'نہ',
  'مت کرو',
  'না',
  'নেই',
  'রাখো না',
];

const UNCERTAIN_RE = /\b(not sure|unsure|maybe|later|wait|hmm)\b/;

function normalizeUtterance(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/['’]/g, '')
    .replace(/[.,!?;:"()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAscii(text: string): boolean {
  return Array.from(text).every((char) => char.charCodeAt(0) <= 0x7f);
}

function containsPhrase(haystack: string, phrase: string): boolean {
  if (phrase === '') {
    return false;
  }
  const ascii = isAscii(phrase);
  if (ascii) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|\\s)${escaped}(\\s|$)`).test(haystack);
  }
  return haystack.includes(phrase);
}

/**
 * Maps a spoken utterance to a tool-approval decision. Returns null when the
 * answer is ambiguous or contains both a yes and a no, so the bridge re-asks
 * instead of guessing (and never auto-approves).
 */
export function parseSpokenApproval(text: string): 'approve' | 'reject' | null {
  const normalized = normalizeUtterance(text);
  if (normalized === '' || UNCERTAIN_RE.test(normalized)) {
    return null;
  }
  if (['dont', 'do not', 'never'].some((phrase) => containsPhrase(normalized, phrase))) {
    return 'reject';
  }
  const approve = APPROVAL_APPROVE.some((phrase) => containsPhrase(normalized, phrase));
  const reject = APPROVAL_REJECT.some((phrase) => containsPhrase(normalized, phrase));
  if (approve && reject) {
    return null;
  }
  if (approve) {
    return 'approve';
  }
  if (reject) {
    return 'reject';
  }
  return null;
}

type PromptLanguage = DiyaSpokenLanguage;

function promptLanguage(language?: string | null): PromptLanguage {
  const code = resolveSpokenLanguage(language);
  return code === 'hi' || code === 'ta' || code === 'ur' || code === 'bn' ? code : 'en';
}

const PROMPTS: Record<
  PromptLanguage,
  {
    approval: (tools: string) => string;
    reprompt: string;
    question: (question: string) => string;
    timeout: string;
    sendFailed: string;
    handoff: (feature: string) => string;
    cannotDecide: string;
  }
> = {
  en: {
    approval: (tools) => `Allow ${tools}? Say yes to approve or no to reject.`,
    reprompt: 'Please say yes to approve or no to reject.',
    question: (question) => `Please answer: ${question}`,
    timeout: 'Sorry, that took too long. Please try again.',
    sendFailed: 'Sorry, that message could not be sent.',
    handoff: (feature) => `Open chat to use ${feature}.`,
    cannotDecide:
      'That decision is not available for this action. Please approve or reject it in chat.',
  },
  hi: {
    approval: (tools) => `${tools} की अनुमति दें? हाँ कहें या नहीं।`,
    reprompt: 'कृपया हाँ या नहीं कहें।',
    question: (question) => `कृपया जवाब दें: ${question}`,
    timeout: 'माफ़ करें, इसमें बहुत समय लग गया। कृपया फिर कोशिश करें।',
    sendFailed: 'माफ़ करें, यह संदेश नहीं भेजा जा सका।',
    handoff: (feature) => `${feature} के लिए चैट खोलें।`,
    cannotDecide:
      'इस कार्रवाई के लिए यह निर्णय उपलब्ध नहीं है। कृपया चैट में मंज़ूरी दें या अस्वीकार करें।',
  },
  ta: {
    approval: (tools) => `${tools} அனுமதிக்கவா? ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.`,
    reprompt: 'ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.',
    question: (question) => `தயவுசெய்து பதில் சொல்லுங்கள்: ${question}`,
    timeout: 'மன்னிக்கவும், அதிக நேரம் ஆனது. மீண்டும் முயற்சிக்கவும்.',
    sendFailed: 'மன்னிக்கவும், அந்த செய்தியை அனுப்ப முடியவில்லை.',
    handoff: (feature) => `${feature} பயன்படுத்த சாட் திறக்கவும்.`,
    cannotDecide: 'இந்த செயலுக்கு அந்த முடிவு இல்லை. சாட்டில் அனுமதிக்கவும் அல்லது நிராகரிக்கவும்.',
  },
  ur: {
    approval: (tools) => `${tools} کی اجازت دیں؟ ہاں یا نہیں کہیں۔`,
    reprompt: 'براہ کرم ہاں یا نہیں کہیں۔',
    question: (question) => `براہ کرم جواب دیں: ${question}`,
    timeout: 'معاف کریں، اس میں بہت وقت لگا۔ براہ کرم دوبارہ کوشش کریں۔',
    sendFailed: 'معاف کریں، یہ پیغام نہیں بھیجا جا سکا۔',
    handoff: (feature) => `${feature} استعمال کرنے کے لیے چیٹ کھولیں۔`,
    cannotDecide: 'اس عمل کے لیے یہ فیصلہ دستیاب نہیں۔ براہ کرم چیٹ میں منظوری دیں یا مسترد کریں۔',
  },
  bn: {
    approval: (tools) => `${tools} অনুমতি দেবেন? হ্যাঁ বা না বলুন।`,
    reprompt: 'অনুগ্রহ করে হ্যাঁ বা না বলুন।',
    question: (question) => `অনুগ্রহ করে উত্তর দিন: ${question}`,
    timeout: 'দুঃখিত, এতে অনেক সময় লেগেছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
    sendFailed: 'দুঃখিত, সেই বার্তাটি পাঠানো যায়নি।',
    handoff: (feature) => `${feature} ব্যবহার করতে চ্যাট খুলুন।`,
    cannotDecide:
      'এই কাজের জন্য সেই সিদ্ধান্ত পাওয়া যায় না। অনুগ্রহ করে চ্যাটে অনুমোদন বা প্রত্যাখ্যান করুন।',
  },
};

export function buildPendingActionPrompt(
  action: Agents.PendingAction,
  language?: string | null,
  opts: { question?: string } = {},
): string {
  const t = PROMPTS[promptLanguage(language)];
  if (action.payload.type === 'tool_approval') {
    const names = action.payload.action_requests
      .map((request) => request.name)
      .filter(Boolean)
      .slice(0, 3)
      .join(', ');
    return t.approval(names || 'this tool');
  }
  const question = opts.question ?? action.payload.question?.question ?? '';
  return t.question(question);
}

export function repromptApproval(language?: string | null): string {
  return PROMPTS[promptLanguage(language)].reprompt;
}

export function timeoutPrompt(language?: string | null): string {
  return PROMPTS[promptLanguage(language)].timeout;
}

export function sendFailedPrompt(language?: string | null): string {
  return PROMPTS[promptLanguage(language)].sendFailed;
}

export function cannotDecidePrompt(language?: string | null): string {
  return PROMPTS[promptLanguage(language)].cannotDecide;
}

export function handoffPrompt(feature: string, language?: string | null): string {
  return PROMPTS[promptLanguage(language)].handoff(feature);
}

/* ── Feature reach / handoff ─────────────────────────────────────────── */

export type VoiceFeature =
  | 'attachments'
  | 'skills'
  | 'deep-research'
  | 'workflows'
  | 'canvas'
  | 'artifacts'
  | 'mcp';

export interface VoiceFeatureHandoff {
  feature: VoiceFeature;
  /** `tool` rides chat-first tools through the chat turn; `handoff` opens a UI surface. */
  mode: 'tool' | 'handoff';
  toolId?: string;
  toolNames: string[];
  route: string;
  label: string;
  prompt: string;
}

const HANDOFF_FEATURES: ReadonlyArray<{
  feature: VoiceFeature;
  pattern: RegExp;
  route: string;
  label: string;
}> = [
  {
    feature: 'attachments',
    pattern:
      /\b(attach (a |the )?(file|photo|image|document)|upload (a |the )?(file|photo|image|document))\b/i,
    route: '/c',
    label: 'attachments',
  },
  {
    feature: 'artifacts',
    pattern: /\b(artifacts?|artifact (panel|library)|open (the )?artifact)\b/i,
    route: '/canvas',
    label: 'artifacts',
  },
  {
    feature: 'skills',
    pattern: /\b(use|enable|disable|create|manage|list) (a |my |the )?(skill|skills)\b|\$skill\b/i,
    route: '/skills',
    label: 'skills',
  },
];

const TOOL_FEATURES: ReadonlyArray<{ feature: VoiceFeature; pattern: RegExp }> = [
  { feature: 'deep-research', pattern: /\b(deep research|research report|research deeply)\b/i },
  { feature: 'workflows', pattern: /\b(workflow|automation|automate)\b/i },
  { feature: 'canvas', pattern: /\b(canvas|long[- ]form draft)\b/i },
  { feature: 'mcp', pattern: /\b(mcp|model context protocol)\b/i },
];

/**
 * Resolves voice feature intents. Chat-tool features route through the normal
 * chat turn (chat-first tools); non-tool features return an explicit handoff
 * so the UI can open the right surface instead of silently ignoring the ask.
 */
export function resolveVoiceFeatureHandoff(
  text: string,
  language?: string | null,
): VoiceFeatureHandoff | null {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '') {
    return null;
  }
  for (const entry of HANDOFF_FEATURES) {
    if (entry.pattern.test(trimmed)) {
      return {
        feature: entry.feature,
        mode: 'handoff',
        toolNames: [],
        route: entry.route,
        label: entry.label,
        prompt: handoffPrompt(entry.label, language),
      };
    }
  }
  for (const entry of TOOL_FEATURES) {
    if (!entry.pattern.test(trimmed)) {
      continue;
    }
    const intent = routeChatFirstIntent(trimmed);
    if (intent.toolId != null) {
      return {
        feature: entry.feature,
        mode: 'tool',
        toolId: intent.toolId,
        toolNames: intent.toolNames,
        route: intent.route ?? '',
        label: intent.toolId,
        prompt: '',
      };
    }
  }
  return null;
}

/* ── Session end summary ─────────────────────────────────────────────── */

export interface VoiceSessionTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface VoiceSessionSummary {
  conversationId: string | null;
  summary: string;
  actionItems: string[];
  language: string;
}

const SUMMARY_TEMPLATES: Record<PromptLanguage, (count: number) => string> = {
  en: (count) => `Voice session: ${count} exchanges.`,
  hi: (count) => `वॉइस सत्र: ${count} बातचीत।`,
  ta: (count) => `குரல் அமர்வு: ${count} உரையாடல்கள்.`,
  ur: (count) => `صوتی سیشن: ${count} گفتگو۔`,
  bn: (count) => `ভয়েস সেশন: ${count}টি আলাপ।`,
};

/**
 * Localized session-end summary and action list. Actions passed by the bridge
 * (tools/pending handoffs) come first; otherwise the user's last requests are
 * carried forward so nothing spoken is lost when moving back to chat.
 */
export function buildVoiceSessionSummary(
  turns: readonly VoiceSessionTurn[],
  opts: {
    conversationId?: string | null;
    language?: string | null;
    actions?: readonly string[];
  } = {},
): VoiceSessionSummary {
  const lang = promptLanguage(opts.language);
  const exchanges = turns.filter((turn) => turn.text.trim() !== '').length;
  const actions = (opts.actions ?? [])
    .map((action) => action.trim())
    .filter(Boolean)
    .slice(0, 5);
  const actionItems =
    actions.length > 0
      ? actions
      : turns
          .filter((turn) => turn.role === 'user' && turn.text.trim() !== '')
          .slice(-3)
          .map((turn) => turn.text.trim().slice(0, 120));
  return {
    conversationId: opts.conversationId ?? null,
    summary: SUMMARY_TEMPLATES[lang](exchanges),
    actionItems,
    language: resolveSpokenLanguage(opts.language) ?? 'en',
  };
}
