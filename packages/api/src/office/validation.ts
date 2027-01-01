import { z } from 'zod';
import type {
  DocBlock,
  DocContent,
  OfficeDocumentCommentDTO,
  OfficeDocumentCommentRecord,
  OfficeDocumentDTO,
  OfficeDocumentKind,
  OfficeDocumentRecord,
  OfficeDocumentSummary,
  OfficeExportFormat,
  SheetColumn,
  SheetContent,
  SheetRow,
  Slide,
  SlideLayout,
  SlidesContent,
} from './types';

export const OFFICE_TITLE_MAX_LENGTH = 200;
export const OFFICE_MAX_DOC_BLOCKS = 500;
export const OFFICE_MAX_TEXT_LENGTH = 20000;
export const OFFICE_MAX_LIST_ITEMS = 200;
export const OFFICE_MAX_TABLE_ROWS = 100;
export const OFFICE_MAX_TABLE_COLS = 30;
export const OFFICE_MAX_SLIDES = 200;
export const OFFICE_MAX_SLIDE_BULLETS = 50;
export const OFFICE_MAX_SHEET_COLUMNS = 100;
export const OFFICE_MAX_SHEET_ROWS = 2000;
export const OFFICE_MAX_URL_LENGTH = 1_500_000;
export const OFFICE_MAX_CONTENT_JSON_LENGTH = 2_000_000;
export const OFFICE_MAX_ID_LENGTH = 100;
export const OFFICE_COMMENT_TEXT_MAX_LENGTH = 2000;

export const DOC_BLOCK_TYPES = [
  'heading',
  'paragraph',
  'list',
  'code',
  'table',
  'image',
  'link',
] as const;
export const SLIDE_LAYOUTS = ['title', 'bullets', 'section', 'image'] as const;
export const OFFICE_DOCUMENT_KINDS = ['doc', 'slides', 'sheet'] as const;
export const OFFICE_EXPORT_FORMATS = ['docx', 'pptx', 'xlsx', 'html', 'pdf'] as const;

export function defaultTitleForKind(kind: OfficeDocumentKind): string {
  if (kind === 'slides') {
    return 'Untitled presentation';
  }
  if (kind === 'sheet') {
    return 'Untitled spreadsheet';
  }
  return 'Untitled document';
}

export function emptyContentForKind(kind: OfficeDocumentKind): Record<string, unknown> {
  if (kind === 'slides') {
    return { slides: [] };
  }
  if (kind === 'sheet') {
    return {
      columns: [
        { id: 'col-1', label: 'A' },
        { id: 'col-2', label: 'B' },
      ],
      rows: [
        { id: 'row-1', cells: { 'col-1': '', 'col-2': '' } },
        { id: 'row-2', cells: { 'col-1': '', 'col-2': '' } },
      ],
    };
  }
  return { blocks: [] };
}

const stringMax = (max: number) => z.string().max(max);
const optionalString = (max: number) => z.string().max(max).optional();

const docBlockSchema = z.object({
  id: optionalString(OFFICE_MAX_ID_LENGTH),
  type: z.enum(DOC_BLOCK_TYPES),
  text: optionalString(OFFICE_MAX_TEXT_LENGTH),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  items: z.array(stringMax(OFFICE_MAX_TEXT_LENGTH)).max(OFFICE_MAX_LIST_ITEMS).optional(),
  ordered: z.boolean().optional(),
  language: optionalString(60),
  rows: z
    .array(z.array(stringMax(OFFICE_MAX_TEXT_LENGTH)).max(OFFICE_MAX_TABLE_COLS))
    .max(OFFICE_MAX_TABLE_ROWS)
    .optional(),
  url: optionalString(OFFICE_MAX_URL_LENGTH),
  alt: optionalString(500),
  caption: optionalString(1000),
});

const docContentSchema = z.object({
  blocks: z.array(docBlockSchema).max(OFFICE_MAX_DOC_BLOCKS),
});

const slideImageSchema = z.object({
  url: z.string().max(OFFICE_MAX_URL_LENGTH),
  alt: optionalString(500),
});

const slideSchema = z.object({
  id: optionalString(OFFICE_MAX_ID_LENGTH),
  layout: z.enum(SLIDE_LAYOUTS).optional(),
  title: optionalString(OFFICE_MAX_TEXT_LENGTH),
  bullets: z.array(stringMax(OFFICE_MAX_TEXT_LENGTH)).max(OFFICE_MAX_SLIDE_BULLETS).optional(),
  notes: optionalString(OFFICE_MAX_TEXT_LENGTH),
  image: slideImageSchema.nullable().optional(),
});

