import { useEffect, useState } from 'react';
import { useAtom } from 'jotai';
import { Trash2, Wand2 } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
} from '@librechat/client';
import { imageGenReferenceAtom } from '~/components/Chat/Input/ImageGen/state';
import { useLocalize } from '~/hooks';

type GeneratedImage = {
  fileId: string;
  url: string;
  filename: string;
  bytes: number;
  type: string;
  model?: string;
  createdAt?: string;
};

/**
 * The user's generated images. Reads /api/images, which lists the File records
 * the generate route writes. Deleting goes through `/api/files`, the one place
 * that removes bytes, so the gallery cannot orphan a file on disk.
 */
export default function ImageGalleryModal({
  open,
  onOpenChange,
  triggerRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const localize = useLocalize();
  const [images, setImages] = useState<GeneratedImage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<GeneratedImage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [savedReferenceId, setSavedReferenceId] = useState<string | null>(null);
  const [, setReferenceUrl] = useAtom(imageGenReferenceAtom);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setFailed(false);
    fetch('/api/images', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { images?: GeneratedImage[] }) => {
        if (!cancelled) {
          setImages(data.images ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setImages([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const confirmDelete = async () => {
    if (pendingDelete == null) {
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch('/api/files', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: [{ file_id: pendingDelete.fileId, filepath: pendingDelete.url }],
        }),
      });
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      setImages((current) =>
        (current ?? []).filter((item) => item.fileId !== pendingDelete.fileId),
      );
      setPendingDelete(null);
    } catch {
      setFailed(true);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <OGDialog open={open} onOpenChange={onOpenChange} triggerRef={triggerRef}>
        <OGDialogContent className="max-h-[80vh] w-11/12 max-w-3xl overflow-y-auto">
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_ui_generated_images')}</OGDialogTitle>
          </OGDialogHeader>

          {images === null && (
            <p className="py-10 text-center text-sm text-text-secondary">
              {localize('com_ui_loading')}
            </p>
          )}

          {failed && (
            <p role="alert" className="py-10 text-center text-sm text-text-secondary">
              {localize('com_ui_generated_images_error')}
            </p>
          )}

          {images !== null && !failed && images.length === 0 && (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-text-primary">
                {localize('com_ui_generated_images_empty')}
              </p>
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_generated_images_empty_hint')}
              </p>
            </div>
          )}

          {images !== null && images.length > 0 && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {images.map((image) => (
                <li key={image.fileId} className="flex flex-col gap-1">
                  <a
                    href={image.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group block overflow-hidden rounded-lg border border-border-light"
                  >
                    <img
                      src={image.url}
                      alt={image.filename}
                      loading="lazy"
                      className="aspect-square w-full object-cover transition-transform group-hover:scale-[1.02]"
                    />
                  </a>
                  <div className="flex items-center justify-between gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setReferenceUrl(image.url);
                        setSavedReferenceId(image.fileId);
                      }}
                      aria-label={localize('com_ui_generated_images_reuse')}
                    >
                      <Wand2 className="mr-1 h-4 w-4" aria-hidden="true" />
                      {savedReferenceId === image.fileId
                        ? localize('com_ui_generated_images_reuse_saved')
                        : localize('com_ui_generated_images_reuse')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setPendingDelete(image)}
                      aria-label={localize('com_ui_generated_images_delete')}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </OGDialogContent>
      </OGDialog>

      <ConfirmDialog
        open={pendingDelete != null}
        onOpenChange={(next) => !next && setPendingDelete(null)}
        title={localize('com_ui_generated_images_delete')}
        description={localize('com_ui_generated_images_delete_confirm')}
        confirmLabel={localize('com_ui_delete')}
        destructive={true}
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </>
  );
}
