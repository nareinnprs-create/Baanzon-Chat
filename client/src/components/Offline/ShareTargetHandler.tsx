import { useEffect, useState } from 'react';
import { Share2, X } from 'lucide-react';
import { getNewConversationDraftId, setDraft } from '~/utils/drafts';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import useLocalize from '~/hooks/useLocalize';
import cn from '~/utils/cn';

export type SharedPayload = {
  title: string;
  text: string;
  url: string;
};

/** Parses the manifest `share_target` GET params (`title`, `text`, `url`). */
export const parseShareParams = (search: string): SharedPayload | null => {
  const params = new URLSearchParams(search);
  const title = (params.get('title') ?? '').trim();
  const text = (params.get('text') ?? '').trim();
  const url = (params.get('url') ?? '').trim();
  if (title === '' && text === '' && url === '') {
    return null;
  }
  return { title, text, url };
};

export const formatSharedText = (payload: SharedPayload): string =>
  [payload.title, payload.text, payload.url].filter((part) => part !== '').join('\n');

type ShareTargetHandlerProps = {
  /** Override query string for tests/SSR; defaults to `window.location.search`. */
  search?: string;
  /** Custom handler; defaults to seeding a new-chat draft and navigating to `/c/new`. */
  onShare?: (payload: SharedPayload) => void;
  /** Called instead of hiding the strip when the user dismisses it. */
  onDismiss?: () => void;
  className?: string;
};

/**
 * Share-target landing UI for `share_target.action` (`/share`). Reads the
 * shared title/text/url, previews it, and drops it into a new-chat draft.
 */
export default function ShareTargetHandler({
  search,
  onShare,
  onDismiss,
  className,
}: ShareTargetHandlerProps) {
  const localize = useLocalize();
  const copy = (key: string, fallback: string): string =>
    localizeOrFallback(localize, key, fallback);
  const rawSearch = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const [payload, setPayload] = useState<SharedPayload | null>(() => parseShareParams(rawSearch));

  useEffect(() => {
    setPayload(parseShareParams(rawSearch));
  }, [rawSearch]);

  if (payload == null) {
    return null;
  }

  const sharedText = formatSharedText(payload);

  const accept = (): void => {
    if (onShare != null) {
      onShare(payload);
      setPayload(null);
      return;
    }
    setDraft({ id: getNewConversationDraftId(), value: sharedText });
    setPayload(null);
    if (typeof window !== 'undefined') {
      window.location.assign('/c/new');
    }
  };

  return (
    <div
      data-testid="share-target"
      role="region"
      aria-label={copy('com_ui_share_target', 'Shared with Baanzon')}
      className={cn(
        'flex flex-wrap items-center gap-2 border-b border-border-light bg-surface-secondary px-3 py-2 text-xs text-text-secondary',
        className,
      )}
    >
      <Share2 className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="font-medium text-text-primary">
        {copy('com_ui_share_target', 'Shared with Baanzon')}
      </span>
      <span data-testid="share-target-preview" className="line-clamp-2 flex-1 break-words">
        {sharedText}
      </span>
      <button
        type="button"
        data-testid="share-target-use"
        onClick={accept}
        className={cn(
          'inline-flex min-h-11 items-center rounded-lg border border-border-light px-2.5',
          'font-medium text-text-primary transition-colors hover:bg-surface-hover',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        )}
      >
        {copy('com_ui_share_use_in_chat', 'Use in new chat')}
      </button>
      <button
        type="button"
        data-testid="share-target-dismiss"
        aria-label={copy('com_ui_dismiss', 'Dismiss')}
        onClick={() => {
          setPayload(null);
          onDismiss?.();
        }}
        className={cn(
          'inline-flex size-11 items-center justify-center rounded-lg text-text-secondary',
          'transition-colors hover:bg-surface-hover',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        )}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
