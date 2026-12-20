import { useState } from 'react';
import { MessageSquareWarning } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Button,
  useToastContext,
} from '@librechat/client';
import type { TFeedbackReport, TFeedbackReportStatus } from 'librechat-data-provider';
import type { FeedbackModerationAction } from '~/data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  useAllFeedbackReportsQuery,
  useModerateFeedbackReportMutation,
  useUpdateFeedbackStatusMutation,
} from '~/data-provider';
import { AdminEmptyState, AdminLayout, AdminToolbar, localizeKey, useIsAdmin } from './index';
import { useLocalize } from '~/hooks';

type ModeratedFeedbackReport = TFeedbackReport & {
  moderationAction?: FeedbackModerationAction;
  moderatedBy?: string;
  moderatedAt?: string;
  moderationNote?: string;
};

const STATUS_FILTERS: (TFeedbackReportStatus | 'all')[] = [
  'open',
  'in_progress',
  'resolved',
  'closed',
  'all',
];

const STATUS_VALUES: TFeedbackReportStatus[] = ['open', 'in_progress', 'resolved', 'closed'];

function statusFilterKey(filter: TFeedbackReportStatus | 'all'): TranslationKeys {
  return (
    filter === 'all' ? 'com_ui_feedback_filter_all' : `com_ui_feedback_status_${filter}`
  ) as TranslationKeys;
}

function formatDate(iso?: string): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

