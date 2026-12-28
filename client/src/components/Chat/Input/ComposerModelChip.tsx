import { useContext, useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';
import type { TConversation } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  EFFORT_LABELS,
  EFFORT_LEVELS,
  fallbackChainLabels,
  normalizeEffort,
  resolveRouteMeta,
  routeBadgeLabel,
  toReasoningEffort,
} from '~/components/Chat/Menus/Endpoints/modelRoutingMeta';
import { ChatContext } from '~/Providers/ChatContext';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * Compact model/mode chip inside the composer. It reads the conversation's
 * current model and delegates to the existing header selector, so there is a
 * single model picker and no duplicate accessible name with the shell agent.
 * Also exposes the per-conversation thinking effort and the auto-route lane.
 */
export default function ComposerModelChip({
  conversation,
  disabled = false,
}: {
  conversation: TConversation | null;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  const chatContext = useContext(ChatContext);
  const setConversation = chatContext?.setConversation;
  const model = conversation?.model?.trim();
  const endpoint = (conversation?.endpointType ?? conversation?.endpoint ?? '').trim();
  const label = model || endpoint;
  const [localEffort, setLocalEffort] = useState(() =>
    normalizeEffort(conversation?.reasoning_effort),
  );
  useEffect(() => {
    setLocalEffort(normalizeEffort(conversation?.reasoning_effort));
  }, [conversation?.reasoning_effort]);

  if (!label) {
    return null;
  }

  const effort = chatContext ? normalizeEffort(conversation?.reasoning_effort) : localEffort;
  const routeMeta = resolveRouteMeta(model || conversation?.spec);
  const routeLabel = routeBadgeLabel(routeMeta);
  const fallback = fallbackChainLabels(routeMeta).join(' → ');

  const openModelSelector = () => {
    const trigger = document.querySelector<HTMLElement>('[data-testid="model-selector-button"]');
    trigger?.click();
  };

  const cycleEffort = () => {
    const next = EFFORT_LEVELS[(EFFORT_LEVELS.indexOf(effort) + 1) % EFFORT_LEVELS.length];
    const value = toReasoningEffort(next);
    setLocalEffort(next);
    setConversation?.((prev: any) => ({
      ...(prev ?? conversation ?? {}),
      reasoning_effort: value,
    }));
  };

  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        data-testid="composer-model-chip"
        aria-label={`${localize('com_ui_model')}: ${label}`}
        aria-haspopup="menu"
        title={localize('com_ui_select_model')}
        disabled={disabled}
        onClick={openModelSelector}
        className={cn(
          'inline-flex min-h-11 max-w-[11rem] shrink-0 items-center gap-1.5 rounded-xl border border-border-light px-2.5',
          'text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
          'disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        <Cpu className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
        <span
          data-testid="composer-route-badge"
          data-lane={routeMeta?.lane ?? 'auto'}
          title={`${localize('com_ui_auto_route' as TranslationKeys)}: ${routeLabel} · ${localize('com_ui_fallback_chain' as TranslationKeys)}: ${fallback}`}
          className="shrink-0 rounded-full border border-border-light bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-text-tertiary"
        >
          {routeLabel}
        </span>
      </button>
      <button
        type="button"
        data-testid="composer-effort-button"
        data-effort={effort}
        aria-label={`${localize('com_ui_thinking_effort' as TranslationKeys)}: ${EFFORT_LABELS[effort]}`}
        title={`${localize('com_ui_thinking_effort' as TranslationKeys)}: ${EFFORT_LABELS[effort]}`}
        disabled={disabled}
        onClick={cycleEffort}
        className={cn(
          'inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border-light px-2',
          'text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
          'disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        {EFFORT_LABELS[effort]}
      </button>
    </div>
  );
}
