import { useCallback, useEffect, useRef, useState } from 'react';
import { TrashIcon } from 'lucide-react';
import { Button, TooltipAnchor, useToastContext } from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import { useDeleteConversationTagMutation } from '~/data-provider';
import UndoToast from '~/components/Sharing/UndoToast';
import { NotificationSeverity } from '~/common';
import { useLocalize } from '~/hooks';

const UNDO_WINDOW_MS = 5000;

/**
 * Deferred bookmark delete: the request is only sent after the undo window
 * closes, so undo needs no server-side restore and cannot lose the tag.
 */
export default function UndoDeleteBookmarkButton({ bookmark }: { bookmark: string }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const mutation = useDeleteConversationTagMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_bookmarks_delete_success') });
    },
    onError: () => {
      showToast({
        message: localize('com_ui_bookmarks_delete_error'),
        severity: NotificationSeverity.ERROR,
      });
    },
  });
  const mutationRef = useRef(mutation);
  mutationRef.current = mutation;

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const commit = useCallback(() => {
    if (!pendingRef.current) {
      return;
    }
    pendingRef.current = false;
    clearTimer();
    setPending(false);
    void mutationRef.current.mutateAsync(bookmark).catch(() => {});
  }, [bookmark, clearTimer]);

  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(
    () => () => {
      if (pendingRef.current) {
        commitRef.current();
      }
    },
    [],
  );

  const schedule = () => {
    if (pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    setPending(true);
    clearTimer();
    timerRef.current = window.setTimeout(() => commitRef.current(), UNDO_WINDOW_MS);
  };

  const undo = () => {
    pendingRef.current = false;
    clearTimer();
    setPending(false);
    showToast({ message: localize('com_ui_bookmarks_restored' as TranslationKeys) });
  };

  return (
    <>
      <TooltipAnchor
        description={localize('com_ui_delete')}
        render={
          <Button
            variant="ghost"
            aria-label={localize('com_ui_bookmarks_delete')}
            onClick={schedule}
            disabled={pending}
            className="h-8 w-8 p-0"
          >
            <TrashIcon />
          </Button>
        }
      />
      {pending && (
        <UndoToast
          message={localize('com_ui_bookmarks_deleted_undo' as TranslationKeys, { bookmark })}
          undoLabel={localize('com_ui_bookmarks_undo' as TranslationKeys)}
          onUndo={undo}
          onDismiss={commit}
          testId="bookmark-undo-toast"
        />
      )}
    </>
  );
}
