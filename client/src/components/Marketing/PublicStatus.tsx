import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Spinner } from '@librechat/client';
import { useDocumentTitle, useLocalize } from '~/hooks';
import { localizeMarketing as copy } from './copy';
import MarketingLayout from './MarketingLayout';

type StatusPayload = { status: string; checks: Record<string, string> };
type StatusState =
  | { phase: 'loading' }
  | { phase: 'ready'; payload: StatusPayload }
  | { phase: 'error' };

const PROBE_TIMEOUT_MS = 8000;

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const text = await response.text();
    const parsed = text ? JSON.parse(text) : null;
    return parsed != null && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Reads `/readyz` (JSON readiness + checks) and falls back to `/health`. */
async function probeStatus(signal: AbortSignal): Promise<StatusPayload> {
  try {
    const response = await fetch('/readyz', { signal, headers: { Accept: 'application/json' } });
    const data = await readJson(response);
    if (data != null && typeof data.status === 'string') {
      const checks =
        data.checks != null && typeof data.checks === 'object'
          ? (data.checks as Record<string, string>)
          : {};
      return { status: data.status, checks };
    }
    if (response.ok) {
      return { status: 'ok', checks: { server: 'ok' } };
    }
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw error;
    }
  }
  const health = await fetch('/health', { signal, headers: { Accept: 'text/plain' } });
  if (health.ok) {
    return { status: 'ok', checks: { server: 'ok' } };
  }
  throw new Error('Service unavailable');
}

/** Public status page with safe readiness probe and `/health` fallback. */
export default function PublicStatus() {
  const t = useLocalize();
  useDocumentTitle(copy(t, 'com_ui_status_doc_title', 'Service status - Baanzon Chat'));
  const [state, setState] = useState<StatusState>({ phase: 'loading' });
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ phase: 'loading' });
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    probeStatus(controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) {
          return;
        }
        setCheckedAt(new Date());
        setState({ phase: 'ready', payload });
      })
      .catch(() => {
        if (controller.signal.aborted) {
          return;
        }
        setCheckedAt(new Date());
        setState({ phase: 'error' });
      })
      .finally(() => clearTimeout(timer));
  }, []);

  useEffect(() => {
    load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const healthy = state.phase === 'ready' && state.payload.status === 'ok';

  return (
    <MarketingLayout>
      <section className="mx-auto max-w-3xl px-4 py-14 sm:px-5 sm:py-16">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
          {t('com_ui_status')}
        </p>
        <h1 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
          {copy(t, 'com_ui_status_title', 'Service status')}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-text-secondary">
          {copy(
            t,
            'com_ui_status_description',
            'Live readiness of the Baanzon Chat service and its critical dependencies.',
          )}
        </p>

        <div
          className="mt-8 rounded-2xl border border-border-light bg-surface-secondary p-5 sm:p-6"
          aria-live="polite"
        >
          {state.phase === 'loading' && (
            <div role="status" className="flex items-center gap-2 text-sm text-text-secondary">
              <Spinner className="size-4" aria-hidden="true" />
              {copy(t, 'com_ui_status_checking', 'Checking service status…')}
            </div>
          )}
          {state.phase === 'error' && (
            <div role="alert" className="flex flex-col gap-3">
              <p className="text-sm font-medium text-text-primary">
                {copy(t, 'com_ui_status_unavailable', 'Status check is temporarily unavailable.')}
              </p>
              <p className="text-sm text-text-secondary">
                {copy(
                  t,
                  'com_ui_status_unavailable_hint',
                  'We could not reach the readiness or health endpoints. Please try again shortly.',
                )}
              </p>
              <div>
                <Button type="button" size="sm" variant="outline" onClick={load}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {t('com_ui_retry')}
                </Button>
              </div>
            </div>
          )}
          {state.phase === 'ready' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-base font-medium text-text-primary">
                  <span
                    className={
                      healthy
                        ? 'size-2.5 rounded-full bg-status-success'
                        : 'size-2.5 rounded-full bg-status-warning'
                    }
                    aria-hidden="true"
                  />
                  {healthy
                    ? copy(t, 'com_ui_status_operational', 'All systems operational')
                    : copy(t, 'com_ui_status_degraded', 'Degraded performance')}
                </p>
                <Button type="button" size="sm" variant="outline" onClick={load}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {t('com_ui_refresh')}
                </Button>
              </div>
              <dl className="grid gap-2 sm:grid-cols-2">
                {Object.entries(state.payload.checks).map(([name, value]) => (
                  <div
                    key={name}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
                  >
                    <dt className="capitalize text-text-secondary">{name}</dt>
                    <dd className="font-medium text-text-primary">{value}</dd>
                  </div>
                ))}
              </dl>
              {checkedAt != null && (
                <p className="text-xs text-text-secondary">
                  {copy(t, 'com_ui_status_last_checked', 'Last checked')}:{' '}
                  <time dateTime={checkedAt.toISOString()}>{checkedAt.toLocaleString()}</time>
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    </MarketingLayout>
  );
}
