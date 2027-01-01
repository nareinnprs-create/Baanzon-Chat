import type {
  DocBlock,
  DocContent,
  OfficeDocumentKind,
  SheetContent,
  SlidesContent,
} from './types';
import { normalizeDocContent, normalizeSheetContent, normalizeSlidesContent } from './validation';
import { evaluateSheet } from './formula';

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BOTTOM_MARGIN = 48;
export const OFFICE_MAX_PDF_PAGES = 300;

export class OfficePdfLimitError extends Error {
  readonly code = 'OFFICE_PDF_TOO_LARGE';
  constructor(message = `PDF export exceeds ${OFFICE_MAX_PDF_PAGES} pages`) {
    super(message);
    this.name = 'OfficePdfLimitError';
  }
}

type PdfFontKey = 'F1' | 'F2' | 'F3';

interface PdfLine {
  text: string;
  font: PdfFontKey;
  size: number;
  indent: number;
  gapBefore: number;
}

interface PdfPage {
  lines: PdfLine[];
}

/** Escapes text for a PDF literal string and drops non-WinAnsi characters. */
export function escapePdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[^\x20-\x7e\n]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, size: number, maxWidth: number, mono: boolean): string[] {
  const charWidth = size * (mono ? 0.6 : 0.52);
  const maxChars = Math.max(8, Math.floor(maxWidth / charWidth));
  const lines: string[] = [];
  for (const rawLine of String(text ?? '').split('\n')) {
    const line = rawLine.replace(/\s+$/g, '');
    if (line === '') {
      lines.push('');
      continue;
    }
    if (line.length <= maxChars) {
      lines.push(line);
      continue;
    }
    if (mono) {
      for (let i = 0; i < line.length; i += maxChars) {
        lines.push(line.slice(i, i + maxChars));
      }
      continue;
    }
    const words = line.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (word.length > maxChars) {
        if (current) {
          lines.push(current);
          current = '';
        }
        for (let i = 0; i < word.length; i += maxChars) {
          const chunk = word.slice(i, i + maxChars);
          if (i + maxChars < word.length) {
            lines.push(chunk);
          } else {
            current = chunk;
          }
        }
        continue;
      }
      const next = current ? `${current} ${word}` : word;
      if (next.length <= maxChars) {
        current = next;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) {
      lines.push(current);
    }
  }
  return lines.length > 0 ? lines : [''];
}

class PdfLayout {
  private pages: PdfPage[] = [{ lines: [] }];
  private y = PAGE_HEIGHT - MARGIN;

  private get current(): PdfPage {
    return this.pages[this.pages.length - 1];
  }

  newPage(): void {
    this.pages.push({ lines: [] });
    this.y = PAGE_HEIGHT - MARGIN;
  }

  addText(
    text: string,
    options: { font?: PdfFontKey; size?: number; indent?: number; gapBefore?: number } = {},
  ): void {
    const font = options.font ?? 'F1';
    const size = options.size ?? 11;
    const indent = options.indent ?? 0;
    const gapBefore = options.gapBefore ?? 0;
    const wrapped = wrapText(text, size, CONTENT_WIDTH - indent, font === 'F3');
    let pendingGap = gapBefore;
    for (const line of wrapped) {
      const lineHeight = size * 1.35;
      if (this.y - lineHeight - pendingGap < BOTTOM_MARGIN) {
        this.newPage();
        pendingGap = 0;
      }
      this.y -= pendingGap + lineHeight;
      this.current.lines.push({ text: line, font, size, indent, gapBefore: pendingGap });
      pendingGap = 0;
    }
  }

  getPages(): PdfPage[] {
    return this.pages;
  }
}

function renderDocBlock(layout: PdfLayout, block: DocBlock): void {
  if (block.type === 'heading') {
    let level = 1;
    if (block.level === 2) {
      level = 2;
    } else if (block.level === 3) {
      level = 3;
    }
    let size = 13;
    if (level === 1) {
      size = 18;
    } else if (level === 2) {
      size = 15;
    }
    layout.addText(block.text, { font: 'F2', size, gapBefore: 10 });
    return;
  }
  if (block.type === 'list') {
    const items = (block.items ?? []).filter((item) => item.trim() !== '');
    items.forEach((item, index) => {
      const marker = block.ordered ? `${index + 1}. ` : '- ';
      layout.addText(`${marker}${item}`, { size: 11, indent: 14, gapBefore: index === 0 ? 4 : 0 });
    });
    return;
  }
  if (block.type === 'code') {
    layout.addText(block.text, { font: 'F3', size: 9, indent: 8, gapBefore: 6 });
    return;
  }
  if (block.type === 'table') {
    const rows = block.rows && block.rows.length > 0 ? block.rows : [['']];
    rows.forEach((row, rowIndex) => {
      layout.addText(row.join(' | '), {
        font: rowIndex === 0 ? 'F2' : 'F1',
        size: 9,
        gapBefore: rowIndex === 0 ? 6 : 0,
      });
    });
    if (block.caption) {
      layout.addText(block.caption, { size: 9, gapBefore: 2 });
    }
    return;
  }
  if (block.type === 'image') {
    const label = block.alt ? `[Image: ${block.alt}]` : '[Image]';
    layout.addText(label, { size: 11, gapBefore: 6 });
    if (block.caption) {
      layout.addText(block.caption, { size: 9 });
    }
    return;
  }
  if (block.type === 'link') {
    const label = block.text || block.url || '';
    const text = block.url && block.url !== label ? `${label} (${block.url})` : label;
    layout.addText(text, { size: 11, gapBefore: 4 });
    return;
  }
  layout.addText(block.text, { size: 11, gapBefore: 4 });
}

