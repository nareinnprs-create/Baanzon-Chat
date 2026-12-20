import { Alert, Button, Spinner } from '@librechat/client';
import type { ReactNode } from 'react';
import type { AdminHeaderProps } from './AdminHeader';
import AdminEmptyState from './AdminEmptyState';
import AdminHeader from './AdminHeader';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export interface AdminLayoutProps extends Omit<AdminHeaderProps, 'className'> {
  toolbar?: ReactNode;
  isLoading?: boolean;
  loadingLabel?: string;
  error?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  isEmpty?: boolean;
  empty?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export function AdminLayout({
  title,
  description,
  icon,
  actions,
  headingLevel,
  toolbar,
  isLoading = false,
  loadingLabel,
  error,
  onRetry,
  retryLabel,
  isEmpty = false,
  empty,
  children,
  className,
}: AdminLayoutProps) {
  const localize = useLocalize();
  const hasError = error != null && error !== '';

  let body: ReactNode = children;
  if (isLoading) {
    body = (
      <div
        role="status"
        aria-label={loadingLabel ?? title}
        className="flex items-center justify-center py-6"
      >
        <Spinner className="size-5" aria-hidden="true" />
      </div>
    );
  } else if (hasError) {
    body = (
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
  } else if (isEmpty) {
    body = empty ?? <AdminEmptyState description={localize('com_ui_no_results_found')} />;
  }

  return (
    <section className={cn('flex flex-col gap-3', className)} aria-label={title}>
      <AdminHeader
        title={title}
        description={description}
        icon={icon}
        actions={actions}
        headingLevel={headingLevel}
      />
      {toolbar}
      {body}
    </section>
  );
}

export default AdminLayout;
