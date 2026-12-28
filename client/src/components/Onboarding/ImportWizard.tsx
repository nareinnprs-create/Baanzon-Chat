import { useCallback, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Label, Spinner, useToastContext } from '@librechat/client';
import type { TStartupConfig } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { startupConfigKey, useUploadConversationsMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type ImportProvider = 'auto' | 'chatgpt' | 'claude' | 'librechat' | 'chatbotui';

export const IMPORT_PROVIDERS: ReadonlyArray<{
  id: Exclude<ImportProvider, 'auto'>;
  labelKey: TranslationKeys;
}> = [
  { id: 'chatgpt', labelKey: 'com_ui_import_wizard_provider_chatgpt' },
  { id: 'claude', labelKey: 'com_ui_import_wizard_provider_claude' },
  { id: 'librechat', labelKey: 'com_ui_import_wizard_provider_librechat' },
  { id: 'chatbotui', labelKey: 'com_ui_import_wizard_provider_chatbotui' },
];

/** Mirrors the server importer's shape detection in api/server/utils/import/importers.js. */
export function detectImportProvider(data: unknown): {
  provider: Exclude<ImportProvider, 'auto'> | 'unknown';
  count: number;
} {
  if (Array.isArray(data)) {
    if (data.length === 0) {
      return { provider: 'chatgpt', count: 0 };
    }
    const first = data[0] as Record<string, unknown> | null;
    if (first?.chat_messages) {
      return { provider: 'claude', count: data.length };
    }
    if (first?.mapping) {
      return { provider: 'chatgpt', count: data.length };
    }
    return { provider: 'unknown', count: data.length };
  }
  if (data != null && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (record.version && Array.isArray(record.history)) {
      return { provider: 'chatbotui', count: 1 };
    }
    if (record.conversationId && (record.messagesTree || record.messages)) {
      return { provider: 'librechat', count: 1 };
    }
  }
  return { provider: 'unknown', count: 0 };
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsText(file);
  });
}

