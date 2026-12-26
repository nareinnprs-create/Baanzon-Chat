import * as echartsCore from 'echarts/core';
import { dataService } from 'librechat-data-provider';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TOptions } from 'i18next';
import { DATA_LAB_LABELS } from '~/components/DataLab';
import DataLabRoute from '../DataLabRoute';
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
const fmt = (name: keyof typeof DATA_LAB_LABELS, values?: TOptions) =>
  t(DATA_LAB_LABELS[name], values);

function csvFile(name = 'data.csv', text = 'name,value\nA,1\nB,2\n') {
  const file = new File([text], name, { type: 'text/csv' });
  Object.defineProperty(file, 'text', { value: jest.fn().mockResolvedValue(text) });
  return file;
}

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

describe('DataLabRoute', () => {
  it('imports a CSV through the file input and renders the table', async () => {
    render(<DataLabRoute />);
    const input = screen.getByTestId('datalab-file-input');

    fireEvent.change(input, { target: { files: [csvFile()] } });

    expect(await screen.findByText(fmt('tableCaption'))).toBeInTheDocument();
    expect(screen.queryByText(fmt('emptyTitle'))).not.toBeInTheDocument();
  });

  it('imports a dropped CSV file on the dropzone', async () => {
    render(<DataLabRoute />);
    const dropzone = screen.getByTestId('datalab-dropzone');

    fireEvent.drop(dropzone, { dataTransfer: { files: [csvFile('dropped.csv')] } });

    expect(await screen.findByText(fmt('tableCaption'))).toBeInTheDocument();
  });

  it('imports pasted table text from the page', async () => {
    render(<DataLabRoute />);
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        files: [],
        getData: () => 'name,value\nA,1\nB,2\n',
      },
    });

    fireEvent(document, pasteEvent);

    expect(await screen.findByText(fmt('tableCaption'))).toBeInTheDocument();
  });

  it('shows a localized error when the file cannot be imported', async () => {
    render(<DataLabRoute />);
    const input = screen.getByTestId('datalab-file-input');

    fireEvent.change(input, {
      target: { files: [csvFile('empty.csv', 'name,value\n')] },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(fmt('importFailed'));
    expect(screen.getByText(fmt('emptyTitle'))).toBeInTheDocument();
  });

  it('rejects an unsupported file type with the import error', async () => {
    render(<DataLabRoute />);
    const input = screen.getByTestId('datalab-file-input');

    fireEvent.change(input, {
      target: { files: [new File(['binary'], 'photo.png', { type: 'image/png' })] },
    });

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(fmt('importFailed')));
  });

  it('rejects a file above the size limit before reading it', async () => {
    render(<DataLabRoute />);
    const input = screen.getByTestId('datalab-file-input');
    const file = csvFile('huge.csv');
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 + 1 });

    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByRole('alert')).toHaveTextContent(fmt('importFailed'));
    expect(file.text).not.toHaveBeenCalled();
    expect(screen.getByText(fmt('emptyTitle'))).toBeInTheDocument();
  });

  it('rejects a table above the row limit', async () => {
    render(<DataLabRoute />);
    const input = screen.getByTestId('datalab-file-input');
    const rows = Array.from({ length: 5001 }, (_, index) => `r${index},${index}`).join('\n');
    fireEvent.change(input, {
      target: { files: [csvFile('wide.csv', `name,value\n${rows}\n`)] },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(fmt('importFailed'));
    expect(screen.getByText(fmt('emptyTitle'))).toBeInTheDocument();
  });

  it('loads a read-only shared view from the share query', async () => {
    window.history.replaceState({}, '', '/data-lab?share=shared-token');
    const shared = jest.spyOn(dataService, 'getSharedDataLabDashboard').mockResolvedValue({
      id: 'view-1',
      name: 'Shared sales',
      table: {
        columns: [
          { key: 'name', label: 'Name', type: 'string' },
          { key: 'value', label: 'Value', type: 'number' },
        ],
        rows: [{ name: 'A', value: 1 }],
      },
      filters: [],
      derived: [],
      chartKind: 'bar',
      sharedAt: null,
      mode: 'live',
    });
    try {
      render(<DataLabRoute />);

      expect(await screen.findByText(fmt('tableCaption'))).toBeInTheDocument();
      expect(shared).toHaveBeenCalledWith('shared-token');
      expect(
        screen.getByRole('img', { name: fmt('chartAria', { 0: fmt('chartBar') }) }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('datalab-import-shared-view'));
      expect(screen.getByRole('textbox', { name: fmt('saveViewName') })).toHaveValue(
        'Shared sales',
      );
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('shows the import error when a shared view cannot be loaded', async () => {
    window.history.replaceState({}, '', '/data-lab?share=missing-token');
    jest.spyOn(dataService, 'getSharedDataLabDashboard').mockRejectedValue(new Error('404'));
    try {
      render(<DataLabRoute />);

      expect(await screen.findByRole('alert')).toHaveTextContent(fmt('importFailed'));
      expect(screen.getByText(fmt('emptyTitle'))).toBeInTheDocument();
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });
});
