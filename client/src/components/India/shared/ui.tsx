import { Alert, Button, Spinner } from '@librechat/client';
import type { ReactNode } from 'react';
import { cn } from '~/utils';

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-4',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
          {description != null && description !== '' && (
            <p className="mt-0.5 text-xs text-text-secondary">{description}</p>
          )}
        </div>
        {actions != null && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: 'success' | 'warning' | 'error' | 'neutral' | 'info';
  children: ReactNode;
}) {
  const toneClass = {
    success: 'border-status-success-border bg-status-success-subtle text-status-success',
    warning: 'border-status-warning-border bg-status-warning-subtle text-status-warning',
    error: 'border-status-error-border bg-status-error-subtle text-status-error',
    info: 'border-status-info-border bg-status-info-subtle text-status-info',
    neutral: 'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
  }[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
        toneClass,
      )}
    >
      {children}
    </span>
  );
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 rounded-xl border border-border-light bg-surface-primary p-6 text-sm text-text-secondary"
    >
      <Spinner className="size-4" aria-hidden="true" />
      {label}
    </div>
  );
}

export function ErrorAlert({
  message,
  onRetry,
  retryLabel = 'Retry',
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <Alert variant="error">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">{message}</span>
        {onRetry != null && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        )}
      </div>
    </Alert>
  );
}

export function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="text-xs text-text-secondary">{children}</p>;
}

const TITLE_KEYS = [
  'title',
  'name',
  'text',
  'label',
  'summary',
  'description',
  'message',
  'subject',
  'action',
  'type',
];

export function itemText(item: unknown): string {
  if (item == null) {
    return '';
  }
  if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
    return String(item);
  }
  if (typeof item === 'object') {
    const record = item as Record<string, unknown>;
    for (const key of TITLE_KEYS) {
      if (typeof record[key] === 'string' && (record[key] as string) !== '') {
        return record[key] as string;
      }
    }
    return JSON.stringify(record);
  }
  return String(item);
}

function KeyValueList({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data).filter(([, value]) => value != null && value !== '');
  if (entries.length === 0) {
    return <EmptyMessage>No details</EmptyMessage>;
  }
  return (
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[minmax(8rem,auto)_1fr]">
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-xs font-medium capitalize text-text-secondary">
            {key.replace(/_/g, ' ')}
          </dt>
          <dd className="min-w-0 text-sm text-text-primary">
            <ValueList value={value} emptyLabel="-" />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ValueList({
  value,
  emptyLabel = 'Nothing here yet',
}: {
  value: unknown;
  emptyLabel?: string;
}) {
  if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) {
    return <EmptyMessage>{emptyLabel}</EmptyMessage>;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return (
      <p className="whitespace-pre-wrap break-words text-sm text-text-primary">{String(value)}</p>
    );
  }
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every((row) => Array.isArray(row))) {
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <tbody>
              {(value as unknown[][]).map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-border-light last:border-b-0">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-2 py-1.5 text-text-primary">
                      {itemText(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return (
      <ul className="flex flex-col gap-1.5">
        {value.map((item, index) => (
          <li
            key={index}
            className="rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-primary"
          >
            {typeof item === 'object' && item !== null ? (
              <KeyValueList data={item as Record<string, unknown>} />
            ) : (
              itemText(item)
            )}
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === 'object') {
    return <KeyValueList data={value as Record<string, unknown>} />;
  }
  return <EmptyMessage>{emptyLabel}</EmptyMessage>;
}

export function ResultBlock({ title, value }: { title: string; value: unknown }) {
  return (
    <SectionCard title={title}>
      <ValueList value={value} />
    </SectionCard>
  );
}

export function fieldNames(fields: unknown): string[] {
  if (Array.isArray(fields)) {
    return fields
      .map((field) => {
        if (typeof field === 'string') {
          return field;
        }
        if (field != null && typeof field === 'object') {
          const record = field as Record<string, unknown>;
          const name = record.name ?? record.key ?? record.id ?? record.label;
          return typeof name === 'string' ? name : '';
        }
        return '';
      })
      .filter((name) => name !== '');
  }
  if (fields != null && typeof fields === 'object') {
    return Object.keys(fields as Record<string, unknown>);
  }
  return [];
}
