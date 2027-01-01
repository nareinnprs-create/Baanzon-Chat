import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { Alert, Button, Input, Label, Spinner, useToastContext } from '@librechat/client';
import type { AdminSkillSyncStatus } from './adminApi';
import type { TranslationKeys } from '~/hooks';
import {
  deleteAdminSkillSyncCredential,
  getAdminSkillSyncStatus,
  runAdminSkillSync,
  setAdminSkillSyncCredential,
} from './adminApi';
import { AdminEmptyState, AdminLayout, localizeKey, useIsAdmin } from './index';
import { useLocalize } from '~/hooks';

const LOAD_ERROR_KEY = 'com_ui_admin_console_action_error';

function formatTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function SkillsPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [status, setStatus] = useState<AdminSkillSyncStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [credentialKey, setCredentialKey] = useState('');
  const [token, setToken] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setStatus(await getAdminSkillSyncStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : LOAD_ERROR_KEY);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const handleRun = async () => {
    setBusy(true);
    try {
      const result = await runAdminSkillSync();
      showToast({
        message: localize('com_ui_admin_skills_run_result' as TranslationKeys, {
          status: result.status,
          message: result.message ?? '',
        }),
        status: result.status === 'failed' ? 'error' : 'success',
      });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : localizeKey(localize, LOAD_ERROR_KEY),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCredential = async () => {
    const key = credentialKey.trim();
    const secret = token.trim();
    if (!key || !secret) return;
    setBusy(true);
    try {
      await setAdminSkillSyncCredential(key, secret);
      setCredentialKey('');
      setToken('');
      showToast({
        message: localizeKey(localize, 'com_ui_admin_skills_credential_saved'),
        status: 'success',
      });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : localizeKey(localize, LOAD_ERROR_KEY),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCredential = async (key: string) => {
    setBusy(true);
    try {
      await deleteAdminSkillSyncCredential(key);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_skills_credential_deleted'),
        status: 'success',
      });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : localizeKey(localize, LOAD_ERROR_KEY),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return null;
  }

  const sources = status?.sources ?? [];
  const credentials = status?.credentials ?? [];

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_admin_skills_title')}
      description={localizeKey(localize, 'com_ui_admin_skills_description')}
      icon={Sparkles}
      isLoading={isLoading && status == null}
      loadingLabel={localizeKey(localize, 'com_ui_admin_skills_title')}
      error={error === LOAD_ERROR_KEY ? localizeKey(localize, error) : error}
      onRetry={() => void load()}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void handleRun()} disabled={busy || status == null}>
            <Sparkles className="size-3.5" aria-hidden="true" />
            {localizeKey(localize, 'com_ui_admin_skills_run')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={isLoading}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {localizeKey(localize, 'com_ui_enterprise_refresh')}
          </Button>
        </div>
      }
    >
      {status != null && (
        <div className="flex flex-col gap-4">
          <div className="grid gap-2 rounded-xl border border-border-light bg-surface-secondary p-3 text-xs text-text-secondary sm:grid-cols-3">
            <span>
              {localizeKey(localize, 'com_ui_admin_skills_enabled')}:{' '}
              <span className="font-medium text-text-primary">
                {status.enabled
                  ? localizeKey(localize, 'com_ui_enabled')
                  : localizeKey(localize, 'com_ui_disabled')}
              </span>
            </span>
            <span>
              {localizeKey(localize, 'com_ui_admin_skills_interval')}:{' '}
              <span className="font-medium text-text-primary">{status.intervalMinutes}</span>
            </span>
            <span>
              {localizeKey(localize, 'com_ui_admin_skills_run_on_startup')}:{' '}
              <span className="font-medium text-text-primary">
                {status.runOnStartup
                  ? localizeKey(localize, 'com_ui_enabled')
                  : localizeKey(localize, 'com_ui_disabled')}
              </span>
            </span>
          </div>

          {status.fineGrainedTokenRecommendation && (
            <Alert variant="info">{status.fineGrainedTokenRecommendation}</Alert>
          )}

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-text-primary">
              {localizeKey(localize, 'com_ui_admin_skills_sources')}
            </h3>
            {sources.length === 0 ? (
              <AdminEmptyState
                description={localizeKey(localize, 'com_ui_admin_skills_sources_empty')}
              />
            ) : (
              <ul className="divide-y divide-border-light rounded-xl border border-border-light text-xs">
                {sources.map((source) => (
                  <li key={source.sourceId} className="flex flex-col gap-1 px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-text-primary">{source.sourceId}</span>
                      <span className="rounded-md border border-border-light px-1.5 py-0.5 text-text-secondary">
                        {source.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-text-secondary">
                      {source.owner && source.repo && (
                        <span className="font-mono">
                          {source.owner}/{source.repo}
                          {source.ref ? `@${source.ref}` : ''}
                        </span>
                      )}
                      <span>
                        {localizeKey(localize, 'com_ui_admin_skills_synced_skills')}:{' '}
                        {source.syncedSkillCount}
                      </span>
                      <span>
                        {localizeKey(localize, 'com_ui_admin_skills_skipped_skills')}:{' '}
                        {source.skippedSkillCount}
                      </span>
                      <span>
                        {localizeKey(localize, 'com_ui_admin_skills_last_success')}:{' '}
                        {formatTime(source.lastSuccessAt)}
                      </span>
                    </div>
                    {source.errorMessage && (
                      <p className="text-text-destructive">{source.errorMessage}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-text-primary">
              {localizeKey(localize, 'com_ui_admin_skills_credentials')}
            </h3>
            {credentials.length === 0 ? (
              <p className="text-xs text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_skills_credentials_empty')}
              </p>
            ) : (
              <ul className="divide-y divide-border-light rounded-xl border border-border-light text-xs">
                {credentials.map((credential) => (
                  <li
                    key={credential.credentialKey}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-text-primary">{credential.credentialKey}</p>
                      <p className="text-text-secondary">
                        {credential.tokenFingerprint ?? ''} · {formatTime(credential.updatedAt)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleDeleteCredential(credential.credentialKey)}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      {localizeKey(localize, 'com_ui_admin_skills_delete_credential')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border-light bg-surface-secondary p-3">
              <div className="min-w-36 flex-1">
                <Label htmlFor="admin-skills-credential-key">
                  {localizeKey(localize, 'com_ui_admin_skills_credential_key')}
                </Label>
                <Input
                  id="admin-skills-credential-key"
                  value={credentialKey}
                  onChange={(event) => setCredentialKey(event.target.value)}
                  className="h-9"
                />
              </div>
              <div className="min-w-44 flex-1">
                <Label htmlFor="admin-skills-token">
                  {localizeKey(localize, 'com_ui_admin_skills_token')}
                </Label>
                <Input
                  id="admin-skills-token"
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  className="h-9"
                />
              </div>
              <Button
                type="button"
                size="sm"
                disabled={busy || !credentialKey.trim() || !token.trim()}
                onClick={() => void handleSaveCredential()}
              >
                {localizeKey(localize, 'com_ui_admin_skills_save_credential')}
              </Button>
            </div>
          </section>
        </div>
      )}
      {isLoading && status != null && (
        <div role="status" className="flex justify-center py-2">
          <Spinner className="size-4" aria-hidden="true" />
        </div>
      )}
    </AdminLayout>
  );
}
