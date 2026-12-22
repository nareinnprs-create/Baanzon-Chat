/**
 * E2: Thesis & Paper Writing Studio.
 * Pure deterministic logic: chapter normalisation, supervisor comments shape,
 * originality heuristic (self-check only, no external plagiarism database),
 * and Indian university thesis formatting.
 */

export interface ChapterInput {
  chapterNo?: unknown;
  title?: unknown;
  status?: unknown;
  content?: unknown;
  wordCount?: unknown;
  version?: unknown;
  supervisorComments?: unknown;
}

export interface ThesisChapter {
  chapterNo: number;
  title: string;
  status: string;
  content: string;
  wordCount: number;
  version: number;
}

export interface CommentInput {
  text?: unknown;
  comment?: unknown;
  author?: unknown;
  role?: unknown;
}

export interface ThesisComment {
  chapterId: string;
  text: string;
  author: string;
  role: string;
  status: string;
}

const CHAPTER_STATUSES = ['draft', 'in_progress', 'review', 'approved', 'done'];

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

export function countWords(text: string): number {
  const matches = asString(text).match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

export function normalizeChapter(input: ChapterInput, existing?: ThesisChapter): ThesisChapter {
  const chapterNoRaw = input.chapterNo ?? existing?.chapterNo ?? 1;
  const chapterNo = Number.isFinite(Number(chapterNoRaw))
    ? Math.max(1, Math.trunc(Number(chapterNoRaw)))
    : 1;
  const statusRaw = asString(input.status ?? existing?.status ?? 'draft')
    .toLowerCase()
    .replace(/\s+/g, '_');
  const status = CHAPTER_STATUSES.includes(statusRaw) ? statusRaw : 'draft';
  const content =
    input.content !== undefined ? String(input.content ?? '') : (existing?.content ?? '');
  const versionRaw = Number(input.version ?? existing?.version ?? 1);
  const version = Number.isFinite(versionRaw) ? Math.max(1, Math.trunc(versionRaw)) : 1;
  return {
    chapterNo,
    title: asString(input.title ?? existing?.title ?? `Chapter ${chapterNo}`),
    status,
    content,
    wordCount: countWords(content),
    version,
  };
}

export function normalizeChapterPatch(existing: ThesisChapter, patch: ChapterInput): ThesisChapter {
  const merged: ChapterInput = { ...existing };
  for (const key of Object.keys(patch) as Array<keyof ChapterInput>) {
    if (patch[key] !== undefined) {
      merged[key] = patch[key];
    }
  }
  const next = normalizeChapter(merged, existing);
  const contentChanged = patch.content !== undefined && patch.content !== existing.content;
  const explicitVersion = patch.version !== undefined;
  return {
    ...next,
    version: explicitVersion
      ? next.version
      : contentChanged
        ? existing.version + 1
        : existing.version,
  };
}

export function normalizeComment(input: CommentInput, chapterId: string): ThesisComment {
  const text = asString(input.text ?? input.comment);
  return {
    chapterId,
    text,
    author: asString(input.author) || 'Supervisor',
    role: asString(input.role) || 'supervisor',
    status: 'open',
  };
}

/* ------------------------------------------------------------------ */
/* Originality / plagiarism-style heuristic check                       */
/* ------------------------------------------------------------------ */

export interface OriginalityFlag {
  code: string;
  severity: 'info' | 'low' | 'medium' | 'high';
  message: string;
}

export interface RepeatedPhrase {
  phrase: string;
  count: number;
}

export interface OriginalityResult {
  disclaimer: string;
  metrics: {
    characters: number;
    words: number;
    sentences: number;
    paragraphs: number;
    uniqueWordRatio: number;
  };
  repeatedPhrases: RepeatedPhrase[];
  repeatedSentences: string[];
  citationCoverage: {
    citations: number;
    sentencesWithCitation: number;
    percentage: number;
  };
  readability: {
    fleschReadingEase: number;
    fleschKincaidGrade: number;
    avgWordsPerSentence: number;
    avgSyllablesPerWord: number;
    longSentences: number;
  };
  similarityRisk: number;
  flags: OriginalityFlag[];
}

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'this',
  'with',
  'from',
  'are',
  'was',
  'were',
  'have',
  'has',
  'had',
  'not',
  'but',
  'which',
  'their',
  'there',
  'they',
  'them',
  'into',
  'over',
  'also',
  'than',
  'then',
  'such',
  'been',
  'being',
  'will',
  'would',
  'could',
  'should',
  'about',
  'between',
  'among',
  'within',
  'these',
  'those',
  'other',
  'more',
  'most',
  'some',
  'each',
  'when',
  'where',
  'what',
  'while',
  'because',
  'through',
  'during',
  'before',
  'after',
  'above',
  'under',
  'very',
  'can',
  'may',
  'might',
  'must',
  'shall',
  'does',
  'did',
  'doing',
  'its',
  'it',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'as',
  'is',
  'be',
  'or',
  'an',
  'a',
]);

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) {
    return 0;
  }
  if (clean.length <= 3) {
    return 1;
  }
  let groups = clean.match(/[aeiouy]+/g)?.length ?? 1;
  if (clean.endsWith('e') && !clean.endsWith('le') && groups > 1) {
    groups -= 1;
  }
  return Math.max(1, groups);
}

