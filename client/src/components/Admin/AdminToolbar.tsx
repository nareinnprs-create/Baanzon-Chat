import type { ReactNode } from 'react';
import { cn } from '~/utils';

export interface AdminToolbarProps {
  children?: ReactNode;
  actions?: ReactNode;
  ariaLabel?: string;
  className?: string;
}

export function AdminToolbar({ children, actions, ariaLabel, className }: AdminToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label={ariaLabel}
      className={cn(
        'flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between',
        className,
      )}
    >
      {children != null && (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      )}
      {actions != null && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export default AdminToolbar;
