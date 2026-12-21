import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Input } from '@librechat/client';
import type { ClipboardEvent } from 'react';
import type { SheetContent } from './types';
import {
  addSheetColumn,
  addSheetRow,
  applyCsvPaste,
  setColumnLabel,
  setSheetCell,
  sheetCellRef,
} from './sheet';
import { OFFICE_LABELS as L, useOfficeLocalize } from './labels';
import { columnIndexToLetters, evaluateSheet } from './formula';
import { cn } from '~/utils';

export interface SheetsEditorProps {
  content: SheetContent;
  onChange: (next: SheetContent) => void;
}

/**
 * Spreadsheet grid: editable column labels and cells, formula display via the
 * shared evaluator, add row/column controls and CSV/TSV paste that expands the
 * grid from the focused cell.
 */
export default function SheetsEditor({ content, onChange }: SheetsEditorProps) {
  const t = useOfficeLocalize();
  const [activeCell, setActiveCell] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const evaluated = useMemo(() => evaluateSheet(content), [content]);

  const safeRow = Math.min(activeCell.row, Math.max(0, content.rows.length - 1));
  const safeCol = Math.min(activeCell.col, Math.max(0, content.columns.length - 1));
  const activeRef =
    content.rows.length > 0 && content.columns.length > 0 ? sheetCellRef(safeRow, safeCol) : null;

  const handlePaste = (
    event: ClipboardEvent<HTMLInputElement>,
    rowIndex: number,
    colIndex: number,
  ) => {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (text === '') {
      return;
    }
    const isTabular = /[\r\n\t]/.test(text) || text.split(',').length > 1;
    if (!isTabular) {
      return;
    }
    event.preventDefault();
    onChange(applyCsvPaste(content, rowIndex, colIndex, text));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 text-xs text-text-secondary">
        <p>{t(L.sheetFormulaHint)}</p>
        <p>{t(L.sheetPasteHint)}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(addSheetRow(content))}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {t(L.sheetAddRow)}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(addSheetColumn(content))}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {t(L.sheetAddColumn)}
        </Button>
        {activeRef ? (
          <span className="text-xs text-text-secondary" aria-live="polite">
            {t(L.sheetActiveCell, { 0: activeRef })}
          </span>
        ) : null}
      </div>

      {content.rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-light bg-surface-secondary p-6 text-center text-sm text-text-secondary">
          {t(L.sheetEmpty)}
        </div>
      ) : null}

      {content.columns.length > 0 ? (
        <div className="overflow-auto rounded-xl border border-border-light">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-surface-secondary">
                <th
                  scope="col"
                  className="w-12 border border-border-light px-2 py-1 text-xs text-text-secondary"
                >
                  {'#'}
                </th>
                {content.columns.map((column, colIndex) => {
                  const letter = columnIndexToLetters(colIndex);
                  return (
                    <th
                      key={column.id}
                      scope="col"
                      className="min-w-32 border border-border-light p-1 text-left"
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="px-1 text-[10px] font-medium text-text-muted">
                          {letter}
                        </span>
                        <Input
                          aria-label={t(L.sheetColumnLabel, { 0: letter })}
                          value={column.label}
                          onChange={(event) =>
                            onChange(setColumnLabel(content, column.id, event.target.value))
                          }
                          className="h-8 min-w-28 font-medium"
                        />
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {content.rows.map((row, rowIndex) => {
                const evaluatedRow = evaluated.rows[rowIndex];
                return (
                  <tr key={row.id}>
                    <th
                      scope="row"
                      aria-label={t(L.sheetRowLabel, { 0: rowIndex + 2 })}
                      className="border border-border-light bg-surface-secondary px-2 py-1 text-center text-xs font-normal text-text-secondary"
                    >
                      {rowIndex + 2}
                    </th>
                    {content.columns.map((column, colIndex) => {
                      const ref = sheetCellRef(rowIndex, colIndex);
                      const raw = row.cells[column.id] ?? '';
                      const isFormula = raw.trim().startsWith('=');
                      const cell = evaluatedRow?.cells[column.id];
                      const isActive = safeRow === rowIndex && safeCol === colIndex;
                      return (
                        <td
                          key={column.id}
                          className={cn(
                            'border border-border-light p-0 align-top',
                            isActive && 'ring-1 ring-inset ring-ring-primary',
                          )}
                        >
                          <Input
                            aria-label={t(L.sheetCellLabel, { 0: ref })}
                            value={raw}
                            onFocus={() => setActiveCell({ row: rowIndex, col: colIndex })}
                            onChange={(event) =>
                              onChange(setSheetCell(content, row.id, column.id, event.target.value))
                            }
                            onPaste={(event) => handlePaste(event, rowIndex, colIndex)}
                            className="h-8 min-w-28 rounded-none border-0 bg-transparent px-2 text-sm"
                          />
                          {isFormula ? (
                            <span
                              data-testid={`formula-result-${ref}`}
                              className={cn(
                                'block px-2 pb-1 text-[10px] leading-4',
                                cell?.error ? 'text-status-error' : 'text-text-secondary',
                              )}
                            >
                              {cell?.error ?? cell?.display ?? ''}
                            </span>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
