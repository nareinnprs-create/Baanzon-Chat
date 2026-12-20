import React from 'react';
import { Inbox, type LucideIcon } from 'lucide-react';
import { Alert, Button, EmptyState, Spinner } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export interface WorkspaceTab {
  id: string;
  label: string;
  icon?: React.ReactNode;
}

export interface WorkspaceShellProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  tabs?: WorkspaceTab[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  sidebar?: React.ReactNode;
  sidebarLabel?: string;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  loading?: boolean;
  loadingLabel?: string;
  error?: string | null;
  onRetry?: () => void;
  empty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyIcon?: LucideIcon;
  emptyAction?: React.ReactNode;
}

/**
 * Shared workspace frame for Data Lab, Deep Research, Workflow, Skills, Canvas,
 * Projects, Library and admin-style surfaces: consistent header, tabs, optional
 * side rail, scroll region and loading/error/empty states on semantic tokens.
 */
export default function WorkspaceShell({
  title,
  description,
  icon,
  actions,
  tabs,
  activeTab,
  onTabChange,
  sidebar,
  sidebarLabel,
  children,
  className,
  contentClassName,
  loading = false,
  loadingLabel,
  error = null,
  onRetry,
  empty = false,
  emptyTitle,
  emptyDescription,
  emptyIcon,
  emptyAction,
}: WorkspaceShellProps) {
  const localize = useLocalize();
  const hasTabs = Array.isArray(tabs) && tabs.length > 0;

  let body: React.ReactNode;
  if (loading) {
    body = (
      <div
        role="status"
        aria-live="polite"
        className="flex h-full min-h-[12rem] items-center justify-center gap-2 p-6 text-sm text-text-secondary"
      >
        <Spinner className="size-4" aria-hidden="true" />
        {loadingLabel ?? localize('com_ui_loading')}
      </div>
    );
  } else if (error != null && error !== '') {
    body = (
      <div className="p-4 sm:p-6">
        <Alert variant="error">
          <div className="flex flex-col items-start gap-2">
            <span className="text-sm">{error}</span>
            {onRetry != null && (
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                {localize('com_ui_retry')}
              </Button>
            )}
          </div>
        </Alert>
      </div>
    );
  } else if (empty) {
    body = (
      <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-3 p-6 text-center">
        <EmptyState
          icon={emptyIcon ?? Inbox}
          title={emptyTitle ?? title}
          description={emptyDescription ?? ''}
        />
        {emptyAction}
      </div>
    );
  } else {
    body = children;
  }

  return (
    <section
      aria-label={title}
      className={cn(
        'flex h-full min-h-0 w-full flex-col bg-surface-primary text-text-primary',
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border-light px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          {icon != null && (
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-border-light bg-surface-secondary text-text-secondary">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold tracking-tight text-text-primary">
              {title}
            </h1>
            {description != null && description !== '' && (
              <p className="mt-0.5 text-xs leading-5 text-text-secondary">{description}</p>
            )}
          </div>
        </div>
        {actions != null && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>

      {hasTabs && (
        <div
          role="tablist"
          aria-label={title}
          className="flex gap-1 overflow-x-auto border-b border-border-light px-4 py-1.5 sm:px-6"
        >
          {tabs!.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onTabChange?.(tab.id)}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                  selected
                    ? 'bg-surface-tertiary text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {sidebar != null && (
          <aside
            aria-label={sidebarLabel ?? `${title} sidebar`}
            className="hidden w-64 shrink-0 overflow-y-auto border-r border-border-light bg-surface-primary-alt p-3 lg:block"
          >
            {sidebar}
          </aside>
        )}
        <main className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto', contentClassName)}>
          {body}
        </main>
      </div>
    </section>
  );
}
