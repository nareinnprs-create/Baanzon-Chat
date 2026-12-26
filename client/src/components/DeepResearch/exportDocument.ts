import type { ExportCitation, ExportDocument, ExportMessage } from '~/components/ExportPdf/types';
import type { ResearchCitation, ResearchReport } from './types';

export type ReportCitationIssueCode =
  | 'missing_title'
  | 'invalid_url'
  | 'duplicate_id'
  | 'unlisted_citation';

export type ReportCitationIssue = {
  code: ReportCitationIssueCode;
  citationId: string;
  sectionId?: string;
  message: string;
};

const ALLOWED_CITATION_URL = /^https?:\/\/[^\s]+$/i;

function citationIssues(citation: ResearchCitation): ReportCitationIssue[] {
  const issues: ReportCitationIssue[] = [];
  const id = typeof citation.id === 'string' ? citation.id : '';
  if (typeof citation.title !== 'string' || citation.title.trim() === '') {
    issues.push({
      code: 'missing_title',
      citationId: id,
      message: 'Citation is missing a title',
    });
  }
  if (
    citation.url != null &&
    citation.url.trim() !== '' &&
    !ALLOWED_CITATION_URL.test(citation.url.trim())
  ) {
    issues.push({
      code: 'invalid_url',
      citationId: id,
      message: 'Citation URL must use http or https',
    });
  }
  return issues;
}

/**
 * Client mirror of the server citation validation: missing titles, non-http(s)
 * URLs, duplicate ids and section citations missing from the report source list.
 */
export function validateReportCitations(
  report: Pick<ResearchReport, 'citations' | 'sections'>,
): ReportCitationIssue[] {
  const issues: ReportCitationIssue[] = [];
  const listedIds = new Set<string>();
  for (const citation of report.citations ?? []) {
    issues.push(...citationIssues(citation));
    const id = typeof citation.id === 'string' ? citation.id : '';
    if (id && listedIds.has(id)) {
      issues.push({
        code: 'duplicate_id',
        citationId: id,
        message: 'Citation id is duplicated in the report source list',
      });
    }
    if (id) {
      listedIds.add(id);
    }
  }
  for (const section of report.sections ?? []) {
    for (const citation of section.citations ?? []) {
      issues.push(
        ...citationIssues(citation).map((issue) => ({ ...issue, sectionId: section.id })),
      );
      const id = typeof citation.id === 'string' ? citation.id : '';
      if (id && !listedIds.has(id)) {
        issues.push({
          code: 'unlisted_citation',
          citationId: id,
          sectionId: section.id,
          message: 'Section cites a source that is missing from the report source list',
        });
      }
    }
  }
  return issues;
}

/** Renders a finished report as a standalone Markdown document. */
export function reportToMarkdown(report: ResearchReport): string {
  const lines: string[] = [`# ${report.title}`, ''];
  if (report.summary.trim() !== '') {
    lines.push(report.summary.trim(), '');
  }
  for (const section of report.sections) {
    lines.push(`## ${section.heading}`, '', section.body, '');
    for (const citation of section.citations) {
      const link = citation.url ? ` — ${citation.url}` : '';
      lines.push(`- ${citation.title}${link}`);
    }
    if (section.citations.length > 0) {
      lines.push('');
    }
  }
  if (report.citations.length > 0) {
    lines.push('## Sources', '');
    report.citations.forEach((citation, index) => {
      const link = citation.url ? ` — ${citation.url}` : '';
      lines.push(`[${index + 1}] ${citation.title}${link}`);
    });
    lines.push('');
  }
  return `${lines.join('\n').trim()}\n`;
}

/** Renders a finished report as pretty-printed JSON. */
export function reportToJson(report: ResearchReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** Triggers a browser download for a text export. */
export function downloadReportFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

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
