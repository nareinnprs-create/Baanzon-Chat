import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Alert, Button, Spinner } from '@librechat/client';
import type { BrowserAgentClient } from './api';
import { localizeBrowserAgent } from './labels';
import useLocalize from '~/hooks/useLocalize';

export interface ScreenshotViewerProps {
  client: BrowserAgentClient;
  path: string;
  stepLabel?: string;
  onClose: () => void;
}

/**
 * Fetches a screenshot through the authenticated client (never a bare `<img
 * src>` to a protected URL) and shows it in an inline audit viewer.
 */
export default function ScreenshotViewer({
  client,
  path,
  stepLabel,
  onClose,
}: ScreenshotViewerProps) {
  const localize = useLocalize();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setObjectUrl(null);
    client
      .getScreenshot(path, controller.signal)
      .then((blob) => {
        if (cancelled) {
          return;
        }
        if (typeof URL.createObjectURL === 'function') {
          createdUrl = URL.createObjectURL(blob);
          setObjectUrl(createdUrl);
        } else {
          setObjectUrl('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
      if (createdUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [client, path]);

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4"
      data-testid="browser-agent-screenshot-viewer"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text-primary">
          {localizeBrowserAgent(localize, 'screenshots')}
        </h2>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          <X className="size-3.5" aria-hidden="true" />
          {localizeBrowserAgent(localize, 'closeScreenshot')}
        </Button>
      </div>
      {loading ? (
        <div role="status" className="flex items-center gap-2 text-xs text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
          {localizeBrowserAgent(localize, 'screenshotLoading')}
        </div>
      ) : null}
      {failed ? (
        <Alert variant="error" data-testid="browser-agent-screenshot-error">
          {localizeBrowserAgent(localize, 'screenshotError')}
        </Alert>
      ) : null}
      {objectUrl != null && !failed ? (
        <img
          src={objectUrl}
          alt={localizeBrowserAgent(localize, 'screenshotAlt', {
            step: stepLabel ?? path,
          })}
          data-testid="browser-agent-screenshot-image"
          className="max-h-[28rem] w-auto max-w-full self-start rounded-lg border border-border-light"
        />
      ) : null}
    </section>
  );
}
