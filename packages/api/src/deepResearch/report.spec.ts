import type { TDeepResearchReport } from 'librechat-data-provider';
import { reportToJson, reportToMarkdown, validateReportCitations } from './report';
import { createDeepResearchRunner } from './executor';

function report(overrides: Partial<TDeepResearchReport> = {}): TDeepResearchReport {
  return {
    planId: 'plan-1',
    title: 'Fusion outlook',
    summary: 'Demand is rising.',
    generatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'section-1',
        heading: 'Demand',
        body: 'Buyers are piloting systems.',
        citations: [{ id: 'citation-1', title: 'EV report', url: 'https://ev.test' }],
      },
    ],
    citations: [{ id: 'citation-1', title: 'EV report', url: 'https://ev.test' }],
    ...overrides,
  };
}

describe('deep research report export helpers', () => {
  it('renders markdown with title, summary, sections and numbered sources', () => {
    const markdown = reportToMarkdown(report());
    expect(markdown).toContain('# Fusion outlook');
    expect(markdown).toContain('Demand is rising.');
    expect(markdown).toContain('## Demand');
    expect(markdown).toContain('- EV report — https://ev.test');
    expect(markdown).toContain('## Sources');
    expect(markdown).toContain('[1] EV report — https://ev.test');
    expect(markdown.endsWith('\n')).toBe(true);
  });

  it('omits empty summary and sources blocks from markdown', () => {
    const markdown = reportToMarkdown(report({ summary: '  ', citations: [], sections: [] }));
    expect(markdown).not.toContain('## Sources');
    expect(markdown.trim()).toBe('# Fusion outlook');
  });

  it('serializes pretty JSON that round-trips', () => {
    const original = report();
    const parsed = JSON.parse(reportToJson(original));
    expect(parsed).toEqual(original);
    expect(reportToJson(original)).toContain('\n  "title": "Fusion outlook"');
  });
});

describe('validateReportCitations', () => {
  it('returns no issues for a well-formed report', () => {
    expect(validateReportCitations(report())).toEqual([]);
  });

  it('flags missing titles, non-http URLs, duplicate ids and unlisted section citations', () => {
    const issues = validateReportCitations({
      citations: [
        { id: 'c1', title: 'Safe', url: 'https://safe.test' },
        { id: 'c1', title: '  ', url: 'javascript:alert(1)' },
      ],
      sections: [
        {
          id: 's1',
          heading: 'H',
          body: 'B',
          citations: [
            { id: 'c2', title: 'Unlisted', url: 'ftp://files.test' },
            { id: 'c1', title: 'Safe', url: 'https://safe.test' },
          ],
        },
      ],
    });

    expect(issues.map((issue) => [issue.code, issue.citationId, issue.sectionId])).toEqual([
      ['missing_title', 'c1', undefined],
      ['invalid_url', 'c1', undefined],
      ['duplicate_id', 'c1', undefined],
      ['invalid_url', 'c2', 's1'],
      ['unlisted_citation', 'c2', 's1'],
    ]);
  });
});

describe('report build citation canonicalization', () => {
  it('re-numbers duplicate per-step citation ids and dedupes identical sources', async () => {
    const runner = createDeepResearchRunner({});
    const built = await runner.buildReport(
      {
        id: 'plan-1',
        topic: 'fusion',
        steps: [
          {
            id: 'step-1',
            title: 'Demand',
            query: 'q1',
            detail: 'one',
            citations: [
              { id: 'citation-1', title: 'A', url: 'https://a.test' },
              { id: 'citation-2', title: 'B', url: 'https://b.test' },
            ],
          },
          {
            id: 'step-2',
            title: 'Risks',
            query: 'q2',
            detail: 'two',
            citations: [
              { id: 'citation-1', title: 'B again', url: 'https://b.test' },
              { id: 'citation-2', title: 'C', url: 'https://c.test' },
            ],
          },
        ],
      },
      new AbortController().signal,
    );

    expect(built.citations.map((citation) => [citation.id, citation.title])).toEqual([
      ['citation-1', 'A'],
      ['citation-2', 'B'],
      ['citation-3', 'C'],
    ]);
    expect(built.sections[0].citations.map((citation) => citation.id)).toEqual([
      'citation-1',
      'citation-2',
    ]);
    expect(built.sections[1].citations.map((citation) => citation.id)).toEqual([
      'citation-2',
      'citation-3',
    ]);
    expect(validateReportCitations(built)).toEqual([]);
  });
});
