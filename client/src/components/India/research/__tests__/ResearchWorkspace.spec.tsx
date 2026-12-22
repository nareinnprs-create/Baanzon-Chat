import { request } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ResearchWorkspace from '../ResearchWorkspace';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    apiBaseUrl: () => 'http://localhost:3080',
    request: {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const api = request as jest.Mocked<typeof request>;

const paper = {
  id: 'p1',
  title: 'AI in Education',
  authors: ['Asha Rao', 'Vikram Singh'],
  year: 2024,
  journal: 'IJED',
  methodology: 'Survey',
  findings: 'Improves outcomes',
  limitations: 'Small sample',
  tags: ['ai'],
  status: 'read',
};

const chapter = {
  id: 'ch1',
  chapterNo: 1,
  title: 'Introduction',
  status: 'draft',
  content: 'Background of the study.',
  wordCount: 4,
};

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.patch.mockReset();
  api.delete.mockReset();

  api.get.mockImplementation((url: string) => {
    if (url.endsWith('/research/papers')) return Promise.resolve({ papers: [paper] });
    if (url.endsWith('/research/matrix')) {
      return Promise.resolve({
        matrix: {
          totalPapers: 1,
          themes: [
            {
              theme: 'ai',
              count: 1,
              methodologies: ['Survey'],
              findings: ['Improves outcomes'],
            },
          ],
          gaps: ['Longitudinal studies needed'],
          coverage: { withFindings: 1, withLimitations: 1 },
        },
      });
    }
    if (url.includes('/research/papers/export')) {
      return Promise.resolve({
        format: 'bibtex',
        count: 1,
        content: '@article{rao2024, title={AI in Education}}',
      });
    }
    if (url.endsWith('/research/thesis/chapters')) return Promise.resolve({ chapters: [chapter] });
    return Promise.resolve({});
  });
});

describe('ResearchWorkspace literature matrix', () => {
  it('manages papers, shows the matrix and imports/exports references', async () => {
    render(<ResearchWorkspace />);

    expect(await screen.findByText('AI in Education')).toBeInTheDocument();
    expect(screen.getByText(/ai · 1 paper\(s\)/)).toBeInTheDocument();
    expect(screen.getByText('Longitudinal studies needed')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New Paper' } });
    fireEvent.change(screen.getByLabelText('Authors'), { target: { value: 'Ravi Kumar' } });
    api.post.mockResolvedValueOnce({ paper: { id: 'p2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paper' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/papers',
        expect.objectContaining({ title: 'New Paper', authors: 'Ravi Kumar' }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('heading', { name: 'Edit paper' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'AI in Education (Revised)' },
    });
    api.patch.mockResolvedValueOnce({ paper: { id: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update paper' }));

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/papers/p1',
        expect.objectContaining({ title: 'AI in Education (Revised)' }),
      ),
    );

    api.delete.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'Delete AI in Education' }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith('http://localhost:3080/api/india/research/papers/p1'),
    );

    fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'ris' } });
    fireEvent.change(screen.getByLabelText('Reference file content'), {
      target: { value: 'TY  - JOUR\nTI  - Imported paper\nER  - ' },
    });
    api.post.mockResolvedValueOnce({ imported: 2, skipped: 0, papers: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Import papers' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/papers/import',
        expect.objectContaining({ format: 'ris' }),
      ),
    );
    expect(await screen.findByText('Imported 2 paper(s).')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Export BibTeX' }));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/papers/export?format=bibtex',
      ),
    );
    expect(await screen.findByText(/@article\{rao2024/)).toBeInTheDocument();
  });
});

describe('ResearchWorkspace thesis studio', () => {
  it('manages chapters, comments, originality and formatting', async () => {
    render(<ResearchWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Thesis Studio' }));

    expect(await screen.findByText(/Chapter 1: Introduction/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Chapter title'), { target: { value: 'Methods' } });
    api.post.mockResolvedValueOnce({ chapter: { id: 'ch2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add chapter' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/thesis/chapters',
        expect.objectContaining({ chapterNo: 1, title: 'Methods', status: 'draft' }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    expect(
      await screen.findByRole('heading', { name: 'Chapter 1: Introduction' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Background of the study.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Add comment'), { target: { value: 'Add citations' } });
    api.post.mockResolvedValueOnce({
      comment: { id: 'cm1', text: 'Add citations', author: 'Supervisor', status: 'open' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post comment' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/thesis/chapters/ch1/comments',
        expect.objectContaining({ text: 'Add citations' }),
      ),
    );
    expect(await screen.findByText('Add citations')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('heading', { name: 'Edit chapter' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Chapter title'), {
      target: { value: 'Introduction v2' },
    });
    api.patch.mockResolvedValueOnce({ chapter: { id: 'ch1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update chapter' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/thesis/chapters/ch1',
        expect.objectContaining({ title: 'Introduction v2' }),
      ),
    );

    api.delete.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'Delete chapter Introduction' }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/thesis/chapters/ch1',
      ),
    );

    fireEvent.change(screen.getByLabelText('Text to check'), {
      target: { value: 'This is my thesis chapter text for originality.' },
    });
    api.post.mockResolvedValueOnce({
      disclaimer: 'Heuristic self-check only.',
      similarityRisk: 12,
      metrics: { words: 8 },
      flags: [{ code: 'long_sentences', severity: 'medium', message: 'Some sentences are long' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check originality' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/thesis/originality',
        expect.objectContaining({ text: 'This is my thesis chapter text for originality.' }),
      ),
    );
    expect(await screen.findByText('12%')).toBeInTheDocument();
    expect(screen.getAllByText(/Some sentences are long/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Style'), { target: { value: 'ieee' } });
    fireEvent.change(screen.getByLabelText('Title (optional)'), { target: { value: 'My Thesis' } });
    fireEvent.change(screen.getByLabelText('Thesis content'), {
      target: { value: 'My thesis text' },
    });
    api.post.mockResolvedValueOnce({
      style: 'ieee',
      markdown: '# My Thesis\n\nFormatted text',
      text: 'Formatted text',
      checklist: [{ id: 'c1', item: 'Title page', done: true, detail: 'Included' }],
      stats: { wordCount: 120, chapterCount: 1 },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Format thesis' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/research/thesis/format',
        expect.objectContaining({ text: 'My thesis text', style: 'ieee', title: 'My Thesis' }),
      ),
    );
    expect(await screen.findByText(/# My Thesis/)).toBeInTheDocument();
    expect(screen.getByText(/Title page/)).toBeInTheDocument();
  });
});
