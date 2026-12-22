import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import { BookMarked, FileText, Library } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import {
  Card,
  DataView,
  ErrorAlert,
  Notice,
  SelectField,
  Stat,
  TextAreaField,
  TextField,
  asRec,
  downloadText,
  errMsg,
  india,
  listOf,
  num,
  str,
  unwrapResult,
  useAsync,
  withQuery,
  type Rec,
} from '../student/shared';
import { WorkspaceShell } from '~/components/Workspace';

const emptyPaper = {
  title: '',
  authors: '',
  year: '',
  journal: '',
  doi: '',
  tags: '',
  methodology: '',
  findings: '',
  limitations: '',
  status: 'to_read',
};

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function LiteraturePanel() {
  const [form, setForm] = useState(emptyPaper);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [importFormat, setImportFormat] = useState('bibtex');
  const [importContent, setImportContent] = useState('');
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const [exportOutput, setExportOutput] = useState<{ format: string; content: string } | null>(
    null,
  );
  const [exportError, setExportError] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(async () => {
    const [papersRes, matrixRes] = await Promise.all([
      india.get('/research/papers'),
      india.get('/research/matrix').catch(() => null),
    ]);
    const matrixRaw = matrixRes ? unwrapResult(matrixRes) : {};
    return {
      papers: listOf<Rec>(papersRes, 'papers'),
      matrix: asRec(asRec(matrixRaw).matrix ?? matrixRaw),
    };
  }, []);

  const papers = useMemo(() => data?.papers ?? [], [data]);
  const matrix = data?.matrix ?? {};

  const setField = (key: keyof typeof emptyPaper, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const resetForm = () => {
    setForm(emptyPaper);
    setEditingId(null);
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.title.trim()) {
      setFormError('Paper title is required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    setActionError(null);
    const payload = {
      title: form.title.trim(),
      authors: form.authors,
      ...(form.year.trim() ? { year: form.year.trim() } : {}),
      journal: form.journal.trim(),
      doi: form.doi.trim(),
      tags: form.tags,
      methodology: form.methodology.trim(),
      findings: form.findings.trim(),
      limitations: form.limitations.trim(),
      status: form.status,
    };
    try {
      if (editingId) {
        await india.patch(`/research/papers/${encodeURIComponent(editingId)}`, payload);
      } else {
        await india.post('/research/papers', payload);
      }
      resetForm();
      reload();
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (paper: Rec) => {
    setEditingId(str(paper.id));
    setForm({
      title: str(paper.title),
      authors: Array.isArray(paper.authors)
        ? (paper.authors as unknown[]).join(', ')
        : str(paper.authors),
      year: paper.year != null ? str(paper.year) : '',
      journal: str(paper.journal),
      doi: str(paper.doi),
      tags: Array.isArray(paper.tags) ? (paper.tags as unknown[]).join(', ') : str(paper.tags),
      methodology: str(paper.methodology),
      findings: str(paper.findings),
      limitations: str(paper.limitations),
      status: str(paper.status, 'to_read'),
    });
    setFormError(null);
    setActionError(null);
  };

  const handleDelete = async (paper: Rec) => {
    setActionError(null);
    try {
      await india.del(`/research/papers/${encodeURIComponent(str(paper.id))}`);
      if (editingId === str(paper.id)) resetForm();
      reload();
    } catch (err) {
      setActionError(errMsg(err));
    }
  };

  const handleImport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!importContent.trim()) {
      setImportError('Paste BibTeX or RIS content to import.');
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportMessage(null);
    try {
      const res = unwrapResult(
        await india.post('/research/papers/import', {
          format: importFormat,
          content: importContent,
        }),
      );
      setImportMessage(`Imported ${num(res.imported, 0)} paper(s).`);
      setImportContent('');
      reload();
    } catch (err) {
      setImportError(errMsg(err));
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (format: 'bibtex' | 'ris') => {
    setExportError(null);
    try {
      const res = await india.get(withQuery('/research/papers/export', { format }));
      const content = typeof res === 'string' ? res : str(asRec(unwrapResult(res)).content);
      setExportOutput({ format, content });
      downloadText(`papers.${format === 'bibtex' ? 'bib' : 'ris'}`, content);
    } catch (err) {
      setExportError(errMsg(err));
    }
  };

  const themes = asArray(matrix.themes).map((item) => asRec(item));
  const gaps = asArray(matrix.gaps);
  const coverage = asRec(matrix.coverage);

  return (
    <div className="space-y-4">
      <ErrorAlert message={error ?? actionError} />

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Papers" value={num(matrix.totalPapers, papers.length)} />
        <Stat label="Themes" value={themes.length} />
        <Stat label="With findings" value={num(coverage.withFindings, 0)} />
        <Stat label="With limitations" value={num(coverage.withLimitations, 0)} />
      </div>

      <Card
        title="Literature matrix"
        actions={
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleExport('bibtex')}
            >
              Export BibTeX
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => handleExport('ris')}>
              Export RIS
            </Button>
          </div>
        }
      >
        <ErrorAlert message={exportError} />
        {themes.length === 0 && gaps.length === 0 ? (
          <p className="text-sm text-text-secondary">Add papers to build the review matrix.</p>
        ) : (
          <div className="space-y-4">
            {themes.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {themes.map((theme, index) => (
                  <div
                    key={str(theme.theme, `theme-${index}`)}
                    className="rounded-lg border border-border-light p-3"
                  >
                    <div className="text-sm font-medium text-text-primary">
                      {str(theme.theme)} · {num(theme.count, 0)} paper(s)
                    </div>
                    {asArray(theme.methodologies).length > 0 ? (
                      <p className="mt-1 text-xs text-text-secondary">
                        Methods:{' '}
                        {asArray(theme.methodologies)
                          .map((m) => str(m))
                          .join('; ')}
                      </p>
                    ) : null}
                    {asArray(theme.findings).length > 0 ? (
                      <p className="mt-1 text-xs text-text-secondary">
                        Findings:{' '}
                        {asArray(theme.findings)
                          .map((f) => str(f))
                          .join('; ')}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            {gaps.length > 0 ? (
              <div>
                <h3 className="text-xs font-semibold uppercase text-text-secondary">
                  Research gaps
                </h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-text-primary">
                  {gaps.map((gap, index) => (
                    <li key={index}>{str(gap)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
        {exportOutput ? (
          <div className="mt-4 space-y-1 border-t border-border-light pt-3">
            <h3 className="text-xs font-semibold uppercase text-text-secondary">
              Exported {exportOutput.format}
            </h3>
            <pre className="max-h-48 overflow-auto rounded-lg bg-surface-secondary p-3 text-xs text-text-primary">
              {exportOutput.content}
            </pre>
          </div>
        ) : null}
      </Card>

      <Card title="Papers">
        {loading && papers.length === 0 ? (
          <p className="text-sm text-text-secondary">Loading papers…</p>
        ) : papers.length === 0 ? (
          <p className="text-sm text-text-secondary">No papers added yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                <tr>
                  <th className="py-2 pr-3">Title</th>
                  <th className="py-2 pr-3">Authors</th>
                  <th className="py-2 pr-3">Year</th>
                  <th className="py-2 pr-3">Venue</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 pr-3">Findings</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {papers.map((paper, index) => (
                  <tr
                    key={str(paper.id, `paper-${index}`)}
                    className="border-b border-border-light last:border-0"
                  >
                    <td className="py-2 pr-3 font-medium text-text-primary">{str(paper.title)}</td>
                    <td className="py-2 pr-3">
                      {Array.isArray(paper.authors)
                        ? (paper.authors as unknown[]).map((a) => str(a)).join(', ')
                        : str(paper.authors)}
                    </td>
                    <td className="py-2 pr-3">{paper.year != null ? str(paper.year) : '—'}</td>
                    <td className="py-2 pr-3">{str(paper.journal || paper.venue)}</td>
                    <td className="py-2 pr-3">{str(paper.methodology)}</td>
                    <td className="py-2 pr-3">{str(paper.findings)}</td>
                    <td className="py-2 pr-3">
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleEdit(paper)}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          aria-label={`Delete ${str(paper.title)}`}
                          onClick={() => handleDelete(paper)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={editingId ? 'Edit paper' : 'Add paper'}>
          <form className="space-y-3" onSubmit={handleSubmit} noValidate>
            <TextField
              label="Title"
              value={form.title}
              onChange={(v) => setField('title', v)}
              required
            />
            <TextField
              label="Authors"
              value={form.authors}
              onChange={(v) => setField('authors', v)}
              placeholder="Separate with commas or 'and'"
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Year"
                type="number"
                value={form.year}
                onChange={(v) => setField('year', v)}
              />
              <SelectField
                label="Status"
                value={form.status}
                onChange={(v) => setField('status', v)}
                options={[
                  { value: 'to_read', label: 'To read' },
                  { value: 'reading', label: 'Reading' },
                  { value: 'read', label: 'Read' },
                  { value: 'cited', label: 'Cited' },
                  { value: 'excluded', label: 'Excluded' },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Journal / venue"
                value={form.journal}
                onChange={(v) => setField('journal', v)}
              />
              <TextField label="DOI" value={form.doi} onChange={(v) => setField('doi', v)} />
            </div>
            <TextField
              label="Tags (comma separated)"
              value={form.tags}
              onChange={(v) => setField('tags', v)}
            />
            <TextAreaField
              label="Methodology"
              value={form.methodology}
              onChange={(v) => setField('methodology', v)}
              rows={2}
            />
            <TextAreaField
              label="Key findings"
              value={form.findings}
              onChange={(v) => setField('findings', v)}
              rows={2}
            />
            <TextAreaField
              label="Limitations"
              value={form.limitations}
              onChange={(v) => setField('limitations', v)}
              rows={2}
            />
            <ErrorAlert message={formError} />
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editingId ? 'Update paper' : 'Add paper'}
              </Button>
              {editingId ? (
                <Button type="button" variant="outline" onClick={resetForm}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
        </Card>

        <Card title="Import references">
          <form className="space-y-3" onSubmit={handleImport} noValidate>
            <SelectField
              label="Format"
              value={importFormat}
              onChange={setImportFormat}
              options={[
                { value: 'bibtex', label: 'BibTeX' },
                { value: 'ris', label: 'RIS' },
              ]}
            />
            <TextAreaField
              label="Reference file content"
              value={importContent}
              onChange={setImportContent}
              rows={10}
              placeholder="@article{key, title={...}, ...} or TY  - JOUR ..."
            />
            <ErrorAlert message={importError} />
            {importMessage ? <Notice variant="success">{importMessage}</Notice> : null}
            <Button type="submit" disabled={importing}>
              {importing ? 'Importing…' : 'Import papers'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

const emptyChapter = { chapterNo: '1', title: '', status: 'draft', content: '' };

function ThesisPanel() {
  const [form, setForm] = useState(emptyChapter);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [commentsByChapter, setCommentsByChapter] = useState<Record<string, Rec[]>>({});
  const [commentText, setCommentText] = useState('');
  const [commentAuthor, setCommentAuthor] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);

  const [originalityText, setOriginalityText] = useState('');
  const [originalityResult, setOriginalityResult] = useState<Rec | null>(null);
  const [originalityError, setOriginalityError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const [formatText, setFormatText] = useState('');
  const [formatStyle, setFormatStyle] = useState('apa');
  const [formatTitle, setFormatTitle] = useState('');
  const [formatAuthor, setFormatAuthor] = useState('');
  const [formatResult, setFormatResult] = useState<Rec | null>(null);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [formatting, setFormatting] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const res = await india.get('/research/thesis/chapters');
    return { chapters: listOf<Rec>(res, 'chapters') };
  }, []);

  const chapters = useMemo(() => data?.chapters ?? [], [data]);
  const selected = useMemo(
    () => chapters.find((chapter) => str(chapter.id) === selectedId) ?? null,
    [chapters, selectedId],
  );

  const resetForm = () => {
    setForm(emptyChapter);
    setEditingId(null);
    setFormError(null);
  };

  const handleChapterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.title.trim()) {
      setFormError('Chapter title is required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    setActionError(null);
    const payload = {
      chapterNo: num(form.chapterNo, 1),
      title: form.title.trim(),
      status: form.status,
      content: form.content,
    };
    try {
      if (editingId) {
        await india.patch(`/research/thesis/chapters/${encodeURIComponent(editingId)}`, payload);
      } else {
        await india.post('/research/thesis/chapters', payload);
      }
      resetForm();
      reload();
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleChapterEdit = (chapter: Rec) => {
    setEditingId(str(chapter.id));
    setForm({
      chapterNo: str(chapter.chapterNo, '1'),
      title: str(chapter.title),
      status: str(chapter.status, 'draft'),
      content: str(chapter.content),
    });
    setFormError(null);
  };

  const handleChapterDelete = async (chapter: Rec) => {
    setActionError(null);
    try {
      await india.del(`/research/thesis/chapters/${encodeURIComponent(str(chapter.id))}`);
      if (editingId === str(chapter.id)) resetForm();
      if (selectedId === str(chapter.id)) setSelectedId(null);
      reload();
    } catch (err) {
      setActionError(errMsg(err));
    }
  };

  const handleComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    if (!commentText.trim()) {
      setCommentError('Comment text is required.');
      return;
    }
    setCommentError(null);
    const chapterId = str(selected.id);
    try {
      const res = await india.post(
        `/research/thesis/chapters/${encodeURIComponent(chapterId)}/comments`,
        {
          text: commentText.trim(),
          ...(commentAuthor.trim() ? { author: commentAuthor.trim() } : {}),
        },
      );
      const comment = asRec(unwrapResult(res).comment ?? unwrapResult(res));
      setCommentsByChapter((prev) => ({
        ...prev,
        [chapterId]: [...(prev[chapterId] ?? []), comment],
      }));
      setCommentText('');
    } catch (err) {
      setCommentError(errMsg(err));
    }
  };

  const handleOriginality = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!originalityText.trim()) {
      setOriginalityError('Paste text to check originality.');
      return;
    }
    setChecking(true);
    setOriginalityError(null);
    try {
      const res = await india.post('/research/thesis/originality', { text: originalityText });
      setOriginalityResult(asRec(unwrapResult(res)));
    } catch (err) {
      setOriginalityError(errMsg(err));
    } finally {
      setChecking(false);
    }
  };

  const handleFormat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!formatText.trim()) {
      setFormatError('Paste thesis content to format.');
      return;
    }
    setFormatting(true);
    setFormatError(null);
    try {
      const res = await india.post('/research/thesis/format', {
        text: formatText,
        style: formatStyle,
        ...(formatTitle.trim() ? { title: formatTitle.trim() } : {}),
        ...(formatAuthor.trim() ? { author: formatAuthor.trim() } : {}),
      });
      setFormatResult(asRec(unwrapResult(res)));
    } catch (err) {
      setFormatError(errMsg(err));
    } finally {
      setFormatting(false);
    }
  };

  const selectedComments = selected ? (commentsByChapter[str(selected.id)] ?? []) : [];
  const flags = originalityResult
    ? asArray(originalityResult.flags).map((item) => asRec(item))
    : [];
  const checklist = formatResult ? asArray(formatResult.checklist).map((item) => asRec(item)) : [];
  const formattedText = formatResult ? str(formatResult.markdown ?? formatResult.text) : '';

  return (
    <div className="space-y-4">
      <ErrorAlert message={error ?? actionError} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Chapters">
          {loading && chapters.length === 0 ? (
            <p className="text-sm text-text-secondary">Loading chapters…</p>
          ) : chapters.length === 0 ? (
            <p className="text-sm text-text-secondary">No chapters yet. Add your first chapter.</p>
          ) : (
            <ul className="space-y-2">
              {chapters.map((chapter, index) => (
                <li
                  key={str(chapter.id, `chapter-${index}`)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light p-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-text-primary">
                      Chapter {str(chapter.chapterNo, '1')}: {str(chapter.title)}
                    </div>
                    <div className="text-xs text-text-secondary">
                      {str(chapter.status, 'draft')} · {num(chapter.wordCount, 0)} words
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedId(str(chapter.id));
                        setCommentError(null);
                      }}
                    >
                      {selectedId === str(chapter.id) ? 'Open' : 'View'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleChapterEdit(chapter)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      aria-label={`Delete chapter ${str(chapter.title)}`}
                      onClick={() => handleChapterDelete(chapter)}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={editingId ? 'Edit chapter' : 'Add chapter'}>
          <form className="space-y-3" onSubmit={handleChapterSubmit} noValidate>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Chapter number"
                type="number"
                value={form.chapterNo}
                onChange={(v) => setForm((prev) => ({ ...prev, chapterNo: v }))}
              />
              <SelectField
                label="Status"
                value={form.status}
                onChange={(v) => setForm((prev) => ({ ...prev, status: v }))}
                options={[
                  { value: 'draft', label: 'Draft' },
                  { value: 'in_progress', label: 'In progress' },
                  { value: 'review', label: 'Review' },
                  { value: 'approved', label: 'Approved' },
                  { value: 'done', label: 'Done' },
                ]}
              />
            </div>
            <TextField
              label="Chapter title"
              value={form.title}
              onChange={(v) => setForm((prev) => ({ ...prev, title: v }))}
              required
            />
            <TextAreaField
              label="Content"
              value={form.content}
              onChange={(v) => setForm((prev) => ({ ...prev, content: v }))}
              rows={6}
            />
            <ErrorAlert message={formError} />
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editingId ? 'Update chapter' : 'Add chapter'}
              </Button>
              {editingId ? (
                <Button type="button" variant="outline" onClick={resetForm}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
        </Card>
      </div>

      {selected ? (
        <Card title={`Chapter ${str(selected.chapterNo, '1')}: ${str(selected.title)}`}>
          <p className="whitespace-pre-wrap text-sm text-text-primary">{str(selected.content)}</p>
          <div className="mt-4 space-y-3 border-t border-border-light pt-4">
            <h3 className="text-sm font-semibold text-text-primary">Supervisor comments</h3>
            {selectedComments.length === 0 ? (
              <p className="text-xs text-text-secondary">No comments yet.</p>
            ) : (
              <ul className="space-y-2">
                {selectedComments.map((comment, index) => (
                  <li
                    key={str(comment.id, `comment-${index}`)}
                    className="rounded-lg border border-border-light p-2 text-sm"
                  >
                    <div className="text-xs text-text-secondary">
                      {str(comment.author, 'Supervisor')} · {str(comment.status, 'open')}
                    </div>
                    <p className="mt-1 text-text-primary">{str(comment.text)}</p>
                  </li>
                ))}
              </ul>
            )}
            <form className="space-y-2" onSubmit={handleComment} noValidate>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <TextField label="Add comment" value={commentText} onChange={setCommentText} />
                <TextField
                  label="Author (optional)"
                  value={commentAuthor}
                  onChange={setCommentAuthor}
                />
              </div>
              <ErrorAlert message={commentError} />
              <Button type="submit" size="sm">
                Post comment
              </Button>
            </form>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Originality self-check">
          <form className="space-y-3" onSubmit={handleOriginality} noValidate>
            <TextAreaField
              label="Text to check"
              value={originalityText}
              onChange={setOriginalityText}
              rows={5}
            />
            <ErrorAlert message={originalityError} />
            <Button type="submit" disabled={checking}>
              {checking ? 'Checking…' : 'Check originality'}
            </Button>
          </form>
          {originalityResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <Notice variant="warning">
                {str(
                  originalityResult.disclaimer,
                  'Self-check heuristic only; not a plagiarism database.',
                )}
              </Notice>
              <div className="grid gap-3 sm:grid-cols-2">
                <Stat
                  label="Similarity risk"
                  value={`${num(originalityResult.similarityRisk, 0)}%`}
                />
                <Stat label="Words" value={num(asRec(originalityResult.metrics).words, 0)} />
              </div>
              {flags.length > 0 ? (
                <ul className="space-y-1 text-xs text-text-secondary">
                  {flags.map((flag, index) => (
                    <li key={str(flag.code, `flag-${index}`)}>
                      <span className="font-semibold text-text-primary">{str(flag.severity)}:</span>{' '}
                      {str(flag.message)}
                    </li>
                  ))}
                </ul>
              ) : null}
              <DataView data={originalityResult} />
            </div>
          ) : null}
        </Card>

        <Card title="Thesis formatting">
          <form className="space-y-3" onSubmit={handleFormat} noValidate>
            <div className="grid gap-3 sm:grid-cols-3">
              <SelectField
                label="Style"
                value={formatStyle}
                onChange={setFormatStyle}
                options={[
                  { value: 'apa', label: 'APA' },
                  { value: 'mla', label: 'MLA' },
                  { value: 'ieee', label: 'IEEE' },
                  { value: 'chicago', label: 'Chicago' },
                  { value: 'vancouver', label: 'Vancouver' },
                  { value: 'phd', label: 'PhD thesis' },
                  { value: 'pg', label: "Master's thesis" },
                  { value: 'ug', label: "Bachelor's project" },
                ]}
              />
              <TextField label="Title (optional)" value={formatTitle} onChange={setFormatTitle} />
              <TextField
                label="Author (optional)"
                value={formatAuthor}
                onChange={setFormatAuthor}
              />
            </div>
            <TextAreaField
              label="Thesis content"
              value={formatText}
              onChange={setFormatText}
              rows={5}
            />
            <ErrorAlert message={formatError} />
            <Button type="submit" disabled={formatting}>
              {formatting ? 'Formatting…' : 'Format thesis'}
            </Button>
          </form>
          {formatResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Style" value={str(formatResult.style)} />
                <Stat label="Words" value={num(asRec(formatResult.stats).wordCount, 0)} />
                <Stat label="Chapters" value={num(asRec(formatResult.stats).chapterCount, 0)} />
              </div>
              {checklist.length > 0 ? (
                <ul className="space-y-1 text-xs">
                  {checklist.map((item, index) => (
                    <li
                      key={str(item.id, `check-${index}`)}
                      className={item.done ? 'text-status-success' : 'text-text-secondary'}
                    >
                      {item.done ? '✓' : '○'} {str(item.item)} — {str(item.detail)}
                    </li>
                  ))}
                </ul>
              ) : null}
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-secondary p-3 text-xs text-text-primary">
                {formattedText}
              </pre>
              {formattedText ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadText('thesis-formatted.md', formattedText, 'text/markdown')
                  }
                >
                  Download markdown
                </Button>
              ) : null}
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}

export default function ResearchWorkspace() {
  const [activeTab, setActiveTab] = useState('literature');
  const tabs: WorkspaceTab[] = [
    {
      id: 'literature',
      label: 'Literature Matrix',
      icon: <Library className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'thesis',
      label: 'Thesis Studio',
      icon: <FileText className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title="Research workspace"
      description="Reference manager, literature review matrix and thesis writing studio."
      icon={<BookMarked className="size-4" aria-hidden="true" />}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      <div className="p-4 sm:p-6">
        {activeTab === 'literature' ? <LiteraturePanel /> : null}
        {activeTab === 'thesis' ? <ThesisPanel /> : null}
      </div>
    </WorkspaceShell>
  );
}
