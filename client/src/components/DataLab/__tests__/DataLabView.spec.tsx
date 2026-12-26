import { Provider } from 'jotai';
import * as echartsCore from 'echarts/core';
import { dataService } from 'librechat-data-provider';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { TOptions } from 'i18next';
import type { DataTable } from '../types';
import { DATA_LAB_LABELS } from '../labels';
import DataLabView from '../DataLabView';
import i18n from '~/locales/i18n';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    jest.requireActual('~/locales/i18n').default.t(key, options),
}));
jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

jest.mock('echarts/core', () => ({
  init: jest.fn(),
  use: jest.fn(),
}));
jest.mock('echarts/charts', () => ({
  LineChart: {},
  BarChart: {},
  PieChart: {},
}));
jest.mock('echarts/components', () => ({
  GridComponent: {},
  TooltipComponent: {},
  LegendComponent: {},
}));
jest.mock('echarts/renderers', () => ({
  CanvasRenderer: {},
}));

const initMock = jest.mocked(echartsCore.init);

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(DATA_LAB_LABELS).map(([name, key]) => [name, t(key)]),
) as Record<keyof typeof DATA_LAB_LABELS, string>;
const fmt = (name: keyof typeof DATA_LAB_LABELS, values?: TOptions) =>
  t(DATA_LAB_LABELS[name], values);

const dataset: DataTable = {
  columns: [
    { key: 'name', label: 'Name', type: 'string' },
    { key: 'value', label: 'Value', type: 'number' },
  ],
  rows: [
    { name: 'A', value: 1 },
    { name: 'B', value: 2 },
    { name: 'C', value: 3 },
  ],
};

function renderView(ui: ReactElement) {
  return render(<Provider>{ui}</Provider>);
}

/** `restoreMocks` wipes implementations between tests, so re-prime each one. */
beforeEach(() => {
  initMock.mockImplementation(
    () =>
      ({
        setOption: jest.fn(),
        resize: jest.fn(),
        dispose: jest.fn(),
        getDataURL: jest.fn(() => 'data:image/png;base64,AAAA'),
      }) as unknown as ReturnType<typeof echartsCore.init>,
  );
  jest.spyOn(dataService, 'listDataLabDashboards').mockResolvedValue({ dashboards: [] });
});

const savedViewSummary = {
  id: 'view-1',
  name: 'Sales',
  createdAt: '2026-01-01T00:00:00.000Z',
  rowCount: 3,
  columnCount: 2,
};

