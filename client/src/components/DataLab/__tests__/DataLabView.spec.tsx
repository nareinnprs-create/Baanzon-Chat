import { Provider } from 'jotai';
import * as echartsCore from 'echarts/core';
import { dataService } from 'librechat-data-provider';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
});
