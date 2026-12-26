import type { ResearchReport } from './types';
import {
  reportToExportDocument,
  reportToJson,
  reportToMarkdown,
  validateReportCitations,
} from './exportDocument';

function makeReport(overrides: Partial<ResearchReport> = {}): ResearchReport {
  return {
    planId: 'p1',
    title: 'Market scan: EV charging',
    summary: 'Demand is growing.',
    generatedAt: '2026-12-06T10:00:00.000Z',
    sections: [
      {
        id: 's1',
        heading: 'Demand',
        body: 'Demand rose 40% year on year.',
        citations: [{ id: 'c1', title: 'EV report', url: 'https://ev.test' }],
      },
      { id: 's2', heading: 'Risks', body: 'Grid capacity is the constraint.', citations: [] },
    ],
    citations: [
      { id: 'c1', title: 'EV report', url: 'https://ev.test' },
      { id: 'c2', title: 'Grid outlook', url: 'https://grid.test' },
    ],
    ...overrides,
  };
}

describe('reportToExportDocument', () => {
  it('prints the summary, every section and the report sources', () => {
    const document = reportToExportDocument(makeReport(), {
      summaryLabel: 'Summary',
      sourcesLabel: 'Sources',
      exportedAt: '6/12/2026, 10:00:00 am',
    });

    expect(document.title).toBe('Market scan: EV charging');
    expect(document.scope).toBe('report');
    expect(document.template).toBe('report');
    expect(document.exportedAt).toBe('6/12/2026, 10:00:00 am');
    expect(document.messages.map((message) => message.sender)).toEqual([
      'Summary',
      'Demand',
      'Risks',
      'Sources',
    ]);
  });

  it('numbers a section\u2019s citations from one', () => {
    const document = reportToExportDocument(makeReport(), {
      summaryLabel: 'Summary',
      sourcesLabel: 'Sources',
    });

    const demand = document.messages.find((message) => message.sender === 'Demand');
    expect(demand?.citations).toHaveLength(1);
    expect(demand?.citations[0]).toMatchObject({
      index: 1,
      title: 'EV report',
      link: 'https://ev.test',
    });
  });

  it('closes with every source, including ones no section cited', () => {
    const document = reportToExportDocument(makeReport(), {
      summaryLabel: 'Summary',
      sourcesLabel: 'Sources',
    });

    const sources = document.messages.at(-1);
    expect(sources?.text).toContain('[1] EV report - https://ev.test');
    expect(sources?.text).toContain('[2] Grid outlook - https://grid.test');
  });

  it('omits the summary block when the report has none', () => {
    const document = reportToExportDocument(makeReport({ summary: '' }), {
      summaryLabel: 'Summary',
      sourcesLabel: 'Sources',
    });

    expect(document.messages[0].sender).toBe('Demand');
  });

  it('omits the sources block when the report cites nothing', () => {
    const document = reportToExportDocument(
      makeReport({
        citations: [],
        sections: [{ id: 's1', heading: 'Only', body: 'x', citations: [] }],
      }),
      { summaryLabel: 'Summary', sourcesLabel: 'Sources' },
    );

    expect(document.messages.map((message) => message.sender)).toEqual(['Summary', 'Only']);
  });
});

describe('reportToMarkdown and reportToJson', () => {
  it('renders a markdown export with sections and numbered sources', () => {
    const markdown = reportToMarkdown(makeReport());

    expect(markdown).toContain('# Market scan: EV charging');
    expect(markdown).toContain('Demand is growing.');
    expect(markdown).toContain('## Demand');
    expect(markdown).toContain('- EV report — https://ev.test');
    expect(markdown).toContain('## Sources');
    expect(markdown).toContain('[2] Grid outlook — https://grid.test');
    expect(markdown.endsWith('\n')).toBe(true);
  });

  it('renders a JSON export that round-trips the report', () => {
    const report = makeReport();
    expect(JSON.parse(reportToJson(report))).toEqual(report);
  });
});

describe('validateReportCitations', () => {
  it('returns no issues for a clean report', () => {
    expect(validateReportCitations(makeReport())).toEqual([]);
  });

  it('flags missing titles, unsafe URLs, duplicates and unlisted section citations', () => {
    const issues = validateReportCitations(
      makeReport({
        citations: [
          { id: 'c1', title: '', url: 'javascript:alert(1)' },
          { id: 'c1', title: 'Duplicate', url: 'https://dup.test' },
        ],
        sections: [
          {
            id: 's1',
            heading: 'Demand',
            body: 'Body',
            citations: [{ id: 'missing', title: 'Unlisted', url: 'https://u.test' }],
          },
        ],
      }),
    );

    expect(issues.map((issue) => issue.code)).toEqual([
      'missing_title',
      'invalid_url',
      'duplicate_id',
      'unlisted_citation',
    ]);
    expect(issues.at(-1)?.sectionId).toBe('s1');
  });
});
