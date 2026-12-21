import { logger } from '@librechat/data-schemas';
import type {
  AudioOverviewLength,
  AudioOverviewLlmCaller,
  AudioOverviewScript,
  AudioOverviewScriptSegment,
  AudioOverviewSource,
  AudioOverviewSourceInput,
  AudioOverviewSpeaker,
  AudioOverviewStyle,
} from './types';
import { normalizeVoiceLang } from '../voice/transcript';

export const AUDIO_OVERVIEW_MAX_SOURCE_CHARS = 50000;
export const AUDIO_OVERVIEW_MAX_SOURCE_DOCUMENTS = 60;
const MAX_LLM_CONTEXT_CHARS = 14000;
const MAX_DOCUMENT_CHARS = 12000;
const DEFAULT_LLM_TIMEOUT_MS = 45000;

export const AUDIO_OVERVIEW_LENGTH_CONFIG: Record<
  AudioOverviewLength,
  {
    maxSegments: number;
    bodySegments: number;
    maxCharsPerSegment: number;
    maxTotalChars: number;
    targetWords: number;
  }
> = {
  short: {
    maxSegments: 8,
    bodySegments: 4,
    maxCharsPerSegment: 280,
    maxTotalChars: 1400,
    targetWords: 140,
  },
  medium: {
    maxSegments: 12,
    bodySegments: 8,
    maxCharsPerSegment: 360,
    maxTotalChars: 2600,
    targetWords: 280,
  },
  // Capped so even uncompressed WAV from the sidecar stays under the 16 MB
  // Mongo document limit (audio is stored alongside its metadata).
  long: {
    maxSegments: 16,
    bodySegments: 12,
    maxCharsPerSegment: 420,
    maxTotalChars: 3600,
    targetWords: 450,
  },
};

const STYLE_PROMPTS: Record<AudioOverviewStyle, string> = {
  conversational:
    'A warm, natural conversation between two curious co-hosts who riff on the material and explain it to a friend.',
  educational:
    'A clear, structured explainer where the hosts teach the listener step by step with helpful analogies.',
  news: 'A crisp, neutral news briefing that leads with the most important facts and gives context.',
  debate:
    'A respectful debate where the two hosts examine different perspectives and trade counterpoints.',
};

interface TemplatePhrases {
  introHost: (title: string) => string;
  introGuest: (title: string) => string;
  outroHost: string;
  outroGuest: string;
  leads: Record<AudioOverviewStyle, { host: string[]; guest: string[] }>;
}

const EN_LEADS: Record<AudioOverviewStyle, { host: string[]; guest: string[] }> = {
  conversational: {
    host: [
      "Here's something worth knowing.",
      "Let's move to the next point.",
      'Another important detail.',
    ],
    guest: ['That makes sense.', 'Good point.', "Here's another angle."],
  },
  educational: {
    host: ["Let's break this down.", 'Next, consider this.', 'An important detail.'],
    guest: ['To put it simply,', 'Building on that,', 'A useful way to think about it:'],
  },
  news: {
    host: ['In this update,', 'Next up,', 'Also worth noting,'],
    guest: ['For context,', 'Meanwhile,', 'Adding to that,'],
  },
  debate: {
    host: ['One perspective is this:', 'On one side,', 'Consider the case that'],
    guest: ['On the other hand,', 'A counterpoint:', 'Looking at it differently,'],
  },
};

