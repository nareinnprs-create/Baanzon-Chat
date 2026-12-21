import { Check, RefreshCw, Sparkles } from 'lucide-react';
import { Alert, Button, Skeleton, Spinner } from '@librechat/client';
import type { ReactNode } from 'react';
import type { DailyBrief } from './types';
import useTasksLocalize from './useTasksLocalize';
import { formatBriefGeneratedAt } from './utils';
import { cn } from '~/utils';

interface DailyBriefCardProps {
  brief: DailyBrief | null;
  timezone: string;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onGenerate: () => void;
  onMarkRead: () => void;
  isGenerating?: boolean;
  isMarkingRead?: boolean;
}

export default function DailyBriefCard({
  brief,
  timezone,
  isLoading,
  isError,
  onRetry,
  onGenerate,
  onMarkRead,
  isGenerating = false,
  isMarkingRead = false,
}: DailyBriefCardProps) {
  const t = useTasksLocalize();
  const unread = brief != null && brief.readAt == null;

  let body: ReactNode;
  if (isLoading) {
    body = (
      <div role="status" aria-live="polite" className="space-y-2">
        <span className="sr-only">{t('com_ui_tasks_brief_loading')}</span>
        <Skeleton className="h-3 w-3/4" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    );
  } else if (isError) {
    body = (
      <Alert variant="error">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{t('com_ui_tasks_brief_error')}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {t('com_ui_tasks_retry')}
          </Button>
        </div>
      </Alert>
    );
  } else if (brief == null) {
    body = (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm font-medium text-text-primary">
          {t('com_ui_tasks_brief_empty_title')}
        </p>
        <p className="text-xs text-text-secondary">{t('com_ui_tasks_brief_empty_description')}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isGenerating}
          onClick={onGenerate}
        >
          {isGenerating ? (
            <>
              <Spinner className="size-4" aria-hidden="true" />
              {t('com_ui_tasks_brief_generating')}
            </>
          ) : (
            <>
              <Sparkles className="size-4" aria-hidden="true" />
              {t('com_ui_tasks_brief_generate')}
            </>
          )}
        </Button>
      </div>
    );
  } else {
    body = (
      <div className="space-y-3">
        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-text-primary">
          {brief.summary}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-light pt-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                brief.source === 'llm'
                  ? 'border-status-info-border bg-status-info-subtle text-status-info'
                  : 'border-border-light bg-surface-tertiary text-text-secondary',
              )}
            >
              {t(
                brief.source === 'llm'
                  ? 'com_ui_tasks_brief_source_llm'
                  : 'com_ui_tasks_brief_source_fallback',
              )}
            </span>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[11px] font-medium',
                unread
                  ? 'bg-status-info-subtle text-status-info'
                  : 'bg-surface-tertiary text-text-secondary',
              )}
            >
              {t(unread ? 'com_ui_tasks_brief_unread' : 'com_ui_tasks_brief_read')}
            </span>
            <span>
              {t('com_ui_tasks_brief_generated_at', {
                date: formatBriefGeneratedAt(brief.generatedAt, brief.timezone || timezone),
              })}
            </span>
          </div>
          {unread && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isMarkingRead}
              onClick={onMarkRead}
            >
              <Check className="size-4" aria-hidden="true" />
              {t('com_ui_tasks_brief_mark_read')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label={t('com_ui_tasks_brief_title')}
      className="rounded-xl border border-border-light bg-surface-secondary p-4"
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-text-secondary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-text-primary">
            {t('com_ui_tasks_brief_title')}
          </h2>
        </div>
        {brief != null && !isLoading && !isError && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isGenerating}
            aria-label={t('com_ui_tasks_brief_generate')}
            onClick={onGenerate}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </Button>
        )}
      </header>
      {body}
    </section>
  );
}
