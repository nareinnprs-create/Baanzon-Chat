import { Button, Label, Spinner } from '@librechat/client';
import type { TFeedbackReport } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { TranslationKeys } from '~/hooks';
import { useMyFeedbackReportsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';

function formatDate(iso?: string): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

function ReportItem({ report }: { report: TFeedbackReport }) {
  const localize = useLocalize();
  const submittedAt = formatDate(report.submittedAt ?? report.createdAt);

  return (
    <li className="rounded-lg border border-border-light bg-surface-secondary px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
            {localize(`com_ui_feedback_type_${report.type}` as TranslationKeys)}
          </span>
          <span className="truncate text-sm font-medium text-text-primary">{report.subject}</span>
        </div>
        <span className="shrink-0 rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {localize(`com_ui_feedback_status_${report.status}` as TranslationKeys)}
        </span>
      </div>
      {report.type === 'content_report' && (
        <div className="mt-2 space-y-1 text-xs text-text-secondary">
          {report.reason && (
            <p>
              <span className="font-medium">
                {localize('com_ui_feedback_reason' as TranslationKeys)}:
              </span>{' '}
              {localize(`com_ui_report_reason_${report.reason}` as TranslationKeys)}
            </p>
          )}
          {report.moderationAction && (
            <p>
              <span className="font-medium">
                {localize('com_ui_feedback_moderation_action' as TranslationKeys)}:
              </span>{' '}
              {localize(
                `com_ui_feedback_moderation_action_${report.moderationAction}` as TranslationKeys,
              )}
            </p>
          )}
        </div>
      )}
      {submittedAt && (
        <p className="mt-1 text-xs text-text-secondary">
          {localize('com_ui_feedback_submitted_at' as TranslationKeys)}: {submittedAt}
        </p>
      )}
    </li>
  );
}

/** Read-only list of the signed-in user's own feedback and content reports. */
export default function MyReports() {
  const localize = useLocalize();
  const { data, isLoading, isError, refetch } = useMyFeedbackReportsQuery();
  const reports = data?.feedback ?? [];

  let body: ReactNode;
  if (isLoading) {
    body = (
      <p role="status" className="flex items-center gap-2 text-sm text-text-secondary">
        <Spinner className="size-4" aria-hidden="true" />
        {localize('com_ui_loading' as TranslationKeys)}
      </p>
    );
  } else if (isError) {
    body = (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-text-destructive">
        <span>{localize('com_ui_feedback_load_error' as TranslationKeys)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => refetch()}>
          {localize('com_ui_retry' as TranslationKeys)}
        </Button>
      </div>
    );
  } else if (reports.length === 0) {
    body = (
      <p className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-secondary">
        {localize('com_ui_feedback_empty' as TranslationKeys)}
      </p>
    );
  } else {
    body = (
      <ul className="flex flex-col gap-2">
        {reports.map((report) => (
          <ReportItem key={report.id} report={report} />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-testid="my-reports">
      <Label>{localize('com_ui_feedback_my_reports' as TranslationKeys)}</Label>
      {body}
    </div>
  );
}