function layoutDocs(title: string, content: DocContent): PdfLayout {
  const layout = new PdfLayout();
  layout.addText(title || 'Untitled document', { font: 'F2', size: 22 });
  for (const block of content.blocks) {
    renderDocBlock(layout, block);
  }
  return layout;
}

function layoutSlides(title: string, content: SlidesContent): PdfLayout {
  const layout = new PdfLayout();
  if (content.slides.length === 0) {
    layout.addText(title || 'Untitled presentation', { font: 'F2', size: 22 });
    return layout;
  }
  content.slides.forEach((slide, index) => {
    if (index > 0) {
      layout.newPage();
    }
    layout.addText(`Slide ${index + 1}`, { size: 9 });
    layout.addText(slide.title || title || 'Untitled slide', {
      font: 'F2',
      size: 22,
      gapBefore: 6,
    });
    const bullets = slide.bullets.filter((bullet) => bullet.trim() !== '');
    bullets.forEach((bullet) => {
      layout.addText(`- ${bullet}`, { size: 13, indent: 14, gapBefore: 2 });
    });
    if (slide.image?.url) {
      layout.addText(slide.image.alt ? `[Image: ${slide.image.alt}]` : '[Image]', {
        size: 11,
        gapBefore: 8,
      });
    }
    if (slide.notes) {
      layout.addText(`Notes: ${slide.notes}`, { size: 10, gapBefore: 8 });
    }
  });
  return layout;
}

function layoutSheet(title: string, content: SheetContent): PdfLayout {
  const layout = new PdfLayout();
  layout.addText(title || 'Untitled spreadsheet', { font: 'F2', size: 22 });
  const evaluated = evaluateSheet(content);
  if (content.columns.length > 0) {
    layout.addText(content.columns.map((column) => column.label).join(' | '), {
      font: 'F2',
      size: 9,
      gapBefore: 8,
    });
  }
  content.rows.forEach((row, rowIndex) => {
    const cells = content.columns.map((column) => {
      const raw = row.cells[column.id] ?? '';
      if (raw.trim().startsWith('=')) {
        return evaluated.rows[rowIndex]?.cells?.[column.id]?.display ?? '';
      }
      return raw;
    });
    layout.addText(cells.join(' | '), { size: 9 });
  });
  return layout;
}

function buildContentStream(page: PdfPage): string {
  const ops: string[] = [];
  // Lines carry no absolute Y; compute from the page cursor while emitting.
  let cursorY = PAGE_HEIGHT - MARGIN;
  for (const line of page.lines) {
    const lineHeight = line.size * 1.35;
    cursorY -= line.gapBefore + lineHeight;
    if (!line.text) {
      continue;
    }
    const x = MARGIN + line.indent;
    const baseline = cursorY + line.size * 0.25;
    ops.push(
      `BT /${line.font} ${line.size} Tf 1 0 0 1 ${x.toFixed(2)} ${baseline.toFixed(2)} Tm (${escapePdfText(line.text)}) Tj ET`,
    );
  }
  return ops.join('\n');
}

function assemblePdf(pages: PdfPage[], title: string): Buffer {
  const pageCount = pages.length;
  const fontBase = 3 + pageCount * 2;
  const helveticaId = fontBase;
  const boldId = fontBase + 1;
  const courierId = fontBase + 2;
  const infoId = fontBase + 3;
  const totalObjects = infoId;

  const objects: string[] = new Array(totalObjects);
  const kids = pages.map((_, index) => `${3 + index * 2} 0 R`).join(' ');
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`;

  pages.forEach((page, index) => {
    const pageId = 3 + index * 2;
    const contentId = pageId + 1;
    const content = buildContentStream(page);
    objects[pageId - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 ${helveticaId} 0 R /F2 ${boldId} 0 R /F3 ${courierId} 0 R >> >> ` +
      `/Contents ${contentId} 0 R >>`;
    objects[contentId - 1] =
      `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
  });

  objects[helveticaId - 1] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[boldId - 1] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objects[courierId - 1] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';
  objects[infoId - 1] = `<< /Title (${escapePdfText(title)}) /Producer (Baanzon Office) >>`;

  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let byteOffset = Buffer.byteLength(chunks[0], 'latin1');
  objects.forEach((body, index) => {
    offsets.push(byteOffset);
    const chunk = `${index + 1} 0 obj\n${body}\nendobj\n`;
    chunks.push(chunk);
    byteOffset += Buffer.byteLength(chunk, 'latin1');
  });

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${totalObjects + 1}\n`, '0000000000 65535 f \n'];
  for (let id = 1; id <= totalObjects; id += 1) {
    xrefLines.push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(xrefLines.join(''));
  chunks.push(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info ${infoId} 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`,
  );
  return Buffer.from(chunks.join(''), 'latin1');
}

/**
 * Minimal dependency-free PDF writer for Office documents. Text, headings,
 * lists, code, tables, images (as labeled placeholders), slides and sheets are
 * laid out on A4 pages with Helvetica/Courier base-14 fonts.
 */
export function generatePdf(
  kind: OfficeDocumentKind,
  title: string,
  content: Record<string, unknown>,
): Buffer {
  const safeTitle = title || 'Untitled document';
  let layout: PdfLayout;
  if (kind === 'slides') {
    layout = layoutSlides(safeTitle, normalizeSlidesContent(content));
  } else if (kind === 'sheet') {
    layout = layoutSheet(safeTitle, normalizeSheetContent(content));
  } else {
    layout = layoutDocs(safeTitle, normalizeDocContent(content));
  }
  const pages = layout.getPages();
  if (pages.length > OFFICE_MAX_PDF_PAGES) {
    throw new OfficePdfLimitError();
  }
  return assemblePdf(pages, safeTitle);
}