function FeedbackRow({ report }: { report: ModeratedFeedbackReport }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { mutate: updateStatus } = useUpdateFeedbackStatusMutation();
  const { mutate: moderate, isLoading: moderating } = useModerateFeedbackReportMutation();

  const handleModerate = (action: FeedbackModerationAction) => {
    moderate(
      { id: report.id, action },
      {
        onSuccess: () =>
          showToast({
            message: localize('com_ui_feedback_moderation_success' as TranslationKeys),
            status: 'success',
          }),
        onError: () =>
          showToast({
            message: localize('com_ui_feedback_moderation_error' as TranslationKeys),
            status: 'error',
          }),
      },
    );
  };

  const handleStatusChange = (status: TFeedbackReportStatus) => {
    updateStatus(
      { id: report.id, patch: { status } },
      {
        onSuccess: () =>
          showToast({
            message: localize('com_ui_feedback_moderation_success' as TranslationKeys),
            status: 'success',
          }),
        onError: () =>
          showToast({
            message: localize('com_ui_feedback_moderation_error' as TranslationKeys),
            status: 'error',
          }),
      },
    );
  };

  return (
    <li className="rounded-xl border border-border-light bg-surface-secondary px-3 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
            {localize(`com_ui_feedback_type_${report.type}` as TranslationKeys)}
          </span>
          <span className="truncate text-sm font-medium text-text-primary">{report.subject}</span>
        </div>
        <Select value={report.status} onValueChange={handleStatusChange}>
          <SelectTrigger
            className="h-8 w-36 shrink-0 text-xs"
            aria-label={localize('com_ui_feedback_status_label')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_VALUES.map((status) => (
              <SelectItem key={status} value={status}>
                {localize(`com_ui_feedback_status_${status}` as TranslationKeys)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="mt-1 whitespace-pre-line break-words text-sm text-text-primary">
        {report.message}
      </p>
      {report.type === 'content_report' && (
        <div
          className="mt-2 space-y-1 text-xs text-text-secondary"
          data-testid="content-report-details"
        >
          {report.reason && (
            <p>
              <span className="font-medium">
                {localize('com_ui_feedback_reason' as TranslationKeys)}:
              </span>{' '}
              {report.reason}
            </p>
          )}
          {(report.targetType || report.targetId) && (
            <p className="break-all">
              <span className="font-medium">
                {localize('com_ui_feedback_target' as TranslationKeys)}:
              </span>{' '}
              {[report.targetType, report.targetId].filter(Boolean).join(' · ')}
            </p>
          )}
          {report.conversationId && (
            <p className="break-all">
              <span className="font-medium">
                {localize('com_ui_feedback_conversation' as TranslationKeys)}:
              </span>{' '}
              {report.conversationId}
            </p>
          )}
          {report.contentSnapshot && (
            <div>
              <p className="font-medium">
                {localize('com_ui_feedback_snapshot' as TranslationKeys)}
              </p>
              <pre
                className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border-light bg-surface-primary p-2 text-xs text-text-primary"
                data-testid="content-report-snapshot"
              >
                {report.contentSnapshot}
              </pre>
            </div>
          )}
        </div>
      )}
      {report.type === 'content_report' && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="destructive"
            disabled={report.targetType !== 'message' || moderating}
            onClick={() => handleModerate('remove_content')}
          >
            {localize('com_ui_feedback_remove_content' as TranslationKeys)}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={moderating}
            onClick={() => handleModerate('dismiss')}
          >
            {localize('com_ui_feedback_dismiss' as TranslationKeys)}
          </Button>
        </div>
      )}
      {(report.moderationAction || report.moderatedAt || report.moderationNote) && (
        <div
          className="mt-2 space-y-1 text-xs text-text-secondary"
          data-testid="moderation-details"
        >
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
          {report.moderatedAt && (
            <p>
              <span className="font-medium">
                {localize('com_ui_feedback_moderated_at' as TranslationKeys)}:
              </span>{' '}
              {formatDate(report.moderatedAt)}
            </p>
          )}
          {report.moderationNote && (
            <p className="break-words">
              <span className="font-medium">
                {localize('com_ui_feedback_moderation_note' as TranslationKeys)}:
              </span>{' '}
              {report.moderationNote}
            </p>
          )}
        </div>
      )}
      <p className="mt-1 truncate text-xs text-text-secondary">
        {`${report.email ?? report.userId ?? ''} · ${formatDate(report.submittedAt)}`}
      </p>
    </li>
  );
}

/**
 * Admin triage queue for in-app feedback reports
 * (`GET /api/feedback/admin`, `PATCH /api/feedback/admin/:id`).
 * The backend list is unpaginated by design; revisit if the queue grows.
 */
export default function FeedbackManagement() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const [statusFilter, setStatusFilter] = useState<TFeedbackReportStatus | 'all'>('open');

  const params = statusFilter === 'all' ? {} : { status: statusFilter };
  const { data, isLoading, error, refetch } = useAllFeedbackReportsQuery(
    isAdmin ? params : undefined,
  );
  const reports = (data?.feedback ?? []) as ModeratedFeedbackReport[];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localize('com_ui_feedback_admin')}
      description={localizeKey(localize, 'com_ui_feedback_admin_desc')}
      icon={MessageSquareWarning}
      isLoading={isLoading}
      loadingLabel={localize('com_ui_feedback_admin')}
      error={error != null ? localize('com_ui_feedback_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && reports.length === 0}
      empty={
        <AdminEmptyState
          icon={MessageSquareWarning}
          description={localize('com_ui_feedback_empty')}
        />
      }
      toolbar={
        <AdminToolbar ariaLabel={localize('com_ui_feedback_status_label')}>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={localize('com_ui_feedback_status_label')}
          >
            {STATUS_FILTERS.map((filter) => (
              <Button
                key={filter}
                variant={statusFilter === filter ? 'default' : 'outline'}
                aria-pressed={statusFilter === filter}
                onClick={() => setStatusFilter(filter)}
                className="h-8 px-3 text-xs"
              >
                {localize(statusFilterKey(filter))}
              </Button>
            ))}
          </div>
        </AdminToolbar>
      }
    >
      <ul className="flex flex-col gap-2">
        {reports.map((report) => (
          <FeedbackRow key={report.id} report={report} />
        ))}
      </ul>
    </AdminLayout>
  );
}
