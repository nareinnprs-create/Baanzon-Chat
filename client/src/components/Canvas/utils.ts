import type { CanvasDocument } from './types';

export function toErrorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof Error && caught.message) {
    return caught.message;
  }
  if (typeof caught === 'string' && caught) {
    return caught;
  }
  return fallback;
}

/** Serializes a canvas document to Markdown for export and sharing. */
export function documentToMarkdown(document: CanvasDocument): string {
  const lines: string[] = [];
  if (document.title.trim().length > 0) {
    lines.push(`# ${document.title.trim()}`, '');
  }
  for (const block of document.blocks) {
    if (block.kind === 'heading') {
      lines.push(`## ${block.text}`, '');
    } else if (block.kind === 'quote') {
      lines.push(
        block.text
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n'),
        '',
      );
    } else if (block.kind === 'code') {
      lines.push('```', block.text, '```', '');
    } else {
      lines.push(block.text, '');
    }
  }
  return lines.join('\n').trimEnd();
}

/** A filesystem-safe `.md` filename derived from the document title. */
export function documentExportFilename(title: string): string {
  const base = title
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'canvas'}.md`;
}
