import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import FilesRoute from '../FilesRoute';

const mockUseFilePreview = jest.fn();
const mockUseFileDownload = jest.fn();

jest.mock('~/data-provider', () => ({
  useFilePreview: (...args: unknown[]) => mockUseFilePreview(...args),
  useFileDownload: (...args: unknown[]) => mockUseFileDownload(...args),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <FilesRoute />
    </MemoryRouter>,
  );
}

describe('FilesRoute', () => {
  beforeEach(() => {
    mockUseFilePreview.mockReturnValue({
      data: { status: 'ready', file_id: 'file-1', text: 'Budget notes' },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
    mockUseFileDownload.mockReturnValue({
      isFetching: false,
      isError: false,
      refetch: jest.fn(),
    });
  });

  it('renders the authenticated file preview for a fileId hit', () => {
    renderRoute('/files?fileId=file-1');

    expect(screen.getByText('Budget notes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_download' })).toBeInTheDocument();
    expect(mockUseFilePreview).toHaveBeenCalledWith('file-1');
    expect(mockUseFileDownload).toHaveBeenCalledWith('user-1', 'file-1');
  });

  it('shows an empty state when fileId is missing', () => {
    renderRoute('/files');

    expect(screen.getByText('com_ui_no_data')).toBeInTheDocument();
    expect(mockUseFilePreview).toHaveBeenCalledWith(undefined);
  });

  it('shows a preview unavailable message for files without extracted text', () => {
    mockUseFilePreview.mockReturnValue({
      data: { status: 'ready', file_id: 'file-1' },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
    renderRoute('/files?fileId=file-1');

    expect(screen.getByText('com_ui_preview_unavailable')).toBeInTheDocument();
  });
});
