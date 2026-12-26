import type {
  DocBlock,
  DocContent,
  OfficeDocumentKind,
  SheetContent,
  SlidesContent,
} from './types';
import { normalizeDocContent, normalizeSheetContent, normalizeSlidesContent } from './validation';
import { isAllowedLinkUrl, isHttpUrl, parseImageDataUrl } from './images';
import { evaluateSheet } from './formula';

/** Escapes user-controlled text for safe interpolation into HTML. */
export function escapeOfficeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeImageSrc(url: string | undefined): string | null {
  const trimmed = (url ?? '').trim();
  if (!trimmed) {
    return null;
  }
  if (isHttpUrl(trimmed)) {
    return trimmed;
  }
  const parsed = parseImageDataUrl(trimmed);
  if (!parsed) {
    return null;
  }
  return `data:${parsed.mime};base64,${parsed.buffer.toString('base64')}`;
}

function safeLinkHref(url: string | undefined): string | null {
  const trimmed = (url ?? '').trim();
  return trimmed && isAllowedLinkUrl(trimmed) ? trimmed : null;
}

const PRINT_STYLES = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 24px;
    background: #f5f5f5;
    color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    line-height: 1.5;
  }
  .office-print-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    max-width: 900px;
    margin: 0 auto 16px;
    padding: 10px 14px;
    border: 1px solid #d1d5db;
    border-radius: 8px;
    background: #ffffff;
    font-size: 13px;
    color: #374151;
  }
  .office-print-toolbar button {
    padding: 6px 12px;
    border: 1px solid #111827;
    border-radius: 6px;
    background: #111827;
    color: #ffffff;
    font: inherit;
    cursor: pointer;
  }
  .office-document {
    max-width: 900px;
    margin: 0 auto;
    padding: 32px;
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
  }
  .office-document h1 { margin: 0 0 20px; font-size: 26px; }
  .office-document h2 { margin: 20px 0 8px; font-size: 20px; }
  .office-document h3 { margin: 16px 0 6px; font-size: 17px; }
  .office-document h4 { margin: 14px 0 6px; font-size: 15px; }
  .office-document p { margin: 0 0 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .office-document pre {
    margin: 0 0 12px;
    padding: 12px;
    border-radius: 6px;
    background: #f3f4f6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: Consolas, Menlo, monospace;
    font-size: 13px;
  }
  .office-document table { width: 100%; border-collapse: collapse; margin: 0 0 12px; font-size: 13px; }
  .office-document th, .office-document td {
    border: 1px solid #9ca3af;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
    overflow-wrap: anywhere;
  }
  .office-document th { background: #f3f4f6; font-weight: 600; }
  .office-caption { font-size: 12px; font-style: italic; color: #4b5563; }
  .office-image { margin: 0 0 12px; text-align: center; }
  .office-image img, .office-slide img { max-width: 100%; max-height: 420px; object-fit: contain; }
  .office-slide {
    padding: 24px;
    margin: 0 0 20px;
    border: 1px solid #d1d5db;
    border-radius: 8px;
  }
  .office-slide:last-child { margin-bottom: 0; }
  .office-slide-page { font-size: 12px; color: #6b7280; margin: 0 0 4px; }
  .office-slide h2 { margin-top: 0; }
  .office-slide-notes { font-size: 12px; font-style: italic; color: #4b5563; white-space: pre-wrap; }
  @media print {
    .office-print-toolbar { display: none !important; }
    body { padding: 0; background: #ffffff; }
    .office-document { max-width: none; padding: 0; border: none; border-radius: 0; }
    .office-slide { border: none; border-radius: 0; padding: 0; break-after: page; page-break-after: always; }
    .office-slide:last-child { break-after: auto; page-break-after: auto; }
    @page { margin: 12mm; }
  }
`;

function renderDocBlock(block: DocBlock): string {
  if (block.type === 'heading') {
    const level = block.level === 2 || block.level === 3 ? block.level + 1 : 2;
    return `<h${level}>${escapeOfficeHtml(block.text)}</h${level}>`;
  }
  if (block.type === 'list') {
    const items = (block.items ?? []).filter((item) => item.trim() !== '');
    const tag = block.ordered ? 'ol' : 'ul';
    const rendered = items.map((item) => `<li>${escapeOfficeHtml(item)}</li>`).join('');
    return `<${tag}>${rendered}</${tag}>`;
  }
  if (block.type === 'code') {
    const language = block.language ? ` data-language="${escapeOfficeHtml(block.language)}"` : '';
    return `<pre><code${language}>${escapeOfficeHtml(block.text)}</code></pre>`;
  }
  if (block.type === 'table') {
    const rows = block.rows && block.rows.length > 0 ? block.rows : [['']];
    const [header, ...bodyRows] = rows;
    const head = `<thead><tr>${header
      .map((cell) => `<th>${escapeOfficeHtml(cell)}</th>`)
      .join('')}</tr></thead>`;
    const body = bodyRows
      .map((row) => `<tr>${row.map((cell) => `<td>${escapeOfficeHtml(cell)}</td>`).join('')}</tr>`)
      .join('');
    const caption = block.caption
      ? `<p class="office-caption">${escapeOfficeHtml(block.caption)}</p>`
      : '';
    return `<table>${head}<tbody>${body}</tbody></table>${caption}`;
  }
  if (block.type === 'image') {
    const src = safeImageSrc(block.url);
    const alt = escapeOfficeHtml(block.alt || 'Image');
    const image = src
      ? `<img src="${escapeOfficeHtml(src)}" alt="${alt}">`
      : `<p>[Image${block.alt ? `: ${alt}` : ''}]</p>`;
    const caption = block.caption
      ? `<figcaption class="office-caption">${escapeOfficeHtml(block.caption)}</figcaption>`
      : '';
    return `<figure class="office-image">${image}${caption}</figure>`;
  }
  if (block.type === 'link') {
    const label = block.text || block.url || '';
    const href = safeLinkHref(block.url);
    if (href) {
      return `<p><a href="${escapeOfficeHtml(href)}" rel="noreferrer">${escapeOfficeHtml(label)}</a></p>`;
    }
    return `<p>${escapeOfficeHtml(label)}</p>`;
  }
  return `<p>${escapeOfficeHtml(block.text)}</p>`;
}

function renderDocs(title: string, content: DocContent): string {
  return `<article class="office-doc"><h1>${escapeOfficeHtml(title)}</h1>${content.blocks
    .map(renderDocBlock)
    .join('')}</article>`;
}

function renderSlides(title: string, content: SlidesContent): string {
  const slides = content.slides
    .map((slide, index) => {
      const bullets = slide.bullets.filter((bullet) => bullet.trim() !== '');
      const list =
        bullets.length > 0
          ? `<ul>${bullets.map((bullet) => `<li>${escapeOfficeHtml(bullet)}</li>`).join('')}</ul>`
          : '';
      const src = slide.image ? safeImageSrc(slide.image.url) : null;
      const image = src
        ? `<p><img src="${escapeOfficeHtml(src)}" alt="${escapeOfficeHtml(slide.image?.alt || 'Image')}"></p>`
        : '';
      const notes = slide.notes
        ? `<p class="office-slide-notes">${escapeOfficeHtml(slide.notes)}</p>`
        : '';
      return (
        `<section class="office-slide" data-slide="${index + 1}">` +
        `<p class="office-slide-page">Slide ${index + 1}</p>` +
        `<h2>${escapeOfficeHtml(slide.title)}</h2>${list}${image}${notes}</section>`
      );
    })
    .join('');
  return `<article class="office-slides"><h1>${escapeOfficeHtml(title)}</h1>${slides}</article>`;
}

function renderSheet(title: string, content: SheetContent): string {
  const evaluated = evaluateSheet(content);
  const head = `<thead><tr>${content.columns
    .map((column) => `<th>${escapeOfficeHtml(column.label)}</th>`)
    .join('')}</tr></thead>`;
  const body = content.rows
    .map((row, rowIndex) => {
      const cells = content.columns
        .map((column) => {
          const raw = row.cells[column.id] ?? '';
          const cell = evaluated.rows[rowIndex]?.cells?.[column.id];
          const display = raw.trim().startsWith('=') ? (cell?.display ?? '') : raw;
          return `<td>${escapeOfficeHtml(display)}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return (
    `<article class="office-sheet"><h1>${escapeOfficeHtml(title)}</h1>` +
    `<table>${head}<tbody>${body}</tbody></table></article>`
  );
}

export const OFFICE_PRINT_INSTRUCTIONS =
  'Open this page in a browser, then choose Print > Save as PDF (or press the Print button).';

/**
 * Renders an Office document as a self-contained, print-ready HTML document.
 * The toolbar carries print-to-PDF instructions and hides itself when printed.
 */
export function renderOfficeHtml(
  kind: OfficeDocumentKind,
  title: string,
  content: Record<string, unknown>,
): string {
  const safeTitle = title || 'Untitled document';
  let body: string;
  if (kind === 'slides') {
    body = renderSlides(safeTitle, normalizeSlidesContent(content));
  } else if (kind === 'sheet') {
    body = renderSheet(safeTitle, normalizeSheetContent(content));
  } else {
    body = renderDocs(safeTitle, normalizeDocContent(content));
  }
  return (
    '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    `<title>${escapeOfficeHtml(safeTitle)} - Print</title>\n` +
    `<style>${PRINT_STYLES}</style>\n</head>\n<body>\n` +
    '<div class="office-print-toolbar" role="note" data-office-print="true">' +
    `<span>${escapeOfficeHtml(OFFICE_PRINT_INSTRUCTIONS)}</span>` +
    '<button type="button" onclick="window.print()">Print / Save as PDF</button>' +
    `</div>\n<main class="office-document office-${kind}">${body}</main>\n</body>\n</html>\n`
  );
}
