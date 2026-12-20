import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '~/utils';

export interface AdminHeaderProps {
  title: string;
  description?: string;
  icon?: LucideIcon;
  actions?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
}

export function AdminHeader({
  title,
  description,
  icon: Icon,
  actions,
  headingLevel = 3,
  className,
}: AdminHeaderProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <header
      className={cn(
        'flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3',
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon != null && (
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border-light bg-surface-secondary text-text-secondary">
            <Icon className="size-4" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          <Heading className="text-sm font-semibold text-text-primary">{title}</Heading>
          {description != null && description !== '' && (
            <p className="mt-1 text-xs text-text-secondary">{description}</p>
          )}
        </div>
      </div>
      {actions != null && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      )}
    </header>
  );
}

export default AdminHeader;