const TEMPLATE_PHRASES: Record<string, TemplatePhrases> = {
  en: {
    introHost: (title) => `Welcome to your audio overview of ${title}.`,
    introGuest: (title) => `We're looking at the key ideas and details behind ${title}.`,
    outroHost: "That's all for this audio overview. Thanks for listening.",
    outroGuest: 'Thanks for joining us. Until next time.',
    leads: EN_LEADS,
  },
  es: {
    introHost: (title) => `Bienvenido a tu resumen en audio sobre ${title}.`,
    introGuest: (title) => `Vamos a explorar las ideas y los detalles clave de ${title}.`,
    outroHost: 'Eso es todo por este resumen en audio. Gracias por escuchar.',
    outroGuest: 'Gracias por acompañarnos. Hasta la próxima.',
    leads: {
      conversational: {
        host: ['Un punto importante:', 'A continuación:', 'Otro detalle clave:'],
        guest: ['Eso tiene sentido.', 'Buen punto.', 'Desde otro ángulo:'],
      },
      educational: {
        host: ['Un punto importante:', 'A continuación:', 'Otro detalle clave:'],
        guest: ['Eso tiene sentido.', 'Buen punto.', 'Desde otro ángulo:'],
      },
      news: {
        host: ['Un punto importante:', 'A continuación:', 'Otro detalle clave:'],
        guest: ['Eso tiene sentido.', 'Buen punto.', 'Desde otro ángulo:'],
      },
      debate: {
        host: ['Un punto importante:', 'A continuación:', 'Otro detalle clave:'],
        guest: ['Eso tiene sentido.', 'Buen punto.', 'Desde otro ángulo:'],
      },
    },
  },
  fr: {
    introHost: (title) => `Bienvenue dans votre aperçu audio de ${title}.`,
    introGuest: (title) => `Nous allons explorer les idées et les détails clés de ${title}.`,
    outroHost: "C'est tout pour cet aperçu audio. Merci de votre écoute.",
    outroGuest: 'Merci de nous avoir rejoints. À la prochaine.',
    leads: {
      conversational: {
        host: ['Un point important :', 'Passons au point suivant :', 'Autre détail clé :'],
        guest: ["C'est logique.", 'Bon point.', 'Sous un autre angle :'],
      },
      educational: {
        host: ['Un point important :', 'Passons au point suivant :', 'Autre détail clé :'],
        guest: ["C'est logique.", 'Bon point.', 'Sous un autre angle :'],
      },
      news: {
        host: ['Un point important :', 'Passons au point suivant :', 'Autre détail clé :'],
        guest: ["C'est logique.", 'Bon point.', 'Sous un autre angle :'],
      },
      debate: {
        host: ['Un point important :', 'Passons au point suivant :', 'Autre détail clé :'],
        guest: ["C'est logique.", 'Bon point.', 'Sous un autre angle :'],
      },
    },
  },
  de: {
    introHost: (title) => `Willkommen zu deinem Audio-Überblick über ${title}.`,
    introGuest: (title) => `Wir schauen uns die wichtigsten Ideen und Details zu ${title} an.`,
    outroHost: 'Das war der Audio-Überblick. Danke fürs Zuhören.',
    outroGuest: 'Danke, dass du dabei warst. Bis zum nächsten Mal.',
    leads: {
      conversational: {
        host: [
          'Ein wichtiger Punkt:',
          'Kommen wir zum nächsten Punkt:',
          'Ein weiteres wichtiges Detail:',
        ],
        guest: ['Das ergibt Sinn.', 'Guter Punkt.', 'Aus einem anderen Blickwinkel:'],
      },
      educational: {
        host: [
          'Ein wichtiger Punkt:',
          'Kommen wir zum nächsten Punkt:',
          'Ein weiteres wichtiges Detail:',
        ],
        guest: ['Das ergibt Sinn.', 'Guter Punkt.', 'Aus einem anderen Blickwinkel:'],
      },
      news: {
        host: [
          'Ein wichtiger Punkt:',
          'Kommen wir zum nächsten Punkt:',
          'Ein weiteres wichtiges Detail:',
        ],
        guest: ['Das ergibt Sinn.', 'Guter Punkt.', 'Aus einem anderen Blickwinkel:'],
      },
      debate: {
        host: [
          'Ein wichtiger Punkt:',
          'Kommen wir zum nächsten Punkt:',
          'Ein weiteres wichtiges Detail:',
        ],
        guest: ['Das ergibt Sinn.', 'Guter Punkt.', 'Aus einem anderen Blickwinkel:'],
      },
    },
  },
  pt: {
    introHost: (title) => `Bem-vindo à sua visão geral em áudio sobre ${title}.`,
    introGuest: (title) => `Vamos explorar as ideias e os detalhes principais de ${title}.`,
    outroHost: 'Isso é tudo para esta visão geral em áudio. Obrigado por ouvir.',
    outroGuest: 'Obrigado por nos acompanhar. Até a próxima.',
    leads: {
      conversational: {
        host: ['Um ponto importante:', 'A seguir:', 'Outro detalhe importante:'],
        guest: ['Isso faz sentido.', 'Bom ponto.', 'Sob outra perspectiva:'],
      },
      educational: {
        host: ['Um ponto importante:', 'A seguir:', 'Outro detalhe importante:'],
        guest: ['Isso faz sentido.', 'Bom ponto.', 'Sob outra perspectiva:'],
      },
      news: {
        host: ['Um ponto importante:', 'A seguir:', 'Outro detalhe importante:'],
        guest: ['Isso faz sentido.', 'Bom ponto.', 'Sob outra perspectiva:'],
      },
      debate: {
        host: ['Um ponto importante:', 'A seguir:', 'Outro detalhe importante:'],
        guest: ['Isso faz sentido.', 'Bom ponto.', 'Sob outra perspectiva:'],
      },
    },
  },
  hi: {
    introHost: (title) => `${title} के आपके ऑडियो ओवरव्यू में स्वागत है।`,
    introGuest: (title) => `आइए ${title} के मुख्य विचारों और विवरणों को समझते हैं।`,
    outroHost: 'इस ऑडियो ओवरव्यू के लिए बस इतना ही। सुनने के लिए धन्यवाद।',
    outroGuest: 'हमारे साथ जुड़ने के लिए धन्यवाद। अगली बार मिलते हैं।',
    leads: {
      conversational: {
        host: ['एक महत्वपूर्ण बात:', 'अगला बिंदु:', 'एक और ज़रूरी विवरण:'],
        guest: ['यह समझ में आता है।', 'अच्छी बात है।', 'दूसरे नज़रिए से:'],
      },
      educational: {
        host: ['एक महत्वपूर्ण बात:', 'अगला बिंदु:', 'एक और ज़रूरी विवरण:'],
        guest: ['यह समझ में आता है।', 'अच्छी बात है।', 'दूसरे नज़रिए से:'],
      },
      news: {
        host: ['एक महत्वपूर्ण बात:', 'अगला बिंदु:', 'एक और ज़रूरी विवरण:'],
        guest: ['यह समझ में आता है।', 'अच्छी बात है।', 'दूसरे नज़रिए से:'],
      },
      debate: {
        host: ['एक महत्वपूर्ण बात:', 'अगला बिंदु:', 'एक और ज़रूरी विवरण:'],
        guest: ['यह समझ में आता है।', 'अच्छी बात है।', 'दूसरे नज़रिए से:'],
      },
    },
  },
};

