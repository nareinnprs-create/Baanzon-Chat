import { useState } from 'react';
import { Alert, Button, Input } from '@librechat/client';
import { MARKETPLACE_LABELS as L } from '~/components/Skills/marketplace/labels';
import { MarketplacePanel } from '~/components/Skills/marketplace';
import { marketplaceApi } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Agent marketplace management surface: publish an owned agent, then browse
 * published listings with install/reviews plus moderation and analytics.
 */
export default function AgentMarketplacePanel() {
  const localize = useLocalize();
  const [agentId, setAgentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const publish = async () => {
    const trimmed = agentId.trim();
    if (!trimmed || busy) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      await marketplaceApi.publishAgent(trimmed);
      setAgentId('');
      setReloadKey((key) => key + 1);
    } catch (caught) {
      const message =
        (caught as { response?: { data?: { error?: string } } } | undefined)?.response?.data
          ?.error ?? localize(L.publishAgentFailed);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pt-4 sm:px-6">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
        <label className="flex min-w-0 flex-1 flex-col text-xs text-text-secondary">
          {localize(L.agentIdLabel)}
          <Input
            value={agentId}
            onChange={(event) => setAgentId(event.target.value)}
            aria-label={localize(L.agentIdLabel)}
            placeholder={localize(L.agentIdLabel)}
            className="mt-1 h-8"
          />
        </label>
        <Button
          type="button"
          size="sm"
          disabled={busy || agentId.trim() === ''}
          onClick={() => void publish()}
        >
          {localize(L.publishAgent)}
        </Button>
      </div>
      {error ? (
        <Alert variant="error" className="mt-2" data-testid="agent-publish-error">
          {error}
        </Alert>
      ) : null}
      <MarketplacePanel key={reloadKey} kind="agent" />
    </div>
  );
}
