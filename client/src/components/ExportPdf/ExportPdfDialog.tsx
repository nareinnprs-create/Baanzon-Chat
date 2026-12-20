import { useId, useMemo } from 'react';
import { FileText, Printer } from 'lucide-react';
import {
  Alert,
  Button,
  Dropdown,
  EmptyState,
  OGDialog,
  OGDialogTemplate,
  Radio,
  Spinner,
} from '@librechat/client';
import type { TMessage } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { ExportPdfScope, ExportPdfStatus, ExportTemplate } from './types';
import type { TranslationKeys } from '~/hooks';
import { linearizeThread } from './citations';
import { useLocalize } from '~/hooks';

type ExportPdfDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The active thread's messages; the dialog linearizes and labels them. */
  messages: TMessage[];
  isLoading?: boolean;
  scope: ExportPdfScope;
  onScopeChange: (scope: ExportPdfScope) => void;
  template: ExportTemplate;
  onTemplateChange: (template: ExportTemplate) => void;
  /** Include inline citation markers and the numbered source list. */
  includeCitations?: boolean;
  onIncludeCitationsChange?: (include: boolean) => void;
  /** Include the branded header and footer. */
  includeBranding?: boolean;
  onIncludeBrandingChange?: (include: boolean) => void;
  selectedMessageId: string | null;
  onSelectedMessageChange: (messageId: string) => void;
  /** Batch scope: the ticked messages, in thread order. */
  selectedMessageIds?: string[];
  onSelectedMessageIdsChange?: (messageIds: string[]) => void;
  /** Offered once a document has printed: a link the reader can send instead. */
  canShareLink?: boolean;
  shareLinkCopied?: boolean;
  shareLinkError?: string | null;
  onCopyShareLink?: () => void;
  status: ExportPdfStatus;
  error?: string | null;
  onExport: () => void;
};

const OPTION_TEXT_LIMIT = 72;

/**
 * Presentational export dialog. It owns only the markup and its open state via
 * the parent; scope, selection, status and the print run all arrive as props so
 * the dialog can be tested without the data layer.
 */
