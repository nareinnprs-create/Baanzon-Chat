import { createRequire } from 'module';
import type JSZip from 'jszip';
import type { DocBlock, OfficeDocumentKind, SheetColumn, SheetRow, Slide } from './types';
import {
  OFFICE_MAX_SHEET_COLUMNS,
  OFFICE_MAX_SHEET_ROWS,
  emptyContentForKind,
  normalizeDocContent,
  normalizeSheetContent,
  normalizeSlidesContent,
} from './validation';

export const OFFICE_IMPORT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Lazy CommonJS loader for the heavy import parsers. `createRequire` keeps
 * them out of startup while avoiding native `import()` in the bundled CJS,
 * which Jest's CJS runtime cannot execute from a required module.
 */
const requireModule = createRequire(__filename);

export class OfficeImportError extends Error {
  readonly code: 'UNSUPPORTED_OFFICE_FILE' | 'INVALID_OFFICE_FILE';

  constructor(
    message: string,
    code: 'UNSUPPORTED_OFFICE_FILE' | 'INVALID_OFFICE_FILE' = 'INVALID_OFFICE_FILE',
  ) {
    super(message);
    this.name = 'OfficeImportError';
    this.code = code;
  }
}

export interface OfficeImportInput {
  filename: string;
  /** Raw base64 or a `data:...;base64,` URL. */
  data: string;
}

export interface OfficeImportResult {
  kind: OfficeDocumentKind;
  title: string;
  content: Record<string, unknown>;
}

const SUPPORTED_EXTENSIONS: Record<string, OfficeDocumentKind> = {
  docx: 'doc',
  pptx: 'slides',
  xlsx: 'sheet',
  xls: 'sheet',
};

/** Decodes and bounds the base64 upload before any parser sees it. */
export function decodeOfficeImportData(data: string): Buffer {
  let raw = data.trim();
  const comma = raw.indexOf(',');
  if (raw.startsWith('data:') && comma !== -1) {
    raw = raw.slice(comma + 1);
  }
  raw = raw.replace(/\s+/g, '');
  if (raw.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    throw new OfficeImportError('File data is not valid base64');
  }
  if (Math.floor((raw.length * 3) / 4) > OFFICE_IMPORT_MAX_BYTES + 2) {
    throw new OfficeImportError('File is too large to import (10 MB limit)');
  }
  const buffer = Buffer.from(raw, 'base64');
  if (buffer.length === 0) {
    throw new OfficeImportError('File is empty');
  }
  if (buffer.length > OFFICE_IMPORT_MAX_BYTES) {
    throw new OfficeImportError('File is too large to import (10 MB limit)');
  }
  return buffer;
}

