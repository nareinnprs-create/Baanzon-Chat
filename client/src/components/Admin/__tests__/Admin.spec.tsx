/* eslint-disable i18next/no-literal-string */
import '@testing-library/jest-dom/extend-expect';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import AdminEmptyState from '../AdminEmptyState';
import AdminDataTable from '../AdminDataTable';
import AdminToolbar from '../AdminToolbar';
import AdminLayout from '../AdminLayout';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const originalMatchMedia = window.matchMedia;

function setMobile(matches: boolean) {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }));
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

interface Row {
  id: string;
  name: string;
  role: string;
}

const rows: Row[] = [
  { id: '1', name: 'Ada', role: 'ADMIN' },
  { id: '2', name: 'Grace', role: 'USER' },
];

const columns = [
  { id: 'name', header: 'Name', cell: (row: Row) => row.name },
  { id: 'role', header: 'Role', cell: (row: Row) => row.role },
];

describe('AdminLayout', () => {
  it('renders the header, actions and children', () => {
    render(
      <AdminLayout title="Users" description="Manage accounts" actions={<button>Add</button>}>
        <p>Body</p>
      </AdminLayout>,
    );
    expect(screen.getByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByText('Manage accounts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    expect(screen.getByText('Body')).toBeInTheDocument();
  });

  it('renders a loading status instead of children', () => {
    render(
      <AdminLayout title="Users" isLoading>
        <p>Body</p>
      </AdminLayout>,
    );
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Users');
    expect(screen.queryByText('Body')).not.toBeInTheDocument();
  });

  it('renders an error alert with retry', () => {
    const onRetry = jest.fn();
    render(
      <AdminLayout title="Users" error="Could not load" onRetry={onRetry}>
        <p>Body</p>
      </AdminLayout>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders the provided empty state', () => {
    render(
      <AdminLayout title="Users" isEmpty empty={<AdminEmptyState description="Nothing here" />}>
        <p>Body</p>
      </AdminLayout>,
    );
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.queryByText('Body')).not.toBeInTheDocument();
  });
});

describe('AdminToolbar', () => {
  it('renders a labeled toolbar with children and actions', () => {
    render(
      <AdminToolbar ariaLabel="Filters" actions={<button>Refresh</button>}>
        <span>Search</span>
      </AdminToolbar>,
    );
    expect(screen.getByRole('toolbar', { name: 'Filters' })).toBeInTheDocument();
    expect(screen.getByText('Search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });
});

describe('AdminEmptyState', () => {
  it('renders title, description and action', () => {
    render(
      <AdminEmptyState
        title="No users"
        description="Invite someone"
        action={<button>Invite</button>}
      />,
    );
    expect(screen.getByText('No users')).toBeInTheDocument();
    expect(screen.getByText('Invite someone')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Invite' })).toBeInTheDocument();
  });
});

describe('AdminDataTable', () => {
  it('renders a desktop table with headers and cells', () => {
    setMobile(false);
    render(
      <AdminDataTable rows={rows} columns={columns} getRowId={(row) => row.id} ariaLabel="Users" />,
    );
    expect(screen.getByRole('table', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(screen.getByText('Grace')).toBeInTheDocument();
  });

  it('renders a mobile card fallback', () => {
    setMobile(true);
    render(
      <AdminDataTable rows={rows} columns={columns} getRowId={(row) => row.id} ariaLabel="Users" />,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Name');
    expect(items[0]).toHaveTextContent('Ada');
    expect(items[1]).toHaveTextContent('Grace');
  });

  it('supports a custom mobile card renderer', () => {
    setMobile(true);
    render(
      <AdminDataTable
        rows={rows}
        columns={columns}
        getRowId={(row) => row.id}
        renderMobileCard={(row) => <span>{`Card ${row.name}`}</span>}
      />,
    );
    expect(screen.getByText('Card Ada')).toBeInTheDocument();
    expect(screen.getByText('Card Grace')).toBeInTheDocument();
  });

  it('renders loading, error and empty states', () => {
    const onRetry = jest.fn();
    const { rerender } = render(
      <AdminDataTable rows={[]} columns={columns} getRowId={(row) => row.id} isLoading />,
    );
    expect(screen.getByRole('status')).toBeInTheDocument();

    rerender(
      <AdminDataTable
        rows={[]}
        columns={columns}
        getRowId={(row) => row.id}
        error="Failed"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Failed');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(onRetry).toHaveBeenCalled();

    rerender(
      <AdminDataTable
        rows={[]}
        columns={columns}
        getRowId={(row) => row.id}
        empty={<AdminEmptyState description="No rows" />}
      />,
    );
    expect(screen.getByText('No rows')).toBeInTheDocument();
  });

  it('paginates rows and reports offset changes', () => {
    const onOffsetChange = jest.fn();
    render(
      <AdminDataTable
        rows={rows}
        columns={columns}
        getRowId={(row) => row.id}
        pagination={{ offset: 0, limit: 2, total: 5, onOffsetChange }}
      />,
    );
    expect(screen.getByText('1–2 / 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_prev' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_next' }));
    expect(onOffsetChange).toHaveBeenCalledWith(2);
  });
});

describe('Admin shared wrapper', () => {
  it('keeps children rendered when not empty', () => {
    const children: ReactNode = <p>Content</p>;
    render(<AdminLayout title="Panel">{children}</AdminLayout>);
    expect(screen.getByText('Content')).toBeInTheDocument();
  });
});
