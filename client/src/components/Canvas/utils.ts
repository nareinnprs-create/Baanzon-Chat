import type { CanvasComment, CanvasDocument } from './types';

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

function parseComments(raw: unknown): CanvasComment[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const comments: CanvasComment[] = [];
  for (const item of raw) {
    if (
      item == null ||
      typeof item !== 'object' ||
      typeof (item as { id?: unknown }).id !== 'string' ||
      typeof (item as { blockId?: unknown }).blockId !== 'string' ||
      typeof (item as { body?: unknown }).body !== 'string' ||
      typeof (item as { author?: unknown }).author !== 'string' ||
      typeof (item as { createdAt?: unknown }).createdAt !== 'string' ||
      typeof (item as { resolved?: unknown }).resolved !== 'boolean'
    ) {
      continue;
    }
    const candidate = item as {
      id: string;
      blockId: string;
      body: string;
      author: string;
      createdAt: string;
      resolved: boolean;
      anchor?: unknown;
    };
    let anchor: CanvasComment['anchor'] = null;
    if (candidate.anchor != null && typeof candidate.anchor === 'object') {
      const rawAnchor = candidate.anchor as { start?: unknown; end?: unknown; text?: unknown };
      if (
        typeof rawAnchor.start === 'number' &&
        typeof rawAnchor.end === 'number' &&
        typeof rawAnchor.text === 'string'
      ) {
        anchor = { start: rawAnchor.start, end: rawAnchor.end, text: rawAnchor.text };
      }
    }
    comments.push({
      id: candidate.id,
      blockId: candidate.blockId,
      anchor,
      body: candidate.body,
      author: candidate.author,
      createdAt: candidate.createdAt,
      resolved: candidate.resolved,
    });
  }
  return comments;
}

/** Serializes a canvas document to the JSON stored in artifact revisions. */
export function serializeCanvasDocument(document: CanvasDocument): string {
  return JSON.stringify({
    version: 1,
    id: document.id,
    title: document.title,
    blocks: document.blocks,
    ...(document.updatedAt ? { updatedAt: document.updatedAt } : {}),
    ...(Array.isArray(document.comments) && document.comments.length > 0
      ? { comments: document.comments }
      : {}),
  });
}

/** Parses an artifact revision back into a canvas document; null when malformed. */
export function parseCanvasDocument(content: string): CanvasDocument | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const candidate = parsed as {
    id?: unknown;
    title?: unknown;
    blocks?: unknown;
    comments?: unknown;
  };
  if (typeof candidate.id !== 'string' || typeof candidate.title !== 'string') {
    return null;
  }
  if (!Array.isArray(candidate.blocks)) {
    return null;
  }
  const allowedKinds = new Set(['paragraph', 'heading', 'quote', 'code']);
  const blocks: CanvasDocument['blocks'] = [];
  for (const block of candidate.blocks) {
    if (
      block == null ||
      typeof block !== 'object' ||
      typeof (block as { id?: unknown }).id !== 'string' ||
      typeof (block as { kind?: unknown }).kind !== 'string' ||
      typeof (block as { text?: unknown }).text !== 'string'
    ) {
      return null;
    }
    const typed = block as { id: string; kind: string; text: string };
    if (!allowedKinds.has(typed.kind)) {
      return null;
    }
    blocks.push({
      id: typed.id,
      kind: typed.kind as CanvasDocument['blocks'][number]['kind'],
      text: typed.text,
    });
  }
  const comments = parseComments(candidate.comments);
  return {
    id: candidate.id,
    title: candidate.title,
    blocks,
    ...(comments !== undefined ? { comments } : {}),
  };
}
