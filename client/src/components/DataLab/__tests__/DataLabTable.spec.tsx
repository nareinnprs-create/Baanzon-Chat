import { render, screen, within, fireEvent } from '@testing-library/react';
import type { TOptions } from 'i18next';
import type { DataTable } from '../types';
import { DATA_LAB_LABELS } from '../labels';
import DataLabTable from '../DataLabTable';
import i18n from '~/locales/i18n';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    jest.requireActual('~/locales/i18n').default.t(key, options),
}));
jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(DATA_LAB_LABELS).map(([name, key]) => [name, t(key)]),
) as Record<keyof typeof DATA_LAB_LABELS, string>;
const fmt = (name: keyof typeof DATA_LAB_LABELS, values?: TOptions) =>
  t(DATA_LAB_LABELS[name], values);

const table: DataTable = {
  columns: [
    { key: 'name', label: 'Name', type: 'string' },
    { key: 'score', label: 'Score', type: 'number' },
  ],
  rows: [
    { name: 'b', score: 2 },
    { name: 'a', score: 10 },
    { name: 'c', score: 1 },
  ],
};

function cellValues(columnIndex: number): Array<string | null> {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[columnIndex].textContent);
}

describe('DataLabTable', () => {
  it('renders every row in source order when unsorted', () => {
    render(<DataLabTable table={table} sort={null} onSortChange={() => {}} />);

    expect(cellValues(0)).toEqual(['b', 'a', 'c']);
  });

  it('orders rows by the active sort', () => {
    render(
      <DataLabTable
        table={table}
        sort={{ key: 'score', direction: 'asc' }}
        onSortChange={() => {}}
      />,
    );

    expect(cellValues(0)).toEqual(['c', 'b', 'a']);
    expect(screen.getAllByRole('columnheader')[1]).toHaveAttribute('aria-sort', 'ascending');
  });

  it('requests the next sort state when a header is clicked', () => {
    const onSortChange = jest.fn();
    render(<DataLabTable table={table} sort={null} onSortChange={onSortChange} />);

    fireEvent.click(screen.getByRole('button', { name: fmt('sortBy', { 0: 'Score' }) }));

    expect(onSortChange).toHaveBeenCalledWith({ key: 'score', direction: 'asc' });
  });

  it('cycles an active column from ascending to descending', () => {
    const onSortChange = jest.fn();
    render(
      <DataLabTable
        table={table}
        sort={{ key: 'score', direction: 'asc' }}
        onSortChange={onSortChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: fmt('sortBy', { 0: 'Score' }) }));

    expect(onSortChange).toHaveBeenCalledWith({ key: 'score', direction: 'desc' });
  });

  it('shows an empty state when there are no rows', () => {
    render(
      <DataLabTable
        table={{ columns: table.columns, rows: [] }}
        sort={null}
        onSortChange={() => {}}
      />,
    );

    expect(screen.getByText(L.tableEmpty)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a row and column summary with a sticky header', () => {
    render(<DataLabTable table={table} sort={null} onSortChange={() => {}} totalRowCount={5} />);

    expect(screen.getByTestId('datalab-table-summary')).toHaveTextContent(
      fmt('tableSummary', { 0: 3, 1: 5, 2: 2 }),
    );
    expect(screen.getAllByRole('columnheader')[0]).toHaveClass('sticky');
  });

  it('renders active filter chips with remove and clear actions', () => {
    const onRemoveFilter = jest.fn();
    const onClearFilters = jest.fn();
    render(
      <DataLabTable
        table={table}
        sort={null}
        onSortChange={() => {}}
        filters={[{ column: 'name', operator: 'contains', value: 'a' }]}
        onRemoveFilter={onRemoveFilter}
        onClearFilters={onClearFilters}
      />,
    );

    expect(screen.getByTestId('datalab-table-filters')).toHaveTextContent(
      `Name ${fmt('operatorContains')} a`,
    );
    fireEvent.click(screen.getByRole('button', { name: `${fmt('filterRemove')}: Name` }));
    expect(onRemoveFilter).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole('button', { name: fmt('filterClear') }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });

  it('resizes a column from the keyboard and clamps at the minimum width', () => {
    render(<DataLabTable table={table} sort={null} onSortChange={() => {}} />);
    const handle = within(screen.getAllByRole('columnheader')[0]).getByRole('separator');
    const nameColumn = document.querySelectorAll('colgroup col')[0] as HTMLElement;

    expect(nameColumn.style.width).toBe('160px');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(nameColumn.style.width).toBe('176px');
    for (let step = 0; step < 10; step += 1) {
      fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    }
    expect(nameColumn.style.width).toBe('80px');
  });
});
