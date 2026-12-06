import type { ExportCitation, ExportDocument, ExportMessage } from '~/components/ExportPdf/types';
import type { ResearchCitation, ResearchReport } from './types';

/** A research citation as the print document expects it. */
function toExportCitation(citation: ResearchCitation, index: number): ExportCitation {
  return {
    index: index + 1,
    title: citation.title,
    link: citation.url ?? '',
    snippet: citation.snippet ?? '',
    attribution: '',
  };
}

export type ReportToExportDocumentOptions = {
  /** Localized heading for the summary block. */
  summaryLabel: string;
  /** Localized heading for the trailing sources block. */
  sourcesLabel: string;
  /** When the document was produced; defaults to now. */
  exportedAt?: string;
};

/**
 * Maps a finished research report onto the white-label print document, so the
 * PDF path (templates, brand kit, Indic fallbacks, citation styling) is the same
 * one conversations use instead of a second renderer.
 *
 * Each section prints as one block with its own citations; the report's own
 * source list closes the document, because a section that cites nothing would
 * otherwise drop those sources entirely.
 */
export function reportToExportDocument(
  report: ResearchReport,
  options: ReportToExportDocumentOptions,
): ExportDocument {
  const messages: ExportMessage[] = [];

  if (report.summary.trim() !== '') {
    messages.push({
      id: 'summary',
      sender: options.summaryLabel,
      text: report.summary,
      citations: [],
      images: [],
    });
  }

  for (const section of report.sections) {
    messages.push({
      id: section.id,
      sender: section.heading,
      text: section.body,
      citations: section.citations.map(toExportCitation),
      images: [],
    });
  }

  if (report.citations.length > 0) {
    messages.push({
      id: 'sources',
      sender: options.sourcesLabel,
      text: report.citations
        .map((citation, index) => {
          const link = citation.url ? ` - ${citation.url}` : '';
          return `[${index + 1}] ${citation.title}${link}`;
        })
        .join('\n'),
      citations: [],
      images: [],
    });
  }

  return {
    title: report.title,
    exportedAt: options.exportedAt ?? new Date().toLocaleString(),
    scope: 'report',
    template: 'report',
    messages,
  };
}
