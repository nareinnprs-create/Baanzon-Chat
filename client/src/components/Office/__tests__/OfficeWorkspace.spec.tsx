import { Provider } from 'jotai';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type {
  OfficeContent,
  OfficeDocument,
  OfficeDocumentKind,
  OfficeDocumentSummary,
} from '../types';
import type { OfficeApi } from '../api';
import {
  countDocumentItems,
  defaultTitleForKind,
  normalizeContentForKind,
  normalizeOfficeDocument,
} from '../model';
import { OFFICE_LABELS as L, OFFICE_MESSAGES } from '../labels';
import OfficeWorkspace from '../OfficeWorkspace';

jest.setTimeout(30000);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    jest.requireActual('~/locales/i18n').default.t(key, options),
}));
jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

function msg(key: string, values?: Record<string, string | number>): string {
  let text = OFFICE_MESSAGES[key] ?? key;
  if (values) {
    for (const [name, value] of Object.entries(values)) {
      text = text.replace(new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`, 'g'), String(value));
    }
  }
  return text;
}

function summaryOf(doc: OfficeDocument): OfficeDocumentSummary {
  return {
    id: doc.id,
    kind: doc.kind,
    title: doc.title,
    itemCount: countDocumentItems(doc.kind, doc.content),
    lastExportedAt: doc.lastExportedAt,
    lastExportFormat: doc.lastExportFormat,
    exportCount: doc.exportCount,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function createFakeApi() {
  const docs = new Map<string, OfficeDocument>();
  let sequence = 0;
  const clone = (doc: OfficeDocument): OfficeDocument => JSON.parse(JSON.stringify(doc));

  const seed = (
    kind: OfficeDocumentKind,
    title: string,
    content: OfficeContent,
  ): OfficeDocument => {
    sequence += 1;
    const doc = normalizeOfficeDocument({
      id: `doc-${sequence}`,
      kind,
      title,
      content,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    docs.set(doc.id, doc);
    return clone(doc);
  };

  const api: OfficeApi = {
    listDocuments: jest.fn(async (kind) =>
      Array.from(docs.values())
        .filter((doc) => !kind || doc.kind === kind)
        .map(summaryOf),
    ),
    getDocument: jest.fn(async (id) => {
      const doc = docs.get(id);
      if (!doc) {
        throw new Error('not found');
      }
      return clone(doc);
    }),
    createDocument: jest.fn(async (input) => {
      sequence += 1;
      const doc = normalizeOfficeDocument({
        id: `doc-${sequence}`,
        kind: input.kind,
        title: input.title,
        content: input.content,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      docs.set(doc.id, doc);
      return clone(doc);
    }),
    updateDocument: jest.fn(async (id, patch) => {
      const existing = docs.get(id);
      if (!existing) {
        throw new Error('not found');
      }
      const updated: OfficeDocument = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.content !== undefined ? { content: patch.content } : {}),
        updatedAt: '2026-01-02T00:00:00.000Z',
      };
      docs.set(id, updated);
      return clone(updated);
    }),
    deleteDocument: jest.fn(async (id) => docs.delete(id)),
    duplicateDocument: jest.fn(async (id, title) => {
      const existing = docs.get(id);
      if (!existing) {
        throw new Error('not found');
      }
      sequence += 1;
      const copy: OfficeDocument = {
        ...clone(existing),
        id: `doc-${sequence}`,
        title: title ?? `${existing.title} (Copy)`,
        exportCount: 0,
        lastExportedAt: null,
        lastExportFormat: null,
      };
      docs.set(copy.id, copy);
      return clone(copy);
    }),
    exportDocument: jest.fn(async () => undefined),
    addComment: jest.fn(async (id, text) => {
      const existing = docs.get(id);
      if (!existing) {
        throw new Error('not found');
      }
      const updated: OfficeDocument = {
        ...existing,
        comments: [
          ...existing.comments,
          {
            id: `comment-${existing.comments.length + 1}`,
            authorId: 'user-1',
            authorName: 'Ada',
            text,
            createdAt: '2026-01-04T00:00:00.000Z',
          },
        ],
        updatedAt: '2026-01-04T00:00:00.000Z',
      };
      docs.set(id, updated);
      return clone(updated);
    }),
    updateComment: jest.fn(async (id, commentId, text) => {
      const existing = docs.get(id);
      if (!existing) {
        throw new Error('not found');
      }
      const updated: OfficeDocument = {
        ...existing,
        comments: existing.comments.map((comment) =>
          comment.id === commentId ? { ...comment, text } : comment,
        ),
        updatedAt: '2026-01-05T00:00:00.000Z',
      };
      docs.set(id, updated);
      return clone(updated);
    }),
    deleteComment: jest.fn(async (id, commentId) => {
      const existing = docs.get(id);
      if (!existing) {
        throw new Error('not found');
      }
      const updated: OfficeDocument = {
        ...existing,
        comments: existing.comments.filter((comment) => comment.id !== commentId),
        updatedAt: '2026-01-05T00:00:00.000Z',
      };
      docs.set(id, updated);
      return clone(updated);
    }),
    importDocument: jest.fn(async (input) => {
      sequence += 1;
      const lower = input.filename.toLowerCase();
      let kind: OfficeDocumentKind = 'doc';
      let content: OfficeContent = {
        blocks: [{ id: 'block-1', type: 'paragraph', text: 'Imported text' }],
      };
      if (lower.endsWith('.pptx')) {
        kind = 'slides';
        content = {
          slides: [{ id: 'slide-1', layout: 'title', title: 'Imported deck', bullets: [] }],
        };
      } else if (lower.endsWith('.xlsx')) {
        kind = 'sheet';
        content = {
          columns: [{ id: 'col-1', label: 'Imported' }],
          rows: [{ id: 'row-1', cells: { 'col-1': 'Cell' } }],
        };
      }
      const doc = normalizeOfficeDocument({
        id: `doc-${sequence}`,
        kind,
        title: input.filename.replace(/\.[^.]+$/, ''),
        content,
        createdAt: '2026-01-03T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z',
      });
      docs.set(doc.id, doc);
      return clone(doc);
    }),
    assist: jest.fn(async (input) => {
      let content: OfficeContent;
      if (input.kind === 'slides') {
        content = { slides: [{ id: 'slide-1', layout: 'title', title: 'AI deck', bullets: [] }] };
      } else if (input.kind === 'sheet') {
        content = {
          columns: [{ id: 'col-1', label: 'AI' }],
          rows: [{ id: 'row-1', cells: { 'col-1': 'AI cell' } }],
        };
      } else {
        content = { blocks: [{ id: 'block-1', type: 'paragraph', text: 'AI generated' }] };
      }
      return {
        kind: input.kind,
        action: input.action,
        content: normalizeContentForKind(input.kind, content),
        source: 'deterministic' as const,
        fallback: true,
        explanation: 'ok',
      };
    }),
  };

  return { api, docs, seed };
}

function renderWorkspace(api: OfficeApi, autosaveDelayMs = 10) {
  return render(
    <Provider>
      <OfficeWorkspace api={api} autosaveDelayMs={autosaveDelayMs} />
    </Provider>,
  );
}

describe('OfficeWorkspace', () => {
  it('shows the empty state and creates a document', async () => {
    const { api } = createFakeApi();
    renderWorkspace(api);

    await screen.findByText(msg(L.emptyTitle));
    fireEvent.click(screen.getByRole('button', { name: msg(L.createFirst) }));

    await waitFor(() => {
      expect(api.createDocument).toHaveBeenCalledWith({
        kind: 'doc',
        title: defaultTitleForKind('doc'),
        content: expect.objectContaining({ blocks: [] }),
      });
    });
    const titleInput = await screen.findByLabelText(msg(L.titleLabel));
    expect(titleInput).toHaveValue('Untitled document');
    expect(screen.getByRole('button', { name: msg(L.blockParagraph) })).toBeInTheDocument();
  });

  it('loads a document, edits blocks with markdown shortcuts and autosaves', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Brief', { blocks: [{ id: 'block-1', type: 'paragraph', text: 'Hello' }] });
    renderWorkspace(api);

    const titleInput = await screen.findByLabelText(msg(L.titleLabel));
    expect(titleInput).toHaveValue('Brief');

    fireEvent.change(titleInput, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: msg(L.blockParagraph) }));

    const block2 = await screen.findByRole('region', {
      name: msg(L.blockLabel, { 0: 2 }),
    });
    const paragraphInput = within(block2).getByLabelText(msg(L.blockTextLabel));
    fireEvent.change(paragraphInput, { target: { value: '# Heading' } });

    const headingInput = await within(block2).findByLabelText(msg(L.blockHeadingTextLabel));
    expect(headingInput).toHaveValue('Heading');
    expect(within(block2).queryByLabelText(msg(L.blockTextLabel))).not.toBeInTheDocument();

    await waitFor(() => {
      expect(api.updateDocument).toHaveBeenCalledWith(
        'doc-1',
        expect.objectContaining({
          title: 'Renamed',
          content: {
            blocks: [
              { id: 'block-1', type: 'paragraph', text: 'Hello' },
              expect.objectContaining({ type: 'heading', text: 'Heading', level: 1 }),
            ],
          },
        }),
      );
    });
  });

  it('reorders and removes document blocks', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Order', {
      blocks: [
        { id: 'block-1', type: 'paragraph', text: 'First' },
        { id: 'block-2', type: 'paragraph', text: 'Second' },
      ],
    });
    renderWorkspace(api);

    const first = await screen.findByRole('region', { name: msg(L.blockLabel, { 0: 1 }) });
    fireEvent.click(within(first).getByRole('button', { name: msg(L.moveDown) }));

    await waitFor(() => {
      const textareas = screen.getAllByLabelText(msg(L.blockTextLabel));
      expect(textareas.map((node) => (node as HTMLTextAreaElement).value)).toEqual([
        'Second',
        'First',
      ]);
    });

    const blockOne = screen.getByRole('region', { name: msg(L.blockLabel, { 0: 1 }) });
    fireEvent.click(within(blockOne).getByRole('button', { name: msg(L.remove) }));
    await waitFor(() => {
      expect(screen.getAllByLabelText(msg(L.blockTextLabel))).toHaveLength(1);
    });
  });

  it('edits slides: fields, preview, add, duplicate, reorder and delete', async () => {
    const { api, seed } = createFakeApi();
    seed('slides', 'Deck', {
      slides: [{ id: 'slide-1', layout: 'bullets', title: 'Intro', bullets: ['One'], notes: '' }],
    });
    renderWorkspace(api);

    fireEvent.click(screen.getByRole('tab', { name: msg(L.tabSlides) }));
    const titleField = await screen.findByLabelText(msg(L.slideTitleLabel));
    expect(titleField).toHaveValue('Intro');

    fireEvent.change(titleField, { target: { value: 'Welcome' } });
    fireEvent.change(screen.getByLabelText(msg(L.slideBulletsLabel)), {
      target: { value: 'One\nTwo' },
    });
    fireEvent.change(screen.getByLabelText(msg(L.slideNotesLabel)), {
      target: { value: 'Say hi' },
    });

    const preview = screen.getByRole('region', { name: msg(L.slidePreviewLabel) });
    expect(within(preview).getByText('Welcome')).toBeInTheDocument();
    expect(within(preview).getByText('Two')).toBeInTheDocument();
    expect(within(preview).getByText('Say hi')).toBeInTheDocument();

    const rail = screen.getByRole('complementary', { name: msg(L.tabSlides) });
    fireEvent.click(within(rail).getByRole('button', { name: msg(L.slidesAdd) }));
    await waitFor(() => {
      expect(
        within(rail).getByRole('button', { name: msg(L.slideLabel, { 0: 2 }) }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(msg(L.slideTitleLabel)), {
      target: { value: 'Second' },
    });

    const slideTwoButton = within(rail).getByRole('button', { name: msg(L.slideLabel, { 0: 2 }) });
    const slideTwoItem = slideTwoButton.closest('li') as HTMLElement;
    fireEvent.click(within(slideTwoItem).getByRole('button', { name: msg(L.slideDuplicate) }));
    await waitFor(() => {
      expect(
        within(rail).getByRole('button', { name: msg(L.slideLabel, { 0: 3 }) }),
      ).toBeInTheDocument();
    });

    const slideOneButton = within(rail).getByRole('button', { name: msg(L.slideLabel, { 0: 1 }) });
    const slideOneItem = slideOneButton.closest('li') as HTMLElement;
    fireEvent.click(within(slideOneItem).getByRole('button', { name: msg(L.slideMoveDown) }));
    fireEvent.click(within(rail).getByRole('button', { name: msg(L.slideLabel, { 0: 2 }) }));
    expect(await screen.findByLabelText(msg(L.slideTitleLabel))).toHaveValue('Welcome');

    const slideTwoAfterMove = within(rail)
      .getByRole('button', { name: msg(L.slideLabel, { 0: 2 }) })
      .closest('li') as HTMLElement;
    fireEvent.click(within(slideTwoAfterMove).getByRole('button', { name: msg(L.slideDelete) }));
    await waitFor(() => {
      expect(
        within(rail).queryByRole('button', { name: msg(L.slideLabel, { 0: 3 }) }),
      ).not.toBeInTheDocument();
    });

    await waitFor(() => {
      expect(api.updateDocument).toHaveBeenCalled();
    });
  });

  it('edits sheets with formula results, add row/column and CSV paste', async () => {
    const { api, seed } = createFakeApi();
    seed('sheet', 'Budget', {
      columns: [
        { id: 'col-1', label: 'A' },
        { id: 'col-2', label: 'B' },
      ],
      rows: [
        { id: 'row-1', cells: { 'col-1': '', 'col-2': '' } },
        { id: 'row-2', cells: { 'col-1': '', 'col-2': '' } },
      ],
    });
    renderWorkspace(api);

    fireEvent.click(screen.getByRole('tab', { name: msg(L.tabSheets) }));
    const cellA2 = await screen.findByLabelText(msg(L.sheetCellLabel, { 0: 'A2' }));
    fireEvent.change(cellA2, { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'B2' })), {
      target: { value: '20' },
    });
    fireEvent.change(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'A3' })), {
      target: { value: '=SUM(A2:B2)' },
    });
    expect(await screen.findByTestId('formula-result-A3')).toHaveTextContent('30');

    fireEvent.click(screen.getByRole('button', { name: msg(L.sheetAddRow) }));
    expect(await screen.findByLabelText(msg(L.sheetCellLabel, { 0: 'A4' }))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: msg(L.sheetAddColumn) }));
    expect(await screen.findByLabelText(msg(L.sheetColumnLabel, { 0: 'C' }))).toBeInTheDocument();
    expect(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'C2' }))).toBeInTheDocument();

    fireEvent.paste(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'A2' })), {
      clipboardData: { getData: () => 'x,y\n1,2' },
    });
    await waitFor(() => {
      expect(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'A2' }))).toHaveValue('x');
      expect(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'B2' }))).toHaveValue('y');
      expect(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'A3' }))).toHaveValue('1');
      expect(screen.getByLabelText(msg(L.sheetCellLabel, { 0: 'B3' }))).toHaveValue('2');
    });

    await waitFor(() => {
      expect(api.updateDocument).toHaveBeenCalled();
    });
  });

  it('applies AI assist content to the active document', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Draft', { blocks: [{ id: 'block-1', type: 'paragraph', text: 'Old' }] });
    renderWorkspace(api);

    await screen.findByLabelText(msg(L.titleLabel));
    fireEvent.click(screen.getByRole('button', { name: msg(L.aiAssist) }));
    fireEvent.change(screen.getByLabelText(msg(L.aiPromptLabel)), {
      target: { value: 'Write a launch note' },
    });
    fireEvent.click(screen.getByRole('button', { name: msg(L.aiApply) }));

    await waitFor(() => {
      expect(api.assist).toHaveBeenCalledWith({
        kind: 'doc',
        action: 'generate',
        prompt: 'Write a launch note',
      });
    });
    expect(await screen.findByDisplayValue('AI generated')).toBeInTheDocument();
    expect(screen.getByTestId('office-assist-notice')).toHaveTextContent(msg(L.aiFallback));

    fireEvent.change(screen.getByLabelText(msg(L.aiActionLabel)), {
      target: { value: 'rewrite' },
    });
    fireEvent.change(screen.getByLabelText(msg(L.aiPromptLabel)), {
      target: { value: 'Shorten' },
    });
    fireEvent.click(screen.getByRole('button', { name: msg(L.aiApply) }));
    await waitFor(() => {
      expect(api.assist).toHaveBeenLastCalledWith(
        expect.objectContaining({
          action: 'rewrite',
          prompt: 'Shorten',
          content: expect.anything(),
        }),
      );
    });
  });

  it('exports and prints the active document', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Export me', { blocks: [{ id: 'block-1', type: 'paragraph', text: 'Body' }] });
    const printSpy = jest.fn();
    Object.defineProperty(window, 'print', { writable: true, value: printSpy });
    renderWorkspace(api);

    await screen.findByLabelText(msg(L.titleLabel));
    fireEvent.click(screen.getByRole('button', { name: msg(L.exportDocx) }));
    await waitFor(() => {
      expect(api.exportDocument).toHaveBeenCalledWith({ id: 'doc-1', title: 'Export me' }, 'docx');
    });

    fireEvent.click(screen.getByRole('button', { name: msg(L.exportPdf) }));
    expect(await screen.findByTestId('office-print-document')).toHaveTextContent('Body');
    await waitFor(() => {
      expect(printSpy).toHaveBeenCalled();
    });
  });

  it('duplicates and deletes documents from the list', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Original', { blocks: [] });
    renderWorkspace(api);

    await screen.findByLabelText(msg(L.titleLabel));
    const sidebar = screen.getByRole('complementary', { name: msg(L.documents) });
    fireEvent.click(within(sidebar).getByRole('button', { name: msg(L.duplicate) }));

    await waitFor(() => {
      expect(api.duplicateDocument).toHaveBeenCalledWith('doc-1');
      expect(within(sidebar).getByText('Original (Copy)')).toBeInTheDocument();
    });
    expect(screen.getByLabelText(msg(L.titleLabel))).toHaveValue('Original (Copy)');

    const listItems = within(sidebar).getAllByRole('listitem');
    const copyItem = listItems.find((item) =>
      item.textContent?.includes('Original (Copy)'),
    ) as HTMLElement;
    fireEvent.click(within(copyItem).getByRole('button', { name: msg(L.delete) }));
    await waitFor(() => {
      expect(api.deleteDocument).toHaveBeenCalledWith('doc-2');
    });
    expect(await screen.findByLabelText(msg(L.titleLabel))).toHaveValue('Original');
  });

  it('shows a load error and retries', async () => {
    const { api } = createFakeApi();
    const listMock = jest.mocked(api.listDocuments);
    listMock.mockRejectedValueOnce(new Error('network'));
    renderWorkspace(api);

    expect(await screen.findByText(msg(L.listFailed))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: msg(L.retry) }));
    expect(await screen.findByText(msg(L.emptyTitle))).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('imports a file and opens the imported document', async () => {
    const { api } = createFakeApi();
    renderWorkspace(api);
    await screen.findByText(msg(L.emptyTitle));

    const file = new File(['deck-bytes'], 'imported.pptx', {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    });
    fireEvent.change(screen.getByTestId('office-import-input'), { target: { files: [file] } });

    await waitFor(() => {
      expect(api.importDocument).toHaveBeenCalledWith({
        filename: 'imported.pptx',
        data: expect.stringMatching(/^data:.*;base64,/),
      });
    });
    expect(await screen.findByLabelText(msg(L.titleLabel))).toHaveValue('imported');
    expect(await screen.findByLabelText(msg(L.slideTitleLabel))).toHaveValue('Imported deck');
  });

  it('shows co-editing/export limits help and rejects oversized imports early', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Limits', { blocks: [{ id: 'block-1', type: 'paragraph', text: 'Body' }] });
    renderWorkspace(api);

    expect(await screen.findByTestId('office-limits-help')).toHaveTextContent(msg(L.limitsHelp));
    const big = new File(['x'], 'huge.docx');
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.change(screen.getByTestId('office-import-input'), { target: { files: [big] } });
    expect(await screen.findByText(msg(L.importTooLarge))).toBeInTheDocument();
    expect(api.importDocument).not.toHaveBeenCalled();
  });

  it('shows a conflict message when autosave hits a 409', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Shared brief', { blocks: [{ id: 'block-1', type: 'paragraph', text: 'Body' }] });
    jest.mocked(api.updateDocument).mockRejectedValueOnce(new Error('OFFICE_DOCUMENT_CONFLICT'));
    renderWorkspace(api);

    const titleInput = await screen.findByLabelText(msg(L.titleLabel));
    fireEvent.change(titleInput, { target: { value: 'Local edit' } });

    expect(await screen.findByText(msg(L.saveConflict))).toBeInTheDocument();
  });

  it('shows and posts document comments', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Review', { blocks: [{ id: 'block-1', type: 'paragraph', text: 'Draft' }] });
    renderWorkspace(api);

    await screen.findByLabelText(msg(L.titleLabel));
    const section = screen.getByTestId('office-comments');
    expect(within(section).getByText(msg(L.commentsEmpty))).toBeInTheDocument();

    fireEvent.change(within(section).getByLabelText(msg(L.commentInputLabel)), {
      target: { value: 'Please tighten the intro' },
    });
    fireEvent.click(within(section).getByRole('button', { name: msg(L.commentSubmit) }));

    await waitFor(() => {
      expect(api.addComment).toHaveBeenCalledWith('doc-1', 'Please tighten the intro');
    });
    expect(await within(section).findByText('Please tighten the intro')).toBeInTheDocument();
    expect(within(section).getByText('Ada')).toBeInTheDocument();
    expect(within(section).getByLabelText(msg(L.commentInputLabel))).toHaveValue('');
  });

  it('shows an error when posting a comment fails', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Review', { blocks: [] });
    jest.mocked(api.addComment).mockRejectedValueOnce(new Error('offline'));
    renderWorkspace(api);

    await screen.findByLabelText(msg(L.titleLabel));
    const section = screen.getByTestId('office-comments');
    fireEvent.change(within(section).getByLabelText(msg(L.commentInputLabel)), {
      target: { value: 'Hello' },
    });
    fireEvent.click(within(section).getByRole('button', { name: msg(L.commentSubmit) }));

    expect(await within(section).findByText(msg(L.commentFailed))).toBeInTheDocument();
  });

  it('edits and deletes document comments', async () => {
    const { api, seed } = createFakeApi();
    seed('doc', 'Review', { blocks: [] });
    renderWorkspace(api);

    await screen.findByLabelText(msg(L.titleLabel));
    const section = screen.getByTestId('office-comments');
    fireEvent.change(within(section).getByLabelText(msg(L.commentInputLabel)), {
      target: { value: 'First draft' },
    });
    fireEvent.click(within(section).getByRole('button', { name: msg(L.commentSubmit) }));
    expect(await within(section).findByText('First draft')).toBeInTheDocument();

    fireEvent.click(within(section).getByRole('button', { name: msg(L.commentEdit) }));
    const editInput = within(section).getByDisplayValue('First draft');
    fireEvent.change(editInput, { target: { value: 'Revised note' } });
    fireEvent.click(within(section).getByRole('button', { name: msg(L.commentSave) }));

    await waitFor(() => {
      expect(api.updateComment).toHaveBeenCalledWith('doc-1', 'comment-1', 'Revised note');
    });
    expect(await within(section).findByText('Revised note')).toBeInTheDocument();
    expect(within(section).queryByText('First draft')).not.toBeInTheDocument();

    fireEvent.click(within(section).getByRole('button', { name: msg(L.commentDelete) }));
    await waitFor(() => {
      expect(api.deleteComment).toHaveBeenCalledWith('doc-1', 'comment-1');
    });
    expect(await within(section).findByText(msg(L.commentsEmpty))).toBeInTheDocument();
  });
});
