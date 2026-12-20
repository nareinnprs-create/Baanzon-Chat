import { useMemo, useState } from 'react';
import { EmptyState } from '@librechat/client';
import { ArrowDown, ArrowUp, ArrowUpDown, Table2, X } from 'lucide-react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { DataFilter, DataTable, SortState } from './types';
import { DATA_LAB_FILTER_OPERATOR_LABELS, DATA_LAB_LABELS } from './labels';
import { formatCell, sortRows } from './analysis';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface DataLabTableProps {
  table: DataTable;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  caption?: string;
  emptyLabel?: string;
  className?: string;
  /** Unfiltered row count, used in the "Showing X of Y" summary. */
  totalRowCount?: number;
  filters?: DataFilter[];
  onRemoveFilter?: (index: number) => void;
  onClearFilters?: () => void;
}

const DEFAULT_COLUMN_WIDTH = 160;
const MIN_COLUMN_WIDTH = 80;
const KEYBOARD_RESIZE_STEP = 16;

function nextSort(current: SortState | null, key: string): SortState | null {
  if (!current || current.key !== key) {
    return { key, direction: 'asc' };
  }
  if (current.direction === 'asc') {
    return { key, direction: 'desc' };
  }
  return null;
}

function ariaSortFor(sort: SortState | null, key: string): 'ascending' | 'descending' | 'none' {
  if (!sort || sort.key !== key) {
    return 'none';
  }
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

function SortIndicator({ sort, columnKey }: { sort: SortState | null; columnKey: string }) {
  if (sort?.key !== columnKey) {
    return <ArrowUpDown className="size-3.5 text-text-muted opacity-60" aria-hidden="true" />;
  }
  if (sort.direction === 'asc') {
    return <ArrowUp className="size-3.5" aria-hidden="true" />;
  }
  return <ArrowDown className="size-3.5" aria-hidden="true" />;
}

/**
 * Spreadsheet-style, accessible table for a {@link DataTable}: sticky header,
 * sortable columns, resizable column widths, active filter chips and a
 * row/column count summary. The sort is controlled by the parent through
 * `sort`/`onSortChange`; the table applies the ordering so a bare render is
 * already sorted.
 */
export default function DataLabTable({
  table,
  sort,
  onSortChange,
  caption,
  emptyLabel,
  className,
  totalRowCount,
  filters = [],
  onRemoveFilter,
  onClearFilters,
}: DataLabTableProps) {
  const localize = useLocalize();
  const [widths, setWidths] = useState<Record<string, number>>({});
  const rows = useMemo(() => sortRows(table.rows, sort, table.columns), [table, sort]);
  const message = emptyLabel ?? localize(DATA_LAB_LABELS.tableEmpty);

  const columnWidths = table.columns.map((column) => widths[column.key] ?? DEFAULT_COLUMN_WIDTH);
  const totalWidth = columnWidths.reduce((sum, width) => sum + width, 0);

  if (table.columns.length === 0) {
    return <EmptyState icon={Table2} title={message} className={className} />;
  }

  const startResize = (key: string, event: ReactMouseEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = widths[key] ?? DEFAULT_COLUMN_WIDTH;
    const handleMove = (moveEvent: MouseEvent) => {
      setWidths((current) => ({
        ...current,
        [key]: Math.max(MIN_COLUMN_WIDTH, startWidth + moveEvent.clientX - startX),
      }));
    };
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const resizeWithKeyboard = (key: string, event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -KEYBOARD_RESIZE_STEP : KEYBOARD_RESIZE_STEP;
    setWidths((current) => ({
      ...current,
      [key]: Math.max(MIN_COLUMN_WIDTH, (current[key] ?? DEFAULT_COLUMN_WIDTH) + delta),
    }));
  };

  const describeFilter = (filter: DataFilter): string => {
    const column = table.columns.find((item) => item.key === filter.column);
    const operatorKey = DATA_LAB_FILTER_OPERATOR_LABELS[filter.operator];
    return `${column?.label ?? filter.column} ${localize(
      DATA_LAB_LABELS[operatorKey],
    )} ${filter.value}`;
  };

  return (
    <div className={cn('flex w-full flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs tabular-nums text-text-secondary" data-testid="datalab-table-summary">
          {localize(DATA_LAB_LABELS.tableSummary, {
            0: rows.length,
            1: totalRowCount ?? rows.length,
            2: table.columns.length,
          })}
        </p>
        {filters.length > 0 ? (
          <ul
            aria-label={localize(DATA_LAB_LABELS.activeFilters)}
            className="flex flex-wrap items-center gap-1.5"
            data-testid="datalab-table-filters"
          >
            {filters.map((filter, index) => (
              <li
                key={`${filter.column}-${filter.operator}-${filter.value}-${index}`}
                className="inline-flex items-center gap-1 rounded-full border border-border-light bg-surface-tertiary py-0.5 pl-2.5 pr-1 text-xs text-text-primary"
              >
                <span>{describeFilter(filter)}</span>
                {onRemoveFilter ? (
                  <button
                    type="button"
                    aria-label={`${localize(DATA_LAB_LABELS.filterRemove)}: ${
                      table.columns.find((item) => item.key === filter.column)?.label ??
                      filter.column
                    }`}
                    onClick={() => onRemoveFilter(index)}
                    className="rounded-full p-0.5 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
            {onClearFilters ? (
              <li>
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="rounded px-1.5 py-0.5 text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  {localize(DATA_LAB_LABELS.filterClear)}
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={Table2} title={message} />
      ) : (
        <div className="max-h-[28rem] w-full overflow-auto rounded-lg border border-border-light">
          <table
            className="border-collapse text-left text-sm"
            style={{ tableLayout: 'fixed', width: totalWidth, minWidth: '100%' }}
          >
            <caption className="sr-only">
              {caption ?? localize(DATA_LAB_LABELS.tableCaption)}
            </caption>
            <colgroup>
              {table.columns.map((column, index) => (
                <col key={column.key} style={{ width: columnWidths[index] }} />
              ))}
            </colgroup>
            <thead className="text-xs text-text-secondary">
              <tr>
                {table.columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={ariaSortFor(sort, column.key)}
                    className="sticky top-0 z-10 border-b border-border-medium bg-surface-secondary px-2 py-2 font-medium"
                  >
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSortChange(nextSort(sort, column.key))}
                        aria-label={localize(DATA_LAB_LABELS.sortBy, { 0: column.label })}
                        title={localize(DATA_LAB_LABELS.sortBy, { 0: column.label })}
                        className="inline-flex min-w-0 items-center gap-1 rounded px-1 py-0.5 hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring-primary"
                      >
                        <span className="truncate">{column.label}</span>
                        <SortIndicator sort={sort} columnKey={column.key} />
                      </button>
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={localize(DATA_LAB_LABELS.resizeColumn, {
                          0: column.label,
                        })}
                        tabIndex={0}
                        onMouseDown={(event) => startResize(column.key, event)}
                        onKeyDown={(event) => resizeWithKeyboard(column.key, event)}
                        className="ml-auto h-4 w-1.5 shrink-0 cursor-col-resize select-none rounded-full bg-border-light hover:bg-border-heavy focus-visible:bg-border-heavy focus-visible:outline-none"
                      />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="hover:bg-surface-hover">
                  {table.columns.map((column) => {
                    const text = formatCell(row[column.key] ?? null, column.type);
                    return (
                      <td
                        key={column.key}
                        title={text}
                        className={cn(
                          'truncate whitespace-nowrap px-2 py-2',
                          column.type === 'number'
                            ? 'text-right tabular-nums'
                            : 'text-text-primary',
                        )}
                      >
                        {text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
