import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TOptions } from 'i18next';
import type { CanvasDocument, CanvasEditOperation, CanvasSelection } from '../types';
import type { CanvasEditorProps } from '../CanvasEditor';
import type { EditSelectionFn } from '../api';
import CanvasEditor from '../CanvasEditor';
import { CANVAS_LABELS } from '../labels';
import i18n from '~/locales/i18n';

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(CANVAS_LABELS).map(([name, key]) => [name, t(key)]),
) as Record<keyof typeof CANVAS_LABELS, string>;
const blockName = (index: number) => t(CANVAS_LABELS.blockLabel, { index });

function makeDocument(): CanvasDocument {
  return {
    id: 'document-1',
    title: 'Doc',
    blocks: [{ id: 'block-1', kind: 'paragraph', text: 'Hello world' }],
  };
}

function _makeTwoBlockDocument(): CanvasDocument {
  return {
    id: 'document-1',
    title: 'Doc',
    blocks: [
      { id: 'block-1', kind: 'paragraph', text: 'First' },
      { id: 'block-2', kind: 'paragraph', text: 'Second' },
    ],
  };
}

const selection: CanvasSelection = { blockId: 'block-1', start: 0, end: 5, text: 'Hello' };

function renderEditor(
  editSelection: EditSelectionFn,
  current: CanvasSelection | null = null,
  extra: Partial<CanvasEditorProps> = {},
) {
  const handlers = {
    onTitleChange: jest.fn(),
    onBlockTextChange: jest.fn(),
    onSelectionChange: jest.fn(),
    onOperations: jest.fn(),
  };
  render(
    <CanvasEditor
      document={makeDocument()}
      selection={current}
      editSelection={editSelection}
      {...handlers}
      {...extra}
    />,
  );
  return handlers;
}

describe('CanvasEditor', () => {
  it('reports the selected range from a block textarea', () => {
    const handlers = renderEditor(jest.fn());
    const textarea = screen.getByLabelText(blockName(1));
    (textarea as HTMLTextAreaElement).setSelectionRange(0, 5);
    fireEvent.select(textarea);
    expect(handlers.onSelectionChange).toHaveBeenCalledWith(selection);
  });

  it('reports block text changes', () => {
    const handlers = renderEditor(jest.fn());
    fireEvent.change(screen.getByLabelText(blockName(1)), { target: { value: 'Changed' } });
    expect(handlers.onBlockTextChange).toHaveBeenCalledWith('block-1', 'Changed');
  });

  it('hides the inline AI edit affordance without a selection', () => {
    renderEditor(jest.fn());
    expect(screen.queryByRole('group', { name: L.aiEdit })).not.toBeInTheDocument();
  });

  it('runs the injected edit and forwards the returned operations', async () => {
    const operations: CanvasEditOperation[] = [
      { type: 'replace_selection', blockId: 'block-1', start: 0, end: 5, text: 'Goodbye' },
    ];
    const editSelection = jest.fn(async () => operations);
    const handlers = renderEditor(editSelection, selection);

    fireEvent.change(screen.getByLabelText(L.aiEditInstructionLabel), {
      target: { value: 'uppercase' },
    });
    fireEvent.click(screen.getByRole('button', { name: L.aiEditApply }));

    await waitFor(() => expect(handlers.onOperations).toHaveBeenCalledWith(operations));
    expect(editSelection).toHaveBeenCalledWith(selection, 'uppercase', expect.anything());
    await waitFor(() => expect(screen.getByLabelText(L.aiEditInstructionLabel)).toHaveValue(''));
  });

  it('surfaces a failed edit with an alert', async () => {
    const editSelection = jest.fn(async () => {
      throw new Error('Nope');
    });
    renderEditor(editSelection, selection);

    fireEvent.change(screen.getByLabelText(L.aiEditInstructionLabel), {
      target: { value: 'polish' },
    });
    fireEvent.click(screen.getByRole('button', { name: L.aiEditApply }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Nope');
  });

  it('shows the selected quote and fills the instruction from quick prompts', () => {
    renderEditor(jest.fn(), selection);

    expect(
      screen.getByText(t(CANVAS_LABELS.aiEditSelection, { quote: 'Hello' })),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.aiEditQuickShorter }));
    expect(screen.getByLabelText(L.aiEditInstructionLabel)).toHaveValue(L.aiEditQuickShorter);
  });

  it('offers a comment action for the current selection', () => {
    const onCommentSelection = jest.fn();
    renderEditor(jest.fn(), selection, { onCommentSelection });

    fireEvent.click(screen.getByRole('button', { name: L.commentSelection }));
    expect(onCommentSelection).toHaveBeenCalledTimes(1);
  });

  it('hides the title field when the workspace toolbar owns it', () => {
    renderEditor(jest.fn(), null, { showTitle: false });
    expect(screen.queryByLabelText(L.titleLabel)).not.toBeInTheDocument();
  });
});
