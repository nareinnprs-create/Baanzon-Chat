import { logger } from '@librechat/data-schemas';
import { SCRIPT_QUESTION, isTranscriptionRequest, isUnsupportedScript } from './visionScript';

/**
 * Cloudflare Workers AI vision compat shim.
 *
 * CF's universal `/ai/v1/chat/completions` endpoint rejects every OpenAI image
 * part for llama-3.2 vision models with 400 "Unable to add image...", while the
 * native `/ai/run/{model}` endpoint accepts the same OpenAI message shape
 * (system + multi-turn + image_url parts, streaming included) and reads images
 * correctly. When an outgoing request carries an image part and targets a
 * vision-capable `@cf/` model, rewrite the URL to `/ai/run/{model}` and
 * translate the run response shape back to OpenAI chat completions (streaming
 * and not). All other requests pass through untouched.
 *
 * A conversation keeps its images in the history, so a later turn can target a
 * text-only model (a chain fallback, or the user switching to
 * `baanzon-intelligence`). Sending an image to `/ai/run/{text-model}` is a hard
 * 400 with no body, which is what users saw as "An error occurred while
 * processing the request: 400 status code (no body)" on every follow-up. Those
 * requests now drop the image parts and go through the normal endpoint.
 */
export function attachCloudflareVisionRunFetch<T extends object>(
  configOptions: T | undefined | null,
): void {
  if (!configOptions) {
    return;
  }
  const opts = configOptions as Record<string, unknown>;
  const baseURL = typeof opts.baseURL === 'string' ? opts.baseURL : '';
  if (!/\/ai\/v1\/?$/.test(baseURL)) {
    return;
  }
  opts.fetch = cloudflareVisionRunFetch as unknown as typeof opts.fetch;
}

/** Moondream is the OCR/detail fallback. It takes a native body (one image +
 *  one question) instead of OpenAI messages and only answers while streaming. */
const MOONDREAM = '@cf/moondream/moondream3.1-9B-A2B';

/**
 * The transcription contract every vision request carries.
 *
 * Probes on 2026-12-10: both working models silently converted Gujarati text
 * into Devanagari, the weakest fallback invented UI that was not in the image,
 * and moondream returned replacement characters for Indic. The instruction is
 * what stops the first two - transcribe verbatim, keep the script, refuse
 * rather than guess.
 */
const VISION_CONTRACT = [
  'When the image contains text, transcribe it exactly as written, keeping the original script and language.',
  'Never transliterate or translate text into another script unless the user explicitly asks for it.',
  'If you cannot read a script reliably, say so instead of guessing.',
  'Santali (Ol Chiki) and Meitei Mayek cannot be transcribed reliably by this model: if the text appears to be in one of those scripts, say you cannot read it instead of producing a Latin transliteration.',
  'Answer in the language the user wrote in.',
].join(' ');

/** Scripts moondream mangles; it must not be the last resort for them. Kept as
 *  ranges joined at runtime so no single literal is a character class. */
const INDIC_RANGES = [
  '\\u0900-\\u097F',
  '\\u0980-\\u09FF',
  '\\u0A00-\\u0A7F',
  '\\u0A80-\\u0AFF',
  '\\u0B00-\\u0B7F',
  '\\u0B80-\\u0BFF',
  '\\u0C00-\\u0C7F',
  '\\u0C80-\\u0CFF',
  '\\u0D00-\\u0D7F',
  /** Ol Chiki (Santali) and Meitei Mayek: no available model reads them, so a
   *  request naming either must not fall through to a model that invents one. */
  '\\u1C50-\\u1C7F',
  '\\uABC0-\\uABFF',
];

// eslint-disable-next-line no-misleading-character-class -- script-block ranges, not combined glyphs
const INDIC_SCRIPT_RE = new RegExp('[' + INDIC_RANGES.join('') + ']');

/**
 * Prepends the contract as a system message. An existing system message keeps
 * its own text and gains the contract after it, so a caller's persona is not
 * replaced.
 */
function withVisionContract(requestBody: string): string {
  const parsed = parseBody(requestBody);
  if (!parsed || !Array.isArray(parsed.messages)) {
    return requestBody;
  }
  const messages = parsed.messages as Array<{ role?: unknown; content?: unknown }>;
  const first = messages[0];
  if (first?.role === 'system') {
    const text = typeof first.content === 'string' ? first.content : '';
    const content = text === '' ? VISION_CONTRACT : `${text}\n\n${VISION_CONTRACT}`;
    return JSON.stringify({
      ...parsed,
      messages: [{ ...first, content }, ...messages.slice(1)],
    });
  }
  return JSON.stringify({
    ...parsed,
    messages: [{ role: 'system', content: VISION_CONTRACT }, ...messages],
  });
}