function titleFromFilename(filename: string): string {
  const base = filename.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const trimmed = base.trim().slice(0, 200);
  return trimmed || 'Imported document';
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

function isTableSeparator(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
}

/** Converts the Markdown mammoth emits into bounded document blocks. */
export function markdownToDocBlocks(markdown: string): DocBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: DocBlock[] = [];
  const pushBlock = (block: Omit<DocBlock, 'id'>) => {
    blocks.push({ id: `block-${blocks.length + 1}`, ...block });
  };

  let paragraph: string[] = [];
  let listItems: string[] = [];
  let listOrdered = false;
  let tableRows: string[][] = [];
  let codeLines: string[] | null = null;
  let codeLanguage = '';

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      const text = stripInlineMarkdown(paragraph.join(' ')).trim();
      if (text) {
        pushBlock({ type: 'paragraph', text });
      }
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listItems.length > 0) {
      pushBlock({ type: 'list', text: '', items: listItems, ordered: listOrdered });
      listItems = [];
    }
  };
  const flushTable = () => {
    if (tableRows.length > 0) {
      pushBlock({ type: 'table', text: '', rows: tableRows });
      tableRows = [];
    }
  };

  for (const line of lines) {
    const fence = /^```(.*)$/.exec(line.trim());
    if (codeLines != null) {
      if (fence) {
        pushBlock({ type: 'code', text: codeLines.join('\n'), language: codeLanguage });
        codeLines = null;
        codeLanguage = '';
      } else {
        codeLines.push(line);
      }
      continue;
    }
    if (fence) {
      flushParagraph();
      flushList();
      flushTable();
      codeLines = [];
      codeLanguage = fence[1].trim().slice(0, 60);
      continue;
    }
    if (line.trim() === '') {
      flushParagraph();
      flushList();
      flushTable();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      flushTable();
      const level = Math.min(3, heading[1].length) as 1 | 2 | 3;
      pushBlock({ type: 'heading', level, text: stripInlineMarkdown(heading[2]).trim() });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushParagraph();
      flushList();
      const cells = line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => stripInlineMarkdown(cell).trim());
      if (!isTableSeparator(cells)) {
        tableRows.push(cells);
      }
      continue;
    }
    flushTable();
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      if (listItems.length > 0 && listOrdered) {
        flushList();
      }
      listOrdered = false;
      listItems.push(stripInlineMarkdown(bullet[1]).trim());
      continue;
    }
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      flushParagraph();
      if (listItems.length > 0 && !listOrdered) {
        flushList();
      }
      listOrdered = true;
      listItems.push(stripInlineMarkdown(ordered[1]).trim());
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  if (codeLines != null) {
    pushBlock({ type: 'code', text: codeLines.join('\n'), language: codeLanguage });
  }
  flushParagraph();
  flushList();
  flushTable();
  return blocks;
}

async function importDocx(buffer: Buffer, title: string): Promise<Record<string, unknown>> {
  const mammoth = requireModule('mammoth') as {
    convertToMarkdown?: (input: { buffer: Uint8Array }) => Promise<{ value: string }>;
  };
  if (!mammoth?.convertToMarkdown) {
    throw new OfficeImportError('DOCX importer is unavailable');
  }
  const result = await mammoth.convertToMarkdown({ buffer });
  const blocks = markdownToDocBlocks(result.value ?? '');
  /** The DOCX exporter writes the document title as a leading paragraph; the
   *  document title already lives on the record, so avoid duplicating it. */
  if (
    blocks.length > 0 &&
    blocks[0].type === 'paragraph' &&
    blocks[0].text.trim().toLowerCase() === title.trim().toLowerCase()
  ) {
    blocks.shift();
  }
  const content = normalizeDocContent({ blocks });
  return content as unknown as Record<string, unknown>;
}

async function importSheet(buffer: Buffer): Promise<Record<string, unknown>> {
  const XLSX = requireModule('xlsx') as typeof import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'buffer', cellFormula: true });
  const sheetName = workbook.SheetNames[0];
  const worksheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!worksheet) {
    throw new OfficeImportError('Spreadsheet has no readable sheets');
  }
  const matrix = (
    XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: true,
    }) as unknown[][]
  ).map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []));

  const ref = worksheet['!ref'];
  if (ref) {
    const range = XLSX.utils.decode_range(ref);
    for (let r = range.s.r; r <= range.e.r; r += 1) {
      const matrixRow = matrix[r - range.s.r];
      if (!matrixRow) {
        continue;
      }
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        const cell = worksheet[XLSX.utils.encode_cell({ r, c })] as { f?: string } | undefined;
        if (cell && typeof cell.f === 'string' && cell.f.trim() !== '') {
          matrixRow[c - range.s.c] = `=${cell.f}`;
        }
      }
    }
  }

  while (matrix.length > 0 && matrix[matrix.length - 1].every((cell) => cell.trim() === '')) {
    matrix.pop();
  }
  if (matrix.length === 0) {
    return emptyContentForKind('sheet');
  }
  const width = Math.min(
    OFFICE_MAX_SHEET_COLUMNS,
    matrix.reduce((max, row) => Math.max(max, row.length), 0),
  );
  if (width === 0) {
    return emptyContentForKind('sheet');
  }
  const header = matrix[0] ?? [];
  const columns: SheetColumn[] = Array.from({ length: width }, (_unused, index) => ({
    id: `col-${index + 1}`,
    label: (header[index] ?? '').trim() || `Column ${index + 1}`,
  }));
  const rows: SheetRow[] = matrix.slice(1, OFFICE_MAX_SHEET_ROWS + 1).map((row, rowIndex) => {
    const cells: Record<string, string> = {};
    columns.forEach((column, columnIndex) => {
      cells[column.id] = row[columnIndex] ?? '';
    });
    return { id: `row-${rowIndex + 1}`, cells };
  });
  const content = normalizeSheetContent({ columns, rows });
  return content as unknown as Record<string, unknown>;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

interface PptxShape {
  name: string;
  placeholder: string;
  paragraphs: string[];
}

function extractPptxShapes(xml: string): PptxShape[] {
  const shapes: PptxShape[] = [];
  const shapePattern = /<p:sp\b[\s\S]*?<\/p:sp>/g;
  for (const match of xml.match(shapePattern) ?? []) {
    const nameMatch = /<p:cNvPr\b[^>]*\bname="([^"]*)"/.exec(match);
    const placeholderMatch = /<p:ph\b[^>]*\btype="([^"]*)"/.exec(match);
    const paragraphs: string[] = [];
    for (const paragraphMatch of match.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? []) {
      let text = '';
      for (const run of paragraphMatch.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g) ?? []) {
        const inner = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/.exec(run);
        if (inner) {
          text += decodeXmlEntities(inner[1]);
        }
      }
      const trimmed = text.trim();
      if (trimmed) {
        paragraphs.push(trimmed);
      }
    }
    shapes.push({
      name: nameMatch ? decodeXmlEntities(nameMatch[1]) : '',
      placeholder: placeholderMatch ? placeholderMatch[1] : '',
      paragraphs,
    });
  }
  return shapes;
}

async function importPptx(buffer: Buffer): Promise<Record<string, unknown>> {
  const zipLib = requireModule('jszip') as typeof JSZip;
  const zip = await zipLib.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .map((path) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(path))
    .filter((match): match is RegExpExecArray => match != null)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  if (slideFiles.length === 0) {
    throw new OfficeImportError('Presentation has no readable slides');
  }
  const slides: Slide[] = [];
  for (const slideFile of slideFiles) {
    const slideNumber = slideFile[1];
    const slideXml = await zip.file(slideFile[0])!.async('string');
    const shapes = extractPptxShapes(slideXml);
    const titleShape =
      shapes.find(
        (shape) =>
          shape.placeholder === 'title' ||
          shape.placeholder === 'ctrTitle' ||
          shape.name.toLowerCase() === 'title',
      ) ?? shapes.find((shape) => shape.paragraphs.length > 0);
    const title = titleShape ? titleShape.paragraphs.join('\n') : '';
    const bullets = shapes
      .filter((shape) => shape !== titleShape)
      .flatMap((shape) => shape.paragraphs);
    const notesFile = zip.file(`ppt/notesSlides/notesSlide${slideNumber}.xml`);
    let notes = '';
    if (notesFile) {
      const notesXml = (await notesFile.async('string')).replace(/<a:fld\b[\s\S]*?<\/a:fld>/g, '');
      notes = extractPptxShapes(notesXml)
        .flatMap((shape) => shape.paragraphs)
        .join('\n');
    }
    slides.push({
      id: `slide-${slides.length + 1}`,
      layout: bullets.length > 0 ? 'bullets' : 'title',
      title,
      bullets,
      notes,
      image: null,
    });
  }
  const content = normalizeSlidesContent({ slides });
  return content as unknown as Record<string, unknown>;
}

/** Imports a DOCX, PPTX or XLSX/XLS upload into normalized Office content. */
export async function importOfficeFile(input: OfficeImportInput): Promise<OfficeImportResult> {
  const filename = input.filename.trim();
  const extensionMatch = /\.([A-Za-z0-9]+)$/.exec(filename);
  const extension = extensionMatch ? extensionMatch[1].toLowerCase() : '';
  const kind = SUPPORTED_EXTENSIONS[extension];
  if (!kind) {
    throw new OfficeImportError(
      'Unsupported file type. Import DOCX, PPTX, XLSX or XLS files.',
      'UNSUPPORTED_OFFICE_FILE',
    );
  }
  const buffer = decodeOfficeImportData(input.data);
  const title = titleFromFilename(filename);
  try {
    let content: Record<string, unknown>;
    if (kind === 'doc') {
      content = await importDocx(buffer, title);
    } else if (kind === 'slides') {
      content = await importPptx(buffer);
    } else {
      content = await importSheet(buffer);
    }
    return { kind, title, content };
  } catch (error) {
    if (error instanceof OfficeImportError) {
      throw error;
    }
    throw new OfficeImportError('Could not read the file. It may be corrupted or unsupported.');
  }
}
