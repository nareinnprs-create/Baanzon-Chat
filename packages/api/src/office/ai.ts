import { logger } from '@librechat/data-schemas';
import type {
  DocBlock,
  DocContent,
  OfficeAssistAction,
  OfficeAssistInput,
  OfficeAssistLlm,
  OfficeAssistResult,
  OfficeAssistRunner,
  OfficeDocumentKind,
  SheetContent,
  SheetRow,
  Slide,
  SlidesContent,
} from './types';
import {
  OFFICE_MAX_SLIDE_BULLETS,
  normalizeDocContent,
  normalizeSheetContent,
  normalizeSlidesContent,
  validateContentForKind,
} from './validation';

export const OFFICE_ASSIST_DEFAULT_TIMEOUT_MS = 20000;
const MAX_PROMPT_LENGTH = 2000;
const MAX_CONTEXT_LENGTH = 8000;

function deriveTitle(prompt: string): string {
  const firstLine =
    prompt
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? 'Untitled';
  const cleaned = firstLine
    .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
    .replace(
      /^(?:write|create|make|draft|generate|build|prepare)\s+(?:me\s+)?(?:a|an|the)?\s*/i,
      '',
    )
    .trim();
  const base = cleaned || firstLine;
  const truncated = base.length > 60 ? `${base.slice(0, 57).trim()}...` : base;
  return truncated.charAt(0).toUpperCase() + truncated.slice(1);
}

function nonEmptyLines(prompt: string): string[] {
  return prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function stripListMarker(line: string): string {
  return line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim();
}

function extractListItems(lines: string[]): string[] {
  const marked = lines.filter((line) => /^(?:[-*•]|\d+[.)])\s+/.test(line));
  return marked.map(stripListMarker).filter((item) => item.length > 0);
}

function makeTextTransform(prompt: string): (text: string) => string {
  const lower = prompt.toLowerCase();
  let mode = 'default';
  if (lower.includes('upper') || lower.includes('shout')) {
    mode = 'upper';
  } else if (lower.includes('lower')) {
    mode = 'lower';
  } else if (lower.includes('short') || lower.includes('concise') || lower.includes('brief')) {
    mode = 'short';
  } else if (lower.includes('expand') || lower.includes('longer') || lower.includes('detail')) {
    mode = 'expand';
  }
  const instruction = prompt.trim();
  return (text: string) => {
    if (mode === 'upper') {
      return text.toUpperCase();
    }
    if (mode === 'lower') {
      return text.toLowerCase();
    }
    if (mode === 'short') {
      const firstSentence = splitSentences(text)[0] ?? text;
      return firstSentence.length > 160
        ? `${firstSentence.slice(0, 157).trim()}...`
        : firstSentence;
    }
    if (mode === 'expand') {
      return text.trim().length === 0 ? text : `${text.trim()} (expanded)`;
    }
    const normalized = text.replace(/[ \t]+/g, ' ').trim();
    if (normalized.length === 0 || instruction.length === 0) {
      return normalized;
    }
    return `${normalized} (${instruction})`;
  };
}

function wantsBullets(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  return lower.includes('bullet') || lower.includes('list');
}

/* ---------------------------------------------------------- Deterministic */

export function deterministicDocGenerate(prompt: string): DocContent {
  const title = deriveTitle(prompt);
  const lines = nonEmptyLines(prompt);
  const listItems = extractListItems(lines);
  const sentences = splitSentences(prompt);
  const blocks: DocBlock[] = [
    { id: 'block-1', type: 'heading', level: 1, text: title },
    { id: 'block-2', type: 'paragraph', text: prompt.trim() },
  ];
  if (listItems.length > 0) {
    blocks.push({ id: 'block-3', type: 'heading', level: 2, text: 'Key points' });
    blocks.push({
      id: 'block-4',
      type: 'list',
      ordered: false,
      text: '',
      items: listItems.slice(0, 20),
    });
  } else if (sentences.length > 1) {
    blocks.push({ id: 'block-3', type: 'heading', level: 2, text: 'Key points' });
    blocks.push({
      id: 'block-4',
      type: 'list',
      ordered: false,
      text: '',
      items: sentences.slice(0, 8),
    });
  }
  return normalizeDocContent({ blocks });
}

