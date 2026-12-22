import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Alert, Button, Label, Switch, Textarea } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CitationVerifyResult,
  RedactResult,
  TrustSettings,
} from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  SectionCard,
  StatusBadge,
  ValueList,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

const SETTING_FIELDS: { key: keyof TrustSettings; fallback: string }[] = [
  { key: 'noTraining', fallback: 'Do not train on my data' },
  { key: 'piiRedaction', fallback: 'Redact PII automatically' },
  { key: 'dataResidency', fallback: 'Keep data in India region' },
  { key: 'auditLog', fallback: 'Record an audit log' },
];

export default function TrustWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const queryClient = useQueryClient();
  const [settings, setSettings] = useState<TrustSettings>({
    noTraining: true,
    piiRedaction: true,
    dataResidency: true,
    auditLog: true,
  });
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [redactText, setRedactText] = useState('');
  const [redactResult, setRedactResult] = useState<RedactResult | null>(null);
  const [redactError, setRedactError] = useState<string | null>(null);
  const [citationText, setCitationText] = useState('');
  const [sourcesText, setSourcesText] = useState('');
  const [citationResult, setCitationResult] = useState<CitationVerifyResult | null>(null);
  const [citationError, setCitationError] = useState<string | null>(null);

  const settingsQuery = useQuery(
    ['india', 'trust', 'settings'],
    () => indiaApi.getTrustSettings(),
    {
      staleTime: 60_000,
    },
  );
  const auditQuery = useQuery(['india', 'trust', 'audit'], () => indiaApi.getAudit(20), {
    staleTime: 30_000,
  });

  useEffect(() => {
    const data = settingsQuery.data;
    const resolved = data?.settings ?? data;
    if (resolved == null) {
      return;
    }
    setSettings((prev) => ({
      noTraining: resolved.noTraining ?? prev.noTraining,
      piiRedaction: resolved.piiRedaction ?? prev.piiRedaction,
      dataResidency: resolved.dataResidency ?? prev.dataResidency,
      auditLog: resolved.auditLog ?? prev.auditLog,
    }));
  }, [settingsQuery.data]);

  const saveSettings = useMutation(() => indiaApi.updateTrustSettings(settings), {
    onSuccess: () => {
      setSettingsError(null);
      setSaved(true);
      void queryClient.invalidateQueries(['india', 'trust', 'settings']);
      void queryClient.invalidateQueries(['india', 'trust', 'audit']);
    },
    onError: (error) => {
      setSaved(false);
      setSettingsError(
        errorMessage(error, l('com_ui_india_trust_save_error', 'Could not save privacy settings.')),
      );
    },
  });

  const redactMutation = useMutation((text: string) => indiaApi.redactPii(text), {
    onSuccess: (result) => {
      setRedactResult(result);
      setRedactError(null);
    },
    onError: (error) =>
      setRedactError(
        errorMessage(error, l('com_ui_india_trust_redact_error', 'Could not redact text.')),
      ),
  });

  const citationMutation = useMutation(
    (payload: { text: string; sources?: string[] }) => indiaApi.verifyCitations(payload),
    {
      onSuccess: (result) => {
        setCitationResult(result);
        setCitationError(null);
      },
      onError: (error) =>
        setCitationError(
          errorMessage(
            error,
            l('com_ui_india_trust_citation_error', 'Could not verify citations.'),
          ),
        ),
    },
  );

  const handleRedact = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (redactText.trim() === '') {
      return;
    }
    redactMutation.mutate(redactText);
  };

  const handleVerifyCitations = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (citationText.trim() === '') {
      return;
    }
    const sources = sourcesText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    citationMutation.mutate({
      text: citationText,
      ...(sources.length > 0 ? { sources } : {}),
    });
  };

  const entries = auditQuery.data?.entries ?? [];

  return (
    <WorkspaceShell
      title={l('com_ui_india_trust_title', 'Trust & privacy')}
      description={l(
        'com_ui_india_trust_description',
        'Control how your data is used, test PII redaction and citation checks, and review the audit trail.',
      )}
      icon={<ShieldCheck className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <SectionCard
          title={l('com_ui_india_trust_settings_title', 'Privacy settings')}
          actions={
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={saveSettings.isLoading || settingsQuery.isLoading}
              onClick={() => saveSettings.mutate()}
            >
              {l('com_ui_india_trust_save', 'Save settings')}
            </Button>
          }
        >
          {settingsQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_trust_loading', 'Loading settings...')} />
          ) : settingsQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                settingsQuery.error,
                l('com_ui_india_trust_load_error', 'Could not load privacy settings.'),
              )}
              onRetry={() => void settingsQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {SETTING_FIELDS.map((field) => {
                const label = l(`com_ui_india_trust_${field.key}`, field.fallback);
                const id = `india-trust-${field.key}`;
                return (
                  <li
                    key={field.key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border-light bg-surface-secondary px-3 py-2"
                  >
                    <Label htmlFor={id} className="text-sm text-text-primary">
                      {label}
                    </Label>
                    <Switch
                      id={id}
                      aria-label={label}
                      checked={settings[field.key]}
                      onCheckedChange={(checked) =>
                        setSettings((prev) => ({ ...prev, [field.key]: checked }))
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {settingsError != null && <ErrorAlert message={settingsError} />}
          {saved && (
            <Alert variant="success">
              {l('com_ui_india_trust_saved', 'Privacy settings saved.')}
            </Alert>
          )}
        </SectionCard>

        <div className="grid gap-4 md:grid-cols-2">
          <SectionCard title={l('com_ui_india_trust_redact_title', 'PII redaction tester')}>
            <form onSubmit={handleRedact} className="flex flex-col gap-2">
              <Label htmlFor="india-trust-redact-text" className="text-xs text-text-secondary">
                {l('com_ui_india_trust_redact_label', 'Text to redact')}
              </Label>
              <Textarea
                id="india-trust-redact-text"
                value={redactText}
                onChange={(event) => setRedactText(event.target.value)}
                placeholder={l(
                  'com_ui_india_trust_redact_placeholder',
                  'e.g. Call Ravi at 9876543210, Aadhaar 1234 5678 9012',
                )}
                rows={3}
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={redactMutation.isLoading || redactText.trim() === ''}
                className="self-start"
              >
                {l('com_ui_india_trust_redact_button', 'Redact PII')}
              </Button>
            </form>
            {redactError != null && <ErrorAlert message={redactError} />}
            {redactResult != null && (
              <div className="flex flex-col gap-2 border-t border-border-light pt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  {l('com_ui_india_trust_redacted_text', 'Redacted text')}
                </h3>
                <p className="whitespace-pre-wrap break-words rounded-lg border border-border-light bg-surface-secondary p-3 text-sm text-text-primary">
                  {redactResult.text}
                </p>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  {l('com_ui_india_trust_redactions', 'Redactions')} (
                  {redactResult.redactions?.length ?? 0})
                </h3>
                <ValueList
                  value={redactResult.redactions}
                  emptyLabel={l('com_ui_india_trust_no_redactions', 'No PII detected.')}
                />
              </div>
            )}
          </SectionCard>

          <SectionCard title={l('com_ui_india_trust_citations_title', 'Citation verifier')}>
            <form onSubmit={handleVerifyCitations} className="flex flex-col gap-2">
              <Label htmlFor="india-trust-citation-text" className="text-xs text-text-secondary">
                {l('com_ui_india_trust_citation_label', 'Text to verify')}
              </Label>
              <Textarea
                id="india-trust-citation-text"
                value={citationText}
                onChange={(event) => setCitationText(event.target.value)}
                placeholder={l(
                  'com_ui_india_trust_citation_placeholder',
                  'Paste an answer with claims or citations...',
                )}
                rows={3}
              />
              <Label htmlFor="india-trust-citation-sources" className="text-xs text-text-secondary">
                {l('com_ui_india_trust_sources_label', 'Sources (optional, one per line)')}
              </Label>
              <Textarea
                id="india-trust-citation-sources"
                value={sourcesText}
                onChange={(event) => setSourcesText(event.target.value)}
                rows={2}
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={citationMutation.isLoading || citationText.trim() === ''}
                className="self-start"
              >
                {l('com_ui_india_trust_citation_button', 'Verify citations')}
              </Button>
            </form>
            {citationError != null && <ErrorAlert message={citationError} />}
            {citationResult != null && (
              <div className="flex flex-col gap-2 border-t border-border-light pt-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {l('com_ui_india_trust_trust_score', 'Trust score')}
                  </span>
                  <StatusBadge
                    tone={
                      typeof citationResult.trustScore === 'number' &&
                      citationResult.trustScore >= 70
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {citationResult.trustScore != null ? String(citationResult.trustScore) : '—'}
                  </StatusBadge>
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {l('com_ui_india_trust_citations_list', 'Citations')}
                  </h3>
                  <ValueList
                    value={citationResult.citations}
                    emptyLabel={l('com_ui_india_trust_no_citations', 'No citations found.')}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {l('com_ui_india_trust_flags', 'Flags')}
                  </h3>
                  <ValueList
                    value={citationResult.flags}
                    emptyLabel={l('com_ui_india_trust_no_flags', 'No flags raised.')}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {l('com_ui_india_trust_disclaimers', 'Disclaimers')}
                  </h3>
                  <ValueList
                    value={citationResult.disclaimers}
                    emptyLabel={l('com_ui_india_trust_no_disclaimers', 'No disclaimers.')}
                  />
                </div>
              </div>
            )}
          </SectionCard>
        </div>

        <SectionCard
          title={l('com_ui_india_trust_audit_title', 'Audit log')}
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void auditQuery.refetch()}
            >
              {l('com_ui_india_trust_audit_refresh', 'Refresh')}
            </Button>
          }
        >
          {auditQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_trust_audit_loading', 'Loading audit log...')} />
          ) : auditQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                auditQuery.error,
                l('com_ui_india_trust_audit_error', 'Could not load audit log.'),
              )}
              onRetry={() => void auditQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : entries.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_trust_audit_empty', 'No audit entries yet.')}
            </EmptyMessage>
          ) : (
            <ValueList value={entries} />
          )}
        </SectionCard>
      </div>
    </WorkspaceShell>
  );
}