const CITATION_PATTERN =
  /\([A-Z][^()]{0,80}?\b(?:19|20)\d{2}[a-z]?(?:;[^()]*)?\)|\[[0-9]+(?:[,\-–]\s*[0-9]+)*\]|\b[A-Z][A-Za-z-]+(?:\s+et al\.?)?\s*\((?:19|20)\d{2}[a-z]?\)/;

function splitSentences(text: string): string[] {
  return asString(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function normalizeForNgram(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length > 0);
}

export function checkOriginality(text: string): OriginalityResult {
  const source = typeof text === 'string' ? text : '';
  const trimmed = source.trim();
  const words = normalizeForNgram(trimmed);
  const sentences = splitSentences(trimmed);
  const paragraphs = trimmed
    .split(/\n\s*\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const uniqueWords = new Set(words);
  const sentenceWordCounts = sentences.map((sentence) => normalizeForNgram(sentence).length);
  const totalWords = words.length;
  const totalSentences = sentences.length;
  const syllables = words.reduce((sum, word) => sum + countSyllables(word), 0);
  const avgWordsPerSentence = totalSentences > 0 ? totalWords / totalSentences : 0;
  const avgSyllablesPerWord = totalWords > 0 ? syllables / totalWords : 0;
  const fleschReadingEase =
    totalWords > 0 && totalSentences > 0
      ? 206.835 - 1.015 * avgWordsPerSentence - 84.6 * avgSyllablesPerWord
      : 0;
  const fleschKincaidGrade =
    totalWords > 0 && totalSentences > 0
      ? 0.39 * avgWordsPerSentence + 11.8 * avgSyllablesPerWord - 15.59
      : 0;
  const longSentences = sentenceWordCounts.filter((count) => count > 30).length;

  // Repeated 4-word phrases (excluding all-stopword shingles).
  const phraseCounts = new Map<string, number>();
  for (let i = 0; i + 4 <= words.length; i += 1) {
    const gram = words.slice(i, i + 4);
    if (gram.every((word) => STOPWORDS.has(word))) {
      continue;
    }
    const phrase = gram.join(' ');
    phraseCounts.set(phrase, (phraseCounts.get(phrase) ?? 0) + 1);
  }
  const repeatedPhrases: RepeatedPhrase[] = Array.from(phraseCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([phrase, count]) => ({ phrase, count }))
    .sort(
      (a, b) =>
        b.count - a.count || b.phrase.length - a.phrase.length || a.phrase.localeCompare(b.phrase),
    )
    .slice(0, 10);

  const sentenceCounts = new Map<string, number>();
  for (const sentence of sentences) {
    const normalized = normalizeForNgram(sentence).join(' ');
    if (normalized.length > 0) {
      sentenceCounts.set(normalized, (sentenceCounts.get(normalized) ?? 0) + 1);
    }
  }
  const repeatedSentences = Array.from(sentenceCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([sentence]) => sentence)
    .slice(0, 10);

  let sentencesWithCitation = 0;
  let citationMatches = 0;
  for (const sentence of sentences) {
    const matches = sentence.match(new RegExp(CITATION_PATTERN.source, 'g'));
    if (matches && matches.length > 0) {
      sentencesWithCitation += 1;
      citationMatches += matches.length;
    }
  }
  const citationPercentage =
    totalSentences > 0 ? round((sentencesWithCitation / totalSentences) * 100, 1) : 0;

  let similarityRisk = 0;
  const repeatedOccurrences = repeatedPhrases.reduce((sum, item) => sum + (item.count - 1), 0);
  similarityRisk += Math.min(40, repeatedOccurrences * 4);
  similarityRisk += Math.min(30, repeatedSentences.length * 15);
  if (totalWords >= 100 && citationPercentage < 30) {
    similarityRisk += Math.min(25, round((30 - citationPercentage) * 0.8, 1));
  }
  similarityRisk = Math.min(100, Math.round(similarityRisk));

  const flags: OriginalityFlag[] = [];
  if (totalWords < 100) {
    flags.push({
      code: 'SHORT_TEXT',
      severity: 'info',
      message: 'Text is shorter than 100 words; metrics are less reliable.',
    });
  }
  if (totalWords >= 100 && citationMatches === 0) {
    flags.push({
      code: 'NO_CITATIONS',
      severity: 'high',
      message: 'No in-text citations were detected. Add author-year or numeric citations.',
    });
  } else if (totalWords >= 100 && citationPercentage < 30) {
    flags.push({
      code: 'LOW_CITATION_COVERAGE',
      severity: 'medium',
      message: `Only ${citationPercentage}% of sentences carry a citation. Aim for higher coverage of sourced claims.`,
    });
  }
  if (repeatedPhrases.length > 0) {
    flags.push({
      code: 'REPEATED_PHRASES',
      severity: 'medium',
      message: `Repeated phrasing detected (${repeatedPhrases.length} phrase(s)); top: "${repeatedPhrases[0].phrase}".`,
    });
  }
  if (repeatedSentences.length > 0) {
    flags.push({
      code: 'REPEATED_SENTENCES',
      severity: 'high',
      message: `${repeatedSentences.length} sentence(s) repeat verbatim. Rewrite or cite the original.`,
    });
  }
  if (longSentences > 0 && longSentences / Math.max(1, totalSentences) > 0.2) {
    flags.push({
      code: 'LONG_SENTENCES',
      severity: 'low',
      message: `${longSentences} sentence(s) exceed 30 words; split them for readability.`,
    });
  }
  if (totalWords >= 100 && fleschReadingEase < 30) {
    flags.push({
      code: 'LOW_READABILITY',
      severity: 'low',
      message: 'Flesch Reading Ease is below 30; simplify sentence structure.',
    });
  }

  return {
    disclaimer:
      'Heuristic self-check only. It compares phrases within the supplied text and does not query any external plagiarism database or make a plagiarism determination.',
    metrics: {
      characters: source.length,
      words: totalWords,
      sentences: totalSentences,
      paragraphs: paragraphs.length,
      uniqueWordRatio: totalWords > 0 ? round(uniqueWords.size / totalWords, 3) : 0,
    },
    repeatedPhrases,
    repeatedSentences,
    citationCoverage: {
      citations: citationMatches,
      sentencesWithCitation,
      percentage: citationPercentage,
    },
    readability: {
      fleschReadingEase: round(fleschReadingEase, 1),
      fleschKincaidGrade: round(fleschKincaidGrade, 1),
      avgWordsPerSentence: round(avgWordsPerSentence, 1),
      avgSyllablesPerWord: round(avgSyllablesPerWord, 2),
      longSentences,
    },
    similarityRisk,
    flags,
  };
}

/* ------------------------------------------------------------------ */
/* Indian university thesis formatting                                  */
/* ------------------------------------------------------------------ */

export interface ThesisFormatInput {
  text?: unknown;
  style?: unknown;
  title?: unknown;
  author?: unknown;
  institution?: unknown;
  department?: unknown;
  supervisor?: unknown;
  year?: unknown;
  degree?: unknown;
  abstract?: unknown;
  keywords?: unknown;
}

export interface ThesisChecklistItem {
  id: string;
  item: string;
  done: boolean;
  detail: string;
}

export interface ThesisFormatResult {
  style: string;
  markdown: string;
  text: string;
  checklist: ThesisChecklistItem[];
  stats: {
    wordCount: number;
    chapterCount: number;
    referenceCount: number;
    abstractWordCount: number;
  };
}

interface DetectedSection {
  heading: string;
  lines: string[];
  level: number;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function toRoman(value: number): string {
  const numerals: Array<[number, string]> = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let remaining = value;
  let out = '';
  for (const [num, symbol] of numerals) {
    while (remaining >= num) {
      out += symbol;
      remaining -= num;
    }
  }
  return out || 'I';
}

function detectHeading(line: string): { heading: string; level: number } | null {
  const trimmed = line.trim();
  if (!trimmed) {
    return null;
  }
  const markdown = trimmed.match(/^(#{1,4})\s+(.+)$/);
  if (markdown) {
    return { heading: markdown[2].trim(), level: markdown[1].length };
  }
  if (
    /^(abstract|references|bibliography|works cited|reference list|acknowledgements?|declaration|certificate)$/i.test(
      trimmed,
    )
  ) {
    return { heading: trimmed, level: 2 };
  }
  const chapter = trimmed.match(/^chapter\s+([ivxlcdm]+|\d+)\b[:.\-\s]*(.*)$/i);
  if (chapter) {
    const rest = chapter[2].trim();
    return {
      heading: rest
        ? `CHAPTER ${chapter[1].toUpperCase()}: ${rest}`
        : `CHAPTER ${chapter[1].toUpperCase()}`,
      level: 2,
    };
  }
  if (
    trimmed.length >= 3 &&
    trimmed.length <= 80 &&
    trimmed === trimmed.toUpperCase() &&
    /[A-Z]{3}/.test(trimmed) &&
    !/[.!?]$/.test(trimmed) &&
    trimmed.split(/\s+/).length <= 10
  ) {
    return { heading: trimmed, level: 2 };
  }
  const numbered = trimmed.match(/^(\d+(?:\.\d+)*)\.?\s+([A-Z][A-Za-z0-9 ,&:'-]{2,80})$/);
  if (numbered && !/[.!?]$/.test(trimmed)) {
    return { heading: `${numbered[1]} ${numbered[2].trim()}`, level: 2 };
  }
  return null;
}

function stripMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .trim();
}

function isReferencesHeading(heading: string): boolean {
  return /^(references|bibliography|works cited|reference list)$/i.test(heading.trim());
}

function isAbstractHeading(heading: string): boolean {
  return /^abstract$/i.test(heading.trim());
}

function detectSections(text: string): {
  sections: DetectedSection[];
  abstractText: string;
  references: string[];
} {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const sections: DetectedSection[] = [];
  let current: DetectedSection = { heading: '', lines: [], level: 0 };
  const abstractLines: string[] = [];
  const referenceLines: string[] = [];
  let mode: 'body' | 'abstract' | 'references' = 'body';

  const flush = () => {
    if (current.heading || current.lines.some((line) => line.trim())) {
      sections.push(current);
    }
  };

  for (const line of lines) {
    const detected = detectHeading(line);
    if (detected) {
      if (isAbstractHeading(detected.heading)) {
        flush();
        current = { heading: '', lines: [], level: 0 };
        mode = 'abstract';
        continue;
      }
      if (isReferencesHeading(detected.heading)) {
        flush();
        current = { heading: '', lines: [], level: 0 };
        mode = 'references';
        continue;
      }
      flush();
      current = { heading: detected.heading, lines: [], level: detected.level };
      mode = 'body';
      continue;
    }
    if (mode === 'abstract') {
      abstractLines.push(line);
    } else if (mode === 'references') {
      referenceLines.push(line);
    } else {
      current.lines.push(line);
    }
  }
  flush();

  const references = referenceLines.map((line) => line.trim()).filter(Boolean);
  return {
    sections,
    abstractText: abstractLines.join('\n').trim(),
    references,
  };
}

function countReferences(lines: string[]): number {
  return lines.filter((line) => !detectHeading(line)).length;
}

export function formatThesis(input: ThesisFormatInput): ThesisFormatResult {
  const style = asString(input.style).toLowerCase() || 'default';
  const rawText = typeof input.text === 'string' ? input.text : '';
  const detected = detectSections(rawText);
  const title = asString(input.title) || 'Untitled Thesis';
  const author = asString(input.author);
  const institution = asString(input.institution);
  const department = asString(input.department);
  const supervisor = asString(input.supervisor);
  const year = asString(input.year) || String(new Date().getFullYear());
  const styleDegrees: Record<string, string> = {
    phd: 'Doctor of Philosophy (Ph.D.)',
    pg: "Master's Degree",
    ug: "Bachelor's Degree",
    mtech: 'Master of Technology (M.Tech.)',
  };
  const degree = asString(input.degree) || styleDegrees[style] || 'Degree';
  const abstractText = asString(input.abstract) || detected.abstractText;
  const abstractWordCount = countWords(abstractText);
  const keywords = asString(input.keywords);

  const bodySections = detected.sections.filter((section) => {
    if (section.heading) {
      return true;
    }
    return section.lines.some((line) => line.trim());
  });

  const tocEntries = bodySections
    .filter((section) => section.heading)
    .map((section, index) => `${index + 1}. ${section.heading}`);

  const markdownLines: string[] = [];
  markdownLines.push(`# ${title}`);
  markdownLines.push('');
  markdownLines.push(
    `A thesis submitted in partial fulfilment of the requirements for the degree of ${degree}`,
  );
  markdownLines.push('');
  if (author) {
    markdownLines.push(`**Submitted by:** ${author}`);
    markdownLines.push('');
  }
  if (supervisor) {
    markdownLines.push(`**Under the supervision of:** ${supervisor}`);
    markdownLines.push('');
  }
  if (department) {
    markdownLines.push(department);
  }
  if (institution) {
    markdownLines.push(institution);
  }
  markdownLines.push(year);
  markdownLines.push('');
  markdownLines.push('---');
  markdownLines.push('');
  markdownLines.push('## Abstract');
  markdownLines.push('');
  markdownLines.push(abstractText || '_Abstract not provided._');
  if (keywords) {
    markdownLines.push('');
    markdownLines.push(`**Keywords:** ${keywords}`);
  }
  markdownLines.push('');
  markdownLines.push('## Table of Contents');
  markdownLines.push('');
  if (tocEntries.length > 0) {
    for (const entry of tocEntries) {
      markdownLines.push(`- ${entry}`);
    }
  } else {
    markdownLines.push('- Main Body');
  }
  markdownLines.push('');

  let chapterIndex = 0;
  const plainLines: string[] = [];
  plainLines.push(title.toUpperCase());
  plainLines.push('');
  plainLines.push(
    `A thesis submitted in partial fulfilment of the requirements for the degree of ${degree}`,
  );
  plainLines.push('');
  if (author) {
    plainLines.push(`Submitted by: ${author}`);
  }
  if (supervisor) {
    plainLines.push(`Under the supervision of: ${supervisor}`);
  }
  if (department) {
    plainLines.push(department);
  }
  if (institution) {
    plainLines.push(institution);
  }
  plainLines.push(year);
  plainLines.push('');
  plainLines.push('ABSTRACT');
  plainLines.push('');
  plainLines.push(abstractText || 'Abstract not provided.');
  if (keywords) {
    plainLines.push('');
    plainLines.push(`Keywords: ${keywords}`);
  }
  plainLines.push('');
  plainLines.push('TABLE OF CONTENTS');
  plainLines.push('');
  if (tocEntries.length > 0) {
    for (const entry of tocEntries) {
      plainLines.push(entry);
    }
  } else {
    plainLines.push('Main Body');
  }
  plainLines.push('');

  for (const section of bodySections) {
    const body = section.lines.join('\n').trim();
    const heading = section.heading || 'Main Body';
    const chapterMatch = /^chapter\s+([ivxlcdm]+|\d+)/i.exec(heading);
    if (chapterMatch) {
      chapterIndex += 1;
      const display = `CHAPTER ${chapterIndex <= ROMAN.length ? ROMAN[chapterIndex - 1] : toRoman(chapterIndex)}`;
      markdownLines.push(`## ${display}`);
      if (body) {
        markdownLines.push('');
        markdownLines.push(body);
      }
      markdownLines.push('');
      plainLines.push(display);
      if (body) {
        plainLines.push('');
        plainLines.push(stripMarkdown(body));
      }
      plainLines.push('');
    } else {
      markdownLines.push(`## ${heading}`);
      if (body) {
        markdownLines.push('');
        markdownLines.push(body);
      }
      markdownLines.push('');
      plainLines.push(heading.toUpperCase());
      if (body) {
        plainLines.push('');
        plainLines.push(stripMarkdown(body));
      }
      plainLines.push('');
    }
  }

  markdownLines.push('## References');
  markdownLines.push('');
  if (detected.references.length > 0) {
    for (const reference of detected.references) {
      markdownLines.push(reference);
    }
  } else {
    markdownLines.push('_References section not found in the supplied text._');
  }
  plainLines.push('REFERENCES');
  plainLines.push('');
  if (detected.references.length > 0) {
    for (const reference of detected.references) {
      plainLines.push(stripMarkdown(reference));
    }
  } else {
    plainLines.push('References section not found in the supplied text.');
  }

  const fullText = rawText;
  const citationFound = CITATION_PATTERN.test(fullText);
  const chapterHeadings = bodySections.filter((section) => /^chapter\s+/i.test(section.heading));
  const referenceCount = countReferences(detected.references);
  const wordCount = countWords(stripMarkdown(rawText));

  const checklist: ThesisChecklistItem[] = [
    {
      id: 'title_page',
      item: 'Title page has title and author name',
      done: Boolean(asString(input.title) && author),
      detail:
        asString(input.title) && author ? 'Title and author present.' : 'Add title and author.',
    },
    {
      id: 'institution',
      item: 'Institution and department are stated on the title page',
      done: Boolean(institution && department),
      detail:
        institution && department
          ? 'Institution and department present.'
          : 'Add institution and department.',
    },
    {
      id: 'abstract',
      item: 'Abstract is 150-350 words',
      done: abstractWordCount >= 150 && abstractWordCount <= 350,
      detail: `Abstract word count: ${abstractWordCount}.`,
    },
    {
      id: 'toc',
      item: 'Table of contents lists chapter headings',
      done: tocEntries.length > 0,
      detail:
        tocEntries.length > 0 ? `${tocEntries.length} heading(s) listed.` : 'No headings detected.',
    },
    {
      id: 'chapters',
      item: 'Thesis has at least three chapters',
      done: chapterHeadings.length >= 3,
      detail: `${chapterHeadings.length} chapter heading(s) detected.`,
    },
    {
      id: 'citations',
      item: 'In-text citations are present',
      done: citationFound,
      detail: citationFound
        ? 'In-text citation pattern detected.'
        : 'No in-text citations detected.',
    },
    {
      id: 'references',
      item: 'References section is present',
      done: referenceCount > 0,
      detail: referenceCount > 0 ? `${referenceCount} reference line(s).` : 'No references found.',
    },
  ];

  return {
    style,
    markdown: markdownLines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    text: plainLines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    checklist,
    stats: {
      wordCount,
      chapterCount: chapterHeadings.length,
      referenceCount,
      abstractWordCount,
    },
  };
}

export { CHAPTER_STATUSES };
