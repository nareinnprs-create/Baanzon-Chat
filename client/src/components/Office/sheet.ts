import type { SheetColumn, SheetContent, SheetRow } from './types';
import { columnIndexToLetters } from './formula';
import { nextEntityId } from './model';

function detectDelimiter(text: string): string {
  if (text.includes('\t')) {
    return '\t';
  }
  if (text.includes(';') && !text.includes(',')) {
    return ';';
  }
  return ',';
}

/** Parses CSV/TSV text (quoted fields and embedded newlines supported). */
export function parseCsv(text: string): string[][] {
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const source = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      continue;
    }
    if (ch === '\n') {
      pushRow();
      continue;
    }
    field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    pushRow();
  }
  while (rows.length > 0 && rows[rows.length - 1].every((cell) => cell === '')) {
    rows.pop();
  }
  return rows;
}

export function sheetCellRef(rowIndex: number, colIndex: number): string {
  return `${columnIndexToLetters(colIndex)}${rowIndex + 2}`;
}

export function addSheetRow(content: SheetContent): SheetContent {
  const id = nextEntityId(
    'row',
    content.rows.map((row) => row.id),
  );
  const cells: Record<string, string> = {};
  for (const column of content.columns) {
    cells[column.id] = '';
  }
  return { ...content, rows: [...content.rows, { id, cells }] };
}

export function addSheetColumn(content: SheetContent): SheetContent {
  const id = nextEntityId(
    'col',
    content.columns.map((column) => column.id),
  );
  const label = columnIndexToLetters(content.columns.length);
  const column: SheetColumn = { id, label };
  const rows: SheetRow[] = content.rows.map((row) => ({
    ...row,
    cells: { ...row.cells, [id]: '' },
  }));
  return { columns: [...content.columns, column], rows };
}

export function setSheetCell(
  content: SheetContent,
  rowId: string,
  columnId: string,
  value: string,
): SheetContent {
  return {
    ...content,
    rows: content.rows.map((row) =>
      row.id === rowId ? { ...row, cells: { ...row.cells, [columnId]: value } } : row,
    ),
  };
}

export function setColumnLabel(
  content: SheetContent,
  columnId: string,
  label: string,
): SheetContent {
  return {
    ...content,
    columns: content.columns.map((column) =>
      column.id === columnId ? { ...column, label } : column,
    ),
  };
}

/**
 * Fills the grid starting at (startRow, startCol) with parsed CSV/TSV cells,
 * adding rows and columns as needed. Existing cells outside the pasted range
 * are preserved.
 */
export function applyCsvPaste(
  content: SheetContent,
  startRow: number,
  startCol: number,
  text: string,
): SheetContent {
  const parsed = parseCsv(text);
  if (parsed.length === 0) {
    return content;
  }
  const width = parsed.reduce((max, row) => Math.max(max, row.length), 0);
  const columns = [...content.columns];
  while (columns.length < startCol + width) {
    const index = columns.length;
    columns.push({
      id: nextEntityId(
        'col',
        columns.map((column) => column.id),
      ),
      label: columnIndexToLetters(index),
    });
  }
  const rows = content.rows.map((row) => ({ ...row, cells: { ...row.cells } }));
  const ensureRows = (needed: number) => {
    while (rows.length < needed) {
      const id = nextEntityId(
        'row',
        rows.map((row) => row.id),
      );
      const cells: Record<string, string> = {};
      for (const column of columns) {
        cells[column.id] = '';
      }
      rows.push({ id, cells });
    }
  };
  // Make sure every existing row has keys for the newly added columns.
  for (const row of rows) {
    for (const column of columns) {
      if (row.cells[column.id] === undefined) {
        row.cells[column.id] = '';
      }
    }
  }
  ensureRows(startRow + parsed.length);
  parsed.forEach((parsedRow, rowOffset) => {
    const targetRow = rows[startRow + rowOffset];
    if (!targetRow) {
      return;
    }
    parsedRow.forEach((value, colOffset) => {
      const column = columns[startCol + colOffset];
      if (column) {
        targetRow.cells[column.id] = value;
      }
    });
  });
  return { columns, rows };
}
