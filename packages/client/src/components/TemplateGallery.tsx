import type { LucideIcon } from 'lucide-react';
import { cn } from '~/utils';

export interface TemplateItem {
  /** Stable identity; the caller uses it to apply the template. */
  id: string;
  title: string;
  /** One line on what the template produces. */
  description?: string;
  icon?: LucideIcon;
}

export interface TemplateGalleryProps {
  items: TemplateItem[];
  onSelect: (item: TemplateItem) => void;
  className?: string;
}

/**
 * The starting-point gallery every module ships instead of a blank page. A card
 * is a button, not a link: selecting one fills the module's own form in place,
 * so the browser must not navigate.
 */
export default function TemplateGallery({
  items,
  onSelect,
  className,
}: TemplateGalleryProps): JSX.Element {
  return (
    <ul className={cn('grid list-none gap-2 p-0 sm:grid-cols-2', className)}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onSelect(item)}
              className="flex w-full items-start gap-3 rounded-lg border border-border-light bg-transparent p-3 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2"
            >
              {Icon != null && (
                <Icon className="mt-0.5 size-4 flex-none text-text-secondary" aria-hidden={true} />
              )}
              <span className="flex flex-col">
                <span className="text-sm font-medium text-text-primary">{item.title}</span>
                {item.description != null && (
                  <span className="mt-0.5 text-xs text-text-secondary">{item.description}</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
