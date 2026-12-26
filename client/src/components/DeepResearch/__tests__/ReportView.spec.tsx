import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TOptions } from 'i18next';
import type { ResearchReport } from '../types';
import { DEEP_RESEARCH_FALLBACKS, DEEP_RESEARCH_LABELS } from '../labels';
import { printDocument } from '~/components/ExportPdf/print';
import ReportView from '../ReportView';
import i18n from '~/locales/i18n';

jest.mock('~/utils', () => ({
  cn: (...inputs: unknown[]) => inputs.filter(Boolean).join(' '),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), log: jest.fn(), debug: jest.fn() },
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useMediaQuery: () => false,
  useAvatar: () => ({}),
  useDelayedRender: () => false,
  useCombobox: () => ({}),
  useToast: () => ({}),
}));
jest.mock('~/store', () => ({ chatDirectionAtom: {}, fontSizeAtom: {}, toastState: {} }));
jest.mock('~/common', () => ({ ESide: {}, NotificationSeverity: {} }));

const mockExportDeepResearchReport = jest.fn();
jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      exportDeepResearchReport: (...args: unknown[]) => mockExportDeepResearchReport(...args),
    },
  };
});

jest.mock('~/components/ExportPdf/print', () => ({
  printDocument: jest.fn(() => Promise.resolve()),
}));

jest.mock('~/components/ExportPdf/PrintDocument', () => ({
  __esModule: true,
  default: () => null,
}));

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(DEEP_RESEARCH_LABELS).map(([name, key]) => [
    name,
    t(key, { defaultValue: DEEP_RESEARCH_FALLBACKS[name as keyof typeof DEEP_RESEARCH_LABELS] }),
  ]),
) as Record<keyof typeof DEEP_RESEARCH_LABELS, string>;

