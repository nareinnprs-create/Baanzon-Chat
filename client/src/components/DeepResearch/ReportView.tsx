import { useState } from 'react';
import { Button, Input } from '@librechat/client';
import { Check, Copy, Printer, RotateCcw } from 'lucide-react';
import type { ExportDocument } from '~/components/ExportPdf/types';
import type { ResearchCitation, ResearchReport } from './types';
import PrintDocument from '~/components/ExportPdf/PrintDocument';
import { printDocument } from '~/components/ExportPdf/print';
import { reportToExportDocument } from './exportDocument';
import { DEEP_RESEARCH_LABELS } from './labels';
import { useLocalize } from '~/hooks';

type Localize = ReturnType<typeof useLocalize>;

export type ReportViewProps = {
  report: ResearchReport;
  /** Called after the report text is copied. */
  onCopy?: (text: string) => void;
  /** Called when the user asks to run the plan again. */
  onRetry?: () => void;
  /** Answers a follow-up question from the report; absent hides the ask box. */
  onAsk?: (question: string) => Promise<string>;
};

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

function CitationItem({ citation, index }: { citation: ResearchCitation; index: number }) {
  return (
    <li className="text-xs text-text-secondary">
      <span className="tabular-nums text-text-tertiary" aria-hidden="true">
        {`[${index + 1}]`}
      </span>{' '}
      {citation.url ? (
        <a
          href={citation.url}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-text-primary underline-offset-4 hover:underline"
        >
          {citation.title}
        </a>
      ) : (
        <span className="font-medium text-text-primary">{citation.title}</span>
      )}
      {citation.snippet ? <span className="block pl-6">{citation.snippet}</span> : null}
    </li>
  );
}

/**
 * Renders the finished report: title, summary, ordered sections, and the
 * sources list, with copy and retry actions. Sections without citations are
 * still rendered; the sources block is a placeholder list the backend can fill.
 */
export default function ReportView({ report, onCopy, onRetry, onAsk }: ReportViewProps) {
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printTarget, setPrintTarget] = useState<ExportDocument | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const localize = useLocalize();

  const handleCopy = () => {
    const text = reportToPlainText(report, localize);
    setCopied(true);
    onCopy?.(text);
    void writeToClipboard(text);
  };

  /** Print through the same white-label document conversations export with, so
   *  the report carries the brand kit, the Indic fallbacks and the citation
   *  styling without a second renderer. */
  const handleExportPdf = async () => {
    if (printing) {
      return;
    }
    setPrinting(true);
    try {
      setPrintTarget(
        reportToExportDocument(report, {
          summaryLabel: localize(DEEP_RESEARCH_LABELS.reportSummary),
          sourcesLabel: localize(DEEP_RESEARCH_LABELS.reportSources),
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
  };

  const handleAsk = async () => {
    const trimmed = question.trim();
    if (!onAsk || trimmed === '' || asking) {
      return;
    }
    setAsking(true);
    setAnswer(null);
    try {
      setAnswer(await onAsk(trimmed));
    } catch {
      setAnswer(localize(DEEP_RESEARCH_LABELS.askFailed));
    } finally {
      setAsking(false);
    }
  };

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-border-light bg-surface-secondary p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-text-primary">
            {localize(DEEP_RESEARCH_LABELS.reportHeading)}
          </h3>
          <p className="text-sm text-text-secondary">{report.title}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
            {copied ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
            {copied
              ? localize(DEEP_RESEARCH_LABELS.copiedReport)
              : localize(DEEP_RESEARCH_LABELS.copyReport)}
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
            {localize(DEEP_RESEARCH_LABELS.exportPdf)}
          </Button>
          {onRetry ? (
            <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
              <RotateCcw className="size-4" aria-hidden="true" />
              {localize(DEEP_RESEARCH_LABELS.retry)}
            </Button>
          ) : null}
        </div>
      </div>

      {report.summary ? (
        <section className="flex flex-col gap-1">
          <h4 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
            {localize(DEEP_RESEARCH_LABELS.reportSummary)}
          </h4>
          <p className="text-sm leading-relaxed text-text-primary">{report.summary}</p>
        </section>
      ) : null}

      {report.sections.length === 0 ? (
        <p className="text-sm text-text-secondary">{localize(DEEP_RESEARCH_LABELS.reportEmpty)}</p>
      ) : (
        report.sections.map((section) => (
          <section key={section.id} className="flex flex-col gap-1">
            <h4 className="text-sm font-semibold text-text-primary">{section.heading}</h4>
            <p className="text-sm leading-relaxed text-text-primary">{section.body}</p>
            {section.citations.length > 0 ? (
              <ul className="flex list-none flex-col gap-1 p-0">
                {section.citations.map((citation, index) => (
                  <CitationItem key={citation.id} citation={citation} index={index} />
                ))}
              </ul>
            ) : null}
          </section>
        ))
      )}

      <section className="flex flex-col gap-1">
        <h4 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {localize(DEEP_RESEARCH_LABELS.reportSources)}
        </h4>
        {report.citations.length === 0 ? (
          <p className="text-xs text-text-secondary">
            {localize(DEEP_RESEARCH_LABELS.reportCitationPlaceholder)}
          </p>
        ) : (
          <ul className="flex list-none flex-col gap-1 p-0">
            {report.citations.map((citation, index) => (
              <CitationItem key={citation.id} citation={citation} index={index} />
            ))}
          </ul>
        )}
      </section>

      {onAsk ? (
        <section className="flex flex-col gap-2" data-testid="deep-research-ask">
          <label
            htmlFor="deep-research-ask-input"
            className="text-xs font-medium uppercase tracking-wide text-text-secondary"
          >
            {localize(DEEP_RESEARCH_LABELS.askReport)}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="deep-research-ask-input"
              value={question}
              placeholder={localize(DEEP_RESEARCH_LABELS.askPlaceholder)}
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
                ? localize(DEEP_RESEARCH_LABELS.asking)
                : localize(DEEP_RESEARCH_LABELS.askAction)}
            </Button>
          </div>
          {answer != null ? (
            <p
              className="text-sm leading-relaxed text-text-primary"
              data-testid="deep-research-answer"
            >
              {answer}
            </p>
          ) : null}
        </section>
      ) : null}

      {printTarget != null && <PrintDocument document={printTarget} />}
    </article>
  );
}
