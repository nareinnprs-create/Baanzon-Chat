import { useCallback, useId, useState } from 'react';
import { Play } from 'lucide-react';
import { dataService } from 'librechat-data-provider';
import { Alert, Button, Spinner } from '@librechat/client';
import type { DataLabPythonResult } from 'librechat-data-provider';
import type { DataTable } from './types';
import { DATA_LAB_LABELS } from './labels';
import { useLocalize } from '~/hooks';

export interface PythonPanelProps {
  table?: DataTable | null;
  className?: string;
}

type PythonErrorBody = { code?: string; error?: string };

function errorBody(caught: unknown): PythonErrorBody {
  const response = (caught as { response?: { data?: PythonErrorBody } } | null)?.response;
  const data = response?.data;
  if (data != null && typeof data === 'object') {
    return data;
  }
  return {};
}

/** Runs a Python snippet against the current table in the configured sandbox. */
export default function PythonPanel({ table, className }: PythonPanelProps) {
  const localize = useLocalize();
  const codeId = useId();
  const [code, setCode] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DataLabPythonResult | null>(null);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  const run = useCallback(async () => {
    const trimmed = code.trim();
    if (trimmed === '' || running) {
      return;
    }
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const next = await dataService.runDataLabPython({
        code,
        ...(table ? { table: table as unknown as { columns: unknown[]; rows: unknown[] } } : {}),
      });
      setResult(next);
    } catch (caught) {
      const body = errorBody(caught);
      if (body.code === 'NOT_CONFIGURED') {
        setError({
          code: 'NOT_CONFIGURED',
          message: localize(DATA_LAB_LABELS.pythonNotConfigured),
        });
      } else {
        setError({
          message: body.error || localize(DATA_LAB_LABELS.pythonFailed),
        });
      }
    } finally {
      setRunning(false);
    }
  }, [code, localize, running, table]);

  const hasOutput = result != null && (result.stdout !== '' || result.stderr !== '');

  return (
    <section
      aria-label={localize(DATA_LAB_LABELS.pythonSectionTitle)}
      className={className ?? 'rounded-lg border border-border-light p-4'}
      data-testid="datalab-python-panel"
    >
      <h3 className="mb-3 text-sm font-semibold text-text-primary">
        {localize(DATA_LAB_LABELS.pythonSectionTitle)}
      </h3>
      <label htmlFor={codeId} className="mb-1 block text-xs text-text-secondary">
        {localize(DATA_LAB_LABELS.pythonCodeLabel)}
      </label>
      <textarea
        id={codeId}
        value={code}
        onChange={(event) => setCode(event.target.value)}
        placeholder={localize(DATA_LAB_LABELS.pythonCodePlaceholder)}
        rows={5}
        spellCheck={false}
        aria-label={localize(DATA_LAB_LABELS.pythonCodeLabel)}
        data-testid="datalab-python-code"
        className="mb-2 w-full rounded-md border border-border-light bg-surface-primary p-2 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={running || code.trim() === ''}
          onClick={() => void run()}
          data-testid="datalab-python-run"
        >
          {running ? (
            <Spinner className="size-4" aria-hidden="true" />
          ) : (
            <Play className="size-4" aria-hidden="true" />
          )}
          {localize(running ? DATA_LAB_LABELS.pythonRunning : DATA_LAB_LABELS.pythonRun)}
        </Button>
      </div>

      {error != null ? (
        <Alert
          variant={error.code === 'NOT_CONFIGURED' ? 'info' : 'error'}
          className="mt-3 text-xs"
          data-testid="datalab-python-error"
        >
          <span>{error.message}</span>
        </Alert>
      ) : null}

      {result == null && error == null ? (
        <p className="mt-3 text-xs text-text-secondary" data-testid="datalab-python-empty-state">
          {(() => {
            const label = localize(DATA_LAB_LABELS.pythonEmptyState);
            return label === DATA_LAB_LABELS.pythonEmptyState
              ? 'Run a snippet to see output here.'
              : label;
          })()}
        </p>
      ) : null}

      {result != null ? (
        <div className="mt-3 flex flex-col gap-2" data-testid="datalab-python-output">
          {result.timedOut || result.truncated || result.exitCode !== 0 ? (
            <div className="flex flex-wrap gap-2 text-xs text-text-secondary">
              {result.exitCode !== 0 ? (
                <span>{localize(DATA_LAB_LABELS.pythonExitCode, { 0: result.exitCode })}</span>
              ) : null}
              {result.timedOut ? <span>{localize(DATA_LAB_LABELS.pythonTimedOut)}</span> : null}
              {result.truncated ? <span>{localize(DATA_LAB_LABELS.pythonTruncated)}</span> : null}
            </div>
          ) : null}
          {result.stdout !== '' ? (
            <div>
              <p className="mb-1 text-xs font-medium text-text-secondary">
                {localize(DATA_LAB_LABELS.pythonOutput)}
              </p>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-surface-secondary p-2 font-mono text-xs text-text-primary">
                {result.stdout}
              </pre>
            </div>
          ) : null}
          {result.stderr !== '' ? (
            <div>
              <p className="mb-1 text-xs font-medium text-text-secondary">
                {localize(DATA_LAB_LABELS.pythonStderr)}
              </p>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-surface-secondary p-2 font-mono text-xs text-text-destructive">
                {result.stderr}
              </pre>
            </div>
          ) : null}
          {!hasOutput ? (
            <p className="text-xs text-text-secondary">
              {localize(DATA_LAB_LABELS.pythonEmptyOutput)}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
