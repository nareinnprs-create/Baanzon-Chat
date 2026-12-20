import { Inbox } from 'lucide-react';
import { EmptyState } from '@librechat/client';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '~/utils';

export interface AdminEmptyStateProps {
  title?: string;
  description: string;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
  role?: 'status' | 'alert';
}

export function AdminEmptyState({
  title,
  description,
  icon = Inbox,
  action,
  className,
  role = 'status',
}: AdminEmptyStateProps) {
  return (
    <div role={role} className={cn(className)}>
      <EmptyState icon={icon} title={title} description={description} action={action} />
    </div>
  );
}

export default AdminEmptyState;
