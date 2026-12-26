import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { dataService } from 'librechat-data-provider';
import { Alert, Button, Spinner } from '@librechat/client';
import type { TMediaAnalysis } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { useLocalize } from '~/hooks';

type Localize = ReturnType<typeof useLocalize>;

const MEDIA_ANALYSIS_FALLBACKS = {
  analyze: 'Analyze',
  analyzing: 'Analyzing...',
  summary: 'Summary',
  transcript: 'Transcript',
  segments: 'Segments',
  notConfigured: "Media analysis isn't configured right now.",
  unsupported: "This file type can't be analyzed.",
  failed: 'Could not analyze this file. Please try again.',
  empty: 'No summary or transcript was returned.',
  refresh: 'Re-analyze',
} as const;

type MediaAnalysisLabelKey = keyof typeof MEDIA_ANALYSIS_FALLBACKS;

function label(localize: Localize, key: MediaAnalysisLabelKey): string {
  const translationKey = `com_ui_media_analysis_${key}` as unknown as TranslationKeys;
  const translated = localize(translationKey);
  return translated === translationKey ? MEDIA_ANALYSIS_FALLBACKS[key] : translated;
}

type AnalysisState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; result: TMediaAnalysis }
  | { status: 'error'; code: 'not_configured' | 'unsupported' | 'failed'; detail?: string };

function formatTimestamp(ms?: number): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) {
    return null;
  }
  const totalSeconds = ms / 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = (totalSeconds % 60).toFixed(1).padStart(4, '0');
  return `${minutes}:${seconds}`;
}

function readError(error: unknown): { code?: string; message?: string; status?: number } {
  const response = (
    error as
      | { response?: { status?: number; data?: { error?: string; message?: string } } }
      | undefined
  )?.response;
  return {
    code: response?.data?.error,
    message: response?.data?.message,
    status: response?.status,
  };
}

export type MediaAnalysisPanelProps = {
  fileId?: string;
  /** Injectable transport for tests; defaults to the data-provider helper. */
  analyze?: (fileId: string, options?: { force?: boolean }) => Promise<TMediaAnalysis>;
  className?: string;
};

/**
 * On-demand analysis for an uploaded image/audio/video file: calls
 * `POST /api/files/:file_id/analyze` and renders the summary, transcript and
 * timed segments, with explicit loading, NOT_CONFIGURED and error states.
 */
export default function MediaAnalysisPanel({
  fileId,
  analyze = dataService.analyzeFile,
  className,
}: MediaAnalysisPanelProps) {
  const localize = useLocalize();
  const [state, setState] = useState<AnalysisState>({ status: 'idle' });
  const requestRef = useRef(0);

  useEffect(() => {
    requestRef.current += 1;
    setState({ status: 'idle' });
  }, [fileId]);

  const handleAnalyze = async (force = false) => {
    if (!fileId || state.status === 'loading') {
      return;
    }
    const requestId = ++requestRef.current;
    setState({ status: 'loading' });
    try {
      const result = force ? await analyze(fileId, { force: true }) : await analyze(fileId);
      if (requestRef.current === requestId) {
        setState({ status: 'done', result });
      }
    } catch (error) {
      if (requestRef.current !== requestId) {
        return;
      }
      const { code, message, status } = readError(error);
      if (code === 'NOT_CONFIGURED' || status === 503) {
        setState({ status: 'error', code: 'not_configured' });
        return;
      }
      if (code === 'UNSUPPORTED_MEDIA_TYPE' || status === 415) {
        setState({ status: 'error', code: 'unsupported' });
        return;
      }
      setState({ status: 'error', code: 'failed', detail: message });
    }
  };

  if (!fileId) {
    return null;
  }

  return (
    <section
      className={
        className ??
        'flex flex-col gap-3 rounded-lg border border-border-light bg-surface-secondary p-3'
      }
      data-testid="media-analysis-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-text-primary">
          <Sparkles className="size-4" aria-hidden="true" />
          <span>{label(localize, 'analyze')}</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleAnalyze()}
          disabled={state.status === 'loading'}
          data-testid="media-analysis-button"
        >
          {state.status === 'loading' ? (
            <>
              <Spinner className="size-4" aria-hidden="true" />
              {label(localize, 'analyzing')}
            </>
          ) : (
            label(localize, 'analyze')
          )}
        </Button>
      </div>

      {state.status === 'error' && state.code === 'not_configured' ? (
        <Alert variant="warning" data-testid="media-analysis-not-configured">
          {label(localize, 'notConfigured')}
        </Alert>
      ) : null}

      {state.status === 'error' && state.code === 'unsupported' ? (
        <Alert variant="error" data-testid="media-analysis-error">
          {label(localize, 'unsupported')}
        </Alert>
      ) : null}

      {state.status === 'error' && state.code === 'failed' ? (
        <Alert variant="error" data-testid="media-analysis-error">
          {state.detail || label(localize, 'failed')}
        </Alert>
      ) : null}

      {state.status === 'done' ? (
        <div className="flex flex-col gap-3" data-testid="media-analysis-result">
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleAnalyze(true)}
              data-testid="media-analysis-refresh"
            >
              {label(localize, 'refresh')}
            </Button>
          </div>
          {state.result.summary ? (
            <div data-testid="media-analysis-summary">
              <h5 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                {label(localize, 'summary')}
              </h5>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-text-primary">
                {state.result.summary}
              </p>
            </div>
          ) : null}

          {state.result.transcript ? (
            <div data-testid="media-analysis-transcript">
              <h5 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                {label(localize, 'transcript')}
              </h5>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-text-primary">
                {state.result.transcript}
              </p>
            </div>
          ) : null}

          {state.result.segments.length > 0 ? (
            <div data-testid="media-analysis-segments">
              <h5 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                {label(localize, 'segments')}
              </h5>
              <ol className="mt-1 flex list-none flex-col gap-1 p-0">
                {state.result.segments.map((segment, index) => {
                  const start = formatTimestamp(segment.startMs);
                  const end = formatTimestamp(segment.endMs);
                  let range: string | null = null;
                  if (start) {
                    range = end ? `${start} \u2013 ${end}` : start;
                  }
                  return (
                    <li
                      key={`${index}-${segment.startMs ?? ''}`}
                      className="flex gap-2 rounded-md bg-surface-primary px-2 py-1.5 text-sm text-text-primary"
                    >
                      {range ? (
                        <span className="shrink-0 font-mono text-xs tabular-nums text-text-tertiary">
                          {range}
                        </span>
                      ) : null}
                      <span className="min-w-0 break-words">{segment.text}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : null}

          {!state.result.summary &&
          !state.result.transcript &&
          state.result.segments.length === 0 ? (
            <p className="text-sm text-text-secondary">{label(localize, 'empty')}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
