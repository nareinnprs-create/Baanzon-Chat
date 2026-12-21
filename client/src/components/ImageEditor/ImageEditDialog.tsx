import { useEffect, useState } from 'react';
import { useAtom } from 'jotai';
import { OGDialog, OGDialogContent, OGDialogHeader, OGDialogTitle } from '@librechat/client';
import type { EditImageButtonSource, ImageEditResponse, ImageEditSource } from './types';
import {
  imageEditActiveIndexAtom,
  imageEditResultAtom,
  imageEditSourceAtom,
  imageEditStrokesAtom,
} from './state';
import { fetchGeneratedImages, fileToImageEditSource, urlToImageEditSource } from './api';
import ImageEditorWorkspace from './ImageEditorWorkspace';
import { useAuthContext } from '~/hooks/AuthContext';
import { useImageEditorLocalize } from './localize';
import { cn } from '~/utils';

export interface ImageEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source?: EditImageButtonSource | null;
  onComplete?: (result: ImageEditResponse) => void;
  className?: string;
}

function sourceKey(source?: EditImageButtonSource | null): string | null {
  if (!source) {
    return null;
  }
  if (source.fileId) {
    return `file:${source.fileId}`;
  }
  if (source.url) {
    return `url:${source.url}`;
  }
  if (source.file) {
    return `upload:${source.file.name}:${source.file.size}:${source.file.lastModified}`;
  }
  return null;
}

/** Embeddable edit dialog for image viewers, artifacts and the composer. */
export default function ImageEditDialog({
  open,
  onOpenChange,
  source,
  onComplete,
  className,
}: ImageEditDialogProps) {
  const l = useImageEditorLocalize();
  const { token } = useAuthContext();
  const [, setSource] = useAtom(imageEditSourceAtom);
  const [, setStrokes] = useAtom(imageEditStrokesAtom);
  const [, setResult] = useAtom(imageEditResultAtom);
  const [, setActiveIndex] = useAtom(imageEditActiveIndexAtom);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);

  const targetKey = sourceKey(source);

  useEffect(() => {
    if (!open || !source || targetKey == null || resolvedKey === targetKey) {
      return;
    }
    let cancelled = false;
    const apply = (next: ImageEditSource) => {
      if (cancelled) {
        return;
      }
      setSource(next);
      setStrokes([]);
      setResult(null);
      setActiveIndex(0);
      setResolvedKey(targetKey);
    };
    const resolve = async () => {
      if (source.file) {
        apply(await fileToImageEditSource(source.file));
        return;
      }
      if (source.fileId && source.url) {
        apply({ kind: 'file', fileId: source.fileId, url: source.url });
        return;
      }
      if (source.url) {
        apply(await urlToImageEditSource(source.url));
        return;
      }
      if (source.fileId) {
        const images = await fetchGeneratedImages(token, undefined, 100);
        const match = images.find((image) => image.fileId === source.fileId);
        if (match) {
          apply({ kind: 'file', fileId: match.fileId, url: match.url, name: match.filename });
          return;
        }
      }
      if (!cancelled) {
        setResolvedKey(targetKey);
      }
    };
    void resolve().catch(() => {
      if (!cancelled) {
        setResolvedKey(targetKey);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    source,
    targetKey,
    resolvedKey,
    token,
    setSource,
    setStrokes,
    setResult,
    setActiveIndex,
  ]);

  const ready = source == null || targetKey == null || resolvedKey === targetKey;

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogContent
        className={cn('max-h-[92vh] w-11/12 max-w-5xl overflow-y-auto', className)}
        showCloseButton
      >
        <OGDialogHeader className="px-4 pt-4">
          <OGDialogTitle>{l('com_ui_image_editor_dialog_title')}</OGDialogTitle>
        </OGDialogHeader>
        <div className="min-h-0">
          {ready ? (
            <ImageEditorWorkspace embedded onComplete={onComplete} />
          ) : (
            <p role="status" className="p-6 text-sm text-text-secondary">
              {l('com_ui_image_editor_loading')}
            </p>
          )}
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