const slidesContentSchema = z.object({
  slides: z.array(slideSchema).max(OFFICE_MAX_SLIDES),
});

const sheetColumnSchema = z.object({
  id: optionalString(OFFICE_MAX_ID_LENGTH),
  label: optionalString(OFFICE_MAX_TEXT_LENGTH),
});

const sheetRowSchema = z.object({
  id: optionalString(OFFICE_MAX_ID_LENGTH),
  cells: z.record(z.string().max(OFFICE_MAX_ID_LENGTH), stringMax(OFFICE_MAX_TEXT_LENGTH)),
});

const sheetContentSchema = z.object({
  columns: z.array(sheetColumnSchema).max(OFFICE_MAX_SHEET_COLUMNS),
  rows: z.array(sheetRowSchema).max(OFFICE_MAX_SHEET_ROWS),
});

function asRecord(value: unknown): Record<string, unknown> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function uniqueId(raw: unknown, prefix: string, used: Set<string>): string {
  let id =
    typeof raw === 'string' && raw.trim().length > 0
      ? raw.trim().slice(0, OFFICE_MAX_ID_LENGTH)
      : '';
  if (!id || used.has(id)) {
    let counter = used.size + 1;
    do {
      id = `${prefix}-${counter}`;
      counter += 1;
    } while (used.has(id));
  }
  used.add(id);
  return id;
}

export function normalizeDocContent(value: unknown): DocContent {
  const raw = asRecord(value);
  const rawBlocks = Array.isArray(raw.blocks) ? raw.blocks : [];
  const used = new Set<string>();
  const blocks: DocBlock[] = rawBlocks.slice(0, OFFICE_MAX_DOC_BLOCKS).map((entry, index) => {
    const block = asRecord(entry);
    const type = DOC_BLOCK_TYPES.includes(block.type as DocBlock['type'])
      ? (block.type as DocBlock['type'])
      : 'paragraph';
    const id = uniqueId(block.id, `block-${index + 1}`, used);
    const base: DocBlock = {
      id,
      type,
      text: asString(block.text).slice(0, OFFICE_MAX_TEXT_LENGTH),
    };

    if (type === 'heading') {
      base.level = block.level === 2 || block.level === 3 ? block.level : 1;
    } else if (type === 'list') {
      const items = Array.isArray(block.items) ? block.items : [];
      base.items = items
        .slice(0, OFFICE_MAX_LIST_ITEMS)
        .map((item) => asString(item).slice(0, OFFICE_MAX_TEXT_LENGTH));
      base.ordered = asBoolean(block.ordered);
    } else if (type === 'code') {
      base.language = asString(block.language).slice(0, 60);
    } else if (type === 'table') {
      const rows = Array.isArray(block.rows) ? block.rows : [];
      const normalizedRows = rows
        .slice(0, OFFICE_MAX_TABLE_ROWS)
        .map((row) =>
          (Array.isArray(row) ? row : [])
            .slice(0, OFFICE_MAX_TABLE_COLS)
            .map((cell) => asString(cell).slice(0, OFFICE_MAX_TEXT_LENGTH)),
        );
      const width = normalizedRows.reduce((max, row) => Math.max(max, row.length), 0);
      base.rows =
        normalizedRows.length > 0
          ? normalizedRows.map((row) => [
              ...row,
              ...Array.from({ length: width - row.length }, () => ''),
            ])
          : [['']];
      base.caption = asString(block.caption).slice(0, 1000);
    } else if (type === 'image') {
      base.url = asString(block.url).slice(0, OFFICE_MAX_URL_LENGTH);
      base.alt = asString(block.alt).slice(0, 500);
      base.caption = asString(block.caption).slice(0, 1000);
    } else if (type === 'link') {
      base.url = asString(block.url).slice(0, OFFICE_MAX_URL_LENGTH);
      if (!base.text) {
        base.text = base.url;
      }
    }
    return base;
  });
  return { blocks };
}

export function normalizeSlidesContent(value: unknown): SlidesContent {
  const raw = asRecord(value);
  const rawSlides = Array.isArray(raw.slides) ? raw.slides : [];
  const used = new Set<string>();
  const slides: Slide[] = rawSlides.slice(0, OFFICE_MAX_SLIDES).map((entry, index) => {
    const slide = asRecord(entry);
    const layout = SLIDE_LAYOUTS.includes(slide.layout as SlideLayout)
      ? (slide.layout as SlideLayout)
      : 'bullets';
    const rawBullets = Array.isArray(slide.bullets) ? slide.bullets : [];
    const rawImage = slide.image != null ? asRecord(slide.image) : null;
    const imageUrl = rawImage ? asString(rawImage.url).slice(0, OFFICE_MAX_URL_LENGTH) : '';
    return {
      id: uniqueId(slide.id, `slide-${index + 1}`, used),
      layout,
      title: asString(slide.title).slice(0, OFFICE_MAX_TEXT_LENGTH),
      bullets: rawBullets
        .slice(0, OFFICE_MAX_SLIDE_BULLETS)
        .map((bullet) => asString(bullet).slice(0, OFFICE_MAX_TEXT_LENGTH)),
      notes: asString(slide.notes).slice(0, OFFICE_MAX_TEXT_LENGTH),
      image: imageUrl ? { url: imageUrl, alt: asString(rawImage?.alt).slice(0, 500) } : null,
    };
  });
  return { slides };
}

