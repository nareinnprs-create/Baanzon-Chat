import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
import { Alert, Button, Spinner, useToastContext } from '@librechat/client';
import type { AdminCodeEnvironment, AdminCodeEnvironmentPairing } from './adminApi';
import {
  createAdminCodeEnvironmentPairing,
  listAdminCodeEnvironments,
  revokeAdminCodeEnvironmentWorker,
} from './adminApi';
import { AdminEmptyState, AdminLayout, AdminToolbar, localizeKey, useIsAdmin } from './index';
import { useLocalize } from '~/hooks';

const LOAD_ERROR_KEY = 'com_ui_admin_console_action_error';

function formatTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function CodeEnvironmentsPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [environments, setEnvironments] = useState<AdminCodeEnvironment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<AdminCodeEnvironmentPairing | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await listAdminCodeEnvironments();
      setEnvironments(data.environments ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : LOAD_ERROR_KEY);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const handleCreatePairing = async (environmentId: string) => {
    setBusyId(environmentId);
    setActionError(null);
    try {
      const result = await createAdminCodeEnvironmentPairing(environmentId);
      setPairing(result);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_code_env_pairing_created'),
        status: 'success',
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : localizeKey(localize, LOAD_ERROR_KEY));
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (environmentId: string) => {
    setBusyId(environmentId);
    setActionError(null);
    try {
      await revokeAdminCodeEnvironmentWorker(environmentId);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_code_env_revoked'),
        status: 'success',
      });
      setPairing((current) => (current?.environmentId === environmentId ? null : current));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : localizeKey(localize, LOAD_ERROR_KEY));
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_admin_code_env_title')}
      description={localizeKey(localize, 'com_ui_admin_code_env_description')}
      icon={Terminal}
      isLoading={isLoading && environments.length === 0}
      loadingLabel={localizeKey(localize, 'com_ui_admin_code_env_title')}
      error={error === LOAD_ERROR_KEY ? localizeKey(localize, error) : error}
      onRetry={() => void load()}
      isEmpty={!isLoading && error == null && environments.length === 0}
      empty={
        <AdminEmptyState
          icon={Terminal}
          description={localizeKey(localize, 'com_ui_admin_code_env_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_admin_code_env_title')}
          actions={
            <Button size="sm" variant="outline" onClick={() => void load()} disabled={isLoading}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              {localizeKey(localize, 'com_ui_enterprise_refresh')}
            </Button>
          }
        />
      }
    >
      <div className="flex flex-col gap-3">
        {actionError != null && (
          <Alert variant="error" role="alert">
            {actionError}
          </Alert>
        )}
        {pairing != null && (
          <section
            data-testid="admin-code-env-pairing"
            aria-label={localizeKey(localize, 'com_ui_admin_code_env_pairing_code')}
            className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-secondary p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-primary">
                {localizeKey(localize, 'com_ui_admin_code_env_pairing_code')}
              </h3>
              <Button type="button" size="sm" variant="outline" onClick={() => setPairing(null)}>
                {localizeKey(localize, 'com_ui_admin_users_close')}
              </Button>
            </div>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(7rem,auto)_1fr]">
              <dt className="text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_code_env_environment')}
              </dt>
              <dd className="font-mono text-text-primary">{pairing.environmentId}</dd>
              <dt className="text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_code_env_worker_id')}
              </dt>
              <dd className="font-mono text-text-primary">{pairing.workerId}</dd>
              <dt className="text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_code_env_pairing_code')}
              </dt>
              <dd className="break-all font-mono text-text-primary">{pairing.code}</dd>
              <dt className="text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_code_env_expires')}
              </dt>
              <dd className="text-text-primary">{formatTime(pairing.expiresAt)}</dd>
            </dl>
          </section>
        )}
        {environments.length > 0 && (
          <ul className="divide-y divide-border-light rounded-xl border border-border-light text-xs">
            {environments.map((environment) => (
              <li
                key={environment.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text-primary">{environment.name}</p>
                  <p className="font-mono text-text-secondary">
                    {environment.id} · {environment.type}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === environment.id}
                    onClick={() => void handleCreatePairing(environment.id)}
                  >
                    {busyId === environment.id && (
                      <Spinner className="size-3.5" aria-hidden="true" />
                    )}
                    {localizeKey(localize, 'com_ui_admin_code_env_pair')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === environment.id}
                    onClick={() => void handleRevoke(environment.id)}
                  >
                    {localizeKey(localize, 'com_ui_admin_code_env_revoke')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminLayout>
  );
}
