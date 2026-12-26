import {
  forwardRef,
  useCallback,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { dataService } from 'librechat-data-provider';
import { Alert, Button, Input, Spinner } from '@librechat/client';
import { Check, Copy, Download, ExternalLink, List, Printer, RotateCcw, X } from 'lucide-react';
import type { ExportDocument } from '~/components/ExportPdf/types';
import type { ResearchCitation, ResearchReport } from './types';
import {
  downloadReportFile,
  reportToExportDocument,
  reportToJson,
  reportToMarkdown,
  validateReportCitations,
} from './exportDocument';
import { DEEP_RESEARCH_LABELS, localizeDeepResearch } from './labels';
import PrintDocument from '~/components/ExportPdf/PrintDocument';
import { printDocument } from '~/components/ExportPdf/print';
import useLocalize from '~/hooks/useLocalize';
import cn from '~/utils/cn';

type Localize = ReturnType<typeof useLocalize>;

export type ReportViewHandle = {
  /** Opens the browser print dialog with the report export document. */
  exportPdf: () => void;
  /** Focuses the follow-up question input. */
  focusAsk: () => void;
};

export type ReportExportFormat = 'markdown' | 'json';

export type ReportServerExport = (payload: {
  report: ResearchReport;
  format: ReportExportFormat;
  strict?: boolean;
}) => Promise<{ content: string; format: ReportExportFormat; citationIssues: number }>;

export type ReportViewProps = {
  report: ResearchReport;
  /** Called after the report text is copied. */
  onCopy?: (text: string) => void;
  /** Called when the user asks to run the plan again. */
  onRetry?: () => void;
  /** Answers a follow-up question from the report; absent hides the ask box. */
  onAsk?: (question: string) => Promise<string>;
  /** Server export transport; defaults to the data-provider endpoint. */
  exportReport?: ReportServerExport;
};

const defaultServerExport: ReportServerExport = (payload) =>
  dataService.exportDeepResearchReport(payload);

/** Flattens a report into the plain text the copy action writes. */
export function reportToPlainText(report: ResearchReport, localize: Localize): string {
  const lines: string[] = [report.title, ''];
  if (report.summary) {
    lines.push(report.summary, '');
  }
  for (const section of report.sections) {
    lines.push(`## ${section.heading}`);
    lines.push(section.body, '');
  }
  if (report.citations.length > 0) {
    lines.push(`## ${localize(DEEP_RESEARCH_LABELS.reportSources)}`);
    report.citations.forEach((citation, index) => {
      lines.push(`[${index + 1}] ${citation.title}${citation.url ? ` — ${citation.url}` : ''}`);
    });
  }
  return lines.join('\n').trim();
}

async function writeToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // Clipboard permission can be denied; the copy action is still announced.
  }
}

