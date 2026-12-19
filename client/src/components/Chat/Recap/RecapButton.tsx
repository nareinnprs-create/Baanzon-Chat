import { useEffect, useMemo, useRef, useState } from 'react';
import * as Ariakit from '@ariakit/react';
import { useParams } from 'react-router-dom';
import { QueryKeys } from 'librechat-data-provider';
import { Button, TooltipAnchor } from '@librechat/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Flag, Loader, ScrollText } from 'lucide-react';
import type { TMessage } from 'librechat-data-provider';
import { ReportContentDialog } from '~/components/Feedback/ReportContentDialog';
import { useSiblingIndexes } from '~/components/Chat/Messages/Thread/state';
import { buildRecapTranscript, getRecapBranchKeys } from './transcript';
import { useCopyToClipboard, useLocalize } from '~/hooks';
import { useRewriteMutation } from '~/data-provider';

/** X7 Session recap: one-shot summarize of the active-branch transcript. */
export default function RecapButton() {
  const localize = useLocalize();
  const { conversationId: routeId } = useParams();
  const queryClient = useQueryClient();
  const rootKey = routeId ?? '';
  const queryKey = useMemo(() => [QueryKeys.messages, rootKey], [rootKey]);

  const { data: messages } = useQuery<TMessage[]>(
    queryKey,
    async () => queryClient.getQueryData<TMessage[]>(queryKey) ?? [],
    { enabled: false },
  );
  const branchKeys = useMemo(() => getRecapBranchKeys(messages, rootKey), [messages, rootKey]);
  const siblingIndexes = useSiblingIndexes(branchKeys);

  /** Active-branch transcript, oldest first, capped under the route's 32k. */
  const transcript = useMemo(
    () => buildRecapTranscript(messages, rootKey, (key) => siblingIndexes[key] ?? 0),
    [messages, rootKey, siblingIndexes],
  );
  const signature = `${rootKey}\u0000${transcript}`;
  const signatureRef = useRef(signature);
  const stale = signatureRef.current !== signature;

  const [open, setOpen] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [savedRecap, setSavedRecap] = useState<{ signature: string; text: string } | null>(null);
  const rewrite = useRewriteMutation();
  const { reset } = rewrite;
  const savedText = !stale && savedRecap?.signature === signature ? savedRecap.text : undefined;
  const copyToClipboard = useCopyToClipboard({ text: savedText ?? rewrite.data?.text ?? '' });

  useEffect(() => {
    if (signatureRef.current === signature) {
      return;
    }
    signatureRef.current = signature;
    reset();
    setIsCopied(false);
    setOpen(false);
  }, [signature, reset]);

  useEffect(() => {
    if (rootKey === '') {
      setSavedRecap(null);
      return;
    }
    try {
      const raw = localStorage.getItem(`recap:${rootKey}`);
      const parsed = raw ? (JSON.parse(raw) as { signature?: string; text?: string }) : null;
      setSavedRecap(
        parsed?.signature === signature && typeof parsed.text === 'string'
          ? { signature, text: parsed.text }
          : null,
      );
    } catch {
      setSavedRecap(null);
    }
  }, [rootKey, signature]);

  useEffect(() => {
    const text = rewrite.data?.text;
    if (!text || stale) {
      return;
    }
    setSavedRecap({ signature, text });
    try {
      localStorage.setItem(`recap:${rootKey}`, JSON.stringify({ signature, text }));
    } catch {
      /** localStorage can be unavailable in private/embedded contexts. */
    }
  }, [rewrite.data?.text, rootKey, signature, stale]);

  const popover = Ariakit.usePopoverStore({ placement: 'bottom-end', open, setOpen });
  const disabled = transcript.length === 0;
  const isPending = !stale && rewrite.isPending;
  const isError = !stale && rewrite.isError;
  const data = stale
    ? undefined
    : (rewrite.data ??
      (savedRecap?.signature === signature ? { text: savedRecap.text } : undefined));

  const requestRecap = () => {
    if (disabled || isPending) {
      return;
    }
    rewrite.mutate({ text: transcript, mode: 'recap' });
  };

  const toggle = () => {
    const next = !open;
    if (next && !data && !isError && !disabled && !isPending) {
      requestRecap();
    }
    setOpen(next);
  };

  const handleCopy = () => {
    copyToClipboard(setIsCopied);
  };

  return (
    <>
      <TooltipAnchor
        description={localize('com_ui_recap')}
        render={
          <button
            type="button"
            onClick={toggle}
            disabled={disabled}
            aria-label={localize('com_ui_recap')}
            aria-expanded={open}
            className="rounded-lg p-2 text-text-secondary transition-colors hover:bg-surface-tertiary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:opacity-40"
          >
            <ScrollText className="size-4" aria-hidden="true" />
          </button>
        }
      />
      <Ariakit.Popover
        store={popover}
        gutter={8}
        className="z-50 max-h-[60vh] w-[min(24rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-border-medium bg-surface-primary p-4 shadow-lg"
        aria-label={localize('com_ui_recap')}
      >
        {isPending && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-sm text-text-secondary"
          >
            <Loader className="size-3.5 animate-spin" aria-hidden="true" />
            <span>{localize('com_ui_recap_loading')}</span>
          </div>
        )}
        {isError && (
          <div className="space-y-2">
            <p role="alert" className="text-status-destructive text-sm">
              {localize('com_ui_recap_error')}
            </p>
            <Button type="button" size="sm" variant="subtle" onClick={requestRecap}>
              {localize('com_ui_retry')}
            </Button>
          </div>
        )}
        {data && (
          <div className="space-y-3">
            <div className="whitespace-pre-wrap break-words text-sm text-text-primary">
              {data.text}
            </div>
            <div className="flex items-center justify-end gap-2">
              <ReportContentDialog
                targetType="recap"
                targetId={routeId}
                conversationId={routeId}
                contentSnapshot={data.text}
                trigger={
                  <Button
                    type="button"
                    size="sm"
                    variant="subtle"
                    aria-label={localize('com_ui_report_content')}
                  >
                    <Flag className="size-3.5" aria-hidden="true" />
                    {localize('com_ui_report_content')}
                  </Button>
                }
              />
              <Button
                type="button"
                size="sm"
                variant="subtle"
                onClick={handleCopy}
                aria-label={localize('com_ui_copy_summary')}
              >
                {isCopied ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                {localize(isCopied ? 'com_ui_copied' : 'com_ui_copy')}
              </Button>
            </div>
          </div>
        )}
      </Ariakit.Popover>
    </>
  );
}
