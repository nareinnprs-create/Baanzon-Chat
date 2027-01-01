import type { CanvasDocument } from '../types';
import {
  documentExportFilename,
  documentToMarkdown,
  parseCanvasDocument,
  serializeCanvasDocument,
} from '../utils';

const document: CanvasDocument = {
  id: 'document-1',
  title: 'Launch plan',
  blocks: [
    { id: 'block-1', kind: 'heading', text: 'Overview' },
    { id: 'block-2', kind: 'paragraph', text: 'Ship it.' },
    { id: 'block-3', kind: 'quote', text: 'Line one\nLine two' },
    { id: 'block-4', kind: 'code', text: 'const x = 1;' },
  ],
};

describe('Canvas export helpers', () => {
  it('serializes blocks to markdown', () => {
    expect(documentToMarkdown(document)).toBe(
      [
        '# Launch plan',
        '',
        '## Overview',
        '',
        'Ship it.',
        '',
        '> Line one',
        '> Line two',
        '',
        '```',
        'const x = 1;',
        '```',
      ].join('\n'),
    );
  });

  it('derives a safe markdown filename from the title', () => {
    expect(documentExportFilename('Launch plan')).toBe('Launch-plan.md');
    expect(documentExportFilename('  ')).toBe('canvas.md');
    expect(documentExportFilename('a/b:c')).toBe('a-b-c.md');
  });

  it('round-trips a document through the artifact revision format', () => {
    const encoded = serializeCanvasDocument(document);
    expect(JSON.parse(encoded)).toMatchObject({
      version: 1,
      id: 'document-1',
      title: 'Launch plan',
    });
    expect(parseCanvasDocument(encoded)).toEqual(document);
  });

  it('persists and parses anchored review comments with the document', () => {
    const comment = {
      id: 'comment-1',
      blockId: 'block-1',
      anchor: { start: 0, end: 5, text: 'Hello' },
      body: 'Tighten this',
      author: 'You',
      createdAt: '2026-01-02T00:00:00.000Z',
      resolved: false,
    };
    const encoded = serializeCanvasDocument({ ...document, comments: [comment] });
    expect(JSON.parse(encoded).comments).toEqual([comment]);
    expect(parseCanvasDocument(encoded)?.comments).toEqual([comment]);
  });

  it('rejects malformed artifact content instead of guessing a document', () => {
    expect(parseCanvasDocument('not json')).toBeNull();
    expect(parseCanvasDocument('[]')).toBeNull();
    expect(parseCanvasDocument('{"id":"d","title":"T","blocks":[{"id":"b1"}]}')).toBeNull();
    expect(
      parseCanvasDocument(
        '{"id":"d","title":"T","blocks":[{"id":"b1","kind":"diagram","text":"x"}]}',
      ),
    ).toBeNull();
  });
});
