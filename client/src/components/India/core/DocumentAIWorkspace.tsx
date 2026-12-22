import { useState, type ChangeEvent, type FormEvent } from 'react';
import { FileText, Trash2, Upload } from 'lucide-react';
import { Button, Label, Textarea } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DocumentAction, DocumentRecord } from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  ResultBlock,
  SectionCard,
  StatusBadge,
  ValueList,
  itemText,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

const ACTIONS: DocumentAction[] = ['study', 'expense', 'task', 'invoice'];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function confidenceText(confidence: number | undefined): string | null {
  if (typeof confidence !== 'number' || Number.isNaN(confidence)) {
    return null;
  }
  const pct = confidence <= 1 ? Math.round(confidence * 100) : Math.round(confidence);
  return `${pct}%`;
}

export default function DocumentAIWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [imageBase64, setImageBase64] = useState('');
  const [fileName, setFileName] = useState('');
  const [current, setCurrent] = useState<DocumentRecord | null>(null);
  const [action, setAction] = useState<DocumentAction>('study');
  const [actionResult, setActionResult] = useState<{
    action: DocumentAction;
    result: unknown;
  } | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const documentsQuery = useQuery(['india', 'documents'], () => indiaApi.getDocuments(), {
    staleTime: 30_000,
  });

  const ocrMutation = useMutation(
    (payload: { text?: string; imageBase64?: string; fileName?: string }) =>
      indiaApi.ocrDocument(payload),
    {
      onSuccess: (response) => {
        setCurrent(response.document);
        setActionResult(null);
        setMutationError(null);
        void queryClient.invalidateQueries(['india', 'documents']);
      },
      onError: (error) =>
        setMutationError(
          errorMessage(error, l('com_ui_india_document_ocr_error', 'Could not extract document.')),
        ),
    },
  );

  const deleteMutation = useMutation((id: string) => indiaApi.deleteDocument(id), {
    onSuccess: (_response, id) => {
      setCurrent((doc) => (doc?.id === id ? null : doc));
      setActionResult(null);
      setMutationError(null);
      void queryClient.invalidateQueries(['india', 'documents']);
    },
    onError: (error) =>
      setMutationError(
        errorMessage(error, l('com_ui_india_document_delete_error', 'Could not delete document.')),
      ),
  });

  const actionMutation = useMutation(
    (payload: { id: string; action: DocumentAction }) =>
      indiaApi.documentAction(payload.id, payload.action),
    {
      onSuccess: (response, variables) => {
        setActionResult({ action: variables.action, result: response.result ?? response });
        setMutationError(null);
      },
      onError: (error) =>
        setMutationError(
          errorMessage(error, l('com_ui_india_document_action_error', 'Could not run action.')),
        ),
    },
  );

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file == null) {
      return;
    }
    try {
      const base64 = await readFileAsBase64(file);
      setImageBase64(base64);
      setFileName(file.name);
      setMutationError(null);
    } catch (error) {
      setMutationError(
        errorMessage(error, l('com_ui_india_document_file_error', 'Could not read image.')),
      );
    }
  };

  const handleExtract = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed === '' && imageBase64 === '') {
      return;
    }
    ocrMutation.mutate({
      ...(trimmed !== '' ? { text: trimmed } : {}),
      ...(imageBase64 !== '' ? { imageBase64 } : {}),
      ...(fileName !== '' ? { fileName } : {}),
    });
  };

  const documents = documentsQuery.data?.documents ?? [];
  const confidence = confidenceText(current?.confidence);
  const piiValue = current?.piiRedacted;

  return (
    <WorkspaceShell
      title={l('com_ui_india_documents_title', 'Document AI')}
      description={l(
        'com_ui_india_documents_description',
        'Extract fields and tables from pasted text or a document photo, then turn them into study notes, expenses, tasks or invoices.',
      )}
      icon={<FileText className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <SectionCard title={l('com_ui_india_documents_new_title', 'New document')}>
          <form onSubmit={handleExtract} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="india-doc-text" className="text-xs text-text-secondary">
                {l('com_ui_india_document_text_label', 'Document text')}
              </Label>
              <Textarea
                id="india-doc-text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={l(
                  'com_ui_india_document_text_placeholder',
                  'Paste a receipt, bill, notes or form text...',
                )}
                rows={4}
              />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="india-doc-file" className="text-xs text-text-secondary">
                  {l('com_ui_india_document_image_label', 'Upload document image')}
                </Label>
                <input
                  id="india-doc-file"
                  type="file"
                  accept="image/*"
                  aria-label={l('com_ui_india_document_image_label', 'Upload document image')}
                  onChange={(event) => void handleFile(event)}
                  className="block text-sm text-text-secondary file:mr-3 file:rounded-lg file:border file:border-border-light file:bg-surface-secondary file:px-3 file:py-1.5 file:text-sm file:text-text-primary"
                />
              </div>
              {fileName !== '' && (
                <div className="flex items-center gap-2">
                  <StatusBadge tone="info">{fileName}</StatusBadge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setImageBase64('');
                      setFileName('');
                    }}
                  >
                    {l('com_ui_india_document_remove_image', 'Remove image')}
                  </Button>
                </div>
              )}
              <Button
                type="submit"
                variant="default"
                size="sm"
                disabled={ocrMutation.isLoading || (text.trim() === '' && imageBase64 === '')}
              >
                <Upload className="size-4" aria-hidden="true" />
                {l('com_ui_india_document_extract', 'Extract document')}
              </Button>
            </div>
          </form>
          {mutationError != null && <ErrorAlert message={mutationError} />}
        </SectionCard>

        {current != null && (
          <SectionCard
            title={current.title ?? l('com_ui_india_document_result_title', 'Extracted document')}
            description={current.createdAt}
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {current.type != null && <StatusBadge tone="info">{current.type}</StatusBadge>}
                {confidence != null && (
                  <StatusBadge tone="neutral">
                    {l('com_ui_india_document_confidence', 'Confidence')} {confidence}
                  </StatusBadge>
                )}
                {Array.isArray(piiValue) ? (
                  piiValue.length > 0 ? (
                    <StatusBadge tone="warning">
                      {piiValue.length} {l('com_ui_india_document_pii_redacted', 'PII redacted')}
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">
                      {l('com_ui_india_document_no_pii', 'No PII found')}
                    </StatusBadge>
                  )
                ) : (
                  <StatusBadge tone={piiValue === true ? 'success' : 'neutral'}>
                    {piiValue === true
                      ? l('com_ui_india_document_pii_redacted', 'PII redacted')
                      : l('com_ui_india_document_no_pii', 'No PII found')}
                  </StatusBadge>
                )}
              </div>
            }
          >
            {current.text != null && current.text !== '' && (
              <p className="whitespace-pre-wrap break-words rounded-lg border border-border-light bg-surface-secondary p-3 text-sm text-text-primary">
                {current.text}
              </p>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  {l('com_ui_india_document_fields', 'Fields')}
                </h3>
                <ValueList
                  value={current.fields}
                  emptyLabel={l('com_ui_india_document_no_fields', 'No fields extracted.')}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  {l('com_ui_india_document_tables', 'Tables')}
                </h3>
                <ValueList
                  value={current.tables}
                  emptyLabel={l('com_ui_india_document_no_tables', 'No tables extracted.')}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="india-doc-action" className="text-xs text-text-secondary">
                  {l('com_ui_india_document_action_label', 'Turn into')}
                </Label>
                <select
                  id="india-doc-action"
                  value={action}
                  onChange={(event) => setAction(event.target.value as DocumentAction)}
                  className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                >
                  {ACTIONS.map((item) => (
                    <option key={item} value={item}>
                      {l(
                        `com_ui_india_document_action_${item}`,
                        item.charAt(0).toUpperCase() + item.slice(1),
                      )}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={actionMutation.isLoading}
                onClick={() => actionMutation.mutate({ id: current.id, action })}
              >
                {l('com_ui_india_document_run_action', 'Run action')}
              </Button>
            </div>
          </SectionCard>
        )}

        {actionResult != null && (
          <ResultBlock
            title={`${l('com_ui_india_document_action_result', 'Action result')}: ${actionResult.action}`}
            value={actionResult.result}
          />
        )}

        <SectionCard title={l('com_ui_india_document_history_title', 'Document history')}>
          {documentsQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_documents_loading', 'Loading documents...')} />
          ) : documentsQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                documentsQuery.error,
                l('com_ui_india_documents_error', 'Could not load documents.'),
              )}
              onRetry={() => void documentsQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : documents.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_documents_empty', 'No documents yet. Extract one above.')}
            </EmptyMessage>
          ) : (
            <ul className="flex flex-col gap-2">
              {documents.map((doc) => (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCurrent(doc);
                      setActionResult(null);
                    }}
                    className="min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                    aria-label={l('com_ui_india_document_open_label', `Open ${itemText(doc)}`)}
                  >
                    <p className="truncate text-sm font-medium text-text-primary">
                      {doc.title ?? l('com_ui_india_document_untitled', 'Untitled document')}
                    </p>
                    <p className="text-xs text-text-secondary">
                      {[doc.type, doc.createdAt].filter(Boolean).join(' · ')}
                    </p>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={l('com_ui_india_document_delete_label', `Delete ${itemText(doc)}`)}
                    disabled={deleteMutation.isLoading}
                    onClick={() => deleteMutation.mutate(doc.id)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </WorkspaceShell>
  );
}
