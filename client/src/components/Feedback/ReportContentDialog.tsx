import React, { useState } from 'react';
import { Flag } from 'lucide-react';
import {
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  OGDialogTrigger,
  Button,
  Label,
  Textarea,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TContentReportTargetType, TCreateFeedbackReport } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useCreateFeedbackReportMutation } from '~/data-provider/Feedback';
import { useLocalize } from '~/hooks';

export type ReportReason =
  | 'offensive'
  | 'sexual'
  | 'violent'
  | 'self_harm'
  | 'illegal'
  | 'spam'
  | 'other';

const REASONS: { value: ReportReason; labelKey: TranslationKeys }[] = [
  { value: 'offensive', labelKey: 'com_ui_report_reason_offensive' as TranslationKeys },
  { value: 'sexual', labelKey: 'com_ui_report_reason_sexual' as TranslationKeys },
  { value: 'violent', labelKey: 'com_ui_report_reason_violent' as TranslationKeys },
  { value: 'self_harm', labelKey: 'com_ui_report_reason_self_harm' as TranslationKeys },
  { value: 'illegal', labelKey: 'com_ui_report_reason_illegal' as TranslationKeys },
  { value: 'spam', labelKey: 'com_ui_report_reason_spam' as TranslationKeys },
  { value: 'other', labelKey: 'com_ui_report_reason_other' as TranslationKeys },
];

const DETAILS_MAX = 500;
const CONTENT_SNAPSHOT_MAX = 4000;

export interface ReportContentDialogProps {
  targetType: TContentReportTargetType;
  targetId?: string;
  conversationId?: string;
  contentSnapshot: string;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** Reusable in-app report dialog for AI-generated messages, agents, and other content. */
export function ReportContentDialog({
  targetType,
  targetId,
  conversationId,
  contentSnapshot,
  trigger,
  open,
  onOpenChange,
}: ReportContentDialogProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [internalOpen, setInternalOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const { mutate: submit, isLoading: submitting } = useCreateFeedbackReportMutation();

  const dialogOpen = open ?? internalOpen;

  const setDialogOpen = (next: boolean) => {
    if (open === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  };

  const handleOpenChange = (next: boolean) => {
    setDialogOpen(next);
    if (!next) {
      setReason(null);
      setDetails('');
    }
  };

  const canSubmit = reason != null && !submitting;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || reason == null) {
      return;
    }
    const trimmedDetails = details.trim();
    const payload: TCreateFeedbackReport = {
      type: 'content_report',
      subject: `Reported ${targetType}: ${reason}`,
      message: trimmedDetails || reason,
      targetType,
      ...(targetId ? { targetId } : {}),
      ...(conversationId ? { conversationId } : {}),
      reason,
      contentSnapshot: contentSnapshot.slice(0, CONTENT_SNAPSHOT_MAX),
    };
    submit(payload, {
      onSuccess: () => {
        handleOpenChange(false);
        showToast({
          message: localize('com_ui_report_success' as TranslationKeys),
          status: 'success',
        });
      },
      onError: () => {
        showToast({
          message: localize('com_ui_report_error' as TranslationKeys),
          status: 'error',
        });
      },
    });
  };

  const defaultTrigger = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={localize('com_ui_report_content' as TranslationKeys)}
    >
      <Flag className="size-4" aria-hidden="true" />
    </Button>
  );

  let triggerElement: React.ReactNode = null;
  if (trigger) {
    triggerElement = <OGDialogTrigger asChild>{trigger}</OGDialogTrigger>;
  } else if (open === undefined) {
    triggerElement = <OGDialogTrigger asChild>{defaultTrigger}</OGDialogTrigger>;
  }

  return (
    <OGDialog open={dialogOpen} onOpenChange={handleOpenChange}>
      {triggerElement}
      <OGDialogContent className="w-11/12 max-w-md" data-testid="report-content-dialog">
        <OGDialogHeader>
          <OGDialogTitle className="text-lg font-medium leading-6">
            {localize('com_ui_report_title' as TranslationKeys)}
          </OGDialogTitle>
        </OGDialogHeader>
        <form onSubmit={handleSubmit}>
          <div
            className="mb-4 flex flex-wrap gap-2"
            role="group"
            aria-label={localize('com_ui_report_reason_label' as TranslationKeys)}
          >
            {REASONS.map(({ value, labelKey }) => (
              <Button
                key={value}
                type="button"
                variant={reason === value ? 'default' : 'outline'}
                aria-pressed={reason === value}
                onClick={() => setReason(value)}
                className="h-8 px-3 text-xs"
                data-testid={`report-reason-${value}`}
              >
                {localize(labelKey)}
              </Button>
            ))}
          </div>
          <div className="mb-4">
            <Label className="mb-1 text-sm font-medium" htmlFor="report-details">
              {localize('com_ui_report_details_label' as TranslationKeys)}
            </Label>
            <Textarea
              id="report-details"
              value={details}
              maxLength={DETAILS_MAX}
              rows={3}
              placeholder={localize('com_ui_report_details_placeholder' as TranslationKeys)}
              onChange={(e) => setDetails(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              {localize('com_ui_cancel')}
            </Button>
            <Button
              type="submit"
              variant="submit"
              disabled={!canSubmit}
              data-testid="report-submit-button"
            >
              {submitting ? (
                <Spinner className="icon-sm" />
              ) : (
                localize('com_ui_report_submit' as TranslationKeys)
              )}
            </Button>
          </div>
        </form>
      </OGDialogContent>
    </OGDialog>
  );
}

export default ReportContentDialog;
