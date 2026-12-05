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
import { IMAGE_TEMPLATES, applyTemplate } from './templates';
import { fileToReferenceDataUri } from '~/utils/imageIntent';
import { useAuthContext } from '~/hooks/AuthContext';
import { imageGenPromptAtom } from './state';
import { useLocalize } from '~/hooks';

const SIZES = ['1:1', '3:2', '2:3', '16:9', '9:16'] as const;
const STYLES = ['auto', 'photo', 'illustration', 'anime', '3d', 'logo'] as const;

type Result = { blob: Blob; url: string; mime: string };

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
  const [result, setResult] = useState<Result | null>(null);
  const [reference, setReference] = useState<{ file: File; url: string } | null>(null);
  const [kit, setKit] = useState<BrandKit | null>(null);
  const [usage, setUsage] = useState<{ used: number; cap: number } | null>(null);
  const [seed, setSeed] = useState<string | null>(null);
  const [requestedPrompt, setRequestedPrompt] = useAtom(imageGenPromptAtom);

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

  useEffect(() => {
    return () => {
      if (result) {
        URL.revokeObjectURL(result.url);
      }
    };
  }, [result]);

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
          // Regenerate with the previous seed so an edited prompt is the only
          // thing that changed; a fresh generate still draws a new one.
          ...(regenerate && seed != null ? { seed: Number(seed) } : {}),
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
        setError(message);
        return;
      }
      setSeed(res.headers.get('X-Baanzon-Seed'));
      setUsage((current) => (current == null ? current : { ...current, used: current.used + 1 }));
      const blob = await res.blob();
      if (result) {
        URL.revokeObjectURL(result.url);
      }
      setResult({ blob, url: URL.createObjectURL(blob), mime: blob.type || 'image/png' });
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

  const addToMessage = () => {
    if (!result) {
      return;
    }
    const file = new File([result.blob], `baanzon-image-${Date.now()}.${extension(result.mime)}`, {
      type: result.mime,
    });
    attachFiles([file]);
    onClose();
  };

  const download = () => {
    if (!result) {
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = result.url;
    anchor.download = `baanzon-image-${Date.now()}.${extension(result.mime)}`;
    anchor.click();
  };

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogContent className="w-11/12 max-w-xl" showCloseButton={false}>
        <OGDialogHeader>
          <OGDialogTitle>{localize('com_ui_image_gen')}</OGDialogTitle>
        </OGDialogHeader>
        {result == null && prompt.trim() === '' && (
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
        {result && (
          <>
            <img
              src={result.url}
              alt={prompt.trim()}
              className="max-h-80 w-full rounded-lg border border-border-medium object-contain"
            />
            {seed != null && (
              <p className="text-xs text-text-secondary">
                {localize('com_ui_image_gen_seed')}: {seed}
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-4">
          {result && (
            <>
              <Button variant="outline" onClick={download}>
                <Download className="mr-1 h-4 w-4" aria-hidden="true" />
                {localize('com_ui_download')}
              </Button>
              <Button variant="outline" onClick={() => generate(true)} disabled={running}>
                <RefreshCw className="mr-1 h-4 w-4" aria-hidden="true" />
                {localize('com_ui_image_gen_regenerate')}
              </Button>
              <Button variant="default" onClick={addToMessage}>
                {localize('com_ui_image_gen_add')}
              </Button>
            </>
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
