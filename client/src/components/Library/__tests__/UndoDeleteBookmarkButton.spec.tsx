import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import UndoDeleteBookmarkButton from '../UndoDeleteBookmarkButton';

const mockMutateAsync = jest.fn();
const mockShowToast = jest.fn();
const mockLocalize = (key: string) => key;

jest.mock('~/data-provider', () => ({
  useDeleteConversationTagMutation: () => ({ mutateAsync: mockMutateAsync, isLoading: false }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => mockLocalize,
}));

jest.mock('~/common', () => ({
  NotificationSeverity: { SUCCESS: 'success', ERROR: 'error' },
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

describe('UndoDeleteBookmarkButton', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockMutateAsync.mockReset().mockResolvedValue({});
    mockShowToast.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('defers deletion and restores the bookmark on undo', () => {
    render(<UndoDeleteBookmarkButton bookmark="Work" />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_bookmarks_delete' }));
    expect(screen.getByTestId('bookmark-undo-toast')).toBeInTheDocument();
    expect(mockMutateAsync).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('bookmark-undo-toast-undo'));
    expect(screen.queryByTestId('bookmark-undo-toast')).not.toBeInTheDocument();
    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith({ message: 'com_ui_bookmarks_restored' });
  });

  it('commits deletion after the undo window closes', async () => {
    render(<UndoDeleteBookmarkButton bookmark="Work" />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_bookmarks_delete' }));
    await act(async () => {
      jest.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(mockMutateAsync).toHaveBeenCalledWith('Work');
  });

  it('commits immediately when the toast is dismissed', () => {
    render(<UndoDeleteBookmarkButton bookmark="Work" />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_bookmarks_delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_close' }));
    expect(mockMutateAsync).toHaveBeenCalledWith('Work');
  });
});