/**
 * Models that actually read images. Everything else in the routing chains is
 * text-only, so an image part has to be removed before the request goes out.
 */
const VISION_MODELS = new Set([
  '@cf/meta/llama-3.2-11b-vision-instruct',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  MOONDREAM,
]);

const IMAGE_PART_TYPES = new Set(['image_url', 'input_image', 'image']);

type ChatBody = { model?: unknown; messages?: unknown } & Record<string, unknown>;

function parseBody(requestBody: string): ChatBody | null {
  try {
    const parsed = JSON.parse(requestBody) as unknown;
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    return parsed as ChatBody;
  } catch {
    return null;
  }
}

/** Extracts the `@cf/` model id only when the body actually carries an image part. */
function extractVisionModel(requestBody: string): string | null {
  const parsed = parseBody(requestBody);
  if (!parsed) {
    return null;
  }
  const model = typeof parsed.model === 'string' ? parsed.model : '';
  if (!model.startsWith('@cf/') || !Array.isArray(parsed.messages)) {
    return null;
  }
  const hasImage = parsed.messages.some(
    (message) =>
      Array.isArray((message as { content?: unknown })?.content) &&
      ((message as { content: unknown[] }).content as unknown[]).some(
        (part) => (part as { type?: unknown })?.type === 'image_url',
      ),
  );
  return hasImage ? model : null;
}

/**
 * Removes image parts from every message, replacing a message that held only an
 * image with a short text note. Returns `null` when there was nothing to strip,
 * so the caller can pass the original request through untouched.
 */
function stripImageParts(requestBody: string): string | null {
  const parsed = parseBody(requestBody);
  if (!parsed || !Array.isArray(parsed.messages)) {
    return null;
  }
  let removed = false;
  const messages = parsed.messages.map((message) => {
    const record = message as { content?: unknown };
    if (!Array.isArray(record?.content)) {
      return message;
    }
    const content = (record.content as unknown[]).filter((part) => {
      const type = (part as { type?: unknown })?.type;
      if (typeof type === 'string' && IMAGE_PART_TYPES.has(type)) {
        removed = true;
        return false;
      }
      return true;
    });
    if (content.length === 0) {
      return {
        ...(message as Record<string, unknown>),
        content: [{ type: 'text', text: '(image omitted: this model cannot read images)' }],
      };
    }
    return { ...(message as Record<string, unknown>), content };
  });
  return removed ? JSON.stringify({ ...parsed, messages }) : null;
}

/**
 * The last user message's text. Used to decide whether the fallback model can
 * be trusted with the request at all.
 */
/** First inline image (a data URL) in the request, or null when there is none. */
function extractImageUrl(requestBody: string): string | null {
  const parsed = parseBody(requestBody);
  if (!parsed || !Array.isArray(parsed.messages)) {
    return null;
  }
  for (const message of parsed.messages as Array<{ content?: unknown }>) {
    if (!Array.isArray(message?.content)) {
      continue;
    }
    for (const part of message.content as Array<Record<string, unknown>>) {
      const type = part?.type;
      if (typeof type !== 'string' || !IMAGE_PART_TYPES.has(type)) {
        continue;
      }
      const holder = part.image_url;
      let url: unknown;
      if (typeof holder === 'string') {
        url = holder;
      } else if (holder != null && typeof holder === 'object') {
        url = (holder as { url?: unknown }).url;
      } else {
        url = part.image;
      }
      if (typeof url === 'string' && url.startsWith('data:')) {
        return url;
      }
    }
  }
  return null;
}

/** The model that names a script reliably; the transcription models do not. */
const SCRIPT_PROBE_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';

/**
 * Names the script in an image, or null when the probe could not answer.
 * Null means "unknown, do not block": a probe failure must never turn a
 * readable document into a refusal.
 */
async function probeScript(
  imageUrl: string,
  runUrl: string,
  init: RequestInit,
): Promise<string | null> {
  const probeUrl = runUrl.replace(/\/ai\/run\/[^/]+$/, `/ai/run/${SCRIPT_PROBE_MODEL}`);
  try {
    const response = await fetch(probeUrl, {
      method: 'POST',
      headers: init.headers,
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: SCRIPT_QUESTION },
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
      }),
    });
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as {
      result?: { choices?: Array<{ message?: { content?: unknown } }>; response?: unknown };
    };
    const result = payload?.result ?? {};
    const content =
      result.choices?.[0]?.message?.content ??
      (typeof result.response === 'string' ? result.response : '');
    const text = String(content ?? '').trim();
    return text === '' ? null : text;
  } catch (error) {
    logger.warn(`[cloudflareVision] script probe failed: ${(error as Error).message}`);
    return null;
  }
}

