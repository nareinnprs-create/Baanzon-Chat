import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { TFile } from 'librechat-data-provider';
import { useFileDownload, useFilePreview, useGetFiles } from '~/data-provider';
import { getFileExtension } from '~/components/Chat/Messages/Content/preview';
import { useAuthContext, useLocalize } from '~/hooks';

type PreviewMode = 'image' | 'pdf' | 'text' | 'none';

function formatBytes(bytes?: number): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }
  if (bytes >= 1048576) {
    return `${(bytes / 1048576).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

function resolvePreviewMode(file?: TFile): PreviewMode {
  const type = file?.type ?? '';
  const ext = getFileExtension(file?.filename ?? '');
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
    return 'image';
  }
  if (type.includes('pdf') || ext === 'pdf') {
    return 'pdf';
  }
  return 'text';
}

/**
 * File-hit destination (`/files?fileId=...`) used by palette search results.
 * Without a fileId it lists the user's files; with one it shows the filename,
 * metadata and an inline image/PDF/text preview using authenticated hooks.
 */
export default function FilesRoute() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const [searchParams] = useSearchParams();
  const fileId = searchParams.get('fileId') ?? '';
  const { data: files = [], isLoading: filesLoading, isError: filesError } = useGetFiles<TFile[]>();
  const file = useMemo(() => files.find((item) => item.file_id === fileId), [files, fileId]);
  const previewMode = fileId ? resolvePreviewMode(file) : 'none';
  const preview = useFilePreview(fileId || undefined, {
    enabled: Boolean(fileId) && previewMode === 'text',
  });
  const download = useFileDownload(user?.id, fileId || undefined);
  const mediaPreview = useFileDownload(user?.id, fileId || undefined, {
    direct: false,
    purpose: 'preview',
  });
  const refetchMediaPreview = useRef(mediaPreview.refetch);
  refetchMediaPreview.current = mediaPreview.refetch;
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);

  useEffect(() => {
    if (!fileId || (previewMode !== 'image' && previewMode !== 'pdf')) {
      setMediaUrl(null);
      setMediaError(false);
      setMediaLoading(false);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setMediaUrl(null);
    setMediaError(false);
    setMediaLoading(true);
    void refetchMediaPreview
      .current()
      .then(async (result) => {
        if (!result.data) {
          throw new Error('no preview');
        }
        const response = await fetch(result.data);
        const blob = await response.blob();
        if (cancelled) {
          return;
        }
        const typed =
          previewMode === 'pdf'
            ? new Blob([blob], { type: 'application/pdf' })
            : new Blob([blob], { type: file?.type || blob.type || 'application/octet-stream' });
        objectUrl = URL.createObjectURL(typed);
        setMediaUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setMediaError(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setMediaLoading(false);
        }
      });
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [fileId, previewMode, file?.type]);

  const handleDownload = async () => {
    const result = await download.refetch();
    if (result.data) {
      window.open(result.data, '_blank', 'noopener,noreferrer');
    }
  };

  if (!fileId) {
    return (
      <div className="mx-auto w-full max-w-3xl p-6">
        <h1 className="text-lg font-semibold text-text-primary">{localize('com_ui_files')}</h1>
        {filesLoading && (
          <p role="status" className="mt-2 text-sm text-text-secondary">
            {localize('com_ui_loading')}
          </p>
        )}
        {filesError && (
          <p role="alert" className="mt-2 text-sm text-text-secondary">
            {localize('com_ui_error_connection')}
          </p>
        )}
        {!filesLoading && !filesError && files.length === 0 && (
          <p className="mt-2 text-sm text-text-secondary">{localize('com_ui_no_data')}</p>
        )}
        {!filesLoading && !filesError && files.length > 0 && (
          <ul className="mt-4 divide-y divide-border-light rounded-lg border border-border-light">
            {files.map((item) => (
              <li key={item.file_id}>
                <Link
                  to={`/files?fileId=${encodeURIComponent(item.file_id)}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  <span className="truncate font-medium text-text-primary">{item.filename}</span>
                  <span className="shrink-0 text-xs text-text-secondary">
                    {formatBytes(item.bytes)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const previewText = preview.data?.text;
  const title = file?.filename || localize('com_ui_file');
  const mediaFailed = mediaError || mediaPreview.isError;
  const mediaBusy = mediaLoading || mediaPreview.isFetching;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col gap-4 p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold text-text-primary">{title}</h1>
          {file && (
            <p className="mt-0.5 truncate text-xs text-text-secondary">
              {[
                file.type || getFileExtension(file.filename).toUpperCase() || 'File',
                formatBytes(file.bytes),
                file.updatedAt
                  ? `${localize('com_ui_file_modified')}: ${new Date(
                      file.updatedAt,
                    ).toLocaleDateString()}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={download.isFetching}
          className="shrink-0 rounded-md border border-border-light px-3 py-1.5 text-sm text-text-primary hover:bg-surface-hover disabled:opacity-50"
        >
          {download.isFetching ? localize('com_ui_loading') : localize('com_ui_download')}
        </button>
      </div>

      {download.isError && (
        <p role="alert" className="text-sm text-text-secondary">
          {localize('com_ui_download_error')}
        </p>
      )}

      {previewMode === 'text' && preview.isLoading && (
        <p role="status" className="text-sm text-text-secondary">
          {localize('com_ui_loading')}
        </p>
      )}

      {previewMode === 'text' && preview.isError && (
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

      {previewMode === 'text' && !preview.isLoading && !preview.isError && previewText != null && (
        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-lg border border-border-light bg-surface-secondary p-4 text-sm text-text-primary">
          {previewText}
        </pre>
      )}

      {previewMode === 'text' && !preview.isLoading && !preview.isError && previewText == null && (
        <p className="text-sm text-text-secondary">{localize('com_ui_preview_unavailable')}</p>
      )}

      {(previewMode === 'image' || previewMode === 'pdf') && mediaBusy && (
        <p role="status" className="text-sm text-text-secondary">
          {localize('com_ui_loading')}
        </p>
      )}

      {(previewMode === 'image' || previewMode === 'pdf') && mediaFailed && !mediaBusy && (
        <div role="alert" className="flex items-center gap-3 text-sm text-text-secondary">
          <span>{localize('com_ui_preview_unavailable')}</span>
          <button
            type="button"
            onClick={() => {
              setMediaError(false);
              void mediaPreview.refetch();
            }}
            className="rounded-md border border-border-light px-2 py-1 text-xs text-text-primary"
          >
            {localize('com_ui_retry')}
          </button>
        </div>
      )}

      {previewMode === 'image' && mediaUrl && (
        <img
          src={mediaUrl}
          alt={title}
          className="max-h-[70vh] w-full rounded-lg border border-border-light bg-surface-secondary object-contain"
        />
      )}

      {previewMode === 'pdf' && mediaUrl && (
        <iframe
          src={mediaUrl}
          title={`${localize('com_ui_preview')}: ${title}`}
          className="min-h-[70vh] w-full rounded-lg border border-border-light"
        />
      )}
    </div>
  );
}