export function deterministicDocRewrite(content: unknown, prompt: string): DocContent {
  const doc = normalizeDocContent(content);
  const transform = makeTextTransform(prompt);
  const convertToBullets = wantsBullets(prompt);
  const blocks: DocBlock[] = [];
  let index = 1;
  for (const block of doc.blocks) {
    const next: DocBlock = { ...block, id: `block-${index}` };
    index += 1;
    if (block.type === 'heading' || block.type === 'paragraph' || block.type === 'link') {
      next.text = transform(block.text);
    } else if (block.type === 'list') {
      next.items = (block.items ?? []).map(transform);
    } else if (block.type === 'table') {
      next.rows = (block.rows ?? []).map((row) => row.map(transform));
      if (block.caption) {
        next.caption = transform(block.caption);
      }
    } else if (block.type === 'image') {
      if (block.alt) {
        next.alt = transform(block.alt);
      }
      if (block.caption) {
        next.caption = transform(block.caption);
      }
    }
    if (convertToBullets && block.type === 'paragraph' && next.text.trim().length > 0) {
      blocks.push({
        id: next.id,
        type: 'list',
        ordered: false,
        text: '',
        items: splitSentences(next.text),
      });
      continue;
    }
    blocks.push(next);
  }
  return normalizeDocContent({ blocks });
}

export function deterministicSlidesGenerate(prompt: string): SlidesContent {
  const title = deriveTitle(prompt);
  const lines = nonEmptyLines(prompt);
  const explicitItems = extractListItems(lines);
  const sentences = splitSentences(prompt);
  const points = explicitItems.length > 0 ? explicitItems : sentences;
  const slides: Slide[] = [
    {
      id: 'slide-1',
      layout: 'title',
      title,
      bullets: sentences.length > 0 ? [sentences[0]] : [],
      notes: '',
      image: null,
    },
  ];
  const chunks: string[][] = [];
  for (let i = 0; i < points.length; i += 3) {
    chunks.push(points.slice(i, i + 3));
  }
  if (chunks.length === 0) {
    chunks.push([prompt.trim()]);
  }
  chunks.forEach((chunk, chunkIndex) => {
    const first = chunk[0] ?? `Point ${chunkIndex + 1}`;
    const slideTitle = first.length > 60 ? `${first.slice(0, 57).trim()}...` : first;
    slides.push({
      id: `slide-${chunkIndex + 2}`,
      layout: 'bullets',
      title: slideTitle,
      bullets: chunk.slice(0, OFFICE_MAX_SLIDE_BULLETS),
      notes: '',
      image: null,
    });
  });
  return normalizeSlidesContent({ slides });
}

export function deterministicSlidesRewrite(content: unknown, prompt: string): SlidesContent {
  const deck = normalizeSlidesContent(content);
  const transform = makeTextTransform(prompt);
  return normalizeSlidesContent({
    slides: deck.slides.map((slide) => ({
      ...slide,
      title: transform(slide.title),
      bullets: slide.bullets.map(transform),
      notes: slide.notes ? transform(slide.notes) : slide.notes,
    })),
  });
}

export function deterministicSheetGenerate(prompt: string): SheetContent {
  const lines = nonEmptyLines(prompt);
  const rowsOfCells = lines.map((line) =>
    line
      .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
      .split(/\t|,|\|/)
      .map((cell) => cell.trim()),
  );
  const maxCols = rowsOfCells.reduce((max, row) => Math.max(max, row.length), 0);
  if (lines.length >= 2 && maxCols >= 2) {
    const headers = rowsOfCells[0];
    const columns = headers.slice(0, 20).map((label, index) => ({
      id: `col-${index + 1}`,
      label: label || `Column ${index + 1}`,
    }));
    const rows: SheetRow[] = rowsOfCells.slice(1).map((cells, rowIndex) => {
      const record: Record<string, string> = {};
      columns.forEach((column, colIndex) => {
        record[column.id] = cells[colIndex] ?? '';
      });
      return { id: `row-${rowIndex + 1}`, cells: record };
    });
    return normalizeSheetContent({ columns, rows });
  }
  const columns = [
    { id: 'col-1', label: 'Item' },
    { id: 'col-2', label: 'Notes' },
  ];
  const items = lines.length > 0 ? lines.map(stripListMarker) : splitSentences(prompt);
  const rows: SheetRow[] = items.slice(0, 100).map((item, index) => ({
    id: `row-${index + 1}`,
    cells: { 'col-1': item, 'col-2': '' },
  }));
  return normalizeSheetContent({ columns, rows });
}

export function deterministicSheetRewrite(content: unknown, prompt: string): SheetContent {
  const sheet = normalizeSheetContent(content);
  const transform = makeTextTransform(prompt);
  return normalizeSheetContent({
    columns: sheet.columns.map((column) => ({ ...column, label: transform(column.label) })),
    rows: sheet.rows.map((row) => {
      const cells: Record<string, string> = {};
      for (const [key, value] of Object.entries(row.cells)) {
        cells[key] = value.trim().startsWith('=') ? value : transform(value);
      }
      return { ...row, cells };
    }),
  });
}

