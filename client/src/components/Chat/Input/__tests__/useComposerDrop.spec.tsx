import { act, renderHook } from '@testing-library/react';
import type { ClipboardEvent, DragEvent } from 'react';
import useComposerDrop from '../useComposerDrop';

jest.setTimeout(30000);

const mockShowToast = jest.fn();
const mockRouteFiles = jest.fn();
const mockOpenModal = jest.fn();
const mockGetOptions = jest.fn();
let mockUploadOptions = {
  getOptions: mockGetOptions,
  isConfigResolved: true,
  isUnifiedMode: true,
  uploadsDisabled: false,
};

jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/Files/useUploadOptions', () => ({
  __esModule: true,
  default: () => mockUploadOptions,
}));

jest.mock('~/hooks/Files/useFileUploadRouter', () => ({
  __esModule: true,
  default: () => mockRouteFiles,
}));

jest.mock('~/Providers', () => ({
  useChatContext: () => ({ conversation: { endpoint: 'openAI' } }),
  useUploadModalContext: () => ({ openModal: mockOpenModal }),
}));

const file = () => new File(['hello'], 'cat.png', { type: 'image/png' });

const dragEvent = (files: File[], types: string[] = ['Files']) =>
  ({
    preventDefault: jest.fn(),
    stopPropagation: jest.fn(),
    dataTransfer: { types, files, dropEffect: '' },
  }) as unknown as DragEvent<HTMLElement>;

const pasteEvent = (files: File[], target?: Element) => {
  const event = {
    target: target ?? document.body,
    clipboardData: { files },
    preventDefault: jest.fn(),
  };
  return event as unknown as ClipboardEvent<HTMLElement>;
};

describe('useComposerDrop', () => {
  beforeEach(() => {
    mockUploadOptions = {
      getOptions: mockGetOptions,
      isConfigResolved: true,
      isUnifiedMode: true,
      uploadsDisabled: false,
    };
    mockGetOptions.mockReset();
    mockRouteFiles.mockReset();
    mockRouteFiles.mockResolvedValue(true);
  });

  it('shows the overlay while dragging files and hides it on leave', () => {
    const { result } = renderHook(() => useComposerDrop());
    expect(result.current.isDragging).toBe(false);

    act(() => {
      result.current.dropHandlers.onDragEnter(dragEvent([file()]));
    });
    expect(result.current.isDragging).toBe(true);

    act(() => {
      result.current.dropHandlers.onDragLeave(dragEvent([file()]));
    });
    expect(result.current.isDragging).toBe(false);
  });

  it('ignores drags that do not carry files', () => {
    const { result } = renderHook(() => useComposerDrop());
    const event = dragEvent([], ['text/plain']);

    act(() => {
      result.current.dropHandlers.onDragEnter(event);
    });

    expect(result.current.isDragging).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('routes dropped files through the unified upload path', () => {
    const { result } = renderHook(() => useComposerDrop());
    const dropped = file();
    const event = dragEvent([dropped]);

    act(() => {
      result.current.dropHandlers.onDragEnter(event);
    });
    act(() => {
      result.current.dropHandlers.onDrop(event);
    });

    expect(event.preventDefault).toHaveBeenCalled();
    expect(mockRouteFiles).toHaveBeenCalledWith([dropped]);
    expect(result.current.isDragging).toBe(false);
  });

  it('opens the destination chooser in legacy mode when several destinations exist', () => {
    mockUploadOptions = { ...mockUploadOptions, isUnifiedMode: false };
    mockGetOptions.mockReturnValue(['file_search', 'execute_code']);
    const { result } = renderHook(() => useComposerDrop());
    const dropped = file();

    act(() => {
      result.current.dropHandlers.onDrop(dragEvent([dropped]));
    });

    expect(mockOpenModal).toHaveBeenCalledWith([dropped]);
    expect(mockRouteFiles).not.toHaveBeenCalled();
  });

  it('reports a disabled upload instead of routing dropped files', () => {
    const { result } = renderHook(() => useComposerDrop({ disabled: true }));
    const event = dragEvent([file()]);

    act(() => {
      result.current.dropHandlers.onDragEnter(event);
    });
    act(() => {
      result.current.dropHandlers.onDrop(event);
    });

    expect(result.current.isDragging).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_attach_error_disabled', status: 'error' }),
    );
    expect(mockRouteFiles).not.toHaveBeenCalled();
  });

  it('attaches pasted files outside the textarea and leaves textarea paste alone', () => {
    const { result } = renderHook(() => useComposerDrop());
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);

    act(() => {
      result.current.handlePaste(pasteEvent([file()], textarea));
    });
    expect(mockRouteFiles).not.toHaveBeenCalled();

    act(() => {
      result.current.handlePaste(pasteEvent([file()]));
    });
    expect(mockRouteFiles).toHaveBeenCalledTimes(1);
    expect(mockRouteFiles.mock.calls[0][0][0].name).toMatch(/^clipboard_\d+_cat\.png$/);
    textarea.remove();
  });
});
