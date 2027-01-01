import type {
  DocBlock,
  DocBlockType,
  DocContent,
  OfficeContent,
  OfficeDocument,
  OfficeDocumentComment,
  OfficeDocumentKind,
  OfficeDocumentSummary,
  OfficeExportFormat,
  SheetColumn,
  SheetContent,
  SheetRow,
  Slide,
  SlideLayout,
  SlidesContent,
} from './types';

export const DOC_BLOCK_TYPES: readonly DocBlockType[] = [
  'heading',
  'paragraph',
  'list',
  'code',
  'table',
  'image',
  'link',
];

export const SLIDE_LAYOUTS: readonly SlideLayout[] = ['title', 'bullets', 'section', 'image'];

export const OFFICE_EXPORT_FORMATS: readonly OfficeExportFormat[] = [
  'docx',
  'pptx',
  'xlsx',
  'html',
  'pdf',
];

export const OFFICE_KINDS: readonly OfficeDocumentKind[] = ['doc', 'slides', 'sheet'];

export function defaultTitleForKind(kind: OfficeDocumentKind): string {
  if (kind === 'slides') {
    return 'Untitled presentation';
  }
  if (kind === 'sheet') {
    return 'Untitled spreadsheet';
  }
  return 'Untitled document';
}

export function emptyContentForKind(kind: OfficeDocumentKind): OfficeContent {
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

function asRecord(value: unknown): Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function uniqueId(raw: unknown, prefix: string, used: Set<string>): string {
  let id = typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : '';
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
  const blocks: DocBlock[] = rawBlocks.map((entry, index) => {
    const block = asRecord(entry);
    const type = DOC_BLOCK_TYPES.includes(block.type as DocBlockType)
      ? (block.type as DocBlockType)
      : 'paragraph';
    const id = uniqueId(block.id, `block-${index + 1}`, used);
    const base: DocBlock = { id, type, text: asString(block.text) };
    if (type === 'heading') {
      base.level = block.level === 2 || block.level === 3 ? block.level : 1;
    } else if (type === 'list') {
      const items = Array.isArray(block.items) ? block.items : [];
      base.items = items.map((item) => asString(item));
      base.ordered = block.ordered === true;
    } else if (type === 'code') {
      base.language = asString(block.language);
    } else if (type === 'table') {
      const rows = Array.isArray(block.rows) ? block.rows : [];
      const normalized = rows.map((row) =>
        (Array.isArray(row) ? row : []).map((cell) => asString(cell)),
      );
      const width = normalized.reduce((max, row) => Math.max(max, row.length), 0);
      base.rows =
        normalized.length > 0
          ? normalized.map((row) => [
              ...row,
              ...Array.from({ length: width - row.length }, () => ''),
            ])
          : [['']];
      base.caption = asString(block.caption);
    } else if (type === 'image') {
      base.url = asString(block.url);
      base.alt = asString(block.alt);
      base.caption = asString(block.caption);
    } else if (type === 'link') {
      base.url = asString(block.url);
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
  const slides: Slide[] = rawSlides.map((entry, index) => {
    const slide = asRecord(entry);
    const layout = SLIDE_LAYOUTS.includes(slide.layout as SlideLayout)
      ? (slide.layout as SlideLayout)
      : 'bullets';
    const rawBullets = Array.isArray(slide.bullets) ? slide.bullets : [];
    const rawImage = slide.image != null ? asRecord(slide.image) : null;
    const imageUrl = rawImage ? asString(rawImage.url) : '';
    return {
      id: uniqueId(slide.id, `slide-${index + 1}`, used),
      layout,
      title: asString(slide.title),
      bullets: rawBullets.map((bullet) => asString(bullet)),
      notes: asString(slide.notes),
      image: imageUrl ? { url: imageUrl, alt: asString(rawImage?.alt) } : null,
    };
  });
  return { slides };
}

export function normalizeSheetContent(value: unknown): SheetContent {
  const raw = asRecord(value);
  const rawColumns = Array.isArray(raw.columns) ? raw.columns : [];
  const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
  const usedColumns = new Set<string>();
  const columns: SheetColumn[] = rawColumns.map((entry, index) => {
    const column = asRecord(entry);
    return {
      id: uniqueId(column.id, `col-${index + 1}`, usedColumns),
      label: asString(column.label, `Column ${index + 1}`),
    };
  });
  const usedRows = new Set<string>();
  const rows: SheetRow[] = rawRows.map((entry, index) => {
    const row = asRecord(entry);
    const rawCells = asRecord(row.cells);
    const cells: Record<string, string> = {};
    for (const column of columns) {
      cells[column.id] = asString(rawCells[column.id]);
    }
    return { id: uniqueId(row.id, `row-${index + 1}`, usedRows), cells };
  });
  return { columns, rows };
}

export function normalizeContentForKind(kind: OfficeDocumentKind, value: unknown): OfficeContent {
  if (kind === 'slides') {
    return normalizeSlidesContent(value);
  }
  if (kind === 'sheet') {
    return normalizeSheetContent(value);
  }
  return normalizeDocContent(value);
}

function normalizeComments(raw: unknown): OfficeDocumentComment[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const comments: OfficeDocumentComment[] = [];
  for (const entry of raw) {
    const comment = asRecord(entry);
    const text = asString(comment.text);
    if (!text.trim()) {
      continue;
    }
    comments.push({
      id: asString(comment.id),
      authorId: asString(comment.authorId),
      authorName: asString(comment.authorName),
      text,
      createdAt: typeof comment.createdAt === 'string' ? comment.createdAt : null,
    });
  }
  return comments;
}

export function normalizeOfficeDocument(raw: unknown): OfficeDocument {
  const record = asRecord(raw);
  const kind = OFFICE_KINDS.includes(record.kind as OfficeDocumentKind)
    ? (record.kind as OfficeDocumentKind)
    : 'doc';
  return {
    id: asString(record.id),
    kind,
    title: asString(record.title) || defaultTitleForKind(kind),
    content: normalizeContentForKind(kind, record.content),
    comments: normalizeComments(record.comments),
    lastExportedAt: typeof record.lastExportedAt === 'string' ? record.lastExportedAt : null,
    lastExportFormat: OFFICE_EXPORT_FORMATS.includes(record.lastExportFormat as OfficeExportFormat)
      ? (record.lastExportFormat as OfficeExportFormat)
      : null,
    exportCount: typeof record.exportCount === 'number' ? record.exportCount : 0,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : null,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : null,
  };
}

export function normalizeSummary(raw: unknown): OfficeDocumentSummary {
  const record = asRecord(raw);
  const kind = OFFICE_KINDS.includes(record.kind as OfficeDocumentKind)
    ? (record.kind as OfficeDocumentKind)
    : 'doc';
  return {
    id: asString(record.id),
    kind,
    title: asString(record.title) || defaultTitleForKind(kind),
    itemCount: typeof record.itemCount === 'number' ? record.itemCount : 0,
    lastExportedAt: typeof record.lastExportedAt === 'string' ? record.lastExportedAt : null,
    lastExportFormat: OFFICE_EXPORT_FORMATS.includes(record.lastExportFormat as OfficeExportFormat)
      ? (record.lastExportFormat as OfficeExportFormat)
      : null,
    exportCount: typeof record.exportCount === 'number' ? record.exportCount : 0,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : null,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : null,
  };
}

export function countDocumentItems(kind: OfficeDocumentKind, content: OfficeContent): number {
  if (kind === 'slides') {
    return (content as SlidesContent).slides.length;
  }
  if (kind === 'sheet') {
    return (content as SheetContent).rows.length;
  }
  return (content as DocContent).blocks.length;
}

export function docContentOf(document: OfficeDocument): DocContent {
  return normalizeDocContent(document.content);
}

export function slidesContentOf(document: OfficeDocument): SlidesContent {
  return normalizeSlidesContent(document.content);
}

export function sheetContentOf(document: OfficeDocument): SheetContent {
  return normalizeSheetContent(document.content);
}

export function nextEntityId(prefix: string, existingIds: Iterable<string>): string {
  let max = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  for (const id of existingIds) {
    const match = pattern.exec(id);
    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }
  return `${prefix}-${max + 1}`;
}

export function toRecord(content: OfficeContent): Record<string, unknown> {
  return content as unknown as Record<string, unknown>;
}