export interface AudioOverviewLlmOptions {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  maxTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * OpenAI-compatible chat-completions caller for the podcast script. Mirrors
 * the Deep Research provider: absent configuration throws and the script
 * generator falls back to its deterministic template.
 */
export function createAudioOverviewLlm(options: AudioOverviewLlmOptions): AudioOverviewLlmCaller {
  const { baseUrl, apiKey, model, fetchImpl } = options;
  const maxTokens = options.maxTokens ?? 2600;
  const timeoutMs = options.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;

  return {
    complete: async (prompt, signal) => {
      if (!baseUrl?.trim() || !apiKey?.trim() || !model) {
        throw new Error('Audio overview model is not configured');
      }
      const endpoint = `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;
      const timeout = AbortSignal.timeout(timeoutMs);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const doFetch = fetchImpl ?? globalThis.fetch;
      const response = await doFetch(endpoint, {
        method: 'POST',
        signal: requestSignal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content:
                'You write engaging two-host podcast scripts from source material. Return only valid JSON.',
            },
            { role: 'user', content: prompt },
          ],
          temperature: 0.6,
          max_tokens: maxTokens,
        }),
      });
      if (!response.ok) {
        throw new Error(`Audio overview LLM request failed (${response.status})`);
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = payload?.choices?.[0]?.message?.content;
      return typeof content === 'string' ? content : '';
    },
  };
}

function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const slice = text.slice(0, max);
  const lastSpace = slice.lastIndexOf(' ');
  return `${lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice}…`;
}

export function sanitizeAudioOverviewTitle(value: unknown, fallback = 'Audio overview'): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  const chosen = text || fallback;
  return chosen.length > 200 ? `${chosen.slice(0, 199).trim()}…` : chosen;
}

function normalizeStyle(value: unknown): AudioOverviewStyle {
  return value === 'educational' || value === 'news' || value === 'debate'
    ? value
    : 'conversational';
}

function normalizeLength(value: unknown): AudioOverviewLength {
  return value === 'short' || value === 'long' ? value : 'medium';
}

export function normalizeAudioOverviewLanguage(value: unknown): string | null {
  const normalized = normalizeVoiceLang(value);
  if (normalized) {
    return normalized;
  }
  if (value == null || value === '') {
    return 'en';
  }
  return null;
}

export function cleanAudioOverviewText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>#~|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function chunkText(text: string, maxLen: number): string[] {
  const chunks: string[] = [];
  let remaining = text.trim();
  while (remaining.length > maxLen) {
    let cut = remaining.lastIndexOf(' ', maxLen);
    if (cut < maxLen * 0.5) {
      cut = maxLen;
    }
    const chunk = remaining.slice(0, cut).trim();
    if (chunk) {
      chunks.push(chunk);
    }
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) {
    chunks.push(remaining);
  }
  return chunks;
}

export function splitAudioOverviewSentences(text: string): string[] {
  const clean = cleanAudioOverviewText(text);
  if (!clean) {
    return [];
  }
  const raw = clean
    .split(/(?<=[.!?。！？।])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const part of raw) {
    if (part.length <= 320) {
      out.push(part);
    } else {
      out.push(...chunkText(part, 220));
    }
  }
  return out.filter((sentence) => sentence.length >= 8);
}

export interface NormalizedAudioOverviewSource {
  title: string;
  documents: Array<{ id: string; title: string; text: string; url?: string }>;
  sources: AudioOverviewSource[];
}

/**
 * Bounds the source before it reaches an LLM or the template: document count,
 * per-document size and total characters all have hard ceilings so a giant
 * conversation cannot blow up a request.
 */
export function normalizeAudioOverviewSource(
  source: AudioOverviewSourceInput,
): NormalizedAudioOverviewSource {
  const documents: NormalizedAudioOverviewSource['documents'] = [];
  let total = 0;
  for (const doc of (source.documents ?? []).slice(0, AUDIO_OVERVIEW_MAX_SOURCE_DOCUMENTS)) {
    const text = cleanAudioOverviewText(typeof doc?.text === 'string' ? doc.text : '');
    if (!text) {
      continue;
    }
    const remaining = AUDIO_OVERVIEW_MAX_SOURCE_CHARS - total;
    if (remaining <= 0) {
      break;
    }
    const bounded = truncate(text, Math.min(MAX_DOCUMENT_CHARS, remaining));
    const id = `s${documents.length + 1}`;
    const title = sanitizeAudioOverviewTitle(doc.title, `Source ${documents.length + 1}`);
    documents.push({ id, title, text: bounded, ...(doc.url ? { url: doc.url } : {}) });
    total += bounded.length;
  }
  const title = sanitizeAudioOverviewTitle(source.title, 'Audio overview');
  const sources = documents.map((doc) => ({
    id: doc.id,
    title: doc.title,
    snippet: truncate(doc.text, 240),
    ...(doc.url ? { url: doc.url } : {}),
  }));
  return { title, documents, sources };
}

interface SentenceEntry {
  text: string;
  sourceId: string;
}

function collectSentenceEntries(
  documents: NormalizedAudioOverviewSource['documents'],
): SentenceEntry[] {
  const seen = new Set<string>();
  const entries: SentenceEntry[] = [];
  for (const doc of documents) {
    for (const sentence of splitAudioOverviewSentences(doc.text)) {
      const key = sentence.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      entries.push({ text: sentence, sourceId: doc.id });
    }
  }
  if (entries.length === 0 && documents.length > 0) {
    for (const doc of documents) {
      for (const chunk of chunkText(doc.text, 200)) {
        entries.push({ text: chunk, sourceId: doc.id });
      }
    }
  }
  return entries;
}

function pickEvenly<T>(items: T[], count: number): T[] {
  if (items.length <= count) {
    return items.slice();
  }
  const picked: T[] = [];
  const step = items.length / count;
  for (let i = 0; i < count; i += 1) {
    picked.push(items[Math.floor(i * step)]);
  }
  return picked;
}

function capSegmentText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  const slice = trimmed.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxChars * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trim()}…`;
}

export function buildTemplateAudioOverviewScript(input: {
  source: AudioOverviewSourceInput;
  style?: AudioOverviewStyle;
  length?: AudioOverviewLength;
  language?: string;
  title?: string;
}): AudioOverviewScript {
  const normalized = normalizeAudioOverviewSource(input.source);
  const style = normalizeStyle(input.style);
  const length = normalizeLength(input.length);
  const language = normalizeAudioOverviewLanguage(input.language) ?? 'en';
  const config = AUDIO_OVERVIEW_LENGTH_CONFIG[length];
  const phrases = TEMPLATE_PHRASES[language] ?? TEMPLATE_PHRASES.en;
  const leads = phrases.leads[style] ?? phrases.leads.conversational;
  const title = sanitizeAudioOverviewTitle(input.title || normalized.title);

  const entries = collectSentenceEntries(normalized.documents);
  const selected = pickEvenly(entries, config.bodySegments);

  const segments: AudioOverviewScriptSegment[] = [];
  const firstSource = normalized.sources[0]?.id;
  segments.push({
    speaker: 'host',
    text: capSegmentText(phrases.introHost(title), config.maxCharsPerSegment),
    ...(firstSource ? { citations: [firstSource] } : {}),
  });
  segments.push({
    speaker: 'guest',
    text: capSegmentText(phrases.introGuest(title), config.maxCharsPerSegment),
    ...(firstSource ? { citations: [firstSource] } : {}),
  });

  selected.forEach((entry, index) => {
    const speaker: AudioOverviewSpeaker = index % 2 === 0 ? 'host' : 'guest';
    const pool = speaker === 'host' ? leads.host : leads.guest;
    const lead = pool[index % pool.length];
    segments.push({
      speaker,
      text: capSegmentText(`${lead} ${entry.text}`, config.maxCharsPerSegment),
      citations: [entry.sourceId],
    });
  });

  segments.push({
    speaker: 'host',
    text: capSegmentText(phrases.outroHost, config.maxCharsPerSegment),
  });
  segments.push({
    speaker: 'guest',
    text: capSegmentText(phrases.outroGuest, config.maxCharsPerSegment),
  });

  return {
    title,
    description: capSegmentText(`${title} — a ${style} audio overview in ${language}.`, 300),
    segments: segments.slice(0, config.maxSegments),
    sources: normalized.sources,
    engine: 'template',
    language,
    style,
    length,
  };
}

function buildLlmPrompt(input: {
  source: AudioOverviewSourceInput;
  normalized: NormalizedAudioOverviewSource;
  style: AudioOverviewStyle;
  length: AudioOverviewLength;
  language: string;
  title: string;
}): string {
  const { normalized, style, length, language, title } = input;
  const config = AUDIO_OVERVIEW_LENGTH_CONFIG[length];
  let context = '';
  for (const doc of normalized.documents) {
    const block = `[${doc.id}] ${doc.title}: ${doc.text}`;
    if (context.length + block.length > MAX_LLM_CONTEXT_CHARS) {
      const remaining = MAX_LLM_CONTEXT_CHARS - context.length;
      if (remaining > 200) {
        context += `${block.slice(0, remaining)}\n`;
      }
      break;
    }
    context += `${block}\n`;
  }
  const sourceList = normalized.sources.map((s) => `${s.id}: ${s.title}`).join('\n');
  return [
    `Create a two-voice audio overview (podcast) titled "${title}".`,
    `Style: ${style} — ${STYLE_PROMPTS[style]}`,
    `Length: ${length}. At most ${config.maxSegments} segments and about ${config.targetWords} words total.`,
    `Language: write every word of the title, description and dialogue in the language with code "${language}".`,
    'Speakers: exactly two, "host" and "guest". Alternate naturally; both must speak.',
    'Ground every claim in the source material below. Do not invent facts.',
    'Citations: each segment may include a "citations" array containing only source ids from this list:',
    sourceList || '(none)',
    '',
    'Return ONLY a JSON object with this shape (no markdown, no commentary):',
    '{"title":"...","description":"...","segments":[{"speaker":"host","text":"...","citations":["s1"]}]}',
    '',
    'Source material:',
    context.trim(),
  ].join('\n');
}

function resolveLlmSpeaker(value: unknown, index: number): AudioOverviewSpeaker {
  if (value === 'guest') {
    return 'guest';
  }
  if (value === 'host') {
    return 'host';
  }
  return index % 2 === 0 ? 'host' : 'guest';
}

function normalizeCitations(value: unknown, allowedIds: Set<string>): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && allowedIds.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
      if (out.length >= 5) {
        break;
      }
    }
  }
  return out.length > 0 ? out : undefined;
}

