import {
  Alert,
  Button,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useMediaQuery,
} from '@librechat/client';
import type { ReactNode } from 'react';
import AdminEmptyState from './AdminEmptyState';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export interface AdminColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  headerClassName?: string;
  hideOnMobile?: boolean;
}

export interface AdminDataTablePagination {
  offset: number;
  limit: number;
  total: number;
  onOffsetChange: (offset: number) => void;
}

export interface AdminDataTableProps<T> {
  rows: T[];
  columns: AdminColumn<T>[];
  getRowId: (row: T) => string;
  caption?: string;
  ariaLabel?: string;
  isLoading?: boolean;
  loadingLabel?: string;
  error?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  empty?: ReactNode;
  emptyDescription?: string;
  renderMobileCard?: (row: T) => ReactNode;
  pagination?: AdminDataTablePagination;
  className?: string;
  rowClassName?: string;
}

export function AdminDataTable<T>({
  rows,
  columns,
  getRowId,
  caption,
  ariaLabel,
  isLoading = false,
  loadingLabel,
  error,
  onRetry,
  retryLabel,
  empty,
  emptyDescription,
  renderMobileCard,
  pagination,
  className,
  rowClassName,
}: AdminDataTableProps<T>) {
  const localize = useLocalize();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const hasError = error != null && error !== '';

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label={loadingLabel ?? localize('com_ui_loading')}
        className="flex items-center justify-center py-6"
      >
        <Spinner className="size-5" aria-hidden="true" />
      </div>
    );
  }

  if (hasError) {
    return (
      <Alert variant="error" role="alert">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-words">{error}</span>
          {onRetry != null && (
            <Button size="sm" variant="outline" onClick={onRetry}>
              {retryLabel ?? localize('com_ui_retry')}
            </Button>
          )}
        </div>
      </Alert>
    );
  }

  if (rows.length === 0) {
    return (
      <>
        {empty ?? (
          <AdminEmptyState description={emptyDescription ?? localize('com_ui_no_results_found')} />
        )}
      </>
    );
  }

  const mobileColumns = columns.filter((column) => !column.hideOnMobile);
  const showPagination = pagination != null && pagination.total > pagination.limit;

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {isMobile ? (
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <li
              key={getRowId(row)}
              className={cn(
                'rounded-xl border border-border-light bg-surface-secondary p-3 text-sm text-text-primary',
                rowClassName,
              )}
            >
              {renderMobileCard != null ? (
                renderMobileCard(row)
              ) : (
                <dl className="flex flex-col gap-1.5">
                  {mobileColumns.map((column) => (
                    <div
                      key={column.id}
                      className="flex flex-wrap items-baseline justify-between gap-2"
                    >
                      <dt className="text-xs text-text-secondary">{column.header}</dt>
                      <dd className="min-w-0 text-right text-sm text-text-primary">
                        {column.cell(row)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border-light">
          <Table aria-label={ariaLabel ?? caption}>
            {caption != null && <caption className="sr-only">{caption}</caption>}
            <TableHeader>
              <TableRow>
                {columns.map((column) => (
                  <TableHead key={column.id} scope="col" className={column.headerClassName}>
                    {column.header}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={getRowId(row)} className={rowClassName}>
                  {columns.map((column) => (
                    <TableCell key={column.id} className={column.className}>
                      {column.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {showPagination && pagination != null && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-text-secondary">
            {`${pagination.offset + 1}–${Math.min(pagination.offset + rows.length, pagination.total)} / ${pagination.total}`}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pagination.offset === 0}
              onClick={() =>
                pagination.onOffsetChange(Math.max(0, pagination.offset - pagination.limit))
              }
            >
              {localize('com_ui_prev')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pagination.offset + pagination.limit >= pagination.total}
              onClick={() => pagination.onOffsetChange(pagination.offset + pagination.limit)}
            >
              {localize('com_ui_next')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminDataTable;
