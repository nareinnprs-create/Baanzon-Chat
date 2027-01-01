import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import FilesRoute from '../FilesRoute';

const mockUseGetFiles = jest.fn();
const mockUseFilePreview = jest.fn();
const mockUseFileDownload = jest.fn();

jest.mock('~/data-provider', () => ({
  useGetFiles: (...args: unknown[]) => mockUseGetFiles(...args),
  useFilePreview: (...args: unknown[]) => mockUseFilePreview(...args),
  useFileDownload: (...args: unknown[]) => mockUseFileDownload(...args),
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    options?.index != null ? `${key}:${options.index}` : key,
}));

const files = [
  {
    file_id: 'file-1',
    filename: 'notes.txt',
    type: 'text/plain',
    bytes: 2048,
    updatedAt: '2026-12-01T10:00:00Z',
  },
];

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <FilesRoute />
    </MemoryRouter>,
  );
}

describe('FilesRoute', () => {
  beforeEach(() => {
    mockUseGetFiles.mockReturnValue({ data: files, isLoading: false, isError: false });
    mockUseFilePreview.mockReturnValue({
      data: { status: 'ready', text: 'hello world' },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
    mockUseFileDownload.mockReturnValue({
      refetch: jest.fn().mockResolvedValue({ data: 'blob:preview' }),
      isFetching: false,
      isError: false,
    });
  });

  it('lists the user files as links when no fileId is given', () => {
    renderRoute('/files');
    expect(screen.getByRole('link', { name: /notes\.txt/ })).toHaveAttribute(
      'href',
      '/files?fileId=file-1',
    );
  });

  it('shows filename, metadata and text preview for a fileId', () => {
    renderRoute('/files?fileId=file-1');
    expect(screen.getByRole('heading', { name: 'notes.txt' })).toBeInTheDocument();
    expect(screen.getByText(/text\/plain/)).toBeInTheDocument();
    expect(screen.getByText(/2\.0 KB/)).toBeInTheDocument();
    expect(screen.getByText('hello world')).toBeInTheDocument();
  });
});
