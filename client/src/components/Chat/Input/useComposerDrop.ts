import { useCallback, useMemo, useRef, useState } from 'react';
import { useToastContext } from '@librechat/client';
import { isAssistantsEndpoint } from 'librechat-data-provider';
import type { ClipboardEvent, DragEvent } from 'react';
import { useChatContext, useUploadModalContext } from '~/Providers';
import useFileUploadRouter from '~/hooks/Files/useFileUploadRouter';
import useUploadOptions from '~/hooks/Files/useUploadOptions';
import { useLocalize } from '~/hooks';

const hasFileDrag = (event: DragEvent<HTMLElement>): boolean => {
  const types = event.dataTransfer?.types;
  if (types == null) {
    return false;
  }
  return Array.from(types).includes('Files');
};

/**
 * Composer-scoped file drop and paste handling. Mirrors the app-level drag
 * routing (disabled/pending checks, unified vs legacy destinations) without
 * depending on the react-dnd provider, so the composer works standalone and in
 * split view.
 */
export default function useComposerDrop({ disabled = false }: { disabled?: boolean } = {}) {
  const { showToast } = useToastContext();
  const localize = useLocalize();
  const { conversation } = useChatContext();
  const { getOptions, isConfigResolved, isUnifiedMode, uploadsDisabled } = useUploadOptions();
  const routeFiles = useFileUploadRouter();
  const { openModal } = useUploadModalContext();
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);

  const isAssistants = useMemo(
    () => isAssistantsEndpoint(conversation?.endpoint),
    [conversation?.endpoint],
  );

  const handleFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) {
        return;
      }
      if (disabled || uploadsDisabled) {
        showToast({ message: localize('com_ui_attach_error_disabled'), status: 'error' });
        return;
      }
      if (!isConfigResolved) {
        showToast({ message: localize('com_ui_attach_error_pending'), status: 'warning' });
        return;
      }
      if (isAssistants || isUnifiedMode) {
        void routeFiles(files);
        return;
      }
      const options = getOptions(files);
      if (options.length === 0) {
        showToast({ message: localize('com_error_files_unsupported'), status: 'error' });
        return;
      }
      if (options.length === 1) {
        void routeFiles(files, options[0]);
        return;
      }
      openModal(files);
    },
    [
      disabled,
      uploadsDisabled,
      isConfigResolved,
      isAssistants,
      isUnifiedMode,
      routeFiles,
      getOptions,
      openModal,
      showToast,
      localize,
    ],
  );

  const resetDrag = useCallback(() => {
    dragDepth.current = 0;
    setIsDragging(false);
  }, []);

  const onDragEnter = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (!hasFileDrag(event)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      dragDepth.current += 1;
      if (!disabled) {
        setIsDragging(true);
      }
    },
    [disabled],
  );

  const onDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    if (!hasFileDrag(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer != null) {
      event.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const onDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    if (dragDepth.current === 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (!hasFileDrag(event)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const files = Array.from(event.dataTransfer?.files ?? []);
      resetDrag();
      handleFiles(files);
    },
    [handleFiles, resetDrag],
  );

  /** Pasting outside the textarea (e.g. focus on a toolbar button) still
   *  attaches files; the textarea keeps its own paste handler untouched. */
  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLElement>) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('textarea, input, [contenteditable="true"]') != null) {
        return;
      }
      const clipboardFiles = Array.from(event.clipboardData?.files ?? []);
      if (clipboardFiles.length === 0) {
        return;
      }
      event.preventDefault();
      const timestamp = Date.now();
      const files = clipboardFiles.map(
        (file) => new File([file], `clipboard_${timestamp}_${file.name}`, { type: file.type }),
      );
      handleFiles(files);
    },
    [handleFiles],
  );

  return {
    isDragging: isDragging && !disabled,
    dropHandlers: { onDragEnter, onDragOver, onDragLeave, onDrop },
    handlePaste: onPaste,
  };
}
