import copy from 'copy-to-clipboard';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import type { TOptions } from 'i18next';
import type { CanvasWorkspaceProps } from '../CanvasWorkspace';
import type { CanvasBlock, CanvasDocument } from '../types';
import type { EditSelectionFn } from '../api';
import CanvasWorkspace from '../CanvasWorkspace';
import { CANVAS_LABELS } from '../labels';
import i18n from '~/locales/i18n';

const mockSubmitReport = jest.fn();

jest.mock('copy-to-clipboard', () => jest.fn(() => true));

jest.mock('~/data-provider/Feedback', () => ({
  useCreateFeedbackReportMutation: () => ({ mutate: mockSubmitReport, isLoading: false }),
}));

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(CANVAS_LABELS).map(([name, key]) => [name, t(key)]),
) as Record<keyof typeof CANVAS_LABELS, string>;
const blockName = (index: number) => t(CANVAS_LABELS.blockLabel, { index });

function makeBlock(id: string, text: string): CanvasBlock {
  return { id, kind: 'paragraph', text };
}

function makeDocument(blocks: CanvasBlock[]): CanvasDocument {
  return { id: 'document-1', title: 'Doc', blocks };
}

const noopEdit: EditSelectionFn = jest.fn(async () => []);

function renderWorkspace(props: Partial<CanvasWorkspaceProps> = {}) {
  const store = createStore();
  return render(
    <JotaiProvider store={store}>
      <CanvasWorkspace editSelection={noopEdit} {...props} />
    </JotaiProvider>,
  );
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('CanvasWorkspace', () => {
  it('renders the empty state with a call to add the first block', () => {
    renderWorkspace();

    expect(screen.getByRole('heading', { name: L.featureTitle })).toBeInTheDocument();
    expect(screen.getByText(L.emptyTitle)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.addFirstBlock })).toBeInTheDocument();
    expect(screen.queryByLabelText(blockName(1))).not.toBeInTheDocument();
  });

  it('creates a document from the empty state', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: L.addFirstBlock }));
    expect(screen.getByLabelText(blockName(1))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.addBlock })).toBeInTheDocument();
  });

  it('shows a loading state while the injected loader is pending', () => {
    const gate = deferred<CanvasDocument>();
    renderWorkspace({ loadDocument: () => gate.promise });

    expect(screen.getByRole('status')).toHaveTextContent(L.loading);
    expect(screen.queryByLabelText(blockName(1))).not.toBeInTheDocument();
  });

  it('renders the editing state and reflects typed block text', () => {
    renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });

    const block = screen.getByLabelText(blockName(1));
    expect(block).toHaveValue('Hello');

    fireEvent.change(block, { target: { value: 'Hello world' } });
    expect(screen.getByLabelText(blockName(1))).toHaveValue('Hello world');

    fireEvent.click(screen.getByRole('button', { name: L.addBlock }));
    expect(screen.getByLabelText(blockName(2))).toBeInTheDocument();
  });

  it('enables undo after an edit and reverts it', () => {
    renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });

    expect(screen.getByRole('button', { name: L.undo })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(blockName(1)), { target: { value: 'Changed' } });
    expect(screen.getByRole('button', { name: L.undo })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: L.undo }));
    expect(screen.getByLabelText(blockName(1))).toHaveValue('Hello');
  });

  it('surfaces a load failure and recovers through retry', async () => {
    const loadDocument = jest
      .fn()
      .mockRejectedValueOnce(new Error('Broken'))
      .mockResolvedValueOnce(makeDocument([makeBlock('block-1', 'Recovered')]));

    renderWorkspace({ loadDocument });

    expect(await screen.findByRole('alert')).toHaveTextContent('Broken');
    fireEvent.click(screen.getByRole('button', { name: L.retry }));

    expect(await screen.findByLabelText(blockName(1))).toHaveValue('Recovered');
    expect(loadDocument).toHaveBeenCalledTimes(2);
  });

  it('switches to the comments tab and shows the composer', () => {
    renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });

    fireEvent.click(screen.getByRole('tab', { name: L.commentsTab }));
    expect(screen.getByLabelText(L.commentComposerLabel)).toBeInTheDocument();
  });

  it('reaches every tab with the arrow keys', () => {
    renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });
    const preview = screen.getByRole('tab', { name: L.previewTab });
    const comments = screen.getByRole('tab', { name: L.commentsTab });

    // Inactive tabs are tabIndex={-1}; without arrow handling they were
    // unreachable by keyboard.
    expect(comments).toHaveAttribute('tabindex', '-1');
    preview.focus();
    fireEvent.keyDown(preview, { key: 'ArrowRight' });
    expect(comments).toHaveFocus();
    expect(comments).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(comments, { key: 'End' });
    expect(screen.getByRole('tab', { name: L.versionsTab })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('tab', { name: L.versionsTab }), { key: 'Home' });
    expect(preview).toHaveFocus();
  });

  it('reports the canvas content from the header', async () => {
    renderWorkspace({
      document: makeDocument([makeBlock('block-1', 'Hello')]),
      conversationId: 'convo-1',
    });

    fireEvent.click(screen.getByRole('button', { name: t('com_ui_report_content') }));
    fireEvent.click(await screen.findByTestId('report-reason-spam'));
    fireEvent.click(screen.getByTestId('report-submit-button'));

    expect(mockSubmitReport).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'content_report',
        targetType: 'other',
        targetId: 'document-1',
        conversationId: 'convo-1',
        reason: 'spam',
        contentSnapshot: expect.stringContaining('Hello'),
      }),
      expect.anything(),
    );
  });

  it('persists the document, comments and versions under persistKey', () => {
    jest.useFakeTimers();
    localStorage.clear();
    renderWorkspace({
      document: makeDocument([makeBlock('block-1', 'Kept')]),
      persistKey: 'canvas-persist-test',
    });
    jest.advanceTimersByTime(300);

    const stored = JSON.parse(localStorage.getItem('canvas-persist-test') ?? '{}');
    expect(stored.version).toBe(1);
    expect(stored.document.blocks[0].text).toBe('Kept');
    jest.useRealTimers();
  });

  it('flushes the latest document when the workspace unmounts', () => {
    localStorage.clear();
    const { unmount } = renderWorkspace({
      document: makeDocument([makeBlock('block-1', 'Bye')]),
      persistKey: 'canvas-unmount-test',
    });

    // Navigation within the debounce window must not lose the last edit.
    unmount();

    const stored = JSON.parse(localStorage.getItem('canvas-unmount-test') ?? '{}');
    expect(stored.document.blocks[0].text).toBe('Bye');
  });

  it('edits the document title from the toolbar and tracks save status', () => {
    renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });

    const titleInput = screen.getByLabelText(L.titleLabel);
    expect(titleInput).toHaveValue('Doc');
    expect(screen.getByText(L.savedStatus)).toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: 'Renamed' } });
    expect(titleInput).toHaveValue('Renamed');
    expect(screen.getByText(L.unsavedChanges)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.createVersion }));
    expect(screen.getByText(L.savedStatus)).toBeInTheDocument();
  });

  it('notifies the host after saving a version so it can be persisted', () => {
    const onCreateVersion = jest.fn();
    const document = makeDocument([makeBlock('block-1', 'Hello')]);
    renderWorkspace({ document, onCreateVersion });

    fireEvent.click(screen.getByRole('button', { name: L.createVersion }));

    expect(onCreateVersion).toHaveBeenCalledWith({
      label: t(CANVAS_LABELS.versionLabel, { number: 1 }),
      document,
    });
  });

  it('links the saved version to the remote revision returned by the host', async () => {
    const onCreateVersion = jest.fn().mockResolvedValue(4);
    const document = makeDocument([makeBlock('block-1', 'Hello')]);
    renderWorkspace({ document, onCreateVersion });

    fireEvent.click(screen.getByRole('button', { name: L.createVersion }));
    await waitFor(() => expect(onCreateVersion).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    expect(screen.getByText(t(CANVAS_LABELS.versionLabel, { number: 1 }))).toBeInTheDocument();
  });

  it('restores through the backend hook when a version has a remote revision', async () => {
    const onRestoreVersion = jest.fn().mockResolvedValue(undefined);
    const version = {
      id: 'version-1',
      label: 'First',
      createdAt: '2026-01-01T00:00:00.000Z',
      document: makeDocument([makeBlock('block-1', 'Old')]),
      remoteVersion: 1,
    };
    renderWorkspace({
      document: makeDocument([makeBlock('block-1', 'Current')]),
      initialVersions: [version],
      onRestoreVersion,
    });

    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    fireEvent.click(screen.getByRole('button', { name: L.restoreVersion }));

    await waitFor(() => expect(onRestoreVersion).toHaveBeenCalledWith(version));
    expect(await screen.findByDisplayValue('Old')).toBeInTheDocument();
  });

  it('deletes a remote version through the backend hook before dropping the local copy', async () => {
    const onDeleteVersion = jest.fn().mockResolvedValue(undefined);
    const version = {
      id: 'version-1',
      label: 'Remote first',
      createdAt: '2026-01-01T00:00:00.000Z',
      document: makeDocument([makeBlock('block-1', 'Old')]),
      remoteVersion: 1,
    };
    renderWorkspace({
      document: makeDocument([makeBlock('block-1', 'Current')]),
      initialVersions: [version],
      onDeleteVersion,
    });

    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    expect(screen.getByText('Remote first')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: L.deleteVersion }));

    await waitFor(() => expect(onDeleteVersion).toHaveBeenCalledWith(version));
    await waitFor(() => expect(screen.queryByText('Remote first')).not.toBeInTheDocument());
    expect(screen.getByText(L.versionDeleted)).toBeInTheDocument();
  });

  it('keeps the local version and announces an error when backend delete fails', async () => {
    const onDeleteVersion = jest.fn().mockRejectedValue(new Error('offline'));
    const version = {
      id: 'version-1',
      label: 'Remote first',
      createdAt: '2026-01-01T00:00:00.000Z',
      document: makeDocument([makeBlock('block-1', 'Old')]),
      remoteVersion: 1,
    };
    renderWorkspace({
      document: makeDocument([makeBlock('block-1', 'Current')]),
      initialVersions: [version],
      onDeleteVersion,
    });

    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    fireEvent.click(screen.getByRole('button', { name: L.deleteVersion }));

    await waitFor(() => expect(onDeleteVersion).toHaveBeenCalledWith(version));
    expect(await screen.findByText(L.versionDeleteFailed)).toBeInTheDocument();
    expect(screen.getByText('Remote first')).toBeInTheDocument();
  });

  it('deletes a local-only version without calling the backend hook', async () => {
    const onDeleteVersion = jest.fn().mockResolvedValue(undefined);
    const version = {
      id: 'version-1',
      label: 'Local only',
      createdAt: '2026-01-01T00:00:00.000Z',
      document: makeDocument([makeBlock('block-1', 'Old')]),
    };
    renderWorkspace({
      document: makeDocument([makeBlock('block-1', 'Current')]),
      initialVersions: [version],
      onDeleteVersion,
    });

    fireEvent.click(screen.getByRole('tab', { name: L.versionsTab }));
    fireEvent.click(screen.getByRole('button', { name: L.deleteVersion }));

    await waitFor(() => expect(screen.queryByText('Local only')).not.toBeInTheDocument());
    expect(onDeleteVersion).not.toHaveBeenCalled();
    expect(screen.getByText(L.versionDeleted)).toBeInTheDocument();
  });

  it('uses the backend export hook and falls back to local markdown when it fails', async () => {
    const createObjectURL = jest.fn(() => 'blob:canvas');
    const revokeObjectURL = jest.fn();
    const originalCreate = Object.getOwnPropertyDescriptor(window.URL, 'createObjectURL');
    const originalRevoke = Object.getOwnPropertyDescriptor(window.URL, 'revokeObjectURL');
    Object.defineProperty(window.URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(window.URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    const anchorClick = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const onExportDocument = jest
      .fn()
      .mockResolvedValueOnce({ content: '# Server export', filename: 'server.md' })
      .mockRejectedValueOnce(new Error('offline'));

    try {
      renderWorkspace({
        document: makeDocument([makeBlock('block-1', 'Hello')]),
        onExportDocument,
      });
      fireEvent.click(screen.getByRole('button', { name: L.exportDocument }));
      await waitFor(() => expect(onExportDocument).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(anchorClick).toHaveBeenCalledTimes(1));

      fireEvent.click(screen.getByRole('button', { name: L.exportDocument }));
      await waitFor(() => expect(onExportDocument).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(anchorClick).toHaveBeenCalledTimes(2));
    } finally {
      anchorClick.mockRestore();
      if (originalCreate) {
        Object.defineProperty(window.URL, 'createObjectURL', originalCreate);
      } else {
        Reflect.deleteProperty(window.URL, 'createObjectURL');
      }
      if (originalRevoke) {
        Object.defineProperty(window.URL, 'revokeObjectURL', originalRevoke);
      } else {
        Reflect.deleteProperty(window.URL, 'revokeObjectURL');
      }
    }
  });

  it('switches the side panel from the toolbar and hides it in focus mode', () => {
    renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });

    fireEvent.click(screen.getByRole('button', { name: L.commentsTab }));
    expect(screen.getByLabelText(L.commentComposerLabel)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.versionsTab }));
    expect(screen.getByText(L.versionsEmptyTitle)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.hidePanel }));
    expect(screen.queryByRole('tab', { name: L.previewTab })).not.toBeInTheDocument();
    expect(screen.getByLabelText(blockName(1))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.showPanel }));
    expect(screen.getByRole('tab', { name: L.previewTab })).toBeInTheDocument();
  });

  it('opens the comments panel anchored to the editor selection', () => {
    renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello world')]) });

    const block = screen.getByLabelText(blockName(1)) as HTMLTextAreaElement;
    block.setSelectionRange(0, 5);
    fireEvent.select(block);
    expect(screen.getByRole('group', { name: L.aiEdit })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.commentSelection }));
    expect(screen.getByLabelText(L.commentComposerLabel)).toBeInTheDocument();
    expect(screen.getByText(t(L.commentAnchored, { quote: 'Hello' }))).toBeInTheDocument();
  });

  it('exports the document as markdown from the toolbar', () => {
    const createObjectURL = jest.fn(() => 'blob:canvas');
    const revokeObjectURL = jest.fn();
    const originalCreate = Object.getOwnPropertyDescriptor(window.URL, 'createObjectURL');
    const originalRevoke = Object.getOwnPropertyDescriptor(window.URL, 'revokeObjectURL');
    Object.defineProperty(window.URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(window.URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    const anchorClick = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    try {
      renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });
      fireEvent.click(screen.getByRole('button', { name: L.exportDocument }));

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:canvas');
      expect(anchorClick).toHaveBeenCalledTimes(1);
      expect(screen.getByText(L.exported)).toBeInTheDocument();
    } finally {
      anchorClick.mockRestore();
      if (originalCreate) {
        Object.defineProperty(window.URL, 'createObjectURL', originalCreate);
      } else {
        Reflect.deleteProperty(window.URL, 'createObjectURL');
      }
      if (originalRevoke) {
        Object.defineProperty(window.URL, 'revokeObjectURL', originalRevoke);
      } else {
        Reflect.deleteProperty(window.URL, 'revokeObjectURL');
      }
    }
  });

  it('shares the document by copying markdown when Web Share is unavailable', async () => {
    const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share');
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });

    try {
      renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });
      fireEvent.click(screen.getByRole('button', { name: L.shareDocument }));

      await waitFor(() => expect(copy).toHaveBeenCalledWith(expect.stringContaining('# Doc')));
      expect(screen.getByText(L.shareCopied)).toBeInTheDocument();
    } finally {
      if (originalShare) {
        Object.defineProperty(navigator, 'share', originalShare);
      } else {
        Reflect.deleteProperty(navigator, 'share');
      }
    }
  });

  it('toggles fullscreen from the toolbar', async () => {
    const originalEnabled = Object.getOwnPropertyDescriptor(document, 'fullscreenEnabled');
    const originalElement = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
    const originalExit = Object.getOwnPropertyDescriptor(document, 'exitFullscreen');
    const originalRequest = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'requestFullscreen',
    );
    let fullscreenElement: Element | null = null;
    const requestFullscreen = jest.fn(() => {
      fullscreenElement = document.querySelector('section')?.parentElement ?? null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });
    const exitFullscreen = jest.fn(() => {
      fullscreenElement = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });

    try {
      renderWorkspace({ document: makeDocument([makeBlock('block-1', 'Hello')]) });

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: L.enterFullscreen }));
      });
      expect(requestFullscreen).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: L.exitFullscreen })).toBeInTheDocument();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: L.exitFullscreen }));
      });
      expect(exitFullscreen).toHaveBeenCalledTimes(1);
    } finally {
      if (originalEnabled) {
        Object.defineProperty(document, 'fullscreenEnabled', originalEnabled);
      } else {
        Reflect.deleteProperty(document, 'fullscreenEnabled');
      }
      if (originalElement) {
        Object.defineProperty(document, 'fullscreenElement', originalElement);
      } else {
        Reflect.deleteProperty(document, 'fullscreenElement');
      }
      if (originalExit) {
        Object.defineProperty(document, 'exitFullscreen', originalExit);
      } else {
        Reflect.deleteProperty(document, 'exitFullscreen');
      }
      if (originalRequest) {
        Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', originalRequest);
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen');
      }
    }
  });
});