function makeReport(): ResearchReport {
  return {
    planId: 'plan-1',
    title: 'Quantum computing market scan',
    summary: 'Demand is accelerating.',
    generatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'section-1',
        heading: 'Demand',
        body: 'Enterprise buyers are piloting quantum systems.',
        citations: [
          {
            id: 'citation-1',
            title: 'EV report',
            url: 'https://ev.test',
            snippet: 'Pilot budgets doubled.',
          },
        ],
      },
      {
        id: 'section-2',
        heading: 'Risks',
        body: 'Hardware timelines remain uncertain.',
        citations: [],
      },
    ],
    citations: [
      {
        id: 'citation-1',
        title: 'EV report',
        url: 'https://ev.test',
        snippet: 'Pilot budgets doubled.',
      },
      { id: 'citation-2', title: 'Grid outlook', url: 'https://grid.test' },
    ],
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ReportView', () => {
  beforeEach(() => {
    mockExportDeepResearchReport.mockReset();
    mockExportDeepResearchReport.mockRejectedValue(new Error('offline'));
  });

  it('renders the outline, sections, citation cards and sources panel', () => {
    render(<ReportView report={makeReport()} />);

    const outline = screen.getByRole('navigation', { name: L.reportOutline });
    expect(within(outline).getByRole('link', { name: L.reportSummary })).toBeInTheDocument();
    expect(within(outline).getByRole('link', { name: 'Demand' })).toBeInTheDocument();
    expect(within(outline).getByRole('link', { name: 'Risks' })).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Demand' })).toBeInTheDocument();
    expect(screen.getByText('Enterprise buyers are piloting quantum systems.')).toBeInTheDocument();

    const sourceLinks = screen.getAllByRole('link', { name: 'EV report' });
    expect(sourceLinks[0]).toHaveAttribute('href', 'https://ev.test');
    expect(screen.getAllByText('Pilot budgets doubled.').length).toBeGreaterThan(0);

    const panel = screen.getByTestId('deep-research-sources-panel');
    expect(panel).toHaveTextContent('EV report');
    expect(panel).toHaveTextContent('Grid outlook');
    expect(panel).toHaveTextContent('https://grid.test');
  });

  it('copies the plain-text report and confirms it', () => {
    const onCopy = jest.fn();
    render(<ReportView report={makeReport()} onCopy={onCopy} />);

    fireEvent.click(screen.getByRole('button', { name: L.copyReport }));

    expect(onCopy).toHaveBeenCalledTimes(1);
    const copiedText = onCopy.mock.calls[0][0] as string;
    expect(copiedText).toContain('Quantum computing market scan');
    expect(copiedText).toContain('## Demand');
    expect(copiedText).toContain('EV report — https://ev.test');
    expect(screen.getByRole('button', { name: L.copiedReport })).toBeInTheDocument();
  });

  it('exports the report through the print document pipeline', async () => {
    render(<ReportView report={makeReport()} />);

    fireEvent.click(screen.getByTestId('deep-research-export-pdf'));

    await waitFor(() => expect(printDocument).toHaveBeenCalledTimes(1));
  });

  it('opens the sources drawer on narrow layouts', () => {
    render(<ReportView report={makeReport()} />);
    const toggle = screen.getByTestId('deep-research-sources-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('deep-research-sources-panel')).toHaveClass('fixed');
  });

  it('asks a follow-up question with loading and answer states', async () => {
    const gate = deferred<string>();
    const onAsk = jest.fn(() => gate.promise);
    render(<ReportView report={makeReport()} onAsk={onAsk} />);

    fireEvent.change(screen.getByLabelText(L.askReport), { target: { value: 'Why?' } });
    fireEvent.click(screen.getByTestId('deep-research-ask-submit'));

    expect(onAsk).toHaveBeenCalledWith('Why?');
    expect(screen.getByRole('status')).toHaveTextContent(L.asking);
    expect(screen.getByTestId('deep-research-ask-submit')).toBeDisabled();

    await act(async () => {
      gate.resolve('Because demand is rising.');
    });

    expect(await screen.findByTestId('deep-research-answer')).toHaveTextContent(
      'Because demand is rising.',
    );
  });

  it('shows an error when a follow-up question fails', async () => {
    const onAsk = jest.fn(() => Promise.reject(new Error('offline')));
    render(<ReportView report={makeReport()} onAsk={onAsk} />);

    fireEvent.change(screen.getByLabelText(L.askReport), { target: { value: 'Why?' } });
    fireEvent.click(screen.getByTestId('deep-research-ask-submit'));

    expect(await screen.findByRole('alert')).toHaveTextContent(L.askFailed);
    expect(screen.queryByTestId('deep-research-answer')).not.toBeInTheDocument();
  });

  it('downloads the report as Markdown and JSON, falling back locally when server export fails', async () => {
    const createObjectURL = jest.fn(() => 'blob:report');
    const revokeObjectURL = jest.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const downloads: string[] = [];
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });

    try {
      render(<ReportView report={makeReport()} />);
      fireEvent.click(screen.getByTestId('deep-research-export-markdown'));
      await waitFor(() => expect(downloads).toEqual(['research-report.md']));
      fireEvent.click(screen.getByTestId('deep-research-export-json'));
      await waitFor(() =>
        expect(downloads).toEqual(['research-report.md', 'research-report.json']),
      );

      expect(mockExportDeepResearchReport).toHaveBeenCalledTimes(2);
      expect(mockExportDeepResearchReport).toHaveBeenNthCalledWith(1, {
        report: expect.objectContaining({ title: 'Quantum computing market scan' }),
        format: 'markdown',
      });
      expect(clickSpy).toHaveBeenCalledTimes(2);
      expect(createObjectURL).toHaveBeenCalledTimes(2);
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('uses the server export content and surfaces server citation issue counts', async () => {
    mockExportDeepResearchReport.mockResolvedValueOnce({
      content: '# Server rendered report\n',
      format: 'markdown',
      citationIssues: 2,
    });
    const createObjectURL = jest.fn(() => 'blob:server');
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      render(<ReportView report={makeReport()} />);
      fireEvent.click(screen.getByTestId('deep-research-export-markdown'));

      expect(await screen.findByTestId('deep-research-citation-issues')).toHaveTextContent(
        '2 citation issue(s)',
      );
      expect(createObjectURL).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'text/markdown;charset=utf-8' }),
      );
      expect(clickSpy).toHaveBeenCalledTimes(1);
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('sends strict mode and blocks download when the server rejects citations with 422', async () => {
    mockExportDeepResearchReport.mockRejectedValueOnce({
      status: 422,
      code: 'CITATION_VALIDATION_FAILED',
      issues: [{ code: 'invalid_url' }, { code: 'unlisted_citation' }],
    });
    const createObjectURL = jest.fn(() => 'blob:blocked');
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      render(<ReportView report={makeReport()} />);
      const toggle = screen.getByTestId('deep-research-strict-citations');
      expect(toggle).toHaveTextContent(L.strictCitationsOff);
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-pressed', 'true');
      expect(toggle).toHaveTextContent(L.strictCitationsOn);

      fireEvent.click(screen.getByTestId('deep-research-export-markdown'));

      expect(await screen.findByTestId('deep-research-strict-blocked')).toHaveTextContent(
        'Export blocked: 2 citation issue(s) must be resolved before export.',
      );
      expect(mockExportDeepResearchReport).toHaveBeenCalledWith({
        report: expect.objectContaining({ title: 'Quantum computing market scan' }),
        format: 'markdown',
        strict: true,
      });
      expect(createObjectURL).not.toHaveBeenCalled();
      expect(clickSpy).not.toHaveBeenCalled();
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('surfaces citation validation issues in the report UI', () => {
    const report = makeReport();
    report.citations = [
      { id: 'citation-1', title: '', url: 'javascript:alert(1)' },
      { id: 'citation-1', title: 'EV report', url: 'https://ev.test' },
    ];
    report.sections = [
      {
        id: 'section-1',
        heading: 'Demand',
        body: 'Enterprise buyers are piloting quantum systems.',
        citations: [{ id: 'unlisted', title: 'Unlisted source', url: 'https://unlisted.test' }],
      },
    ];

    render(<ReportView report={report} />);

    const alert = screen.getByTestId('deep-research-citation-issues');
    expect(alert).toHaveTextContent('Citation is missing a title');
    expect(alert).toHaveTextContent('Citation URL must use http or https');
    expect(alert).toHaveTextContent('Citation id is duplicated in the report source list');
    expect(alert).toHaveTextContent(
      'Section cites a source that is missing from the report source list',
    );
  });
});
