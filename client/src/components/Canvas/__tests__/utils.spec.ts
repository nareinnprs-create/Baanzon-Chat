import type { CanvasDocument } from '../types';
import { documentExportFilename, documentToMarkdown } from '../utils';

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
});
