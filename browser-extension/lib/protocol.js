/**
 * Message types, context formatting and response parsing shared by the
 * extension UI and the background service worker. Pure functions only.
 */

export const MSG = {
  PING: 'BAANZON_PING',
  GET_CONTEXT: 'BAANZON_GET_CONTEXT',
  GET_TAB_CONTEXT: 'BAANZON_GET_TAB_CONTEXT',
  LIST_MODELS: 'BAANZON_LIST_MODELS',
  OPEN_SIDE_PANEL: 'BAANZON_OPEN_SIDE_PANEL',
  OPEN_OPTIONS: 'BAANZON_OPEN_OPTIONS',
  CHAT_START: 'BAANZON_CHAT_START',
  CHAT_DELTA: 'BAANZON_CHAT_DELTA',
  CHAT_DONE: 'BAANZON_CHAT_DONE',
  CHAT_ERROR: 'BAANZON_CHAT_ERROR',
};

export const PORT_NAME = 'baanzon-chat';

export const LIMITS = {
  title: 300,
  url: 2048,
  selection: 8000,
  description: 500,
  question: 8000,
};

export const SYSTEM_PROMPT =
  'You are Baanzon, a helpful AI assistant. When page context is provided, ground your answer in it and say so when the context does not contain the answer.';

export const QUICK_PROMPTS = [
  {
    id: 'summarize',
    label: 'Summarize page',
    prompt: 'Summarize this page in a few clear bullet points.',
    needsPage: true,
  },
  {
    id: 'keypoints',
    label: 'Key takeaways',
    prompt: 'What are the most important takeaways from this page?',
    needsPage: true,
  },
  {
    id: 'explain-selection',
    label: 'Explain selection',
    prompt: 'Explain the selected text in simple terms.',
    needsSelection: true,
  },
  {
    id: 'ask-page',
    label: 'Ask this page',
    prompt: 'What questions should I ask about this page?',
    needsPage: true,
  },
];

export function truncate(value, max) {
  const text = String(value ?? '').replace(/\s+$/, '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Normalizes a raw page context object and drops anything unsafe or oversized. */
export function sanitizePageContext(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  let url = '';
  const rawUrl = typeof source.url === 'string' ? source.url.trim() : '';
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        url = truncate(parsed.href, LIMITS.url);
      }
    } catch {
      url = '';
    }
  }
  return {
    title: truncate(source.title, LIMITS.title).trim(),
    url,
    selection: truncate(source.selection, LIMITS.selection).trim(),
    description: truncate(source.description, LIMITS.description).trim(),
  };
}

export function hasPageContext(context) {
  if (!context || typeof context !== 'object') {
    return false;
  }
  return Boolean(context.title || context.url || context.selection);
}

/** Human-readable page context block appended to the user's question. */
export function formatPageContext(rawContext) {
  const context = sanitizePageContext(rawContext);
  if (!hasPageContext(context)) {
    return '';
  }
  const lines = ['Page context:'];
  if (context.title) {
    lines.push(`Title: ${context.title}`);
  }
  if (context.url) {
    lines.push(`URL: ${context.url}`);
  }
  if (context.description) {
    lines.push(`Description: ${context.description}`);
  }
  if (context.selection) {
    lines.push('Selected text:', context.selection);
  }
  return lines.join('\n');
}

export function composeTextWithContext(question, context) {
  const text = truncate(question, LIMITS.question).trim();
  const block = formatPageContext(context);
  if (!block) {
    return text;
  }
  return `${block}\n\nQuestion: ${text}`;
}

function isImageDataUrl(value) {
  return typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

/**
 * Builds the OpenAI-compatible user message. A screenshot is attached as an
 * image content part only when it is a valid image data URL; otherwise the
 * message stays a plain string.
 */
export function buildUserMessage(question, context, options = {}) {
  const text = composeTextWithContext(question, context);
  const screenshot = options.screenshotDataUrl;
  if (screenshot && isImageDataUrl(screenshot)) {
    return {
      role: 'user',
      content: [
        { type: 'text', text },
        { type: 'image_url', image_url: { url: screenshot } },
      ],
    };
  }
  return { role: 'user', content: text };
}

/** History is text-only: screenshots are sent once with the turn that attached them. */
export function buildRequestMessages(history, question, context, options = {}) {
  const prior = Array.isArray(history)
    ? history
        .filter(
          (item) =>
            item &&
            (item.role === 'user' || item.role === 'assistant') &&
            typeof item.content === 'string' &&
            item.content.trim(),
        )
        .slice(-20)
        .map((item) => ({ role: item.role, content: item.content }))
    : [];
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    ...prior,
    buildUserMessage(question, context, options),
  ];
}

/**
 * Incremental Server-Sent Events parser. Feed decoded text chunks; `onData`
 * receives each event's joined data payload.
 */
export function createSseParser(onData) {
  let buffer = '';
  let dataLines = [];

  const dispatch = () => {
    if (dataLines.length === 0) {
      return;
    }
    const payload = dataLines.join('\n');
    dataLines = [];
    onData(payload);
  };

  const processLine = (line) => {
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) {
      return;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }
    if (field === 'data') {
      dataLines.push(value);
    }
  };

  return {
    feed(chunk) {
      buffer += String(chunk ?? '');
      const lines = buffer.split(/\r\n|\r|\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    },
    end() {
      if (buffer.length > 0) {
        processLine(buffer);
        buffer = '';
      }
      dispatch();
    },
  };
}

function contentToText(content) {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        if (part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

/** Extracts assistant text from an OpenAI streaming chunk or complete response. */
export function extractAssistantText(payload) {
  if (!payload || typeof payload !== 'object') {
    return '';
  }
  const choice = Array.isArray(payload.choices) ? payload.choices[0] : undefined;
  if (!choice) {
    return '';
  }
  if (choice.delta && typeof choice.delta === 'object') {
    return contentToText(choice.delta.content);
  }
  if (choice.message && typeof choice.message === 'object') {
    return contentToText(choice.message.content);
  }
  if (typeof choice.text === 'string') {
    return choice.text;
  }
  return '';
}

/** Extracts a human-readable message from an error response body. */
export function extractErrorMessage(body, fallback) {
  if (typeof body === 'string' && body.trim()) {
    return truncate(body.trim(), 400);
  }
  if (body && typeof body === 'object') {
    const nested = body.error;
    if (typeof nested === 'string' && nested.trim()) {
      return truncate(nested.trim(), 400);
    }
    if (nested && typeof nested.message === 'string' && nested.message.trim()) {
      return truncate(nested.message.trim(), 400);
    }
    if (typeof body.message === 'string' && body.message.trim()) {
      return truncate(body.message.trim(), 400);
    }
  }
  return fallback || 'Request failed.';
}

/** Maps /api/agents/v1/models output to a compact list. */
export function parseModelsResponse(body) {
  const data = body && Array.isArray(body.data) ? body.data : [];
  return data
    .filter((item) => item && typeof item.id === 'string' && item.id)
    .map((item) => ({
      id: item.id,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : item.id,
      description: typeof item.description === 'string' ? item.description : '',
    }));
}
