import type { TDeepResearchCitation, TDeepResearchReport } from 'librechat-data-provider';

export type DeepResearchExportFormat = 'markdown' | 'json';

export type DeepResearchCitationIssueCode =
  | 'missing_title'
  | 'invalid_url'
  | 'duplicate_id'
  | 'unlisted_citation';

export interface DeepResearchCitationIssue {
  code: DeepResearchCitationIssueCode;
  citationId: string;
  sectionId?: string;
  message: string;
}

const ALLOWED_CITATION_URL = /^https?:\/\/[^\s]+$/i;

function citationIssues(citation: TDeepResearchCitation): DeepResearchCitationIssue[] {
  const issues: DeepResearchCitationIssue[] = [];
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
 * Checks a report's citations for missing titles, unsafe/non-http URLs, duplicate
 * ids and section citations that are not listed in the report's source list.
 * Pure and bounded so it can run as a hook after report build or before export.
 */
export function validateReportCitations(
  report: Pick<TDeepResearchReport, 'citations' | 'sections'>,
): DeepResearchCitationIssue[] {
  const issues: DeepResearchCitationIssue[] = [];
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

/** Flattens a report to a downloadable Markdown document. */
export function reportToMarkdown(report: TDeepResearchReport): string {
  const lines: string[] = [`# ${report.title}`, ''];
  if (report.summary && report.summary.trim() !== '') {
    lines.push(report.summary.trim(), '');
  }
  for (const section of report.sections ?? []) {
    lines.push(`## ${section.heading}`, '');
    lines.push(section.body, '');
    for (const citation of section.citations ?? []) {
      const url = citation.url ? ` — ${citation.url}` : '';
      lines.push(`- ${citation.title}${url}`);
    }
    if ((section.citations ?? []).length > 0) {
      lines.push('');
    }
  }
  const citations = report.citations ?? [];
  if (citations.length > 0) {
    lines.push('## Sources', '');
    citations.forEach((citation, index) => {
      const url = citation.url ? ` — ${citation.url}` : '';
      lines.push(`[${index + 1}] ${citation.title}${url}`);
    });
    lines.push('');
  }
  return `${lines.join('\n').trim()}\n`;
}

/** Serializes a report as pretty-printed JSON. */
export function reportToJson(report: TDeepResearchReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