function extractQuestionText(requestBody: string): string {
  const parsed = parseBody(requestBody);
  if (!parsed || !Array.isArray(parsed.messages)) {
    return '';
  }
  const messages = parsed.messages as Array<{ role?: unknown; content?: unknown }>;
  const texts: string[] = [];
  for (const message of messages) {
    if (message?.role !== 'user' || !Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content) {
      const record = part as { type?: unknown; text?: unknown };
      if (record?.type === 'text' && typeof record.text === 'string') {
        texts.push(record.text);
      }
    }
  }
  return texts.join('\n');
}

/**
 * Moondream takes `{ image, question }` (one image, one prompt) rather than
 * OpenAI messages. Build that from the last user message; its non-streaming
 * run envelope comes back empty, so the request always streams.
 */
function buildMoondreamBody(requestBody: string): string | null {
  const parsed = parseBody(requestBody);
  if (!parsed || !Array.isArray(parsed.messages)) {
    return null;
  }
  const messages = parsed.messages as Array<{ role?: unknown; content?: unknown }>;
  let question = '';
  let image = '';
  for (const message of messages) {
    if (!Array.isArray(message?.content)) {
      continue;
    }
    const texts: string[] = [];
    for (const part of message.content) {
      const record = part as {
        type?: unknown;
        text?: unknown;
        image_url?: { url?: unknown } | string;
      };
      if (record?.type === 'text' && typeof record.text === 'string') {
        texts.push(record.text);
      }
      if (record?.type === 'image_url') {
        const url = typeof record.image_url === 'string' ? record.image_url : record.image_url?.url;
        if (typeof url === 'string' && url !== '') {
          image = url;
        }
      }
    }
    if (message.role === 'user' && texts.length > 0) {
      question = texts.join('\n');
    }
  }
  if (!image) {
    return null;
  }
  const ask = question || "What's in this image?";
  return JSON.stringify({
    image,
    question: `${VISION_CONTRACT} ${ask}`,
    stream: true,
  });
}

const cloudflareVisionRunFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> => {
  const requestBody = typeof init?.body === 'string' ? init.body : '';
  const model = requestBody ? extractVisionModel(requestBody) : null;
  if (!model) {
    return fetch(input, init);
  }
  if (!VISION_MODELS.has(model)) {
    const textOnlyBody = stripImageParts(requestBody);
    if (textOnlyBody == null) {
      return fetch(input, init);
    }
    logger.info(`[cloudflareVision] ${model} cannot read images; sending the request without them`);
    return fetch(input, { ...init, body: textOnlyBody });
  }
  const url = String(input instanceof Request ? input.url : input);
  // model ids are path-safe by construction (^@cf/ + [a-z0-9./-]); do not
  // percent-encode - CF's run router would not decode %40 back to '@'.
  const runUrl = url.replace(/\/ai\/v1\/chat\/completions.*$/, `/ai/run/${model}`);
  if (runUrl === url) {
    return fetch(input, init);
  }
  const isMoondream = model === MOONDREAM;
  const question = extractQuestionText(requestBody);
  if (!isMoondream && isTranscriptionRequest(question)) {
    const imageUrl = extractImageUrl(requestBody);
    if (imageUrl != null) {
      const script = await probeScript(imageUrl, runUrl, init ?? {});
      if (script != null && isUnsupportedScript(script)) {
        logger.warn(`[cloudflareVision] refused a transcription in ${script.slice(0, 40)}`);
        return new Response(
          JSON.stringify({
            error:
              'This image appears to be in a script this model cannot read (Santali/Ol Chiki or Meitei Mayek). Rather than guess, no transcription was produced.',
          }),
          { status: 422, headers: { 'content-type': 'application/json' } },
        );
      }
    }
  }
  if (isMoondream) {
    /**
     * Moondream returned replacement characters for Hindi and Tamil in the
     * 2026-12-10 probe and invented a number for the Hindi line. Refusing is
     * the honest outcome for a script it cannot read; the gateway surfaces it
     * as a failed turn instead of showing garbage.
     */
    const question = extractQuestionText(requestBody);
    if (INDIC_SCRIPT_RE.test(question)) {
      logger.warn('[cloudflareVision] moondream refused an Indic transcription request');
      return new Response(
        JSON.stringify({
          error: 'This image contains text this model cannot read reliably.',
        }),
        { status: 422, headers: { 'content-type': 'application/json' } },
      );
    }
  }
  const body = isMoondream ? buildMoondreamBody(requestBody) : withVisionContract(requestBody);
  if (body == null) {
    return fetch(input, init);
  }
  logger.info(`[cloudflareVision] Routing image request for ${model} to /ai/run`);
  const response = await fetch(runUrl, { ...init, body });
  if (!response.ok) {
    return response;
  }
  if (isMoondream) {
    return translateRunStream(response, model, true);
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream')) {
    return translateRunStream(response, model, false);
  }
  return translateRunCompletion(response, model);
};

