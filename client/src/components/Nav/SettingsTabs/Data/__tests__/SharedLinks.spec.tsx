import React from 'react';
import { RecoilRoot } from 'recoil';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import SharedLinks from '../SharedLinks';

const mockRefetch = jest.fn();
const mockDeleteMutateAsync = jest.fn();
const mockUpdateMutateAsync = jest.fn();
const mockShowToast = jest.fn();
let _mockDeleteOptions: { onSuccess?: () => Promise<void>; onError?: (error: unknown) => void } =
  {};
let mockUpdateOptions: { onSuccess?: () => Promise<void>; onError?: (error: unknown) => void } = {};
let mockLinks = [
  {
    _id: 'link-db-1',
    shareId: 'share-1',
    title: 'Chat A',
    createdAt: '2026-01-01T00:00:00.000Z',
    conversationId: 'convo-1',
    viewCount: 3,
    passwordProtected: true,
    public: true,
    publicAccessRoleId: 'sharedLink_viewer',
    expiredAt: null as string | null,
  },
];

jest.mock('~/components/Sharing/GenericGrantAccessDialog', () => ({
  __esModule: true,
  default: ({
    children,
    resourceDbId,
    resourceType,
  }: {
    children?: React.ReactNode;
    resourceDbId?: string;
    resourceType?: string;
  }) => <div data-testid={`grant-dialog-${resourceType}-${resourceDbId}`}>{children}</div>,
}));

jest.mock('~/data-provider', () => ({
  useSharedLinksQuery: () => ({
    data: { pages: [{ links: mockLinks, hasNextPage: false }] },
    fetchNextPage: jest.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    refetch: mockRefetch,
    isLoading: false,
    isFetching: false,
  }),
  useDeleteSharedLinkMutation: (options: typeof _mockDeleteOptions) => {
    _mockDeleteOptions = options ?? {};
    return { mutateAsync: mockDeleteMutateAsync, isLoading: false };
  },
  useUpdateSharedLinkMutation: (options: typeof mockUpdateOptions) => {
    mockUpdateOptions = options ?? {};
    return { mutateAsync: mockUpdateMutateAsync, isLoading: false };
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils', () => ({
  formatDate: (value: string) => value,
}));

jest.mock('~/common', () => ({
  ...jest.requireActual('~/common'),
  NotificationSeverity: { SUCCESS: 'success', ERROR: 'error', WARNING: 'warning' },
}));

jest.mock('@librechat/client', () => {
  const actual = jest.requireActual('@librechat/client');
  return {
    ...actual,
    useToastContext: () => ({ showToast: mockShowToast }),
    VirtualizedDataTable: ({
      columns,
      data,
    }: {
      columns: Array<{
        id?: string;
        accessorKey?: string;
        header?: React.ReactNode;
        cell?: (ctx: { row: { original: Record<string, unknown> } }) => React.ReactNode;
      }>;
      data: Array<Record<string, unknown>>;
    }) => (
      <div data-testid="shared-links-table">
        {data.map((row) => (
          <div key={String(row.shareId)} data-testid={`shared-link-row-${row.shareId}`}>
            {columns.map((column) => (
              <div key={column.id ?? column.accessorKey}>
                {column.cell ? column.cell({ row: { original: row } }) : null}
              </div>
            ))}
          </div>
        ))}
      </div>
    ),
  };
});

function renderSharedLinks() {
  return render(
    <MemoryRouter>
      <RecoilRoot>
        <SharedLinks />
      </RecoilRoot>
    </MemoryRouter>,
  );
}

async function openManager() {
  fireEvent.click(screen.getByRole('button', { name: 'com_nav_shared_links' }));
  return screen.findByTestId('shared-link-row-share-1');
}

describe('SharedLinks manager', () => {
  beforeEach(() => {
    mockLinks = [
      {
        _id: 'link-db-1',
        shareId: 'share-1',
        title: 'Chat A',
        createdAt: '2026-01-01T00:00:00.000Z',
        conversationId: 'convo-1',
        viewCount: 3,
        passwordProtected: true,
        public: true,
        publicAccessRoleId: 'sharedLink_viewer',
        expiredAt: null,
      },
    ];
    mockRefetch.mockReset().mockResolvedValue(undefined);
    mockDeleteMutateAsync.mockReset().mockResolvedValue({});
    mockUpdateMutateAsync.mockReset().mockResolvedValue({});
    mockShowToast.mockReset();
    _mockDeleteOptions = {};
    mockUpdateOptions = {};
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('exposes per-link access management when the list returns the link _id', async () => {
    renderSharedLinks();
    await openManager();
    expect(screen.getByTestId('grant-dialog-sharedLink-link-db-1')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'com_ui_shared_link_manage_access' }),
    ).toBeInTheDocument();
  });

  it('edits expiry and password through the update mutation', async () => {
    renderSharedLinks();
    await openManager();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_shared_link_edit' }));
    fireEvent.change(screen.getByLabelText('com_ui_share_expiry'), { target: { value: '24' } });
    fireEvent.change(screen.getByLabelText('com_ui_shared_link_password'), {
      target: { value: 'secret-pass' },
    });
    fireEvent.click(screen.getByTestId('shared-link-edit-save'));
    await waitFor(() =>
      expect(mockUpdateMutateAsync).toHaveBeenCalledWith({
        shareId: 'share-1',
        expiresInHours: 24,
        password: 'secret-pass',
      }),
    );
    await mockUpdateOptions.onSuccess?.();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_shared_link_updated',
      severity: 'success',
    });
  });

  it('removes a password and clears expiry from the edit dialog', async () => {
    renderSharedLinks();
    await openManager();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_shared_link_edit' }));
    fireEvent.change(screen.getByLabelText('com_ui_share_expiry'), { target: { value: 'never' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'com_ui_shared_link_password_remove' }));
    fireEvent.click(screen.getByTestId('shared-link-edit-save'));
    await waitFor(() =>
      expect(mockUpdateMutateAsync).toHaveBeenCalledWith({
        shareId: 'share-1',
        expiresInHours: null,
        password: null,
      }),
    );
  });

  it('defers deletion behind an undo toast and restores the link on undo', async () => {
    renderSharedLinks();
    await openManager();
    jest.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete_shared_link' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));

    expect(screen.getByTestId('shared-link-undo-toast')).toBeInTheDocument();
    expect(screen.queryByTestId('shared-link-row-share-1')).not.toBeInTheDocument();
    expect(mockDeleteMutateAsync).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('shared-link-undo-toast-undo'));
    expect(screen.queryByTestId('shared-link-undo-toast')).not.toBeInTheDocument();
    expect(screen.getByTestId('shared-link-row-share-1')).toBeInTheDocument();
    expect(mockDeleteMutateAsync).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_shared_link_restored',
      severity: 'success',
    });
  });

  it('commits deletion after the undo window closes', async () => {
    renderSharedLinks();
    await openManager();
    jest.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete_shared_link' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(mockDeleteMutateAsync).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(mockDeleteMutateAsync).toHaveBeenCalledWith({ shareId: 'share-1' });
  });
});