function CitationCard({ citation, index }: { citation: ResearchCitation; index: number }) {
  return (
    <li className="rounded-lg border border-border-light bg-surface-primary p-3">
      <div className="flex items-start gap-2">
        <span
          className="mt-0.5 shrink-0 rounded bg-surface-tertiary px-1.5 py-0.5 text-xs font-medium tabular-nums text-text-secondary"
          aria-hidden="true"
        >
          {`[${index + 1}]`}
        </span>
        <div className="min-w-0 flex-1">
          {citation.url ? (
            <a
              href={citation.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1 text-xs font-medium text-text-primary underline-offset-4 hover:underline"
            >
              <span className="break-words">{citation.title}</span>
              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <span className="break-words text-xs font-medium text-text-primary">
              {citation.title}
            </span>
          )}
          {citation.url ? (
            <p className="mt-0.5 truncate text-xs text-text-tertiary">{citation.url}</p>
          ) : null}
          {citation.snippet ? (
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">{citation.snippet}</p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/**
 * Renders the finished report: outline, summary, ordered sections with
 * citation cards, a responsive sources panel/drawer, copy and PDF export, and a
 * follow-up Q&A panel with loading and error states. Sections without citations
 * are still rendered; the sources block is a placeholder list the backend can
 * fill.
 */
const ReportView = forwardRef<ReportViewHandle, ReportViewProps>(function ReportView(
  { report, onCopy, onRetry, onAsk, exportReport },
  ref,
) {
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [exporting, setExporting] = useState<ReportExportFormat | null>(null);
  const [serverCitationIssues, setServerCitationIssues] = useState(0);
  const [strictCitations, setStrictCitations] = useState(false);
  const [strictBlockedCount, setStrictBlockedCount] = useState<number | null>(null);
  const [printTarget, setPrintTarget] = useState<ExportDocument | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const localize = useLocalize();
  const baseId = useId().replace(/:/g, '');
  const askInputRef = useRef<HTMLInputElement>(null);
  const summaryId = `${baseId}-summary`;
  const sourcesPanelId = `${baseId}-sources-panel`;
  const citationIssues = useMemo(() => validateReportCitations(report), [report]);
  const citationIssueCount = Math.max(citationIssues.length, serverCitationIssues);

  const handleCopy = () => {
    const text = reportToPlainText(report, localize);
    setCopied(true);
    onCopy?.(text);
    void writeToClipboard(text);
  };

  const handleExport = useCallback(
    async (format: ReportExportFormat) => {
      if (exporting) {
        return;
      }
      setExporting(format);
      setStrictBlockedCount(null);
      let content: string | null = null;
      try {
        const payload = strictCitations ? { report, format, strict: true } : { report, format };
        const result = await (exportReport ?? defaultServerExport)(payload);
        content = result.content;
        setServerCitationIssues(
          typeof result.citationIssues === 'number' && Number.isFinite(result.citationIssues)
            ? Math.max(0, result.citationIssues)
            : 0,
        );
      } catch (error) {
        const rejected = error as {
          status?: number;
          code?: string;
          issues?: unknown[];
        } | null;
        if (rejected?.status === 422 || rejected?.code === 'CITATION_VALIDATION_FAILED') {
          const blockedCount = Array.isArray(rejected?.issues)
            ? rejected.issues.length
            : Math.max(1, citationIssues.length);
          setStrictBlockedCount(blockedCount);
          setServerCitationIssues(blockedCount);
          setExporting(null);
          return;
        }
        // The server route may be unavailable; fall back to the local renderer.
        content = null;
      }
      try {
        const body =
          content ?? (format === 'json' ? reportToJson(report) : reportToMarkdown(report));
        downloadReportFile(
          format === 'json' ? 'research-report.json' : 'research-report.md',
          body,
          format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8',
        );
      } finally {
        setExporting(null);
      }
    },
    [citationIssues.length, exporting, exportReport, report, strictCitations],
  );

  /** Print through the same white-label document conversations export with, so
   *  the report carries the brand kit, the Indic fallbacks and the citation
   *  styling without a second renderer. */
  const handleExportPdf = useCallback(async () => {
    if (printing) {
      return;
    }
    setPrinting(true);
    try {
      setPrintTarget(
        reportToExportDocument(report, {
          summaryLabel: localizeDeepResearch(localize, 'reportSummary'),
          sourcesLabel: localizeDeepResearch(localize, 'reportSources'),
        }),
      );
      /** Let React mount the print portal before the OS dialog reads it. */
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      await printDocument();
    } catch {
      // A runtime without print support leaves the report as it was.
    } finally {
      setPrintTarget(null);
      setPrinting(false);
    }
  }, [localize, printing, report]);

  useImperativeHandle(
    ref,
    () => ({
      exportPdf: () => {
        void handleExportPdf();
      },
      focusAsk: () => {
        askInputRef.current?.focus();
        askInputRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      },
    }),
    [handleExportPdf],
  );

  const handleAsk = async () => {
    const trimmed = question.trim();
    if (!onAsk || trimmed === '' || asking) {
      return;
    }
    setAsking(true);
    setAnswer(null);
    setAskError(null);
    try {
      setAnswer(await onAsk(trimmed));
    } catch {
      setAskError(localizeDeepResearch(localize, 'askFailed'));
    } finally {
      setAsking(false);
    }
  };

  const outlineItems = [
    ...(report.summary
      ? [{ id: summaryId, label: localizeDeepResearch(localize, 'reportSummary') }]
      : []),
    ...report.sections.map((section) => ({
      id: `${baseId}-section-${section.id}`,
      label: section.heading,
    })),
  ];

  const sourcesLabel = localizeDeepResearch(localize, 'reportSources');

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-border-light bg-surface-secondary p-4 sm:p-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-text-primary">
            {localizeDeepResearch(localize, 'reportHeading')}
          </h3>
          <p className="break-words text-sm text-text-secondary">{report.title}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
            {copied ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
            {copied
              ? localizeDeepResearch(localize, 'copiedReport')
              : localizeDeepResearch(localize, 'copyReport')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExportPdf()}
            disabled={printing}
            data-testid="deep-research-export-pdf"
          >
            <Printer className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'exportPdf')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExport('markdown')}
            disabled={exporting != null}
            data-testid="deep-research-export-markdown"
          >
            <Download className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'exportMarkdown')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExport('json')}
            disabled={exporting != null}
            data-testid="deep-research-export-json"
          >
            <Download className="size-4" aria-hidden="true" />
            {localizeDeepResearch(localize, 'exportJson')}
          </Button>
          <Button
            type="button"
            variant={strictCitations ? 'default' : 'outline'}
            size="sm"
            aria-pressed={strictCitations}
            title={localizeDeepResearch(localize, 'strictCitations')}
            onClick={() => {
              setStrictBlockedCount(null);
              setStrictCitations((on) => !on);
            }}
            data-testid="deep-research-strict-citations"
          >
            {localizeDeepResearch(
              localize,
              strictCitations ? 'strictCitationsOn' : 'strictCitationsOff',
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="lg:hidden"
            aria-expanded={sourcesOpen}
            aria-controls={sourcesPanelId}
            onClick={() => setSourcesOpen((open) => !open)}
            data-testid="deep-research-sources-toggle"
          >
            <List className="size-4" aria-hidden="true" />
            {`${sourcesLabel} (${report.citations.length})`}
          </Button>
          {onRetry ? (
            <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
              <RotateCcw className="size-4" aria-hidden="true" />
              {localizeDeepResearch(localize, 'retry')}
            </Button>
          ) : null}
        </div>
      </header>

      {strictBlockedCount != null ? (
        <Alert variant="error" data-testid="deep-research-strict-blocked">
          {localizeDeepResearch(localize, 'strictBlocked', { count: strictBlockedCount })}
        </Alert>
      ) : null}

      {citationIssueCount > 0 ? (
        <Alert variant="warning" data-testid="deep-research-citation-issues">
          <div className="flex flex-col gap-1 text-xs">
            <span>
              {localizeDeepResearch(localize, 'citationIssues', { count: citationIssueCount })}
            </span>
            {citationIssues.length > 0 ? (
              <ul className="flex list-disc flex-col gap-0.5 pl-4">
                {citationIssues.map((issue, index) => (
                  <li key={`${issue.code}-${issue.citationId}-${issue.sectionId ?? ''}-${index}`}>
                    {issue.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </Alert>
      ) : null}

      {sourcesOpen ? (
        <button
          type="button"
          aria-label={localize('com_ui_close')}
          className="fixed inset-0 z-30 bg-surface-overlay/60 lg:hidden"
          onClick={() => setSourcesOpen(false)}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {outlineItems.length > 0 ? (
            <nav
              aria-label={localizeDeepResearch(localize, 'reportOutline')}
              className="rounded-xl border border-border-light bg-surface-primary p-3"
            >
              <h4 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                {localizeDeepResearch(localize, 'reportOutline')}
              </h4>
              <ul className="mt-2 flex list-none flex-col gap-1 p-0">
                {outlineItems.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="block truncate rounded-lg px-2 py-1 text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}

          {report.summary ? (
            <section
              id={summaryId}
              className="flex scroll-mt-4 flex-col gap-1 rounded-xl border border-border-light bg-surface-primary p-4"
            >
              <h4 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                {localizeDeepResearch(localize, 'reportSummary')}
              </h4>
              <p className="text-sm leading-relaxed text-text-primary">{report.summary}</p>
            </section>
          ) : null}

          {report.sections.length === 0 ? (
            <p className="text-sm text-text-secondary">
              {localizeDeepResearch(localize, 'reportEmpty')}
            </p>
          ) : (
            report.sections.map((section) => (
              <section
                key={section.id}
                id={`${baseId}-section-${section.id}`}
                className="flex scroll-mt-4 flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-4"
              >
                <h4 className="text-sm font-semibold text-text-primary">{section.heading}</h4>
                <p className="text-sm leading-relaxed text-text-primary">{section.body}</p>
                {section.citations.length > 0 ? (
                  <ul className="flex list-none flex-col gap-2 p-0">
                    {section.citations.map((citation, index) => (
                      <CitationCard key={citation.id} citation={citation} index={index} />
                    ))}
                  </ul>
                ) : null}
              </section>
            ))
          )}

          {onAsk ? (
            <section
              className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-4"
              data-testid="deep-research-ask"
            >
              <label
                htmlFor="deep-research-ask-input"
                className="text-xs font-medium uppercase tracking-wide text-text-secondary"
              >
                {localizeDeepResearch(localize, 'askReport')}
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  ref={askInputRef}
                  id="deep-research-ask-input"
                  value={question}
                  placeholder={localizeDeepResearch(localize, 'askPlaceholder')}
                  onChange={(event) => setQuestion(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void handleAsk();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => void handleAsk()}
                  disabled={question.trim() === '' || asking}
                  data-testid="deep-research-ask-submit"
                >
                  {asking
                    ? localizeDeepResearch(localize, 'asking')
                    : localizeDeepResearch(localize, 'askAction')}
                </Button>
              </div>
              {asking ? (
                <p
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 text-xs text-text-secondary"
                >
                  <Spinner className="size-4" aria-hidden="true" />
                  {localizeDeepResearch(localize, 'asking')}
                </p>
              ) : null}
              {askError != null ? (
                <Alert variant="error">
                  <span className="text-xs">{askError}</span>
                </Alert>
              ) : null}
              {answer != null ? (
                <p
                  className="rounded-lg border border-border-light bg-surface-secondary p-3 text-sm leading-relaxed text-text-primary"
                  data-testid="deep-research-answer"
                >
                  {answer}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside
          id={sourcesPanelId}
          aria-label={sourcesLabel}
          data-testid="deep-research-sources-panel"
          className={cn(
            'flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-4',
            sourcesOpen
              ? 'fixed inset-y-0 right-0 z-40 flex w-80 max-w-[85vw] overflow-y-auto rounded-none border-y-0 border-r-0 shadow-lg lg:static lg:z-auto lg:w-auto lg:max-w-none lg:rounded-xl lg:border lg:shadow-none'
              : 'hidden lg:flex',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
              {sourcesLabel}
            </h4>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              aria-label={localize('com_ui_close')}
              onClick={() => setSourcesOpen(false)}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
          {report.citations.length === 0 ? (
            <p className="text-xs text-text-secondary">
              {localizeDeepResearch(localize, 'reportCitationPlaceholder')}
            </p>
          ) : (
            <ul className="flex list-none flex-col gap-2 p-0">
              {report.citations.map((citation, index) => (
                <CitationCard key={citation.id} citation={citation} index={index} />
              ))}
            </ul>
          )}
        </aside>
      </div>

      {printTarget != null && <PrintDocument document={printTarget} />}
    </article>
  );
});

export default ReportView;
