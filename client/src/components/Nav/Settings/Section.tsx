import type { ReactNode } from 'react';
import { cn } from '~/utils';

interface SectionProps {
  heading: string;
  description?: string;
  icon?: ReactNode;
  danger?: boolean;
  children: ReactNode;
}

export default function Section({ heading, description, icon, danger, children }: SectionProps) {
  return (
    <section className="mb-7">
      <div className="mb-2 flex items-start gap-2 px-1">
        {icon != null && (
          <span
            className={cn(
              'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md',
              danger ? 'text-text-destructive' : 'text-text-secondary',
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h3
            className={cn(
              'flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide',
              danger ? 'text-text-destructive' : 'text-text-secondary',
            )}
          >
            {heading}
          </h3>
          {description != null && description !== '' && (
            <p className="mt-0.5 text-xs text-text-secondary">{description}</p>
          )}
        </div>
      </div>
      <div
        className={cn(
          'divide-y divide-border-light overflow-hidden rounded-xl border bg-surface-primary text-sm text-text-primary',
          danger ? 'border-status-error-border' : 'border-border-light',
        )}
      >
        {children}
      </div>
    </section>
  );
}