describe('DataLabView', () => {
  it('shows a loading state', () => {
    renderView(<DataLabView isLoading />);

    expect(screen.getByText(L.loading)).toBeInTheDocument();
  });

  it('shows an empty state when there is no data', () => {
    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);

    expect(screen.getByText(L.emptyTitle)).toBeInTheDocument();
  });

  it('renders the chart, analysis actions and table on success', () => {
    renderView(<DataLabView dataset={dataset} />);

    expect(
      screen.getByRole('img', {
        name: fmt('chartAria', { 0: L.chartLine }),
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: L.actions })).toBeInTheDocument();
    expect(screen.getByText(L.tableCaption)).toBeInTheDocument();
  });

  it('switches the active chart', () => {
    renderView(<DataLabView dataset={dataset} />);

    fireEvent.click(screen.getByRole('button', { name: L.chartBar }));

    expect(
      screen.getByRole('img', {
        name: fmt('chartAria', { 0: L.chartBar }),
      }),
    ).toBeInTheDocument();
  });

  it('surfaces a failure with a retry affordance', () => {
    const onRetry = jest.fn();
    renderView(<DataLabView error="Boom" onRetry={onRetry} />);

    expect(screen.getByText(L.failureTitle)).toBeInTheDocument();
    expect(screen.getByText('Boom')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('loads a dataset from an injected loader and retries on demand', async () => {
    const loadData = jest.fn().mockResolvedValue(dataset);
    renderView(<DataLabView loadData={loadData} />);

    await waitFor(() => expect(loadData).toHaveBeenCalledTimes(1));
    await screen.findByRole('img', {
      name: fmt('chartAria', { 0: L.chartLine }),
    });
  });

  it('shows saved views from the empty state and opens one with its view state', async () => {
    jest
      .spyOn(dataService, 'listDataLabDashboards')
      .mockResolvedValue({ dashboards: [savedViewSummary] });
    const getDashboard = jest.spyOn(dataService, 'getDataLabDashboard').mockResolvedValue({
      id: 'view-1',
      name: 'Sales',
      table: dataset as unknown as { columns: unknown[]; rows: unknown[] },
      filters: [{ column: 'value', operator: 'greaterThan', value: '1' }],
      derived: [],
      chartKind: 'bar',
    });

    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);

    const trigger = await screen.findByRole('button', { name: `${L.savedViews} (1)` });
    expect(screen.getByText(L.emptyTitle)).toBeInTheDocument();
    fireEvent.click(trigger);

    fireEvent.click(await screen.findByRole('button', { name: 'Sales' }));

    await waitFor(() => expect(getDashboard).toHaveBeenCalledWith('view-1'));
    expect(
      await screen.findByRole('img', { name: fmt('chartAria', { 0: L.chartBar }) }),
    ).toBeInTheDocument();
    expect(screen.getByText(L.tableCaption)).toBeInTheDocument();
    expect(screen.queryByText(L.emptyTitle)).not.toBeInTheDocument();
  });

  it('deletes a saved view from the empty state', async () => {
    let dashboards = [savedViewSummary];
    jest
      .spyOn(dataService, 'listDataLabDashboards')
      .mockImplementation(async () => ({ dashboards }));
    const deleteDashboard = jest
      .spyOn(dataService, 'deleteDataLabDashboard')
      .mockImplementation(async () => {
        dashboards = [];
        return { deleted: true };
      });

    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);

    fireEvent.click(await screen.findByRole('button', { name: `${L.savedViews} (1)` }));
    fireEvent.click(
      await screen.findByRole('button', { name: `${L.deleteView}: ${savedViewSummary.name}` }),
    );

    await waitFor(() => expect(deleteDashboard).toHaveBeenCalledWith('view-1'));
    expect(await screen.findByText(L.noSavedViews)).toBeInTheDocument();
  });

  it('shows a localized error when deleting a saved view fails', async () => {
    jest
      .spyOn(dataService, 'listDataLabDashboards')
      .mockResolvedValue({ dashboards: [savedViewSummary] });
    jest.spyOn(dataService, 'deleteDataLabDashboard').mockRejectedValue(new Error('nope'));

    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);

    fireEvent.click(await screen.findByRole('button', { name: `${L.savedViews} (1)` }));
    fireEvent.click(
      await screen.findByRole('button', { name: `${L.deleteView}: ${savedViewSummary.name}` }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(L.deleteViewFailed);
  });

  it('shows a load error for saved views and retries', async () => {
    const list = jest
      .spyOn(dataService, 'listDataLabDashboards')
      .mockRejectedValueOnce(new Error('nope'))
      .mockResolvedValue({ dashboards: [savedViewSummary] });

    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);

    expect(await screen.findByText(L.savedViewsLoadFailed)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: L.retry }));

    expect(await screen.findByRole('button', { name: 'Sales' })).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('validates the save dialog name and saves the current view', async () => {
    const saveDashboard = jest
      .spyOn(dataService, 'saveDataLabDashboard')
      .mockResolvedValue({ dashboard: savedViewSummary });

    renderView(<DataLabView dataset={dataset} />);

    fireEvent.click(screen.getByTestId('datalab-save-view'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('datalab-save-view-confirm'));
    expect(await screen.findByText(L.saveViewNameRequired)).toBeInTheDocument();
    expect(saveDashboard).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox', { name: L.saveViewName }), {
      target: { value: '  Q1 Sales  ' },
    });
    fireEvent.click(screen.getByTestId('datalab-save-view-confirm'));

    await waitFor(() => expect(saveDashboard).toHaveBeenCalledTimes(1));
    expect(saveDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Q1 Sales', chartKind: 'line' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows a save error inside the dialog when saving fails', async () => {
    jest.spyOn(dataService, 'saveDataLabDashboard').mockRejectedValue(new Error('nope'));

    renderView(<DataLabView dataset={dataset} />);

    fireEvent.click(screen.getByTestId('datalab-save-view'));
    fireEvent.change(screen.getByRole('textbox', { name: L.saveViewName }), {
      target: { value: 'Sales' },
    });
    fireEvent.click(screen.getByTestId('datalab-save-view-confirm'));

    expect(await screen.findByRole('alert')).toHaveTextContent(L.saveViewFailed);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('renders an import dropzone in the empty state and forwards dropped files and pasted text', () => {
    const onImportFile = jest.fn();
    const onImportText = jest.fn();
    renderView(
      <DataLabView
        dataset={{ columns: [], rows: [] }}
        onImportFile={onImportFile}
        onImportText={onImportText}
      />,
    );

    const dropzone = screen.getByTestId('datalab-dropzone');
    const file = new File(['a,b\n1,2'], 'data.csv', { type: 'text/csv' });
    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });
    expect(onImportFile).toHaveBeenCalledWith(file);

    fireEvent.paste(dropzone, {
      clipboardData: { files: [], getData: () => 'a,b\n1,2' },
    });
    expect(onImportText).toHaveBeenCalledWith('a,b\n1,2');
  });

  it('shows a dismissible import error alongside the loaded data', () => {
    const onDismissImportError = jest.fn();
    renderView(
      <DataLabView
        dataset={dataset}
        importError="Bad file"
        onDismissImportError={onDismissImportError}
      />,
    );

    expect(screen.getByText('Bad file')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: L.dismiss }));
    expect(onDismissImportError).toHaveBeenCalledTimes(1);
  });

  it('exports the chart image and csv from the chart toolbar', () => {
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: jest.fn(() => 'blob:test'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: jest.fn(),
    });
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderView(<DataLabView dataset={dataset} />);
    const chart = initMock.mock.results[0]?.value as { getDataURL: jest.Mock };

    fireEvent.click(screen.getByTestId('datalab-export-chart'));
    expect(chart.getDataURL).toHaveBeenCalledWith(expect.objectContaining({ type: 'png' }));
    fireEvent.click(screen.getByTestId('datalab-export-csv'));

    expect(clickSpy).toHaveBeenCalledTimes(2);
  });

  it('exports the column analysis as a csv from the chart toolbar', () => {
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: jest.fn(() => 'blob:test'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: jest.fn(),
    });
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderView(<DataLabView dataset={dataset} title="Sales" />);
    fireEvent.click(screen.getByTestId('datalab-export-analysis'));

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy.mock.instances[0]).toHaveProperty('download', 'Sales-analysis.csv');
  });

  it('shares a saved view, copies the public link and shows confirmation', async () => {
    jest
      .spyOn(dataService, 'listDataLabDashboards')
      .mockResolvedValue({ dashboards: [savedViewSummary] });
    const share = jest.spyOn(dataService, 'shareDataLabDashboard').mockResolvedValue({
      shared: true,
      token: 'tok-abc',
      path: '/api/datalab/shared/tok-abc',
    });
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);
    fireEvent.click(await screen.findByRole('button', { name: `${L.savedViews} (1)` }));
    fireEvent.click(await screen.findByRole('button', { name: `${L.shareView}: Sales` }));

    await waitFor(() => expect(share).toHaveBeenCalledWith('view-1', 'live'));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/data-lab?share=tok-abc`);
    expect(await screen.findByText(L.shareLinkCopied)).toBeInTheDocument();
  });

  it('shares a snapshot link when the live toggle is turned off', async () => {
    jest
      .spyOn(dataService, 'listDataLabDashboards')
      .mockResolvedValue({ dashboards: [savedViewSummary] });
    const share = jest.spyOn(dataService, 'shareDataLabDashboard').mockResolvedValue({
      shared: true,
      token: 'tok-snap',
      mode: 'snapshot',
      path: '/api/datalab/shared/tok-snap',
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockResolvedValue(undefined) },
    });

    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);
    const toggle = await screen.findByTestId('datalab-live-share-toggle');
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    fireEvent.click(await screen.findByRole('button', { name: `${L.shareView}: Sales` }));

    await waitFor(() => expect(share).toHaveBeenCalledWith('view-1', 'snapshot'));
    expect(await screen.findByText(L.shareLinkCopied)).toBeInTheDocument();
  });

  it('shows an error when sharing a saved view fails', async () => {
    jest
      .spyOn(dataService, 'listDataLabDashboards')
      .mockResolvedValue({ dashboards: [savedViewSummary] });
    jest.spyOn(dataService, 'shareDataLabDashboard').mockRejectedValue(new Error('nope'));

    renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);
    fireEvent.click(await screen.findByRole('button', { name: `${L.savedViews} (1)` }));
    fireEvent.click(await screen.findByRole('button', { name: `${L.shareView}: Sales` }));

    expect(await screen.findByRole('alert')).toHaveTextContent(L.shareViewFailed);
  });

  it('loads an initial shared view with its filters and chart kind', () => {
    renderView(
      <DataLabView
        initialView={{
          table: dataset,
          filters: [{ column: 'value', operator: 'greaterThan', value: '1' }],
          derived: [],
          chartKind: 'bar',
        }}
      />,
    );

    expect(
      screen.getByRole('img', { name: fmt('chartAria', { 0: L.chartBar }) }),
    ).toBeInTheDocument();
    expect(screen.queryByText(L.emptyTitle)).not.toBeInTheDocument();
    expect(screen.getByTestId('datalab-python-panel')).toBeInTheDocument();
  });

  it('imports a read-only shared view as an editable saved view', async () => {
    const saveDashboard = jest
      .spyOn(dataService, 'saveDataLabDashboard')
      .mockResolvedValue({ dashboard: savedViewSummary });

    renderView(
      <DataLabView
        initialView={{
          name: 'Shared sales',
          table: dataset,
          filters: [],
          derived: [],
          chartKind: 'line',
        }}
      />,
    );

    expect(screen.getByText(L.sharedViewReadOnly)).toBeInTheDocument();
    expect(screen.queryByTestId('datalab-save-view')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('datalab-import-shared-view'));
    expect(screen.getByRole('textbox', { name: L.saveViewName })).toHaveValue('Shared sales');
    fireEvent.click(screen.getByTestId('datalab-save-view-confirm'));

    await waitFor(() => expect(saveDashboard).toHaveBeenCalledTimes(1));
    expect(saveDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Shared sales', table: expect.anything() }),
    );
    expect(await screen.findByText(L.sharedViewImported)).toBeInTheDocument();
    expect(screen.queryByTestId('datalab-import-shared-view')).not.toBeInTheDocument();
    expect(screen.getByTestId('datalab-save-view')).toBeInTheDocument();
  });

  it('shows chart axis and series controls when there are multiple numeric columns', () => {
    const multi: DataTable = {
      columns: [...dataset.columns, { key: 'other', label: 'Other', type: 'number' }],
      rows: dataset.rows.map((row, index) => ({ ...row, other: index + 1 })),
    };
    renderView(<DataLabView dataset={multi} />);

    expect(screen.getByText(L.chartAxisX)).toBeInTheDocument();
    expect(screen.getByText(L.chartSeries)).toBeInTheDocument();
  });

  it('opens saved views in a mobile drawer', async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      jest
        .spyOn(dataService, 'listDataLabDashboards')
        .mockResolvedValue({ dashboards: [savedViewSummary] });

      renderView(<DataLabView dataset={{ columns: [], rows: [] }} />);
      fireEvent.click(await screen.findByRole('button', { name: `${L.savedViews} (1)` }));

      const drawer = await screen.findByRole('dialog', { name: L.savedViews });
      expect(within(drawer).getByRole('button', { name: 'Sales' })).toBeInTheDocument();
      fireEvent.click(within(drawer).getByRole('button', { name: L.close }));

      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: L.savedViews })).not.toBeInTheDocument(),
      );
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
