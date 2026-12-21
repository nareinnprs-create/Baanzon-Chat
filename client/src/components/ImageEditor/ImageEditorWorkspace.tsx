import { useCallback, useEffect, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import {
  Brush,
  Download,
  Eraser,
  Expand,
  History,
  Image as ImageIcon,
  Images,
  Pencil,
  RefreshCw,
  Share2,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  Alert,
  Button,
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Textarea,
  UsageMeter,
} from '@librechat/client';
import type { ChangeEvent, ClipboardEvent, DragEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import type {
  EditOperation,
  EditQuality,
  EditSize,
  ExistingImage,
  HistoryGalleryItem,
  ImageEditResponse,
  ImageEditResultImage,
  ImageEditSource,
  MaskStroke,
  MaskTool,
} from './types';
import {
  flattenHistory,
  imageEditActiveIndexAtom,
  imageEditCountAtom,
  imageEditHistoryAtom,
  imageEditOperationAtom,
  imageEditPromptAtom,
  imageEditQualityAtom,
  imageEditResultAtom,
  imageEditSizeAtom,
  imageEditSourceAtom,
  imageEditStrokesAtom,
  imageEditUsageAtom,
} from './state';
import {
  fetchGeneratedImages,
  fetchImageEditHistory,
  fetchImageEditUsage,
  fileToImageEditSource,
  requestImageEdit,
  urlToImageEditSource,
} from './api';
import {
  EDIT_COUNTS,
  EDIT_OPERATIONS,
  EDIT_QUALITIES,
  EDIT_SIZES,
  MASK_OPERATIONS,
  PROMPT_REQUIRED_OPERATIONS,
} from './types';
import { DEFAULT_BRUSH_SIZE, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, hasEditableMask } from './mask';
import { WorkspaceShell } from '~/components/Workspace';
import { useAuthContext } from '~/hooks/AuthContext';
import { useImageEditorLocalize } from './localize';
import ComparisonSlider from './ComparisonSlider';
import MaskCanvas from './MaskCanvas';
import { cn } from '~/utils';

const OPERATION_ICONS: Record<EditOperation, LucideIcon> = {
  inpaint: Brush,
  remove_object: Eraser,
  outpaint: Expand,
  replace_background: ImageIcon,
  upscale: Sparkles,
  variation: Shuffle,
};

const OPERATION_LABEL_KEYS = {
  inpaint: 'com_ui_image_editor_op_inpaint',
  remove_object: 'com_ui_image_editor_op_remove_object',
  outpaint: 'com_ui_image_editor_op_outpaint',
  replace_background: 'com_ui_image_editor_op_replace_background',
  upscale: 'com_ui_image_editor_op_upscale',
  variation: 'com_ui_image_editor_op_variation',
} as const;

const QUALITY_LABEL_KEYS = {
  auto: 'com_ui_image_editor_quality_auto',
  low: 'com_ui_image_editor_quality_low',
  medium: 'com_ui_image_editor_quality_medium',
  high: 'com_ui_image_editor_quality_high',
} as const;

const MASK_TOOLS: Array<{
  tool: MaskTool;
  icon: LucideIcon;
  key: 'com_ui_image_editor_brush' | 'com_ui_image_editor_eraser' | 'com_ui_image_editor_rect';
}> = [
  { tool: 'brush', icon: Brush, key: 'com_ui_image_editor_brush' },
  { tool: 'eraser', icon: Eraser, key: 'com_ui_image_editor_eraser' },
  { tool: 'rect', icon: Square, key: 'com_ui_image_editor_rect' },
];

function extensionFor(mime: string): string {
  if (mime.includes('jpeg')) {
    return 'jpg';
  }
  if (mime.includes('webp')) {
    return 'webp';
  }
  return 'png';
}

export interface ImageEditorWorkspaceProps {
  className?: string;
  embedded?: boolean;
  onComplete?: (result: ImageEditResponse) => void;
}

/**
 * Full image editing workspace: source upload/drop/existing picker, interactive
 * mask canvas, operation/prompt controls, result comparison, save/download/
 * share and edit history. Mounted by ImageEditorRoute and ImageEditDialog.
 */
export default function ImageEditorWorkspace({
  className,
  embedded = false,
  onComplete,
}: ImageEditorWorkspaceProps) {
  const l = useImageEditorLocalize();
  const { token } = useAuthContext();
  const [source, setSource] = useAtom(imageEditSourceAtom);
  const [operation, setOperation] = useAtom(imageEditOperationAtom);
  const [prompt, setPrompt] = useAtom(imageEditPromptAtom);
  const [size, setSize] = useAtom(imageEditSizeAtom);
  const [quality, setQuality] = useAtom(imageEditQualityAtom);
  const [count, setCount] = useAtom(imageEditCountAtom);
  const [strokes, setStrokes] = useAtom(imageEditStrokesAtom);
  const [result, setResult] = useAtom(imageEditResultAtom);
  const [activeIndex, setActiveIndex] = useAtom(imageEditActiveIndexAtom);
  const [history, setHistory] = useAtom(imageEditHistoryAtom);
  const [usage, setUsage] = useAtom(imageEditUsageAtom);

  const [tool, setTool] = useState<MaskTool>('brush');
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [existing, setExisting] = useState<ExistingImage[] | null>(null);
  const [existingError, setExistingError] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadHistory = useCallback(() => {
    if (!token) {
      return;
    }
    setHistoryLoading(true);
    setHistoryError(false);
    fetchImageEditHistory(token, undefined, 24)
      .then((edits) => {
        setHistory(edits);
      })
      .catch(() => {
        setHistoryError(true);
      })
      .finally(() => {
        setHistoryLoading(false);
      });
  }, [token, setHistory]);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancelled = false;
    loadHistory();
    fetchImageEditUsage(token).then((value) => {
      if (!cancelled && value) {
        setUsage(value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, loadHistory, setUsage]);

  useEffect(() => {
    if (!pickerOpen || !token) {
      return;
    }
    let cancelled = false;
    setExisting(null);
    setExistingError(false);
    fetchGeneratedImages(token, undefined, 24)
      .then((images) => {
        if (!cancelled) {
          setExisting(images);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setExistingError(true);
          setExisting([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pickerOpen, token]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const clearOutput = () => {
    setStrokes([]);
    setResult(null);
    setActiveIndex(0);
    setError('');
    setNotice('');
  };

  const applySource = (next: ImageEditSource) => {
    clearOutput();
    setSource(next);
  };

  const applyFile = async (file?: File | null) => {
    if (!file) {
      return;
    }
    setError('');
    try {
      const next = await fileToImageEditSource(file);
      applySource(next);
    } catch {
      setError(l('com_ui_image_editor_source_error'));
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    void applyFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void applyFile(event.dataTransfer?.files?.[0]);
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (source) {
      return;
    }
    const file = event.clipboardData?.files?.[0];
    if (file) {
      event.preventDefault();
      void applyFile(file);
    }
  };

  const chooseExisting = (image: ExistingImage) => {
    applySource({
      kind: 'file',
      fileId: image.fileId,
      url: image.url,
      name: image.filename,
    });
    setPickerOpen(false);
  };

  const applyHistoryItem = async (item: HistoryGalleryItem) => {
    setError('');
    try {
      if (item.image.fileId) {
        applySource({
          kind: 'file',
          fileId: item.image.fileId,
          url: item.image.url,
        });
        return;
      }
      const next = await urlToImageEditSource(item.image.url);
      applySource(next);
    } catch {
      setError(l('com_ui_image_editor_source_error'));
    }
  };

  const undoStroke = () => {
    setStrokes((current) => current.slice(0, -1));
  };

  const commitStroke = (stroke: MaskStroke) => {
    setStrokes((current) => [...current, stroke]);
    setError('');
  };

  const cancelRun = () => {
    abortRef.current?.abort();
  };

  const generate = async () => {
    if (running) {
      return;
    }
    if (!source) {
      setError(l('com_ui_image_editor_source_required'));
      return;
    }
    const trimmedPrompt = prompt.trim();
    if (PROMPT_REQUIRED_OPERATIONS.has(operation) && trimmedPrompt === '') {
      setError(l('com_ui_image_editor_prompt_required'));
      return;
    }
    if (operation === 'inpaint' && !hasEditableMask(strokes)) {
      setError(l('com_ui_image_editor_mask_required'));
      return;
    }
    setRunning(true);
    setError('');
    setNotice('');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const body = {
        operation,
        prompt: trimmedPrompt,
        size,
        quality,
        count,
        ...(source.kind === 'file' ? { imageId: source.fileId } : { image: source.dataUrl }),
        ...(MASK_OPERATIONS.has(operation) && strokes.length > 0 ? { maskStrokes: strokes } : {}),
      };
      const response = await requestImageEdit(body, { token, signal: controller.signal });
      setResult(response);
      setActiveIndex(0);
      if (response.images.length > 0) {
        setHistory((current) => {
          const urls = new Set(response.images.map((image) => image.url));
          const filtered = current.filter(
            (edit) => !edit.images.some((image) => urls.has(image.url)),
          );
          return [
            {
              id: `session-${Date.now()}`,
              operation: response.operation,
              prompt: response.prompt,
              revisedPrompt: response.revisedPrompt,
              seed: response.seed,
              model: response.model,
              provider: response.provider,
              createdAt: new Date().toISOString(),
              images: response.images.map((image) => ({
                fileId: image.fileId ?? undefined,
                url: image.url,
                mime: image.mime,
                bytes: image.bytes,
                width: image.width ?? undefined,
                height: image.height ?? undefined,
                seed: image.seed,
                revisedPrompt: image.revisedPrompt ?? undefined,
              })),
            },
            ...filtered,
          ];
        });
        setUsage((current) =>
          current ? { ...current, used: current.used + response.images.length } : current,
        );
      }
      if (response.images.length < count) {
        setNotice(l('com_ui_image_editor_partial', { count: response.images.length }));
      }
      onComplete?.(response);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setNotice(l('com_ui_image_editor_cancelled'));
      } else {
        setError(err instanceof Error ? err.message : l('com_ui_image_editor_error_generic'));
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const downloadImage = (image: ImageEditResultImage) => {
    const anchor = document.createElement('a');
    anchor.href = image.url;
    anchor.download = `baanzon-edit-${Date.now()}.${extensionFor(image.mime)}`;
    anchor.click();
  };

  const shareImage = async (image: ImageEditResultImage) => {
    const filename = `baanzon-edit-${Date.now()}.${extensionFor(image.mime)}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const res = await fetch(image.url, { credentials: 'include' });
        const blob = await res.blob();
        const file = new File([blob], filename, { type: image.mime || blob.type || 'image/png' });
        if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: l('com_ui_image_editor_dialog_title') });
          return;
        }
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        const absolute = new URL(image.url, window.location.origin).toString();
        await navigator.clipboard.writeText(absolute);
        setNotice(l('com_ui_image_editor_share_copied'));
        return;
      }
      setNotice(l('com_ui_image_editor_share_failed'));
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return;
      }
      setNotice(l('com_ui_image_editor_share_failed'));
    }
  };

  const editResultAgain = async (image: ImageEditResultImage) => {
    setError('');
    try {
      if (image.fileId) {
        applySource({ kind: 'file', fileId: image.fileId, url: image.url });
        return;
      }
      const next = await urlToImageEditSource(image.url);
      applySource(next);
    } catch {
      setError(l('com_ui_image_editor_source_error'));
    }
  };

  const activeImage = result?.images[activeIndex] ?? result?.images[0] ?? null;
  const maskEnabled = MASK_OPERATIONS.has(operation);
  const gallery = flattenHistory(history);
  const revisedPrompt = activeImage?.revisedPrompt ?? result?.revisedPrompt ?? null;
  const seed = activeImage?.seed ?? result?.seed ?? null;

  const content = (
    <div className={cn('flex flex-col gap-4 p-4 sm:p-6', className)}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section
          className="flex min-w-0 flex-col gap-3"
          aria-label={l('com_ui_image_editor_result')}
        >
          {!source && (
            <div
              role="group"
              aria-label={l('com_ui_image_editor_upload')}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onPaste={handlePaste}
              className={cn(
                'flex min-h-72 w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-6 text-center transition-colors',
                dragging
                  ? 'border-border-heavy bg-surface-hover'
                  : 'border-border-light bg-surface-secondary',
              )}
            >
              <Upload className="size-7 text-text-secondary" aria-hidden="true" />
              <p className="text-sm font-medium text-text-primary">
                {l('com_ui_image_editor_drop_title')}
              </p>
              <p className="max-w-md text-xs text-text-secondary">
                {l('com_ui_image_editor_drop_hint')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload className="mr-1 size-4" aria-hidden="true" />
                  {l('com_ui_image_editor_upload')}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setPickerOpen(true)}>
                  <Images className="mr-1 size-4" aria-hidden="true" />
                  {l('com_ui_image_editor_choose_existing')}
                </Button>
              </div>
            </div>
          )}

          {source && !result && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="flex flex-wrap items-center gap-1"
                  role="group"
                  aria-label={l('com_ui_image_editor_tools')}
                >
                  {MASK_TOOLS.map(({ tool: toolId, icon: Icon, key }) => (
                    <Button
                      key={toolId}
                      type="button"
                      size="sm"
                      variant={tool === toolId ? 'default' : 'outline'}
                      aria-pressed={tool === toolId}
                      disabled={!maskEnabled || running}
                      onClick={() => setTool(toolId)}
                    >
                      <Icon className="mr-1 size-4" aria-hidden="true" />
                      {l(key)}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={strokes.length === 0 || running}
                    onClick={undoStroke}
                  >
                    <Undo2 className="mr-1 size-4" aria-hidden="true" />
                    {l('com_ui_image_editor_undo')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={strokes.length === 0 || running}
                    onClick={() => setStrokes([])}
                  >
                    <Trash2 className="mr-1 size-4" aria-hidden="true" />
                    {l('com_ui_image_editor_clear')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={running}
                    onClick={() => fileInput.current?.click()}
                  >
                    <RefreshCw className="mr-1 size-4" aria-hidden="true" />
                    {l('com_ui_image_editor_change_image')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={running}
                    onClick={() => setPickerOpen(true)}
                  >
                    <Images className="mr-1 size-4" aria-hidden="true" />
                    {l('com_ui_image_editor_choose_existing')}
                  </Button>
                </div>
              </div>
              {maskEnabled && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border-light bg-surface-secondary px-3 py-2">
                  <div className="flex min-w-44 flex-1 items-center gap-2 text-xs text-text-secondary">
                    <span className="whitespace-nowrap">{l('com_ui_image_editor_brush_size')}</span>
                    <Slider
                      aria-label={l('com_ui_image_editor_brush_size')}
                      min={MIN_BRUSH_SIZE}
                      max={MAX_BRUSH_SIZE}
                      step={0.005}
                      value={[brushSize]}
                      onValueChange={(values) => setBrushSize(values[0] ?? DEFAULT_BRUSH_SIZE)}
                      disabled={running || tool === 'rect'}
                    />
                  </div>
                  <p className="text-xs text-text-secondary">
                    {operation === 'remove_object'
                      ? l('com_ui_image_editor_mask_hint_optional')
                      : l('com_ui_image_editor_mask_hint')}
                  </p>
                </div>
              )}
              {!maskEnabled && (
                <p className="text-xs text-text-secondary">
                  {l('com_ui_image_editor_mask_disabled')}
                </p>
              )}
              <MaskCanvas
                sourceUrl={source.url}
                alt={source.name ?? l('com_ui_image_editor_source_required')}
                strokes={strokes}
                tool={tool}
                brushSize={brushSize}
                disabled={!maskEnabled || running}
                onCommitStroke={commitStroke}
              />
            </>
          )}

          {source && result && activeImage && (
            <>
              <ComparisonSlider
                beforeUrl={source.url}
                afterUrl={activeImage.url}
                beforeAlt={l('com_ui_image_editor_before')}
                afterAlt={l('com_ui_image_editor_after')}
              />
              {result.images.length > 1 && (
                <ul className="flex list-none flex-wrap gap-2 p-0">
                  {result.images.map((image, index) => (
                    <li key={image.url}>
                      <button
                        type="button"
                        aria-label={l('com_ui_image_editor_result_option', { count: index + 1 })}
                        aria-pressed={index === activeIndex}
                        onClick={() => setActiveIndex(index)}
                        className={cn(
                          'overflow-hidden rounded-lg border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                          index === activeIndex ? 'border-border-heavy' : 'border-border-light',
                        )}
                      >
                        <img
                          src={image.url}
                          alt={l('com_ui_image_editor_result_option', { count: index + 1 })}
                          className="size-16 object-cover"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <dl className="grid grid-cols-1 gap-1 text-xs text-text-secondary sm:grid-cols-2">
                {seed != null && (
                  <div className="flex gap-1">
                    <dt className="font-medium text-text-primary">
                      {l('com_ui_image_editor_seed')}:
                    </dt>
                    <dd>{seed}</dd>
                  </div>
                )}
                {result.model && (
                  <div className="flex gap-1">
                    <dt className="font-medium text-text-primary">
                      {l('com_ui_image_editor_model')}:
                    </dt>
                    <dd className="truncate">{result.model}</dd>
                  </div>
                )}
                {revisedPrompt && (
                  <div className="flex gap-1 sm:col-span-2">
                    <dt className="shrink-0 font-medium text-text-primary">
                      {l('com_ui_image_editor_revised_prompt')}:
                    </dt>
                    <dd>{revisedPrompt}</dd>
                  </div>
                )}
              </dl>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => downloadImage(activeImage)}
                >
                  <Download className="mr-1 size-4" aria-hidden="true" />
                  {l('com_ui_image_editor_download')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void shareImage(activeImage)}
                >
                  <Share2 className="mr-1 size-4" aria-hidden="true" />
                  {l('com_ui_image_editor_share')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={running}
                  onClick={() => void editResultAgain(activeImage)}
                >
                  <Pencil className="mr-1 size-4" aria-hidden="true" />
                  {l('com_ui_image_editor_edit_again')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={running}
                  onClick={() => setResult(null)}
                >
                  {l('com_ui_image_editor_back_to_canvas')}
                </Button>
              </div>
            </>
          )}
        </section>

        <aside className="flex min-w-0 flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-text-secondary">
              {l('com_ui_image_editor_operation')}
            </span>
            <div
              className="grid grid-cols-2 gap-1.5"
              role="group"
              aria-label={l('com_ui_image_editor_operation')}
            >
              {EDIT_OPERATIONS.map((value) => {
                const Icon = OPERATION_ICONS[value];
                const selected = operation === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    disabled={running}
                    onClick={() => {
                      setOperation(value);
                      setError('');
                    }}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:opacity-50',
                      selected
                        ? 'border-border-heavy bg-surface-tertiary text-text-primary'
                        : 'border-border-light bg-surface-primary text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{l(OPERATION_LABEL_KEYS[value])}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
            {l('com_ui_image_editor_prompt')}
            <Textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              aria-label={l('com_ui_image_editor_prompt')}
              placeholder={l('com_ui_image_editor_prompt_placeholder')}
              className="min-h-24 text-sm font-normal text-text-primary"
              disabled={running}
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <Select
              value={size}
              onValueChange={(value) => setSize(value as EditSize)}
              disabled={running}
            >
              <SelectTrigger className="w-full" aria-label={l('com_ui_image_editor_size')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EDIT_SIZES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value === 'auto' ? l('com_ui_image_editor_size_auto') : value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={quality}
              onValueChange={(value) => setQuality(value as EditQuality)}
              disabled={running}
            >
              <SelectTrigger className="w-full" aria-label={l('com_ui_image_editor_quality')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EDIT_QUALITIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {l(QUALITY_LABEL_KEYS[value])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Select
            value={String(count)}
            onValueChange={(value) => setCount(Number(value))}
            disabled={running}
          >
            <SelectTrigger className="w-full" aria-label={l('com_ui_image_editor_count')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EDIT_COUNTS.map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {l('com_ui_image_editor_count_option', { count: value })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {usage && (
            <UsageMeter
              label={l('com_ui_image_editor_usage')}
              used={usage.used}
              limit={usage.cap}
              unit={l('com_ui_image_editor_usage_unit')}
            />
          )}

          {error !== '' && (
            <Alert variant="error">
              <p className="text-xs">{error}</p>
            </Alert>
          )}
          {notice !== '' && (
            <p role="status" className="text-xs text-text-secondary">
              {notice}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="default"
              className="flex-1"
              disabled={running || !source}
              onClick={() => void generate()}
            >
              <Wand2 className="mr-1 size-4" aria-hidden="true" />
              {running ? l('com_ui_image_editor_generating') : l('com_ui_image_editor_generate')}
            </Button>
            {running && (
              <Button type="button" variant="outline" onClick={cancelRun}>
                <X className="mr-1 size-4" aria-hidden="true" />
                {l('com_ui_image_editor_cancel')}
              </Button>
            )}
          </div>
        </aside>
      </div>

      <section className="flex flex-col gap-2" aria-label={l('com_ui_image_editor_history')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            <History className="size-4" aria-hidden="true" />
            {l('com_ui_image_editor_history')}
          </h2>
          {historyError && (
            <Button type="button" size="sm" variant="ghost" onClick={loadHistory}>
              {l('com_ui_image_editor_retry')}
            </Button>
          )}
        </div>
        {historyLoading && gallery.length === 0 && (
          <p role="status" className="text-xs text-text-secondary">
            {l('com_ui_image_editor_history_loading')}
          </p>
        )}
        {historyError && gallery.length === 0 && (
          <p role="alert" className="text-xs text-status-error">
            {l('com_ui_image_editor_history_error')}
          </p>
        )}
        {!historyLoading && !historyError && gallery.length === 0 && (
          <p className="text-xs text-text-secondary">{l('com_ui_image_editor_history_empty')}</p>
        )}
        {gallery.length > 0 && (
          <ul className="grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {gallery.map((item) => (
              <li key={item.key} className="min-w-0">
                <button
                  type="button"
                  onClick={() => void applyHistoryItem(item)}
                  aria-label={`${l('com_ui_image_editor_history_use')}: ${l(OPERATION_LABEL_KEYS[item.operation])}`}
                  className="group flex w-full flex-col gap-1 rounded-lg border border-border-light bg-surface-secondary p-1 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  <img
                    src={item.image.url}
                    alt={item.prompt || l(OPERATION_LABEL_KEYS[item.operation])}
                    className="aspect-square w-full rounded object-cover"
                    loading="lazy"
                  />
                  <span className="truncate px-0.5 text-[11px] font-medium text-text-primary">
                    {l(OPERATION_LABEL_KEYS[item.operation])}
                  </span>
                  {item.prompt !== '' && (
                    <span className="truncate px-0.5 text-[11px] text-text-secondary">
                      {item.prompt}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        className="sr-only"
        onChange={handleFileInput}
      />

      <OGDialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <OGDialogContent className="max-h-[80vh] w-11/12 max-w-3xl overflow-y-auto">
          <OGDialogHeader>
            <OGDialogTitle>{l('com_ui_image_editor_existing_title')}</OGDialogTitle>
          </OGDialogHeader>
          {existing === null && !existingError && (
            <p className="py-8 text-center text-sm text-text-secondary">
              {l('com_ui_image_editor_loading')}
            </p>
          )}
          {existingError && (
            <p role="alert" className="py-8 text-center text-sm text-status-error">
              {l('com_ui_image_editor_existing_error')}
            </p>
          )}
          {existing !== null && !existingError && existing.length === 0 && (
            <p className="py-8 text-center text-sm text-text-secondary">
              {l('com_ui_image_editor_existing_empty')}
            </p>
          )}
          {existing !== null && existing.length > 0 && (
            <ul className="grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
              {existing.map((image) => (
                <li key={image.fileId}>
                  <button
                    type="button"
                    onClick={() => chooseExisting(image)}
                    className="w-full overflow-hidden rounded-lg border border-border-light transition-colors hover:border-border-heavy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                  >
                    <img
                      src={image.url}
                      alt={image.filename ?? l('com_ui_image_editor_choose_existing')}
                      className="aspect-square w-full object-cover"
                      loading="lazy"
                    />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </OGDialogContent>
      </OGDialog>
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <WorkspaceShell
      title={l('com_ui_image_editor_title')}
      description={l('com_ui_image_editor_description')}
      icon={<Wand2 className="size-4" aria-hidden="true" />}
    >
      {content}
    </WorkspaceShell>
  );
}
