import { Globe } from 'lucide-react';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import { useLocalize, useHasAccess } from '~/hooks';
import { useBadgeRowContext } from '~/Providers';
import { badgeAccents } from './accents';
import { cn } from '~/utils';

/** Primary web-search toggle for the composer toolbar; the same state the old
 *  badge row exposed, promoted out of the overflow so it is one tap away. */
export default function ComposerWebSearchToggle({ disabled = false }: { disabled?: boolean }) {
  const localize = useLocalize();
  const canUseWebSearch = useHasAccess({
    permissionType: PermissionTypes.WEB_SEARCH,
    permission: Permissions.USE,
  });
  const context = useBadgeRowContext();
  const webSearch = context?.webSearch;

  if (!canUseWebSearch || !webSearch) {
    return null;
  }

  const active = Boolean(webSearch.toggleState);
  const label = localize('com_ui_web_search');

  return (
    <button
      type="button"
      data-testid="composer-web-search-toggle"
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={() => webSearch.debouncedChange?.({ value: !active })}
      className={cn(
        'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2.5',
        'text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        'disabled:cursor-not-allowed disabled:opacity-50',
        active
          ? badgeAccents.blue
          : 'border-border-light text-text-secondary hover:bg-surface-hover hover:text-text-primary',
      )}
    >
      <Globe className="size-4" aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
