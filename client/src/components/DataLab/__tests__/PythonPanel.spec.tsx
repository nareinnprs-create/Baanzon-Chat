import { dataService } from 'librechat-data-provider';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TOptions } from 'i18next';
import type { DataTable } from '../types';
import { DATA_LAB_LABELS } from '../labels';
import PythonPanel from '../PythonPanel';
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

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(DATA_LAB_LABELS).map(([name, key]) => [name, t(key)]),
) as Record<keyof typeof DATA_LAB_LABELS, string>;

const table: DataTable = {
  columns: [{ key: 'name', label: 'Name', type: 'string' }],
  rows: [{ name: 'A' }],
};

describe('PythonPanel', () => {
  it('disables running until a snippet is entered and shows stdout/stderr on success', async () => {
    const run = jest.spyOn(dataService, 'runDataLabPython').mockResolvedValue({
      ok: true,
      stdout: '1',
      stderr: 'warn',
      exitCode: 0,
      timedOut: false,
      truncated: false,
    });
    render(<PythonPanel table={table} />);

    expect(screen.getByTestId('datalab-python-empty-state')).toHaveTextContent(L.pythonEmptyState);
    const button = screen.getByTestId('datalab-python-run');
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByTestId('datalab-python-code'), {
      target: { value: 'print(len(ROWS))' },
    });
    fireEvent.click(button);

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run).toHaveBeenCalledWith({
      code: 'print(len(ROWS))',
      table: { columns: table.columns, rows: table.rows },
    });
    const output = await screen.findByTestId('datalab-python-output');
    expect(output).toHaveTextContent('1');
    expect(output).toHaveTextContent('warn');
  });

  it('shows the localized NOT_CONFIGURED message', async () => {
    jest.spyOn(dataService, 'runDataLabPython').mockRejectedValue({
      response: { data: { code: 'NOT_CONFIGURED', error: 'not configured' } },
    });
    render(<PythonPanel table={table} />);

    fireEvent.change(screen.getByTestId('datalab-python-code'), {
      target: { value: 'print(1)' },
    });
    fireEvent.click(screen.getByTestId('datalab-python-run'));

    expect(await screen.findByText(L.pythonNotConfigured)).toBeInTheDocument();
  });

  it('surfaces execution errors and empty output states', async () => {
    jest
      .spyOn(dataService, 'runDataLabPython')
      .mockRejectedValueOnce({ response: { data: { error: 'sandbox down' } } })
      .mockResolvedValueOnce({
        ok: true,
        stdout: '',
        stderr: '',
        exitCode: 0,
        timedOut: false,
        truncated: false,
      });
    render(<PythonPanel table={table} />);

    fireEvent.change(screen.getByTestId('datalab-python-code'), {
      target: { value: 'print(1)' },
    });
    fireEvent.click(screen.getByTestId('datalab-python-run'));
    expect(await screen.findByText('sandbox down')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('datalab-python-run'));
    expect(await screen.findByText(L.pythonEmptyOutput)).toBeInTheDocument();
  });
});
