import type { SheetContent } from './types';
import { evaluateSheet, formatScalar, columnIndexToLetters } from './formula';

function values(content: SheetContent, colId = 'a'): string[] {
  const evaluated = evaluateSheet(content);
  return evaluated.rows.map((row) => row.cells[colId].display);
}

describe('office formula evaluator', () => {
  it('converts column indexes to letters', () => {
    expect(columnIndexToLetters(0)).toBe('A');
    expect(columnIndexToLetters(25)).toBe('Z');
    expect(columnIndexToLetters(26)).toBe('AA');
  });

  it('evaluates literals and arithmetic', () => {
    const content: SheetContent = {
      columns: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      rows: [
        { id: 'r1', cells: { a: '10', b: '5' } },
        { id: 'r2', cells: { a: '=A2+B2*2', b: '=(A2-B2)/2' } },
        { id: 'r3', cells: { a: '=-A2+2^3', b: '=A2&" pts"' } },
      ],
    };
    const evaluated = evaluateSheet(content);
    expect(evaluated.rows[0].cells.a.display).toBe('10');
    expect(evaluated.rows[1].cells.a.display).toBe('20');
    expect(evaluated.rows[1].cells.b.display).toBe('2.5');
    expect(evaluated.rows[2].cells.a.display).toBe('-2');
    expect(evaluated.rows[2].cells.b.display).toBe('10 pts');
  });

  it('treats row 1 as the column-label header row', () => {
    const content: SheetContent = {
      columns: [{ id: 'a', label: 'Item' }],
      rows: [{ id: 'r1', cells: { a: '=A1&"!"' } }],
    };
    expect(evaluateSheet(content).rows[0].cells.a.display).toBe('Item!');
  });

  it('evaluates ranges and functions', () => {
    const content: SheetContent = {
      columns: [{ id: 'a', label: 'A' }],
      rows: [
        { id: 'r1', cells: { a: '2' } },
        { id: 'r2', cells: { a: '4' } },
        { id: 'r3', cells: { a: 'text' } },
        { id: 'r4', cells: { a: '=SUM(A2:A4)' } },
        { id: 'r5', cells: { a: '=AVERAGE(A2:A3)' } },
        { id: 'r6', cells: { a: '=MIN(A2:A3)' } },
        { id: 'r7', cells: { a: '=MAX(A2:A3)' } },
        { id: 'r8', cells: { a: '=COUNT(A2:A4)' } },
        { id: 'r9', cells: { a: '=COUNTA(A2:A4)' } },
        { id: 'r10', cells: { a: '=ROUND(10/3, 2)' } },
        { id: 'r11', cells: { a: '=ABS(-7)' } },
        { id: 'r12', cells: { a: '=IF(A2>1, "yes", "no")' } },
      ],
    };
    const result = values(content);
    expect(result).toEqual(['2', '4', 'text', '6', '3', '2', '4', '2', '3', '3.33', '7', 'yes']);
  });

  it('reports formula errors', () => {
    const content: SheetContent = {
      columns: [{ id: 'a', label: 'A' }],
      rows: [
        { id: 'r1', cells: { a: '=1/0' } },
        { id: 'r2', cells: { a: '=UNKNOWN(1)' } },
        { id: 'r3', cells: { a: '=XFE1+1' } },
        { id: 'r4', cells: { a: '=A5+1' } },
        { id: 'r5', cells: { a: '=SUM(A1' } },
      ],
    };
    const evaluated = evaluateSheet(content);
    expect(evaluated.rows[0].cells.a.error).toBe('#DIV/0!');
    expect(evaluated.rows[1].cells.a.error).toBe('#NAME?');
    expect(evaluated.rows[2].cells.a.error).toBe('#REF!');
    expect(evaluated.rows[3].cells.a.error).toBe('#CIRC!');
    expect(evaluated.rows[4].cells.a.error).toBe('#ERROR!');
  });

  it('formats scalar values', () => {
    expect(formatScalar(null)).toBe('');
    expect(formatScalar(true)).toBe('TRUE');
    expect(formatScalar(0.30000000000000004)).toBe('0.3');
  });
});