export default function ExportPdfDialog({
  open,
  onOpenChange,
  messages,
  isLoading = false,
  scope,
  onScopeChange,
  template,
  onTemplateChange,
  includeCitations = true,
  onIncludeCitationsChange,
  includeBranding = true,
  onIncludeBrandingChange,
  selectedMessageId,
  onSelectedMessageChange,
  selectedMessageIds = [],
  onSelectedMessageIdsChange = () => {},
  canShareLink = false,
  shareLinkCopied = false,
  shareLinkError = null,
  onCopyShareLink,
  status,
  error,
  onExport,
}: ExportPdfDialogProps) {
  const localize = useLocalize();
  const scopeLabelId = useId();
  const templateLabelId = useId();

  const thread = useMemo(() => linearizeThread(messages), [messages]);

  const messageOptions = useMemo(
    () =>
      thread.map((message) => {
        const sender = message.isCreatedByUser
          ? localize('com_ui_user')
          : message.sender || localize('com_ui_assistant');
        const text = (message.text ?? '').replace(/\s+/g, ' ').trim();
        const preview =
          text.length > OPTION_TEXT_LIMIT ? `${text.slice(0, OPTION_TEXT_LIMIT)}…` : text;
        return { value: message.messageId ?? '', label: `${sender}: ${preview}` };
      }),
    [thread, localize],
  );

  const isEmpty = !isLoading && messages.length === 0;
  const busy = status === 'preparing' || status === 'printing';
  const canExport =
    !isLoading &&
    !isEmpty &&
    !busy &&
    (scope === 'conversation' ||
      (scope === 'message' && selectedMessageId != null && selectedMessageId !== '') ||
      (scope === 'selection' && selectedMessageIds.length > 0));

  const toggleSelected = (messageId: string, checked: boolean) => {
    const next = checked
      ? [...selectedMessageIds, messageId]
      : selectedMessageIds.filter((id) => id !== messageId);
    onSelectedMessageIdsChange(next);
  };

  const scopeOptions = [
    { value: 'conversation', label: localize('com_ui_export_pdf_scope_conversation') },
    { value: 'message', label: localize('com_ui_export_pdf_scope_message') },
    { value: 'selection', label: localize('com_ui_export_pdf_scope_selection') },
  ];

  const templateOptions = [
    { value: 'report', label: localize('com_ui_export_pdf_template_report') },
    { value: 'brief', label: localize('com_ui_export_pdf_template_brief') },
    { value: 'study', label: localize('com_ui_export_pdf_template_study') },
  ];

  const selection = (
    <Button
      type="button"
      variant="default"
      onClick={onExport}
      disabled={!canExport}
      aria-label={localize('com_ui_export_pdf_action')}
      data-testid="export-pdf-run"
    >
      {busy ? <Spinner className="size-4" /> : <Printer className="size-4" aria-hidden="true" />}
      {localize('com_ui_export_pdf_action')}
    </Button>
  );

  let statusRegion: ReactNode = null;
  if (busy) {
    statusRegion = (
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-text-secondary"
        data-testid="export-pdf-status"
      >
        <Spinner className="size-4" aria-hidden="true" />
        {status === 'preparing'
          ? localize('com_ui_export_pdf_preparing')
          : localize('com_ui_export_pdf_printing')}
      </p>
    );
  } else if (status === 'success') {
    statusRegion = (
      <Alert variant="success" role="status" data-testid="export-pdf-status">
        <div className="flex flex-col gap-2">
          <span>{localize('com_ui_export_pdf_success')}</span>
          {canShareLink && onCopyShareLink ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onCopyShareLink}
                data-testid="export-pdf-share-link"
              >
                {shareLinkCopied
                  ? localize('com_ui_export_pdf_share_copied')
                  : localize('com_ui_export_pdf_share_link')}
              </Button>
            </div>
          ) : null}
          {shareLinkError != null && shareLinkError !== '' ? (
            <span role="alert" className="text-xs text-status-error">
              {shareLinkError}
            </span>
          ) : null}
        </div>
      </Alert>
    );
  } else if (status === 'empty') {
    statusRegion = (
      <Alert variant="warning" data-testid="export-pdf-status">
        {localize('com_ui_export_pdf_empty')}
      </Alert>
    );
  } else if (status === 'error') {
    statusRegion = (
      <Alert variant="error" data-testid="export-pdf-status">
        <div className="flex flex-col gap-2">
          <span>{error || localize('com_ui_export_pdf_error')}</span>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={onExport}>
              {localize('com_ui_retry')}
            </Button>
          </div>
        </div>
      </Alert>
    );
  }

  let main: ReactNode = null;
  if (isLoading) {
    main = (
      <p role="status" className="flex items-center gap-2 px-1 py-4 text-sm text-text-secondary">
        <Spinner className="size-4" aria-hidden="true" />
        {localize('com_ui_loading')}
      </p>
    );
  } else if (isEmpty) {
    main = (
      <EmptyState
        icon={FileText}
        title={localize('com_ui_export_pdf_empty_title')}
        description={localize('com_ui_export_pdf_empty')}
      />
    );
  } else {
    main = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <span id={scopeLabelId} className="text-sm font-medium text-text-primary">
            {localize('com_ui_export_pdf_scope')}
          </span>
          <Radio
            options={scopeOptions}
            value={scope}
            onChange={(value) => onScopeChange(value as ExportPdfScope)}
            disabled={busy}
            fullWidth
            aria-labelledby={scopeLabelId}
          />
        </div>
        {scope === 'message' && (
          <div className="flex flex-col gap-2" data-testid="export-pdf-message-select">
            <span className="text-sm font-medium text-text-primary">
              {localize('com_ui_export_pdf_select_message')}
            </span>
            <Dropdown
              value={selectedMessageId ?? ''}
              onChange={onSelectedMessageChange}
              options={messageOptions}
              ariaLabel={localize('com_ui_export_pdf_select_message')}
              disabled={busy || messageOptions.length === 0}
              sizeClasses="w-full"
              testId="export-pdf-message-dropdown"
            />
          </div>
        )}
        {scope === 'selection' && (
          <fieldset
            className="flex max-h-56 flex-col gap-1 overflow-y-auto"
            data-testid="export-pdf-selection-list"
          >
            <legend className="mb-1 text-sm font-medium text-text-primary">
              {localize('com_ui_export_pdf_select_messages')}
            </legend>
            {messageOptions.map((option) => (
              <label
                key={option.value}
                className="flex items-start gap-2 rounded-md p-1 text-xs text-text-primary hover:bg-surface-hover"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0"
                  checked={selectedMessageIds.includes(option.value)}
                  onChange={(event) => toggleSelected(option.value, event.target.checked)}
                  disabled={busy}
                />
                <span className="min-w-0 break-words">{option.label}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="flex flex-col gap-2">
          <span id={templateLabelId} className="text-sm font-medium text-text-primary">
            {localize('com_ui_export_pdf_template')}
          </span>
          <Radio
            options={templateOptions}
            value={template}
            onChange={(value) => onTemplateChange(value as ExportTemplate)}
            disabled={busy}
            fullWidth
            aria-labelledby={templateLabelId}
          />
        </div>
        <fieldset className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-secondary p-3">
          <legend className="px-1 text-xs font-medium text-text-secondary">
            {localize('com_ui_export_pdf_include' as TranslationKeys, {
              defaultValue: 'Include',
            })}
          </legend>
          <label className="flex items-center gap-2 text-sm text-text-primary">
            <input
              type="checkbox"
              className="size-4 shrink-0 rounded border-border-light accent-accent-primary"
              checked={includeCitations}
              onChange={(event) => onIncludeCitationsChange?.(event.target.checked)}
              disabled={busy}
              data-testid="export-pdf-include-citations"
            />
            <span>
              {localize('com_ui_export_pdf_include_citations' as TranslationKeys, {
                defaultValue: 'Citations and sources',
              })}
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm text-text-primary">
            <input
              type="checkbox"
              className="size-4 shrink-0 rounded border-border-light accent-accent-primary"
              checked={includeBranding}
              onChange={(event) => onIncludeBrandingChange?.(event.target.checked)}
              disabled={busy}
              data-testid="export-pdf-include-branding"
            />
            <span>
              {localize('com_ui_export_pdf_include_branding' as TranslationKeys, {
                defaultValue: 'Branded header and footer',
              })}
            </span>
          </label>
        </fieldset>
        {statusRegion}
      </div>
    );
  }

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={localize('com_ui_export_pdf_title')}
        description={localize('com_ui_export_pdf_description')}
        main={main}
        buttons={selection}
        showCancelButton={true}
        className="max-h-[calc(100dvh-2rem)] w-11/12 max-w-lg"
        mainClassName="px-4 sm:px-6"
      />
    </OGDialog>
  );
}
