import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Languages } from 'lucide-react';
import { Button, Label, Textarea } from '@librechat/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { DetectResult, TransformResult } from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  SectionCard,
  StatusBadge,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

const MODES = ['standard', 'hinglish', 'transliterate'] as const;

export default function LanguageWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [detectText, setDetectText] = useState('');
  const [detectResult, setDetectResult] = useState<DetectResult | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [transformText, setTransformText] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('');
  const [mode, setMode] = useState<(typeof MODES)[number]>('standard');
  const [transformResult, setTransformResult] = useState<TransformResult | null>(null);
  const [transformError, setTransformError] = useState<string | null>(null);

  const languagesQuery = useQuery(
    ['india', 'language', 'languages'],
    () => indiaApi.getLanguages(),
    {
      staleTime: 300_000,
    },
  );
  const languages = useMemo(() => languagesQuery.data?.languages ?? [], [languagesQuery.data]);

  useEffect(() => {
    if (targetLanguage === '' && languages.length > 0) {
      const hindi = languages.find((language) => language.code === 'hi');
      setTargetLanguage((hindi ?? languages[0]).code);
    }
  }, [languages, targetLanguage]);

  const detectMutation = useMutation((text: string) => indiaApi.detectLanguage(text), {
    onSuccess: (result) => {
      setDetectResult(result);
      setDetectError(null);
    },
    onError: (error) =>
      setDetectError(
        errorMessage(error, l('com_ui_india_language_detect_error', 'Could not detect language.')),
      ),
  });

  const transformMutation = useMutation(
    (payload: {
      text: string;
      targetLanguage: string;
      mode?: 'standard' | 'hinglish' | 'transliterate';
    }) => indiaApi.transformLanguage(payload),
    {
      onSuccess: (result) => {
        setTransformResult(result);
        setTransformError(null);
      },
      onError: (error) =>
        setTransformError(
          errorMessage(
            error,
            l('com_ui_india_language_transform_error', 'Could not transform text.'),
          ),
        ),
    },
  );

  const handleDetect = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (detectText.trim() === '') {
      return;
    }
    detectMutation.mutate(detectText);
  };

  const handleTransform = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (transformText.trim() === '' || targetLanguage === '') {
      return;
    }
    transformMutation.mutate({ text: transformText, targetLanguage, mode });
  };

  return (
    <WorkspaceShell
      title={l('com_ui_india_language_title', 'Language')}
      description={l(
        'com_ui_india_language_description',
        'Detect Indian languages and transform text between standard, Hinglish and transliterated forms.',
      )}
      icon={<Languages className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <SectionCard title={l('com_ui_india_language_catalog_title', 'Supported languages')}>
          {languagesQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_language_loading', 'Loading languages...')} />
          ) : languagesQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                languagesQuery.error,
                l('com_ui_india_language_catalog_error', 'Could not load languages.'),
              )}
              onRetry={() => void languagesQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : languages.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_language_empty', 'No languages configured.')}
            </EmptyMessage>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {languages.map((language) => (
                <li
                  key={language.code}
                  className="flex flex-col gap-1 rounded-lg border border-border-light bg-surface-secondary p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-text-primary">{language.name}</span>
                    <StatusBadge tone="neutral">{language.code}</StatusBadge>
                  </div>
                  {language.nativeName != null && language.nativeName !== '' && (
                    <span className="text-sm text-text-secondary">{language.nativeName}</span>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {language.script != null && language.script !== '' && (
                      <StatusBadge tone="info">{language.script}</StatusBadge>
                    )}
                    {language.tts === true && (
                      <StatusBadge tone="success">
                        {l('com_ui_india_language_tts', 'Voice')}
                      </StatusBadge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <div className="grid gap-4 md:grid-cols-2">
          <SectionCard title={l('com_ui_india_language_detect_title', 'Detect language')}>
            <form onSubmit={handleDetect} className="flex flex-col gap-2">
              <Label htmlFor="india-language-detect-text" className="text-xs text-text-secondary">
                {l('com_ui_india_language_detect_label', 'Text to detect')}
              </Label>
              <Textarea
                id="india-language-detect-text"
                value={detectText}
                onChange={(event) => setDetectText(event.target.value)}
                placeholder={l(
                  'com_ui_india_language_detect_placeholder',
                  'Type or paste text in any Indian language or Hinglish...',
                )}
                rows={3}
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={detectMutation.isLoading || detectText.trim() === ''}
                className="self-start"
              >
                {l('com_ui_india_language_detect_button', 'Detect language')}
              </Button>
            </form>
            {detectError != null && <ErrorAlert message={detectError} />}
            {detectResult != null && (
              <div className="flex flex-col gap-2 border-t border-border-light pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge tone="info">
                    {l('com_ui_india_language_detected', 'Language')}: {detectResult.language}
                  </StatusBadge>
                  {detectResult.script != null && detectResult.script !== '' && (
                    <StatusBadge tone="neutral">
                      {l('com_ui_india_language_script', 'Script')}: {detectResult.script}
                    </StatusBadge>
                  )}
                  {typeof detectResult.confidence === 'number' && (
                    <StatusBadge tone="neutral">
                      {l('com_ui_india_language_confidence', 'Confidence')}:{' '}
                      {Math.round(
                        detectResult.confidence <= 1
                          ? detectResult.confidence * 100
                          : detectResult.confidence,
                      )}
                      %
                    </StatusBadge>
                  )}
                  {detectResult.hinglish === true && (
                    <StatusBadge tone="warning">
                      {l('com_ui_india_language_hinglish', 'Hinglish')}
                    </StatusBadge>
                  )}
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard title={l('com_ui_india_language_transform_title', 'Transform text')}>
            <form onSubmit={handleTransform} className="flex flex-col gap-2">
              <Label
                htmlFor="india-language-transform-text"
                className="text-xs text-text-secondary"
              >
                {l('com_ui_india_language_transform_label', 'Text to transform')}
              </Label>
              <Textarea
                id="india-language-transform-text"
                value={transformText}
                onChange={(event) => setTransformText(event.target.value)}
                rows={3}
              />
              <div className="flex flex-wrap gap-2">
                <div className="flex min-w-[8rem] flex-1 flex-col gap-1">
                  <Label htmlFor="india-language-target" className="text-xs text-text-secondary">
                    {l('com_ui_india_language_target_label', 'Target language')}
                  </Label>
                  <select
                    id="india-language-target"
                    value={targetLanguage}
                    onChange={(event) => setTargetLanguage(event.target.value)}
                    className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                  >
                    {languages.length === 0 && <option value="">—</option>}
                    {languages.map((language) => (
                      <option key={language.code} value={language.code}>
                        {language.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex min-w-[8rem] flex-1 flex-col gap-1">
                  <Label htmlFor="india-language-mode" className="text-xs text-text-secondary">
                    {l('com_ui_india_language_mode_label', 'Mode')}
                  </Label>
                  <select
                    id="india-language-mode"
                    value={mode}
                    onChange={(event) => setMode(event.target.value as (typeof MODES)[number])}
                    className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                  >
                    {MODES.map((item) => (
                      <option key={item} value={item}>
                        {l(
                          `com_ui_india_language_mode_${item}`,
                          item.charAt(0).toUpperCase() + item.slice(1),
                        )}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={
                  transformMutation.isLoading ||
                  transformText.trim() === '' ||
                  targetLanguage === ''
                }
                className="self-start"
              >
                {l('com_ui_india_language_transform_button', 'Transform')}
              </Button>
            </form>
            {transformError != null && <ErrorAlert message={transformError} />}
            {transformResult != null && (
              <div className="flex flex-col gap-2 border-t border-border-light pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {transformResult.mode != null && (
                    <StatusBadge tone="info">{transformResult.mode}</StatusBadge>
                  )}
                  {transformResult.language != null && (
                    <StatusBadge tone="neutral">{transformResult.language}</StatusBadge>
                  )}
                  {transformResult.sourceLanguage != null && (
                    <StatusBadge tone="neutral">
                      {l('com_ui_india_language_source', 'From')}: {transformResult.sourceLanguage}
                    </StatusBadge>
                  )}
                </div>
                <p className="whitespace-pre-wrap break-words rounded-lg border border-border-light bg-surface-secondary p-3 text-sm text-text-primary">
                  {transformResult.text}
                </p>
              </div>
            )}
          </SectionCard>
        </div>
      </div>
    </WorkspaceShell>
  );
}
