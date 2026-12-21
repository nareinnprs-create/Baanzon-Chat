export const MAX_SOURCE_TEXT_LENGTH = 30000;
export const MAX_TOPIC_LENGTH = 500;
export const STUDY_MAX_TITLE_LENGTH = 200;

const STOP_WORDS = new Set([
  'about',
  'above',
  'after',
  'again',
  'against',
  'also',
  'among',
  'another',
  'because',
  'been',
  'before',
  'being',
  'between',
  'both',
  'cannot',
  'could',
  'does',
  'doing',
  'down',
  'during',
  'each',
  'from',
  'further',
  'have',
  'having',
  'here',
  'herself',
  'himself',
  'into',
  'itself',
  'just',
  'more',
  'most',
  'myself',
  'only',
  'other',
  'ourselves',
  'over',
  'same',
  'should',
  'some',
  'such',
  'than',
  'that',
  'their',
  'theirs',
  'them',
  'themselves',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'under',
  'until',
  'very',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'whom',
  'with',
  'would',
  'your',
  'yours',
  'yourself',
  'yourselves',
  'will',
  'shall',
  'must',
  'might',
  'there',
  'these',
  'those',
  'using',
  'used',
  'uses',
  'example',
  'examples',
]);

export function clampText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return trimmed.slice(0, maxLength).trimEnd();
}

/** Splits prose into sentences without pulling in a parser dependency. */
export function splitSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return [];
  }
  return normalized
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 20 && sentence.length <= 500);
}

/** Extracts distinctive lower-cased terms ordered by frequency then first appearance. */
export function extractKeyTerms(text: string, limit = 20): string[] {
  const words = text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? [];
  const counts = new Map<string, number>();
  const order = new Map<string, number>();
  words.forEach((word, index) => {
    const cleaned = word.replace(/^['-]+|['-]+$/g, '');
    if (cleaned.length < 4 || STOP_WORDS.has(cleaned)) {
      return;
    }
    counts.set(cleaned, (counts.get(cleaned) ?? 0) + 1);
    if (!order.has(cleaned)) {
      order.set(cleaned, index);
    }
  });
  return Array.from(counts.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) {
        return b[1] - a[1];
      }
      return (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0);
    })
    .slice(0, limit)
    .map(([word]) => word);
}

/** Finds the first key term present in a sentence, preferring the longest match. */
export function findTermInSentence(sentence: string, terms: string[]): string | null {
  const lower = sentence.toLowerCase();
  let best: string | null = null;
  for (const term of terms) {
    if (term.length < 4) {
      continue;
    }
    if (lower.includes(term) && (best == null || term.length > best.length)) {
      best = term;
    }
  }
  return best;
}

/** Pulls the first JSON value (object or array) out of a model reply. */
export function parseJsonFromText(raw: string): unknown {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through to bracket slicing
  }
  const candidates = [
    [trimmed.indexOf('{'), trimmed.lastIndexOf('}')],
    [trimmed.indexOf('['), trimmed.lastIndexOf(']')],
  ] as const;
  for (const [start, end] of candidates) {
    if (start === -1 || end <= start) {
      continue;
    }
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      // try the next delimiter pair
    }
  }
  return null;
}

export function titleFromTopic(topic: string): string {
  const cleaned = clampText(topic, STUDY_MAX_TITLE_LENGTH);
  if (!cleaned) {
    return 'Study set';
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function truncateForPrompt(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLength)}…`;
}