export default function ImportWizard({
  onDone,
  onCancel,
}: {
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [provider, setProvider] = useState<ImportProvider>('auto');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{
    provider: Exclude<ImportProvider, 'auto'> | 'unknown';
    count: number;
  } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const tr = useCallback(
    (key: string, options?: Record<string, unknown>) =>
      localize(key as TranslationKeys, options as never),
    [localize],
  );

  const uploadFile = useUploadConversationsMutation({
    onSuccess: () => {
      setIsUploading(false);
      showToast({ message: tr('com_ui_import_wizard_done'), status: 'success' });
      onDone?.();
    },
    onError: (error: unknown) => {
      setIsUploading(false);
      const unsupported = error?.toString().includes('Unsupported import type');
      showToast({
        message: tr(
          unsupported ? 'com_ui_import_wizard_file_type_error' : 'com_ui_import_wizard_error',
        ),
        status: 'error',
      });
    },
  });

  const handleFile = useCallback(
    async (selected: File) => {
      setParseError(null);
      setPreview(null);
      setFile(selected);
      try {
        const text = await readFileText(selected);
        const parsed: unknown = JSON.parse(text);
        const detected = detectImportProvider(parsed);
        setPreview(detected);
        if (detected.provider === 'unknown') {
          setParseError(tr('com_ui_import_wizard_unknown_format'));
        }
      } catch {
        setParseError(tr('com_ui_import_wizard_invalid_json'));
      }
    },
    [tr],
  );

  const handleUpload = useCallback(() => {
    if (!file || preview == null || preview.provider === 'unknown') {
      return;
    }
    const startupConfig = queryClient.getQueryData<TStartupConfig>(startupConfigKey(true));
    const maxFileSize = startupConfig?.conversationImportMaxFileSize;
    if (maxFileSize && file.size > maxFileSize) {
      showToast({
        message: tr('com_ui_import_wizard_file_too_large', {
          size: (maxFileSize / (1024 * 1024)).toFixed(2),
        }),
        status: 'error',
      });
      return;
    }
    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file, encodeURIComponent(file.name || 'File'));
    uploadFile.mutate(formData);
  }, [file, preview, queryClient, tr, uploadFile, showToast]);

  const providerMismatch =
    provider !== 'auto' &&
    preview != null &&
    preview.provider !== 'unknown' &&
    preview.provider !== provider;
  const canUpload =
    file != null && preview != null && preview.provider !== 'unknown' && !isUploading;

  return (
    <div className="flex flex-col gap-4" data-testid="import-wizard">
      <div>
        <h3 className="flex items-center gap-2 text-base font-semibold text-text-primary">
          <Upload className="size-4" aria-hidden="true" />
          {tr('com_ui_import_wizard_title')}
        </h3>
        <p className="mt-1 text-sm text-text-secondary">{tr('com_ui_import_wizard_description')}</p>
      </div>

      <fieldset>
        <legend className="text-xs font-medium text-text-secondary">
          {tr('com_ui_import_wizard_provider_label')}
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="import-provider-auto"
            aria-pressed={provider === 'auto'}
            onClick={() => setProvider('auto')}
            className={cn(
              'min-h-9 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
              provider === 'auto'
                ? 'border-accent-primary bg-surface-tertiary text-text-primary'
                : 'border-border-light text-text-secondary hover:text-text-primary',
            )}
          >
            {tr('com_ui_import_wizard_provider_auto')}
          </button>
          {IMPORT_PROVIDERS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`import-provider-${item.id}`}
              aria-pressed={provider === item.id}
              onClick={() => setProvider(item.id)}
              className={cn(
                'min-h-9 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                provider === item.id
                  ? 'border-accent-primary bg-surface-tertiary text-text-primary'
                  : 'border-border-light text-text-secondary hover:text-text-primary',
              )}
            >
              {localize(item.labelKey)}
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <Label htmlFor="import-wizard-file" className="text-sm font-medium text-text-primary">
          {tr('com_ui_import_wizard_choose_file')}
        </Label>
        <input
          ref={fileInputRef}
          id="import-wizard-file"
          data-testid="import-file-input"
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const selected = event.target.files?.[0];
            if (selected) {
              void handleFile(selected);
            }
            event.target.value = '';
          }}
          className="mt-2 block w-full cursor-pointer rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary file:mr-3 file:rounded-md file:border-0 file:bg-surface-tertiary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        />
        <p className="mt-1 text-xs text-text-secondary">{tr('com_ui_import_wizard_file_hint')}</p>
      </div>

      {parseError != null && (
        <Alert variant="error" role="alert">
          {parseError}
        </Alert>
      )}

      {preview != null && preview.provider !== 'unknown' && (
        <Alert variant="info" data-testid="import-preview">
          {tr('com_ui_import_wizard_detected', {
            provider: localize(
              `com_ui_import_wizard_provider_${preview.provider}` as TranslationKeys,
            ),
            count: preview.count,
          })}
        </Alert>
      )}

      {providerMismatch && preview != null && preview.provider !== 'unknown' && (
        <Alert variant="warning" data-testid="import-mismatch">
          {tr('com_ui_import_wizard_mismatch', {
            detected: localize(
              `com_ui_import_wizard_provider_${preview.provider}` as TranslationKeys,
            ),
            selected: localize(`com_ui_import_wizard_provider_${provider}` as TranslationKeys),
          })}
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel != null && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={isUploading}>
            {tr('com_ui_import_wizard_cancel')}
          </Button>
        )}
        <Button
          type="button"
          variant="submit"
          data-testid="import-upload"
          onClick={handleUpload}
          disabled={!canUpload}
        >
          {isUploading ? (
            <>
              <Spinner className="mr-1.5 size-4" aria-hidden="true" />
              {tr('com_ui_import_wizard_importing')}
            </>
          ) : (
            tr('com_ui_import_wizard_upload')
          )}
        </Button>
      </div>
    </div>
  );
}
