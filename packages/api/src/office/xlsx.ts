import type { SheetContent } from './types';
import { evaluateSheet, type FormulaScalar } from './formula';
import { validateOoxmlPackage } from './ooxml';

const NUMERIC_LITERAL = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

type SheetJsCell = {
  t?: 'n' | 's' | 'b' | 'e' | 'd' | 'z';
  v?: string | number | boolean | Date;
  f?: string;
  z?: string;
};

function scalarCell(value: FormulaScalar): { t: SheetJsCell['t']; v: SheetJsCell['v'] } {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { t: 'n', v: value };
  }
  if (typeof value === 'boolean') {
    return { t: 'b', v: value };
  }
  if (value == null) {
    return { t: 's', v: '' };
  }
  return { t: 's', v: String(value) };
}

function plainCell(raw: string): SheetJsCell | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  if (NUMERIC_LITERAL.test(trimmed)) {
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      return { t: 'n', v: numeric };
    }
  }
  if (/^true$/i.test(trimmed)) {
    return { t: 'b', v: true };
  }
  if (/^false$/i.test(trimmed)) {
    return { t: 'b', v: false };
  }
  return { t: 's', v: raw };
}

export async function generateXlsx(title: string, content: SheetContent): Promise<Buffer> {
  const XLSX = await import('xlsx');
  const columns =
    Array.isArray(content.columns) && content.columns.length > 0
      ? content.columns
      : [{ id: 'col-1', label: 'A' }];
  const rows = Array.isArray(content.rows) ? content.rows : [];
  const evaluated = evaluateSheet({ columns, rows });
  const worksheet: Record<string, SheetJsCell | unknown> = {};

  columns.forEach((column, colIndex) => {
    const ref = XLSX.utils.encode_cell({ r: 0, c: colIndex });
    worksheet[ref] = { t: 's', v: column.label || `Column ${colIndex + 1}` };
  });

  rows.forEach((row, rowIndex) => {
    const evaluatedRow = evaluated.rows[rowIndex];
    columns.forEach((column, colIndex) => {
      const raw = row.cells?.[column.id] ?? '';
      const ref = XLSX.utils.encode_cell({ r: rowIndex + 1, c: colIndex });
      if (raw.trim().startsWith('=')) {
        const cell = evaluatedRow?.cells?.[column.id];
        const cached = cell?.error ?? scalarCell(cell?.value ?? null);
        if (typeof cached === 'string') {
          worksheet[ref] = { t: 's', v: cached, f: raw.trim().slice(1) } satisfies SheetJsCell;
        } else {
          worksheet[ref] = {
            t: cached.t,
            v: cached.v,
            f: raw.trim().slice(1),
          } satisfies SheetJsCell;
        }
        return;
      }
      const cell = plainCell(raw);
      if (cell) {
        worksheet[ref] = cell;
      }
    });
  });

  worksheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: rows.length, c: columns.length - 1 },
  });
  worksheet['!cols'] = columns.map((column) => ({
    wch: Math.min(60, Math.max(12, (column.label || '').length + 4)),
  }));

  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: title || 'Untitled spreadsheet',
    Author: 'Baanzon Chat',
    CreatedDate: new Date(),
  };
  XLSX.utils.book_append_sheet(
    workbook,
    worksheet as unknown as import('xlsx').WorkSheet,
    'Sheet1',
  );
  const output = XLSX.write(workbook, {
    type: 'buffer',
    bookType: 'xlsx',
    compression: true,
  }) as Buffer | Uint8Array;
  const buffer = Buffer.isBuffer(output) ? output : Buffer.from(output);

  await validateOoxmlPackage(buffer, [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/worksheets/sheet1.xml',
  ]);
  return buffer;
}
