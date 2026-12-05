import { useEffect, useId, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { Download, ImagePlus, RefreshCw, X } from 'lucide-react';
import {
  Button,
  Input,
  OGDialog,
  OGDialogClose,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TemplateGallery,
  Textarea,
  UsageMeter,
} from '@librechat/client';
import type { BrandKit } from 'librechat-data-provider';
import type { ImageTemplate } from './templates';
import type { TranslationKeys } from '~/hooks';
import useFileUploadRouter from '~/hooks/Files/useFileUploadRouter';
import { imageGenPromptAtom, imageGenReferenceAtom } from './state';
import { IMAGE_TEMPLATES, applyTemplate } from './templates';
import { fileToReferenceDataUri } from '~/utils/imageIntent';
import { useAuthContext } from '~/hooks/AuthContext';
import BrandKitPanel from './BrandKitPanel';
import { runVariations } from './batch';
import { useLocalize } from '~/hooks';

const SIZES = ['1:1', '3:2', '2:3', '16:9', '9:16'] as const;
const STYLES = ['auto', 'photo', 'illustration', 'anime', '3d', 'logo'] as const;

type Result = { blob: Blob; url: string; mime: string; seed: string | null };

/** One POST per variation; the burst limiter allows 5 a minute, so 4 is safe. */
const VARIATIONS = [1, 2, 3, 4] as const;

/**
 * Image generation and editing: prompt plus size, style, negative prompt and
 * an optional reference image. Calls the tier-gated `/api/images/generate`
 * endpoint (see packages/api imageGeneration), previews the result, and hands
 * it to the standard file pipeline with "Add to message".
 */
export default function ImageGenDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const localize = useLocalize();
  const attachFiles = useFileUploadRouter();
  const { token } = useAuthContext();
  const fieldId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState('');
  const [size, setSize] = useState<string>('1:1');
  const [style, setStyle] = useState<string>('auto');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [variations, setVariations] = useState<number>(1);
  const [reference, setReference] = useState<{ file: File; url: string } | null>(null);
  const [kit, setKit] = useState<BrandKit | null>(null);
  const [showKit, setShowKit] = useState(false);
  const [usage, setUsage] = useState<{ used: number; cap: number } | null>(null);
  const [requestedPrompt, setRequestedPrompt] = useAtom(imageGenPromptAtom);
  const [requestedReference, setRequestedReference] = useAtom(imageGenReferenceAtom);
  const [pendingTemplate, setPendingTemplate] = useState<string | null>(null);

  /** The cap and the brand kit are read when the dialog opens, so the meter
   *  shows the number the route will enforce and a template is painted with
   *  the account's colours. Both are optional: a failure hides the meter
   *  rather than blocking generation. */
  useEffect(() => {
    if (!open || !token) {
      return;
    }
    let cancelled = false;
    const headers = { Authorization: `Bearer ${token}` };
    const readJson = (url: string) =>
      fetch(url, { headers })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);

    Promise.all([readJson('/api/brand-kit'), readJson('/api/images/generate/usage')]).then(
      ([kitBody, usageBody]) => {
        if (cancelled) {
          return;
        }
        if (kitBody != null) {
          setKit(kitBody as BrandKit);
        }
        if (usageBody != null) {
          setUsage(usageBody as { used: number; cap: number });
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [open, token]);

  /** The composer intent chip opens the dialog with the draft already in the
   *  prompt field; consume it once so a later manual open starts clean. */
  useEffect(() => {
    if (!open || !requestedPrompt) {
      return;
    }
    setPrompt(requestedPrompt);
    setRequestedPrompt('');
  }, [open, requestedPrompt, setRequestedPrompt]);

  /** A shareable deep link (`?imageTemplate=poster`) opens the dialog on that
   *  template. The parameter is read once and removed, so a reload does not
   *  overwrite a prompt the user has since edited. */
  useEffect(() => {
    if (!open) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const id = params.get('imageTemplate');
    if (id == null) {
      return;
    }
    setPendingTemplate(id);
    params.delete('imageTemplate');
    const query = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${query !== '' ? `?${query}` : ''}${window.location.hash}`,
    );
  }, [open]);

  useEffect(() => {
    if (pendingTemplate == null) {
      return;
    }
    const template = IMAGE_TEMPLATES.find((item) => item.id === pendingTemplate);
    if (template != null) {
      const applied = applyTemplate(template, kit);
      setPrompt(applied.prompt);
      setSize(applied.size);
      setStyle(applied.style);
    }
    setPendingTemplate(null);
  }, [pendingTemplate, kit]);

  /** A gallery image chosen for reuse arrives as a served URL; the reference
   *  field wants a File, so the bytes are fetched once on the next open. */
  useEffect(() => {
    if (!open || !requestedReference) {
      return;
    }
    let cancelled = false;
    fetch(requestedReference)
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then((blob) => {
        if (cancelled) {
          return;
        }
        const name = requestedReference.split('/').pop() || 'reference.png';
        setReference({
          file: new File([blob], name, { type: blob.type || 'image/png' }),
          url: requestedReference,
        });
        setRequestedReference(null);
      })
      .catch(() => {
        if (!cancelled) {
          setRequestedReference(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, requestedReference, setRequestedReference]);

  useEffect(() => {
    return () => {
      results.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [results]);

  useEffect(() => {
    return () => {
      if (reference) {
        URL.revokeObjectURL(reference.url);
      }
    };
  }, [reference]);

  const pickReference = (file?: File) => {
    if (!file) {
      return;
    }
    if (reference) {
      URL.revokeObjectURL(reference.url);
    }
    setReference({ file, url: URL.createObjectURL(file) });
  };

  const clearReference = () => {
    if (reference) {
      URL.revokeObjectURL(reference.url);
    }
    setReference(null);
    if (fileInput.current) {
      fileInput.current.value = '';
    }
  };

  const generate = async (regenerate = false) => {
    const text = prompt.trim();
    if (!text || running) {
      return;
    }
    setRunning(true);
    setError('');
    try {
      const referenceUri = reference ? await fileToReferenceDataUri(reference.file) : undefined;
      // Regenerate keeps the first seed, so an edited prompt is the only thing
      // that changed; a fresh generate draws a new one per variation.
      const seedToReuse = regenerate ? (results[0]?.seed ?? null) : null;

      const requestOne = async (): Promise<Result> => {
        const res = await fetch('/api/images/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            prompt: text,
            size,
            style,
            negativePrompt,
            ...(referenceUri ? { reference: referenceUri } : {}),
            ...(seedToReuse != null ? { seed: Number(seedToReuse) } : {}),
          }),
        });
        if (!res.ok) {
          let message = localize('com_ui_image_gen_failed');
          try {
            const data = await res.json();
            if (typeof data?.message === 'string') {
              message = data.message;
            }
          } catch {
            // keep the generic message
          }
          throw new Error(message);
        }
        const blob = await res.blob();
        return {
          blob,
          url: URL.createObjectURL(blob),
          mime: blob.type || 'image/png',
          seed: res.headers.get('X-Baanzon-Seed'),
        };
      };

      const { produced, failed, firstError } = await runVariations(variations, requestOne);

      if (produced.length > 0) {
        setResults(produced);
        setUsage((current) =>
          current == null ? current : { ...current, used: current.used + produced.length },
        );
      }
      if (failed > 0) {
        setError(
          produced.length === 0
            ? (firstError?.message ?? localize('com_ui_image_gen_failed'))
            : localize('com_ui_image_gen_partial').replace('{failed}', String(failed)),
        );
      }
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setRunning(false);
    }
  };

  const extension = (mime: string) => {
    if (mime.includes('jpeg')) {
      return 'jpg';
    }
    if (mime.includes('png')) {
      return 'png';
    }
    return 'img';
  };

  const addToMessage = (chosen: Result) => {
    const file = new File([chosen.blob], `baanzon-image-${Date.now()}.${extension(chosen.mime)}`, {
      type: chosen.mime,
    });
    attachFiles([file]);
    onClose();
  };

  const download = (chosen: Result) => {
    const anchor = document.createElement('a');
    anchor.href = chosen.url;
    anchor.download = `baanzon-image-${Date.now()}.${extension(chosen.mime)}`;
    anchor.click();
  };

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogContent className="w-11/12 max-w-xl" showCloseButton={false}>
        <OGDialogHeader>
          <OGDialogTitle>{localize('com_ui_image_gen')}</OGDialogTitle>
        </OGDialogHeader>
        {results.length === 0 && prompt.trim() === '' && (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-text-secondary">
              {localize('com_ui_image_gen_templates')}
            </p>
            <TemplateGallery
              items={IMAGE_TEMPLATES.map((template) => ({
                id: template.id,
                title: localize(template.title as TranslationKeys),
                description: localize(template.description as TranslationKeys),
                icon: template.icon,
              }))}
              onSelect={(item) => {
                const applied = applyTemplate(item as ImageTemplate, kit);
                setPrompt(applied.prompt);
                setSize(applied.size);
                setStyle(applied.style);
              }}
            />
          </div>
        )}
        <Textarea
          id={fieldId}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          aria-label={localize('com_ui_image_gen_prompt')}
          placeholder={localize('com_ui_image_gen_prompt')}
          className="min-h-20"
          disabled={running}
        />
        <div className="flex flex-wrap gap-2">
          <Select value={size} onValueChange={setSize} disabled={running}>
            <SelectTrigger className="w-32" aria-label={localize('com_ui_image_gen_size')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SIZES.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={style} onValueChange={setStyle} disabled={running}>
            <SelectTrigger className="w-40" aria-label={localize('com_ui_image_gen_style')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STYLES.map((value) => (
                <SelectItem key={value} value={value}>
                  {localize(`com_ui_image_gen_style_${value}` as TranslationKeys)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={String(variations)}
            onValueChange={(value) => setVariations(Number(value))}
            disabled={running}
          >
            <SelectTrigger className="w-40" aria-label={localize('com_ui_image_gen_variations')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VARIATIONS.map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {localize('com_ui_image_gen_variations_count').replace('{count}', String(value))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={negativePrompt}
            onChange={(e) => setNegativePrompt(e.target.value)}
            aria-label={localize('com_ui_image_gen_negative')}
            placeholder={localize('com_ui_image_gen_negative')}
            className="h-9 flex-1"
            disabled={running}
          />
        </div>
        {usage != null && (
          <UsageMeter
            label={localize('com_ui_image_gen_usage')}
            used={usage.used}
            limit={usage.cap}
            unit={localize('com_ui_image_gen_usage_unit')}
          />
        )}
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowKit((current) => !current)}
            aria-expanded={showKit}
          >
            {localize('com_ui_brand_kit')}
          </Button>
          {showKit && kit != null && (
            <BrandKitPanel kit={kit} onSaved={setKit} />
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => pickReference(e.target.files?.[0])}
          />
          <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
            <ImagePlus className="mr-1 h-4 w-4" aria-hidden="true" />
            {localize('com_ui_image_gen_reference')}
          </Button>
          {reference && (
            <div className="flex items-center gap-2">
              <img
                src={reference.url}
                alt={localize('com_ui_image_gen_reference')}
                className="h-9 w-9 rounded border border-border-medium object-cover"
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={clearReference}
                aria-label={localize('com_ui_image_gen_reference_clear')}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
        {error != null && error !== '' && (
          <p role="alert" className="text-sm text-status-error">
            {error}
          </p>
        )}
        {results.length > 0 && (
          <ul className="grid list-none grid-cols-2 gap-2 p-0">
            {results.map((item, index) => (
              <li key={item.url} className="flex flex-col gap-1">
                <img
                  src={item.url}
                  alt={`${prompt.trim()} (${index + 1})`}
                  className="max-h-56 w-full rounded-lg border border-border-medium object-contain"
                />
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs text-text-secondary">
                    {item.seed != null
                      ? `${localize('com_ui_image_gen_seed')}: ${item.seed}`
                      : ''}
                  </span>
                  <span className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={localize('com_ui_download')}
                      onClick={() => download(item)}
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => addToMessage(item)}>
                      {localize('com_ui_image_gen_add')}
                    </Button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          {results.length > 0 && (
            <Button variant="outline" onClick={() => generate(true)} disabled={running}>
              <RefreshCw className="mr-1 h-4 w-4" aria-hidden="true" />
              {localize('com_ui_image_gen_regenerate')}
            </Button>
          )}
          <OGDialogClose asChild>
            <Button variant="outline">{localize('com_ui_cancel')}</Button>
          </OGDialogClose>
          <Button variant="default" disabled={running || prompt.trim() === ''} onClick={() => generate()}>
            {running
              ? localize('com_ui_image_gen_generate') + '…'
              : localize('com_ui_image_gen_generate')}
          </Button>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