export function runDeterministicAssist(input: OfficeAssistInput): OfficeAssistResult {
  const prompt = input.prompt.trim();
  let content: Record<string, unknown>;
  if (input.kind === 'slides') {
    content =
      input.action === 'generate'
        ? (deterministicSlidesGenerate(prompt) as unknown as Record<string, unknown>)
        : (deterministicSlidesRewrite(input.content, prompt) as unknown as Record<string, unknown>);
  } else if (input.kind === 'sheet') {
    content =
      input.action === 'generate'
        ? (deterministicSheetGenerate(prompt) as unknown as Record<string, unknown>)
        : (deterministicSheetRewrite(input.content, prompt) as unknown as Record<string, unknown>);
  } else {
    content =
      input.action === 'generate'
        ? (deterministicDocGenerate(prompt) as unknown as Record<string, unknown>)
        : (deterministicDocRewrite(input.content, prompt) as unknown as Record<string, unknown>);
  }
  return {
    kind: input.kind,
    action: input.action,
    content,
    source: 'deterministic',
    fallback: true,
    explanation:
      input.action === 'generate'
        ? 'Generated content with the built-in deterministic writer.'
        : 'Rewrote content with the built-in deterministic writer.',
  };
}

/* ---------------------------------------------------------------- Prompt */

function schemaDescription(kind: OfficeDocumentKind): string {
  if (kind === 'slides') {
    return 'Return JSON: {"slides":[{"id":"slide-1","layout":"title|bullets|section|image","title":"...","bullets":["..."],"notes":"...","image":null}]}';
  }
  if (kind === 'sheet') {
    return 'Return JSON: {"columns":[{"id":"col-1","label":"..."}],"rows":[{"id":"row-1","cells":{"col-1":"...","col-2":"..."}}]}. Cells may be text, numbers, or formulas starting with "=".';
  }
  return 'Return JSON: {"blocks":[{"id":"block-1","type":"heading|paragraph|list|code|table|image|link","text":"...","level":1,"items":["..."],"ordered":false,"rows":[["Header","Header"],["Cell","Cell"]],"url":"...","alt":"...","caption":"..."}]}';
}

export function buildOfficeAssistPrompt(input: OfficeAssistInput): string {
  const prompt = input.prompt.trim().slice(0, MAX_PROMPT_LENGTH);
  const lines = [
    'You are an office document writing assistant.',
    `Document kind: ${input.kind}. Action: ${input.action}.`,
    schemaDescription(input.kind),
    'Reply with ONLY the JSON object, no markdown fences, no commentary.',
  ];
  if (input.action === 'rewrite') {
    let context = '';
    try {
      context = JSON.stringify(input.content ?? {});
    } catch {
      context = '{}';
    }
    lines.push(`Current content JSON: ${context.slice(0, MAX_CONTEXT_LENGTH)}`);
    lines.push(`Rewrite instruction: ${prompt}`);
  } else {
    lines.push(`Generate content for this request: ${prompt}`);
  }
  return lines.join('\n');
}

export function parseAssistModelContent(
  kind: OfficeDocumentKind,
  raw: string,
): Record<string, unknown> | null {
  const text = raw.trim();
  if (text.length === 0) {
    return null;
  }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const inner =
    record.content != null && typeof record.content === 'object' && !Array.isArray(record.content)
      ? (record.content as Record<string, unknown>)
      : record;
  const validated = validateContentForKind(kind, inner);
  return validated.ok ? validated.value : null;
}

function assistSignal(timeoutMs: number): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return new AbortController().signal;
}

export interface CreateOfficeAssistOptions {
  llm?: OfficeAssistLlm;
  timeoutMs?: number;
}

export function createOfficeAssist(options: CreateOfficeAssistOptions = {}): OfficeAssistRunner {
  const { llm } = options;
  const timeoutMs = options.timeoutMs ?? OFFICE_ASSIST_DEFAULT_TIMEOUT_MS;

  return async (input: OfficeAssistInput): Promise<OfficeAssistResult> => {
    const fallback = (): OfficeAssistResult => runDeterministicAssist(input);
    if (!llm) {
      return fallback();
    }
    try {
      const raw = await llm.complete(buildOfficeAssistPrompt(input), assistSignal(timeoutMs));
      const content = parseAssistModelContent(input.kind, raw);
      if (!content) {
        logger.warn(
          '[office] Assist model returned unusable content; using deterministic fallback',
        );
        return fallback();
      }
      return {
        kind: input.kind,
        action: input.action,
        content,
        source: 'model',
        fallback: false,
        explanation:
          input.action === 'generate'
            ? 'Generated content with the configured model.'
            : 'Rewrote content with the configured model.',
      };
    } catch (error) {
      logger.warn(
        '[office] Assist model call failed; using deterministic fallback:',
        error instanceof Error ? error.message : String(error),
      );
      return fallback();
    }
  };
}

export type { OfficeAssistAction };
