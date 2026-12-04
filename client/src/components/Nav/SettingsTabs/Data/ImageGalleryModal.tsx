import { useEffect, useState } from 'react';
import { OGDialog, OGDialogContent, OGDialogHeader, OGDialogTitle } from '@librechat/client';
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
 * the generate route writes; nothing here creates or deletes.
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

  return (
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
          <p className="py-10 text-center text-sm text-text-secondary">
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
              <li key={image.fileId}>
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
              </li>
            ))}
          </ul>
        )}
      </OGDialogContent>
    </OGDialog>
  );
}