export function normalizeSheetContent(value: unknown): SheetContent {
  const raw = asRecord(value);
  const rawColumns = Array.isArray(raw.columns) ? raw.columns : [];
  const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
  const usedColumns = new Set<string>();
  const columns: SheetColumn[] = rawColumns
    .slice(0, OFFICE_MAX_SHEET_COLUMNS)
    .map((entry, index) => {
      const column = asRecord(entry);
      return {
        id: uniqueId(column.id, `col-${index + 1}`, usedColumns),
        label: asString(column.label, `Column ${index + 1}`).slice(0, OFFICE_MAX_TEXT_LENGTH),
      };
    });
  const usedRows = new Set<string>();
  const rows: SheetRow[] = rawRows.slice(0, OFFICE_MAX_SHEET_ROWS).map((entry, index) => {
    const row = asRecord(entry);
    const rawCells = asRecord(row.cells);
    const cells: Record<string, string> = {};
    for (const column of columns) {
      cells[column.id] = asString(rawCells[column.id]).slice(0, OFFICE_MAX_TEXT_LENGTH);
    }
    return { id: uniqueId(row.id, `row-${index + 1}`, usedRows), cells };
  });
  return { columns, rows };
}

export function normalizeContentForKind(
  kind: OfficeDocumentKind,
  value: unknown,
): Record<string, unknown> {
  if (kind === 'slides') {
    return normalizeSlidesContent(value) as unknown as Record<string, unknown>;
  }
  if (kind === 'sheet') {
    return normalizeSheetContent(value) as unknown as Record<string, unknown>;
  }
  return normalizeDocContent(value) as unknown as Record<string, unknown>;
}

export type OfficeValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return 'Invalid office document payload';
  }
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

function contentTooLarge(content: unknown): boolean {
  try {
    return JSON.stringify(content).length > OFFICE_MAX_CONTENT_JSON_LENGTH;
  } catch {
    return true;
  }
}

export function validateContentForKind(
  kind: OfficeDocumentKind,
  value: unknown,
): OfficeValidationResult<Record<string, unknown>> {
  let parsed: unknown;
  if (kind === 'slides') {
    const result = slidesContentSchema.safeParse(value);
    if (!result.success) {
      return { ok: false, error: describeIssue(result.error) };
    }
    parsed = normalizeSlidesContent(result.data);
  } else if (kind === 'sheet') {
    const result = sheetContentSchema.safeParse(value);
    if (!result.success) {
      return { ok: false, error: describeIssue(result.error) };
    }
    parsed = normalizeSheetContent(result.data);
  } else {
    const result = docContentSchema.safeParse(value);
    if (!result.success) {
      return { ok: false, error: describeIssue(result.error) };
    }
    parsed = normalizeDocContent(result.data);
  }
  if (contentTooLarge(parsed)) {
    return { ok: false, error: 'Document content is too large' };
  }
  return { ok: true, value: parsed as unknown as Record<string, unknown> };
}

const createDocumentSchema = z.object({
  kind: z.enum(OFFICE_DOCUMENT_KINDS),
  title: z.string().max(OFFICE_TITLE_MAX_LENGTH).optional(),
  content: z.unknown().optional(),
});

export interface CreateDocumentInput {
  kind: OfficeDocumentKind;
  title: string;
  content: Record<string, unknown>;
}

export function validateCreateDocumentInput(
  body: unknown,
): OfficeValidationResult<CreateDocumentInput> {
  const result = createDocumentSchema.safeParse(asRecord(body));
  if (!result.success) {
    return { ok: false, error: describeIssue(result.error) };
  }
  const kind = result.data.kind;
  const rawTitle = typeof result.data.title === 'string' ? result.data.title.trim() : '';
  const title = rawTitle.slice(0, OFFICE_TITLE_MAX_LENGTH) || defaultTitleForKind(kind);
  const contentInput =
    result.data.content === undefined ? emptyContentForKind(kind) : result.data.content;
  const content = validateContentForKind(kind, contentInput);
  if (!content.ok) {
    return content;
  }
  return { ok: true, value: { kind, title, content: content.value } };
}

