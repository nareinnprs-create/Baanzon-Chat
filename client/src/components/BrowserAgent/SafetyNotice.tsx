import { Alert, Button, Spinner } from '@librechat/client';
import { CheckCircle2, Globe, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { BrowserAgentStatus } from './types';
import { localizeBrowserAgent } from './labels';
import useLocalize from '~/hooks/useLocalize';

export interface SafetyNoticeProps {
  status: BrowserAgentStatus | null;
  error: string | null;
  loading?: boolean;
  onRetry?: () => void;
}

/**
 * Surfaces the server-side safety posture before a user plans anything:
 * origin allowlist, private-network policy and whether Chromium is installed.
 */
export default function SafetyNotice({ status, error, loading, onRetry }: SafetyNoticeProps) {
  const localize = useLocalize();

  if (loading && !status) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 text-sm text-text-secondary"
        data-testid="browser-agent-safety-loading"
      >
        <Spinner className="size-4" aria-hidden="true" />
        {localizeBrowserAgent(localize, 'statusLabel')}
      </div>
    );
  }

  if (error && !status) {
    return (
      <Alert variant="error" data-testid="browser-agent-safety">
        <div className="flex flex-col items-start gap-2">
          <span>{error}</span>
          {onRetry ? (
            <Button type="button" size="sm" variant="outline" onClick={onRetry}>
              {localizeBrowserAgent(localize, 'retry')}
            </Button>
          ) : null}
        </div>
      </Alert>
    );
  }

  if (!status) {
    return null;
  }

  const hasAllowlist = status.allowedOrigins.length > 0;
  const variant = !status.enabled || !status.engineAvailable ? 'error' : 'warning';
  const Icon = !status.enabled || !status.engineAvailable ? ShieldAlert : ShieldCheck;

  return (
    <Alert
      variant={variant}
      icon={<Icon className="size-4" aria-hidden="true" />}
      data-testid="browser-agent-safety"
    >
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">{localizeBrowserAgent(localize, 'safetyTitle')}</p>
        <p className="text-xs leading-5">{localizeBrowserAgent(localize, 'safetyText')}</p>
        {!status.enabled ? (
          <p className="text-xs font-medium" data-testid="browser-agent-disabled">
            {localizeBrowserAgent(localize, 'disabled')}
          </p>
        ) : null}
        {status.enabled && !status.engineAvailable ? (
          <p className="text-xs font-medium" data-testid="browser-agent-engine-unavailable">
            {localizeBrowserAgent(localize, 'engineUnavailable')}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-medium">
            <Globe className="size-3.5" aria-hidden="true" />
            {`${localizeBrowserAgent(localize, 'allowlistLabel')}:`}
          </span>
          {hasAllowlist ? (
            <ul className="flex flex-wrap gap-1.5" data-testid="browser-agent-allowlist">
              {status.allowedOrigins.map((origin) => (
                <li
                  key={origin}
                  className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 font-mono text-[11px] text-text-secondary"
                >
                  {origin}
                </li>
              ))}
            </ul>
          ) : (
            <span data-testid="browser-agent-allowlist-empty">
              {localizeBrowserAgent(localize, 'allowlistEmpty')}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {localizeBrowserAgent(
              localize,
              status.allowPrivateNetwork ? 'privateAllowed' : 'privateBlocked',
            )}
          </span>
          {status.engineAvailable ? (
            <span
              className="inline-flex items-center gap-1"
              data-testid="browser-agent-engine-ready"
            >
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              {localizeBrowserAgent(localize, 'engineAvailable')}
            </span>
          ) : null}
        </div>
      </div>
    </Alert>
  );
}