function asResponse(response: Response, body: string): Response {
  return new Response(body, {
    status: response.status,
    headers: {
      'content-type': response.headers.get('content-type') ?? 'application/json',
    },
  });
}

type RunResult = {
  response?: unknown;
  usage?: unknown;
  finish_reason?: unknown;
  chunk?: { answer?: unknown };
  choices?: Array<{
    message?: { content?: unknown };
    finish_reason?: unknown;
  }>;
};

/** Both run shapes seen on this account: llama-3.2 answers in `result.response`,
 *  llama-4-scout and mistral in `result.choices[0].message.content`. Moondream
 *  answers in `result.chunk.answer`. */
function readCompletion(result: RunResult): { content: string; finishReason: string } | null {
  const choice = result.choices?.[0];
  const messageContent = choice?.message?.content;
  let content: string | null = null;
  if (typeof result.response === 'string') {
    content = result.response;
  } else if (typeof messageContent === 'string') {
    content = messageContent;
  } else if (typeof result.chunk?.answer === 'string') {
    content = result.chunk.answer;
  }
  if (content == null) {
    return null;
  }
  let finishReason = 'stop';
  if (typeof choice?.finish_reason === 'string' && choice.finish_reason !== '') {
    finishReason = choice.finish_reason;
  } else if (typeof result.finish_reason === 'string' && result.finish_reason !== '') {
    finishReason = result.finish_reason;
  }
  return { content, finishReason };
}

async function translateRunCompletion(response: Response, model: string): Promise<Response> {
  const text = await response.text();
  let parsed: { result?: RunResult };
  try {
    parsed = JSON.parse(text);
  } catch {
    return asResponse(response, text);
  }
  const result = parsed?.result;
  const completionText = result ? readCompletion(result) : null;
  if (!result || !completionText) {
    return asResponse(response, text);
  }
  const completion = {
    id: `cf-run-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: completionText.content },
        finish_reason: completionText.finishReason,
      },
    ],
    ...(result.usage != null ? { usage: result.usage } : {}),
  };
  return new Response(JSON.stringify(completion), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

type StreamEvent = {
  response?: unknown;
  usage?: unknown;
  chunk?: { answer?: unknown };
  choices?: Array<{ delta?: { content?: unknown } }>;
};

function translateRunStream(response: Response, model: string, moondream = false): Response {
  const id = `cf-run-${Date.now()}`;
  const created = Math.floor(Date.now() / 1000);
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  /** Moondream repeats the whole answer on every chunk; track what was sent. */
  let moondreamAnswer = '';

  const emit = (controller: TransformStreamDefaultController<Uint8Array>, evt: unknown): void => {
    const event = evt as StreamEvent;
    let content = '';
    if (moondream) {
      const answer = typeof event.chunk?.answer === 'string' ? event.chunk.answer : '';
      if (answer.length > moondreamAnswer.length) {
        content = answer.startsWith(moondreamAnswer)
          ? answer.slice(moondreamAnswer.length)
          : answer;
        moondreamAnswer = answer;
      }
    } else if (typeof event.response === 'string') {
      content = event.response;
    } else {
      const delta = event.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') {
        content = delta;
      }
    }
    const chunk: Record<string, unknown> = {
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: { content }, finish_reason: null }],
    };
    const usage = event.usage;
    if (
      usage != null &&
      typeof usage === 'object' &&
      (usage as { completion_tokens?: unknown }).completion_tokens != null
    ) {
      chunk.usage = usage;
    }
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
  };

  const handleLine = (
    controller: TransformStreamDefaultController<Uint8Array>,
    line: string,
  ): void => {
    if (!line.startsWith('data:')) {
      return;
    }
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') {
      return;
    }
    try {
      emit(controller, JSON.parse(payload));
    } catch {
      // skip malformed SSE line
    }
  };

  const stream = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        handleLine(controller, buffer.slice(0, nl).trim());
        buffer = buffer.slice(nl + 1);
        nl = buffer.indexOf('\n');
      }
    },
    flush(controller) {
      handleLine(controller, buffer.trim());
      // the run endpoint's SSE has no [DONE] terminator; add it
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
    },
  });

  return new Response(response.body?.pipeThrough(stream) ?? null, {
    status: response.status,
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
    },
  });
}
