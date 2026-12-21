import type { SheetContent } from '../types';
import {
  addDocBlock,
  applyMarkdownShortcut,
  createDocBlock,
  duplicateDocBlock,
  moveDocBlock,
  removeDocBlock,
} from '../docBlocks';
import { applyCsvPaste, addSheetColumn, addSheetRow, parseCsv, sheetCellRef } from '../sheet';
import { evaluateSheet, formatScalar, columnIndexToLetters } from '../formula';
import { addSlide, duplicateSlide, moveSlide, removeSlide } from '../slides';

const sheet: SheetContent = {
  columns: [
    { id: 'col-1', label: 'Item' },
    { id: 'col-2', label: 'Value' },
  ],
  rows: [
    { id: 'row-1', cells: { 'col-1': 'Hosting', 'col-2': '10' } },
    { id: 'row-2', cells: { 'col-1': 'Total', 'col-2': '=SUM(B2:B2)' } },
  ],
};

describe('office client helpers', () => {
  it('parses quoted CSV and TSV text', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('"a,b",c\n"line 1\nline 2",d')).toEqual([
      ['a,b', 'c'],
      ['line 1\nline 2', 'd'],
    ]);
    expect(parseCsv('x\ty\n1\t2')).toEqual([
      ['x', 'y'],
      ['1', '2'],
    ]);
  });

  it('pastes CSV from a cell, expanding rows and columns', () => {
    const pasted = applyCsvPaste(sheet, 0, 0, 'A,B,C\n1,2,3\n4,5,6');
    expect(pasted.columns).toHaveLength(3);
    expect(pasted.rows).toHaveLength(3);
    expect(pasted.rows[0].cells).toMatchObject({ 'col-1': 'A', 'col-2': 'B', 'col-3': 'C' });
    expect(pasted.rows[2].cells['col-3']).toBe('6');
    // Existing cells outside the pasted block survive.
    const partial = applyCsvPaste(sheet, 1, 1, '99');
    expect(partial.rows[0].cells['col-1']).toBe('Hosting');
    expect(partial.rows[1].cells['col-2']).toBe('99');
  });

  it('adds rows and columns with fresh ids and cell defaults', () => {
    const withRow = addSheetRow(sheet);
    expect(withRow.rows).toHaveLength(3);
    expect(withRow.rows[2]).toEqual({ id: 'row-3', cells: { 'col-1': '', 'col-2': '' } });
    const withColumn = addSheetColumn(sheet);
    expect(withColumn.columns[2]).toEqual({ id: 'col-3', label: 'C' });
    expect(withColumn.rows[0].cells['col-3']).toBe('');
  });

  it('evaluates formulas with row 1 as the header row', () => {
    const evaluated = evaluateSheet(sheet);
    expect(evaluated.rows[1].cells['col-2'].display).toBe('10');
    expect(evaluated.rows[1].cells['col-2'].raw).toBe('=SUM(B2:B2)');
    expect(sheetCellRef(0, 0)).toBe('A2');
    expect(columnIndexToLetters(2)).toBe('C');
    expect(formatScalar(0.30000000000000004)).toBe('0.3');
  });

  it('evaluates arithmetic, comparisons and errors', () => {
    const content: SheetContent = {
      columns: [{ id: 'a', label: 'A' }],
      rows: [
        { id: 'r1', cells: { a: '2' } },
        { id: 'r2', cells: { a: '=A2*3' } },
        { id: 'r3', cells: { a: '=IF(A2>=2, "yes", "no")' } },
        { id: 'r4', cells: { a: '=1/0' } },
        { id: 'r5', cells: { a: '=A6+1' } },
      ],
    };
    const evaluated = evaluateSheet(content);
    expect(evaluated.rows[1].cells.a.display).toBe('6');
    expect(evaluated.rows[2].cells.a.display).toBe('yes');
    expect(evaluated.rows[3].cells.a.error).toBe('#DIV/0!');
    expect(evaluated.rows[4].cells.a.error).toBe('#CIRC!');
  });

  it('applies markdown-ish shortcuts to paragraphs', () => {
    const paragraph = createDocBlock('paragraph', 'block-1');
    expect(applyMarkdownShortcut(paragraph, '# Title')).toMatchObject({
      type: 'heading',
      level: 1,
      text: 'Title',
    });
    expect(applyMarkdownShortcut(paragraph, '## Sub')).toMatchObject({
      type: 'heading',
      level: 2,
      text: 'Sub',
    });
    expect(applyMarkdownShortcut(paragraph, '- Item')).toMatchObject({
      type: 'list',
      ordered: false,
      items: ['Item'],
    });
    expect(applyMarkdownShortcut(paragraph, '1. First')).toMatchObject({
      type: 'list',
      ordered: true,
      items: ['First'],
    });
    expect(applyMarkdownShortcut(paragraph, '```code')).toMatchObject({
      type: 'code',
      text: 'code',
    });
    expect(applyMarkdownShortcut(paragraph, 'plain')).toMatchObject({
      type: 'paragraph',
      text: 'plain',
    });
  });

  it('adds, moves, duplicates and removes doc blocks', () => {
    let content = addDocBlock({ blocks: [] }, 'paragraph');
    content = addDocBlock(content, 'heading');
    expect(content.blocks.map((block) => block.id)).toEqual(['block-1', 'block-2']);
    content = moveDocBlock(content, 'block-2', 'up');
    expect(content.blocks.map((block) => block.type)).toEqual(['heading', 'paragraph']);
    content = duplicateDocBlock(content, 'block-1');
    expect(content.blocks).toHaveLength(3);
    expect(content.blocks.map((block) => block.id)).toEqual(['block-2', 'block-1', 'block-3']);
    content = removeDocBlock(content, 'block-1');
    expect(content.blocks.map((block) => block.id)).toEqual(['block-2', 'block-3']);
  });

  it('adds, moves, duplicates and removes slides', () => {
    let content = addSlide({ slides: [] }, 'title');
    content = addSlide(content, 'bullets');
    expect(content.slides.map((slide) => slide.id)).toEqual(['slide-1', 'slide-2']);
    content = moveSlide(content, 'slide-2', 'up');
    expect(content.slides.map((slide) => slide.id)).toEqual(['slide-2', 'slide-1']);
    content = duplicateSlide(content, 'slide-2');
    expect(content.slides).toHaveLength(3);
    expect(content.slides[1].id).toBe('slide-3');
    content = removeSlide(content, 'slide-1');
    expect(content.slides.map((slide) => slide.id)).toEqual(['slide-2', 'slide-3']);
  });
});
