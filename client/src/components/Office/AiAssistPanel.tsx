import { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { Alert, Button, Textarea } from '@librechat/client';
import type { OfficeAssistAction, OfficeDocumentKind } from './types';
import { OFFICE_LABELS as L, useOfficeLocalize } from './labels';

export interface AiAssistPanelProps {
  kind: OfficeDocumentKind;
  busy: boolean;
  error: string | null;
  notice: string | null;
  onApply: (action: OfficeAssistAction, prompt: string) => void | Promise<void>;
  onClose: () => void;
}

/** Prompt panel for generating or rewriting the active document's content. */
export default function AiAssistPanel({
  busy,
  error,
  notice,
  onApply,
  onClose,
}: AiAssistPanelProps) {
  const t = useOfficeLocalize();
  const [action, setAction] = useState<OfficeAssistAction>('generate');
  const [prompt, setPrompt] = useState('');

  return (
    <section
      aria-label={t(L.aiAssist)}
      className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-3 sm:p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-text-primary">
          <Sparkles className="size-4" aria-hidden="true" />
          {t(L.aiAssist)}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t(L.aiClose)}
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <label className="flex flex-col gap-1 text-xs text-text-secondary sm:max-w-xs">
        {t(L.aiActionLabel)}
        <select
          aria-label={t(L.aiActionLabel)}
          value={action}
          onChange={(event) => setAction(event.target.value as OfficeAssistAction)}
          className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          <option value="generate">{t(L.aiActionGenerate)}</option>
          <option value="rewrite">{t(L.aiActionRewrite)}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-secondary">
        {t(L.aiPromptLabel)}
        <Textarea
          aria-label={t(L.aiPromptLabel)}
          value={prompt}
          rows={3}
          placeholder={t(L.aiPromptPlaceholder)}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={busy || prompt.trim() === ''}
          onClick={() => void onApply(action, prompt.trim())}
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          {busy ? t(L.aiBusy) : t(L.aiApply)}
        </Button>
        {notice ? (
          <span
            role="status"
            data-testid="office-assist-notice"
            className="text-xs text-text-secondary"
          >
            {notice}
          </span>
        ) : null}
      </div>
      {error ? <Alert variant="error">{error}</Alert> : null}
    </section>
  );
}
