import { useState } from 'react';
import { BRAND_KIT_FONTS } from 'librechat-data-provider';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@librechat/client';
import type { BrandKit } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useAuthContext } from '~/hooks/AuthContext';
import { useLocalize } from '~/hooks';

/**
 * The only editor for the stored brand kit. It lives beside the image dialog
 * because generated output is the first place the kit is visible; the same
 * record is what the white-label PDF reads, so editing here changes both.
 */
export default function BrandKitPanel({
  kit,
  onSaved,
}: {
  kit: BrandKit;
  onSaved: (kit: BrandKit) => void;
}): JSX.Element {
  const localize = useLocalize();
  const { token } = useAuthContext();
  const [draft, setDraft] = useState<BrandKit>(kit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const send = async (method: 'PUT' | 'DELETE') => {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const res = await fetch('/api/brand-kit', {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: method === 'PUT' ? JSON.stringify(draft) : undefined,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          typeof data?.message === 'string' ? data.message : localize('com_ui_brand_kit_error'),
        );
        return;
      }
      const next: BrandKit = {
        logoUrl: data.logoUrl ?? null,
        font: data.font,
        colors: data.colors,
      };
      setDraft(next);
      onSaved(next);
      setSaved(true);
    } catch {
      setError(localize('com_ui_brand_kit_error'));
    } finally {
      setBusy(false);
    }
  };

  const setColor = (field: keyof BrandKit['colors'], value: string) =>
    setDraft((current) => ({ ...current, colors: { ...current.colors, [field]: value } }));

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border-light p-3">
      <p className="text-xs font-medium text-text-secondary">{localize('com_ui_brand_kit')}</p>
      <div className="flex flex-wrap gap-3">
        {(['primary', 'accent', 'surface'] as const).map((field) => (
          <label key={field} className="flex items-center gap-2 text-xs text-text-secondary">
            <input
              type="color"
              value={draft.colors[field]}
              onChange={(event) => setColor(field, event.target.value)}
              aria-label={localize(`com_ui_brand_kit_${field}` as TranslationKeys)}
              className="h-8 w-10 cursor-pointer rounded border border-border-light bg-transparent"
            />
            {localize(`com_ui_brand_kit_${field}` as TranslationKeys)}
          </label>
        ))}
        <Select
          value={draft.font}
          onValueChange={(value) =>
            setDraft((current) => ({ ...current, font: value as BrandKit['font'] }))
          }
        >
          <SelectTrigger className="w-32" aria-label={localize('com_ui_brand_kit_font')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BRAND_KIT_FONTS.map((font) => (
              <SelectItem key={font} value={font}>
                {font}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <input
        type="url"
        value={draft.logoUrl ?? ''}
        onChange={(event) =>
          setDraft((current) => ({ ...current, logoUrl: event.target.value || null }))
        }
        placeholder={localize('com_ui_brand_kit_logo')}
        aria-label={localize('com_ui_brand_kit_logo')}
        className="h-9 rounded-lg border border-border-light bg-transparent px-2 text-sm text-text-primary"
      />
      {error !== '' && (
        <p role="alert" className="text-xs text-status-error">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button variant="default" size="sm" onClick={() => send('PUT')} disabled={busy}>
          {localize('com_ui_brand_kit_save')}
        </Button>
        <Button variant="outline" size="sm" onClick={() => send('DELETE')} disabled={busy}>
          {localize('com_ui_brand_kit_reset')}
        </Button>
        {saved && (
          <span className="text-xs text-text-secondary">{localize('com_ui_brand_kit_saved')}</span>
        )}
      </div>
    </div>
  );
}