function extractJsonObject(raw: string): unknown {
  const stripped = raw.replace(/```(?:json)?/gi, '').trim();
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(stripped.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Validates an LLM reply into a bounded two-voice script. Returns null when the
 * reply is unusable so the caller can fall back to the template.
 */
export function parseAudioOverviewLlmScript(
  raw: string,
  options: {
    sources: AudioOverviewSource[];
    fallbackTitle: string;
    style: AudioOverviewStyle;
    length: AudioOverviewLength;
    language: string;
  },
): AudioOverviewScript | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200000) {
    return null;
  }
  const parsed = extractJsonObject(raw) as {
    title?: unknown;
    description?: unknown;
    segments?: unknown;
  } | null;
  if (!parsed || !Array.isArray(parsed.segments)) {
    return null;
  }
  const config = AUDIO_OVERVIEW_LENGTH_CONFIG[options.length];
  const allowedIds = new Set(options.sources.map((source) => source.id));
  const segments: AudioOverviewScriptSegment[] = [];
  let totalChars = 0;

  for (const item of parsed.segments) {
    if (!item || typeof item !== 'object' || segments.length >= config.maxSegments) {
      continue;
    }
    const record = item as { speaker?: unknown; text?: unknown; citations?: unknown };
    const text = cleanAudioOverviewText(typeof record.text === 'string' ? record.text : '');
    if (!text) {
      continue;
    }
    const bounded = capSegmentText(text, config.maxCharsPerSegment);
    if (totalChars + bounded.length > config.maxTotalChars && segments.length >= 2) {
      break;
    }
    const speaker = resolveLlmSpeaker(record.speaker, segments.length);
    const citations = normalizeCitations(record.citations, allowedIds);
    segments.push({
      speaker,
      text: bounded,
      ...(citations ? { citations } : {}),
    });
    totalChars += bounded.length;
  }

  if (segments.length < 2) {
    return null;
  }

  const speakers = new Set(segments.map((segment) => segment.speaker));
  if (speakers.size < 2) {
    segments.forEach((segment, index) => {
      segment.speaker = index % 2 === 0 ? 'host' : 'guest';
    });
  }

  const title = sanitizeAudioOverviewTitle(parsed.title, options.fallbackTitle);
  const description =
    typeof parsed.description === 'string'
      ? capSegmentText(cleanAudioOverviewText(parsed.description), 300)
      : `${title} — a ${options.style} audio overview.`;

  return {
    title,
    description,
    segments,
    sources: options.sources,
    engine: 'llm',
    language: options.language,
    style: options.style,
    length: options.length,
  };
}

export interface GenerateAudioOverviewScriptInput {
  source: AudioOverviewSourceInput;
  style?: AudioOverviewStyle;
  length?: AudioOverviewLength;
  language?: string;
  title?: string;
}

export interface GenerateAudioOverviewScriptDeps {
  llm?: AudioOverviewLlmCaller;
  llmTimeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Generates the two-voice script from source material. Uses the injected LLM
 * when available and valid, and always degrades to the deterministic template
 * so creation never fails just because the model is down or unconfigured.
 */
export async function generateAudioOverviewScript(
  input: GenerateAudioOverviewScriptInput,
  deps: GenerateAudioOverviewScriptDeps = {},
): Promise<AudioOverviewScript> {
  const style = normalizeStyle(input.style);
  const length = normalizeLength(input.length);
  const language = normalizeAudioOverviewLanguage(input.language) ?? 'en';
  const normalized = normalizeAudioOverviewSource(input.source);
  if (normalized.documents.length === 0) {
    throw new Error('Source material is empty');
  }
  const title = sanitizeAudioOverviewTitle(input.title || normalized.title);
  const buildTemplate = () =>
    buildTemplateAudioOverviewScript({
      source: input.source,
      style,
      length,
      language,
      title,
    });

  if (!deps.llm) {
    return buildTemplate();
  }

  try {
    const prompt = buildLlmPrompt({
      source: input.source,
      normalized,
      style,
      length,
      language,
      title,
    });
    const raw = await callLlmWithTimeout(deps.llm, prompt, deps.llmTimeoutMs, deps.signal);
    const parsed = parseAudioOverviewLlmScript(raw, {
      sources: normalized.sources,
      fallbackTitle: title,
      style,
      length,
      language,
    });
    if (parsed) {
      return parsed;
    }
    logger.warn('[audioOverview] LLM returned an unusable script, using template');
  } catch (error) {
    logger.warn(
      `[audioOverview] LLM script failed, using template: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  return buildTemplate();
}

async function callLlmWithTimeout(
  llm: AudioOverviewLlmCaller,
  prompt: string,
  timeoutMs: number | undefined,
  externalSignal: AbortSignal | undefined,
): Promise<string> {
  const timeout = AbortSignal.timeout(timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS);
  const signal = externalSignal ? AbortSignal.any([externalSignal, timeout]) : timeout;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const race = new Promise<never>((_resolve, reject) => {
    const onAbort = () => reject(new Error('Audio overview script generation timed out'));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(
      () => {
        // AbortSignal.timeout handles the caller signal; this guards a mock that ignores it.
        onAbort();
      },
      (timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS) + 100,
    );
  });
  try {
    return await Promise.race([llm.complete(prompt, signal), race]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