const updateDocumentSchema = z.object({
  title: z.string().trim().min(1).max(OFFICE_TITLE_MAX_LENGTH).optional(),
  content: z.unknown().optional(),
});

export interface UpdateDocumentInput {
  title?: string;
  content?: Record<string, unknown>;
}

export function validateUpdateDocumentInput(
  kind: OfficeDocumentKind,
  body: unknown,
): OfficeValidationResult<UpdateDocumentInput> {
  const result = updateDocumentSchema.safeParse(asRecord(body));
  if (!result.success) {
    return { ok: false, error: describeIssue(result.error) };
  }
  if (result.data.title === undefined && result.data.content === undefined) {
    return { ok: false, error: 'title or content is required' };
  }
  const value: UpdateDocumentInput = {};
  if (result.data.title !== undefined) {
    value.title = result.data.title;
  }
  if (result.data.content !== undefined) {
    const content = validateContentForKind(kind, result.data.content);
    if (!content.ok) {
      return content;
    }
    value.content = content.value;
  }
  return { ok: true, value };
}

export function isOfficeDocumentKind(value: unknown): value is OfficeDocumentKind {
  return typeof value === 'string' && OFFICE_DOCUMENT_KINDS.includes(value as OfficeDocumentKind);
}

export function isOfficeExportFormat(value: unknown): value is OfficeExportFormat {
  return typeof value === 'string' && OFFICE_EXPORT_FORMATS.includes(value as OfficeExportFormat);
}

function toIso(value: Date | string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return typeof value === 'string' ? value : null;
}

function toId(record: OfficeDocumentRecord): string {
  if (typeof record.id === 'string') {
    return record.id;
  }
  if (record._id != null) {
    return String(record._id);
  }
  return '';
}

function normalizeComments(comments: unknown): OfficeDocumentCommentDTO[] {
  if (!Array.isArray(comments)) {
    return [];
  }
  const normalized: OfficeDocumentCommentDTO[] = [];
  for (const entry of comments) {
    if (entry == null || typeof entry !== 'object') {
      continue;
    }
    const comment = entry as OfficeDocumentCommentRecord;
    if (typeof comment.text !== 'string' || comment.text.trim() === '') {
      continue;
    }
    normalized.push({
      id: typeof comment.id === 'string' ? comment.id : '',
      authorId: typeof comment.authorId === 'string' ? comment.authorId : '',
      authorName: typeof comment.authorName === 'string' ? comment.authorName : '',
      text: comment.text.slice(0, OFFICE_COMMENT_TEXT_MAX_LENGTH),
      createdAt: toIso(comment.createdAt),
    });
  }
  return normalized;
}

export function serializeOfficeDocument(record: OfficeDocumentRecord): OfficeDocumentDTO {
  const kind = isOfficeDocumentKind(record.kind) ? record.kind : 'doc';
  return {
    id: toId(record),
    kind,
    title: record.title,
    content: normalizeContentForKind(kind, record.content),
    comments: normalizeComments(record.comments),
    lastExportedAt: toIso(record.lastExportedAt),
    lastExportFormat: isOfficeExportFormat(record.lastExportFormat)
      ? record.lastExportFormat
      : null,
    exportCount: typeof record.exportCount === 'number' ? record.exportCount : 0,
    createdAt: toIso(record.createdAt),
    updatedAt: toIso(record.updatedAt),
  };
}

export function countDocumentItems(kind: OfficeDocumentKind, content: unknown): number {
  const raw = asRecord(content);
  if (kind === 'slides') {
    return Array.isArray(raw.slides) ? raw.slides.length : 0;
  }
  if (kind === 'sheet') {
    return Array.isArray(raw.rows) ? raw.rows.length : 0;
  }
  return Array.isArray(raw.blocks) ? raw.blocks.length : 0;
}

export function summarizeOfficeDocument(record: OfficeDocumentRecord): OfficeDocumentSummary {
  const kind = isOfficeDocumentKind(record.kind) ? record.kind : 'doc';
  return {
    id: toId(record),
    kind,
    title: record.title,
    itemCount: countDocumentItems(kind, record.content),
    lastExportedAt: toIso(record.lastExportedAt),
    lastExportFormat: isOfficeExportFormat(record.lastExportFormat)
      ? record.lastExportFormat
      : null,
    exportCount: typeof record.exportCount === 'number' ? record.exportCount : 0,
    createdAt: toIso(record.createdAt),
    updatedAt: toIso(record.updatedAt),
  };
}
