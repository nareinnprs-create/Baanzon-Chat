import { useSearchParams } from 'react-router-dom';
import { useFileDownload, useFilePreview } from '~/data-provider';
import { useAuthContext, useLocalize } from '~/hooks';

/**
 * Minimal file-hit destination (`/files?fileId=...`) used by palette search
 * results for files that are not attached to a conversation. Uses the
 * authenticated preview/download hooks rather than a bare API URL.
 */
export default function FilesRoute() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const [searchParams] = useSearchParams();
  const fileId = searchParams.get('fileId') ?? '';
  const preview = useFilePreview(fileId || undefined);
  const download = useFileDownload(user?.id, fileId || undefined);

  const handleDownload = async () => {
    const result = await download.refetch();
    if (result.data) {
      window.open(result.data, '_blank', 'noopener,noreferrer');
    }
  };

  if (!fileId) {
    return (
      <div className="mx-auto w-full max-w-3xl p-6">
        <h1 className="text-lg font-semibold text-text-primary">{localize('com_ui_file')}</h1>
        <p className="mt-2 text-sm text-text-secondary">{localize('com_ui_no_data')}</p>
      </div>
    );
  }

  const previewText = preview.data?.text;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col gap-4 p-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="truncate text-lg font-semibold text-text-primary">
          {localize('com_ui_file')}
        </h1>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={download.isFetching}
          className="rounded-md border border-border-light px-3 py-1.5 text-sm text-text-primary hover:bg-surface-hover disabled:opacity-50"
        >
          {download.isFetching ? localize('com_ui_loading') : localize('com_ui_download')}
        </button>
      </div>

      {preview.isLoading && (
        <p role="status" className="text-sm text-text-secondary">
          {localize('com_ui_loading')}
        </p>
      )}

      {preview.isError && (
        <div role="alert" className="flex items-center gap-3 text-sm text-text-secondary">
          <span>{localize('com_ui_preview_failed')}</span>
          <button
            type="button"
            onClick={() => void preview.refetch()}
            className="rounded-md border border-border-light px-2 py-1 text-xs text-text-primary"
          >
            {localize('com_ui_retry')}
          </button>
        </div>
      )}

      {download.isError && (
        <p role="alert" className="text-sm text-text-secondary">
          {localize('com_ui_download_error')}
        </p>
      )}

      {!preview.isLoading && !preview.isError && previewText != null && (
        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-lg border border-border-light bg-surface-secondary p-4 text-sm text-text-primary">
          {previewText}
        </pre>
      )}

      {!preview.isLoading && !preview.isError && previewText == null && (
        <p className="text-sm text-text-secondary">{localize('com_ui_preview_unavailable')}</p>
      )}
    </div>
  );
}
