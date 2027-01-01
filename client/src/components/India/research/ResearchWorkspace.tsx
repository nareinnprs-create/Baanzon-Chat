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
import { localizeOrFallback } from '~/components/India/shared/localize';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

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
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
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
      setFormError(l('com_ui_india_research_paper_title_required', 'Paper title is required.'));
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
      setImportError(
        l(
          'com_ui_india_research_import_content_required',
          'Paste BibTeX or RIS content to import.',
        ),
      );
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
      setImportMessage(
        l('com_ui_india_research_imported_count', `Imported ${num(res.imported, 0)} paper(s).`),
      );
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
        <Stat
          label={l('com_ui_india_research_papers', 'Papers')}
          value={num(matrix.totalPapers, papers.length)}
        />
        <Stat label={l('com_ui_india_research_themes', 'Themes')} value={themes.length} />
        <Stat
          label={l('com_ui_india_research_with_findings', 'With findings')}
          value={num(coverage.withFindings, 0)}
        />
        <Stat
          label={l('com_ui_india_research_with_limitations', 'With limitations')}
          value={num(coverage.withLimitations, 0)}
        />
      </div>

      <Card
        title={l('com_ui_india_research_literature_matrix', 'Literature matrix')}
        actions={
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleExport('bibtex')}
            >
              {l('com_ui_india_research_export_bibtex', 'Export BibTeX')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => handleExport('ris')}>
              {l('com_ui_india_research_export_ris', 'Export RIS')}
            </Button>
          </div>
        }
      >
        <ErrorAlert message={exportError} />
        {themes.length === 0 && gaps.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_research_matrix_empty', 'Add papers to build the review matrix.')}
          </p>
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
                      {l(
                        'com_ui_india_research_theme_summary',
                        `${str(theme.theme)} · ${num(theme.count, 0)} paper(s)`,
                      )}
                    </div>
                    {asArray(theme.methodologies).length > 0 ? (
                      <p className="mt-1 text-xs text-text-secondary">
                        {l('com_ui_india_research_methods_label', 'Methods:')}{' '}
                        {asArray(theme.methodologies)
                          .map((m) => str(m))
                          .join('; ')}
                      </p>
                    ) : null}
                    {asArray(theme.findings).length > 0 ? (
                      <p className="mt-1 text-xs text-text-secondary">
                        {l('com_ui_india_research_findings_label', 'Findings:')}{' '}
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
                  {l('com_ui_india_research_gaps_heading', 'Research gaps')}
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
              {l(
                'com_ui_india_research_exported_format',
                `Exported ${exportOutput.format}`,
              )}
            </h3>
            <pre className="max-h-48 overflow-auto rounded-lg bg-surface-secondary p-3 text-xs text-text-primary">
              {exportOutput.content}
            </pre>
          </div>
        ) : null}
      </Card>

      <Card title={l('com_ui_india_research_papers', 'Papers')}>
        {loading && papers.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_research_loading_papers', 'Loading papers…')}
          </p>
        ) : papers.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_research_no_papers', 'No papers added yet.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                <tr>
                  <th className="py-2 pr-3">{l('com_ui_india_research_title', 'Title')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_research_authors', 'Authors')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_research_year', 'Year')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_research_venue', 'Venue')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_research_method', 'Method')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_research_findings', 'Findings')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_research_actions', 'Actions')}</th>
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
                          {l('com_ui_india_research_edit', 'Edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          aria-label={l(
                            'com_ui_india_research_delete_paper_label',
                            `Delete ${str(paper.title)}`,
                          )}
                          onClick={() => handleDelete(paper)}
                        >
                          {l('com_ui_india_research_delete', 'Delete')}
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
        <Card
          title={
            editingId
              ? l('com_ui_india_research_edit_paper', 'Edit paper')
              : l('com_ui_india_research_add_paper', 'Add paper')
          }
        >
          <form className="space-y-3" onSubmit={handleSubmit} noValidate>
            <TextField
              label={l('com_ui_india_research_title', 'Title')}
              value={form.title}
              onChange={(v) => setField('title', v)}
              required
            />
            <TextField
              label={l('com_ui_india_research_authors', 'Authors')}
              value={form.authors}
              onChange={(v) => setField('authors', v)}
              placeholder={l(
                'com_ui_india_research_authors_placeholder',
                "Separate with commas or 'and'",
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_research_year', 'Year')}
                type="number"
                value={form.year}
                onChange={(v) => setField('year', v)}
              />
              <SelectField
                label={l('com_ui_india_research_status', 'Status')}
                value={form.status}
                onChange={(v) => setField('status', v)}
                options={[
                  { value: 'to_read', label: l('com_ui_india_research_status_to_read', 'To read') },
                  { value: 'reading', label: l('com_ui_india_research_status_reading', 'Reading') },
                  { value: 'read', label: l('com_ui_india_research_status_read', 'Read') },
                  { value: 'cited', label: l('com_ui_india_research_status_cited', 'Cited') },
                  {
                    value: 'excluded',
                    label: l('com_ui_india_research_status_excluded', 'Excluded'),
                  },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_research_journal_venue', 'Journal / venue')}
                value={form.journal}
                onChange={(v) => setField('journal', v)}
              />
              <TextField
                label={l('com_ui_india_research_doi', 'DOI')}
                value={form.doi}
                onChange={(v) => setField('doi', v)}
              />
            </div>
            <TextField
              label={l('com_ui_india_research_tags', 'Tags (comma separated)')}
              value={form.tags}
              onChange={(v) => setField('tags', v)}
            />
            <TextAreaField
              label={l('com_ui_india_research_methodology', 'Methodology')}
              value={form.methodology}
              onChange={(v) => setField('methodology', v)}
              rows={2}
            />
            <TextAreaField
              label={l('com_ui_india_research_key_findings', 'Key findings')}
              value={form.findings}
              onChange={(v) => setField('findings', v)}
              rows={2}
            />
            <TextAreaField
              label={l('com_ui_india_research_limitations', 'Limitations')}
              value={form.limitations}
              onChange={(v) => setField('limitations', v)}
              rows={2}
            />
            <ErrorAlert message={formError} />
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {saving
                  ? l('com_ui_india_research_saving', 'Saving…')
                  : editingId
                    ? l('com_ui_india_research_update_paper', 'Update paper')
                    : l('com_ui_india_research_add_paper', 'Add paper')}
              </Button>
              {editingId ? (
                <Button type="button" variant="outline" onClick={resetForm}>
                  {l('com_ui_india_research_cancel', 'Cancel')}
                </Button>
              ) : null}
            </div>
          </form>
        </Card>

        <Card title={l('com_ui_india_research_import_references', 'Import references')}>
          <form className="space-y-3" onSubmit={handleImport} noValidate>
            <SelectField
              label={l('com_ui_india_research_format', 'Format')}
              value={importFormat}
              onChange={setImportFormat}
              options={[
                { value: 'bibtex', label: l('com_ui_india_research_format_bibtex', 'BibTeX') },
                { value: 'ris', label: l('com_ui_india_research_format_ris', 'RIS') },
              ]}
            />
            <TextAreaField
              label={l('com_ui_india_research_reference_content', 'Reference file content')}
              value={importContent}
              onChange={setImportContent}
              rows={10}
              placeholder={l(
                'com_ui_india_research_reference_content_placeholder',
                '@article{key, title={...}, ...} or TY  - JOUR ...',
              )}
            />
            <ErrorAlert message={importError} />
            {importMessage ? <Notice variant="success">{importMessage}</Notice> : null}
            <Button type="submit" disabled={importing}>
              {importing
                ? l('com_ui_india_research_importing', 'Importing…')
                : l('com_ui_india_research_import_papers', 'Import papers')}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

const emptyChapter = { chapterNo: '1', title: '', status: 'draft', content: '' };

function ThesisPanel() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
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
      setFormError(l('com_ui_india_research_chapter_title_required', 'Chapter title is required.'));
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
      setCommentError(l('com_ui_india_research_comment_required', 'Comment text is required.'));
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
      setOriginalityError(
        l('com_ui_india_research_originality_text_required', 'Paste text to check originality.'),
      );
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
      setFormatError(
        l('com_ui_india_research_format_text_required', 'Paste thesis content to format.'),
      );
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
        <Card title={l('com_ui_india_research_chapters', 'Chapters')}>
          {loading && chapters.length === 0 ? (
            <p className="text-sm text-text-secondary">
              {l('com_ui_india_research_loading_chapters', 'Loading chapters…')}
            </p>
          ) : chapters.length === 0 ? (
            <p className="text-sm text-text-secondary">
              {l(
                'com_ui_india_research_no_chapters',
                'No chapters yet. Add your first chapter.',
              )}
            </p>
          ) : (
            <ul className="space-y-2">
              {chapters.map((chapter, index) => (
                <li
                  key={str(chapter.id, `chapter-${index}`)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light p-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-text-primary">
                      {l(
                        'com_ui_india_research_chapter_heading',
                        `Chapter ${str(chapter.chapterNo, '1')}: ${str(chapter.title)}`,
                      )}
                    </div>
                    <div className="text-xs text-text-secondary">
                      {l(
                        'com_ui_india_research_chapter_meta',
                        `${str(chapter.status, 'draft')} · ${num(chapter.wordCount, 0)} words`,
                      )}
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
                      {selectedId === str(chapter.id)
                        ? l('com_ui_india_research_open', 'Open')
                        : l('com_ui_india_research_view', 'View')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleChapterEdit(chapter)}
                    >
                      {l('com_ui_india_research_edit', 'Edit')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      aria-label={l(
                        'com_ui_india_research_delete_chapter_label',
                        `Delete chapter ${str(chapter.title)}`,
                      )}
                      onClick={() => handleChapterDelete(chapter)}
                    >
                      {l('com_ui_india_research_delete', 'Delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title={
            editingId
              ? l('com_ui_india_research_edit_chapter', 'Edit chapter')
              : l('com_ui_india_research_add_chapter', 'Add chapter')
          }
        >
          <form className="space-y-3" onSubmit={handleChapterSubmit} noValidate>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_research_chapter_number', 'Chapter number')}
                type="number"
                value={form.chapterNo}
                onChange={(v) => setForm((prev) => ({ ...prev, chapterNo: v }))}
              />
              <SelectField
                label={l('com_ui_india_research_status', 'Status')}
                value={form.status}
                onChange={(v) => setForm((prev) => ({ ...prev, status: v }))}
                options={[
                  { value: 'draft', label: l('com_ui_india_research_chapter_status_draft', 'Draft') },
                  {
                    value: 'in_progress',
                    label: l('com_ui_india_research_chapter_status_in_progress', 'In progress'),
                  },
                  {
                    value: 'review',
                    label: l('com_ui_india_research_chapter_status_review', 'Review'),
                  },
                  {
                    value: 'approved',
                    label: l('com_ui_india_research_chapter_status_approved', 'Approved'),
                  },
                  { value: 'done', label: l('com_ui_india_research_chapter_status_done', 'Done') },
                ]}
              />
            </div>
            <TextField
              label={l('com_ui_india_research_chapter_title', 'Chapter title')}
              value={form.title}
              onChange={(v) => setForm((prev) => ({ ...prev, title: v }))}
              required
            />
            <TextAreaField
              label={l('com_ui_india_research_content', 'Content')}
              value={form.content}
              onChange={(v) => setForm((prev) => ({ ...prev, content: v }))}
              rows={6}
            />
            <ErrorAlert message={formError} />
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {saving
                  ? l('com_ui_india_research_saving', 'Saving…')
                  : editingId
                    ? l('com_ui_india_research_update_chapter', 'Update chapter')
                    : l('com_ui_india_research_add_chapter', 'Add chapter')}
              </Button>
              {editingId ? (
                <Button type="button" variant="outline" onClick={resetForm}>
                  {l('com_ui_india_research_cancel', 'Cancel')}
                </Button>
              ) : null}
            </div>
          </form>
        </Card>
      </div>

      {selected ? (
        <Card
          title={l(
            'com_ui_india_research_chapter_heading',
            `Chapter ${str(selected.chapterNo, '1')}: ${str(selected.title)}`,
          )}
        >
          <p className="whitespace-pre-wrap text-sm text-text-primary">{str(selected.content)}</p>
          <div className="mt-4 space-y-3 border-t border-border-light pt-4">
            <h3 className="text-sm font-semibold text-text-primary">
              {l('com_ui_india_research_supervisor_comments', 'Supervisor comments')}
            </h3>
            {selectedComments.length === 0 ? (
              <p className="text-xs text-text-secondary">
                {l('com_ui_india_research_no_comments', 'No comments yet.')}
              </p>
            ) : (
              <ul className="space-y-2">
                {selectedComments.map((comment, index) => (
                  <li
                    key={str(comment.id, `comment-${index}`)}
                    className="rounded-lg border border-border-light p-2 text-sm"
                  >
                    <div className="text-xs text-text-secondary">
                      {str(comment.author, l('com_ui_india_research_supervisor', 'Supervisor'))} ·{' '}
                      {str(comment.status, 'open')}
                    </div>
                    <p className="mt-1 text-text-primary">{str(comment.text)}</p>
                  </li>
                ))}
              </ul>
            )}
            <form className="space-y-2" onSubmit={handleComment} noValidate>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <TextField
                  label={l('com_ui_india_research_add_comment', 'Add comment')}
                  value={commentText}
                  onChange={setCommentText}
                />
                <TextField
                  label={l('com_ui_india_research_author_optional', 'Author (optional)')}
                  value={commentAuthor}
                  onChange={setCommentAuthor}
                />
              </div>
              <ErrorAlert message={commentError} />
              <Button type="submit" size="sm">
                {l('com_ui_india_research_post_comment', 'Post comment')}
              </Button>
            </form>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={l('com_ui_india_research_originality_title', 'Originality self-check')}>
          <form className="space-y-3" onSubmit={handleOriginality} noValidate>
            <TextAreaField
              label={l('com_ui_india_research_text_to_check', 'Text to check')}
              value={originalityText}
              onChange={setOriginalityText}
              rows={5}
            />
            <ErrorAlert message={originalityError} />
            <Button type="submit" disabled={checking}>
              {checking
                ? l('com_ui_india_research_checking', 'Checking…')
                : l('com_ui_india_research_check_originality', 'Check originality')}
            </Button>
          </form>
          {originalityResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <Notice variant="warning">
                {str(
                  originalityResult.disclaimer,
                  l(
                    'com_ui_india_research_originality_disclaimer',
                    'Self-check heuristic only; not a plagiarism database.',
                  ),
                )}
              </Notice>
              <div className="grid gap-3 sm:grid-cols-2">
                <Stat
                  label={l('com_ui_india_research_similarity_risk', 'Similarity risk')}
                  value={`${num(originalityResult.similarityRisk, 0)}%`}
                />
                <Stat
                  label={l('com_ui_india_research_words', 'Words')}
                  value={num(asRec(originalityResult.metrics).words, 0)}
                />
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

        <Card title={l('com_ui_india_research_formatting_title', 'Thesis formatting')}>
          <form className="space-y-3" onSubmit={handleFormat} noValidate>
            <div className="grid gap-3 sm:grid-cols-3">
              <SelectField
                label={l('com_ui_india_research_style', 'Style')}
                value={formatStyle}
                onChange={setFormatStyle}
                options={[
                  { value: 'apa', label: l('com_ui_india_research_style_apa', 'APA') },
                  { value: 'mla', label: l('com_ui_india_research_style_mla', 'MLA') },
                  { value: 'ieee', label: l('com_ui_india_research_style_ieee', 'IEEE') },
                  {
                    value: 'chicago',
                    label: l('com_ui_india_research_style_chicago', 'Chicago'),
                  },
                  {
                    value: 'vancouver',
                    label: l('com_ui_india_research_style_vancouver', 'Vancouver'),
                  },
                  { value: 'phd', label: l('com_ui_india_research_style_phd', 'PhD thesis') },
                  { value: 'pg', label: l('com_ui_india_research_style_pg', "Master's thesis") },
                  {
                    value: 'ug',
                    label: l('com_ui_india_research_style_ug', "Bachelor's project"),
                  },
                ]}
              />
              <TextField
                label={l('com_ui_india_research_title_optional', 'Title (optional)')}
                value={formatTitle}
                onChange={setFormatTitle}
              />
              <TextField
                label={l('com_ui_india_research_author_optional', 'Author (optional)')}
                value={formatAuthor}
                onChange={setFormatAuthor}
              />
            </div>
            <TextAreaField
              label={l('com_ui_india_research_thesis_content', 'Thesis content')}
              value={formatText}
              onChange={setFormatText}
              rows={5}
            />
            <ErrorAlert message={formatError} />
            <Button type="submit" disabled={formatting}>
              {formatting
                ? l('com_ui_india_research_formatting', 'Formatting…')
                : l('com_ui_india_research_format_thesis', 'Format thesis')}
            </Button>
          </form>
          {formatResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat
                  label={l('com_ui_india_research_style', 'Style')}
                  value={str(formatResult.style)}
                />
                <Stat
                  label={l('com_ui_india_research_words', 'Words')}
                  value={num(asRec(formatResult.stats).wordCount, 0)}
                />
                <Stat
                  label={l('com_ui_india_research_chapters', 'Chapters')}
                  value={num(asRec(formatResult.stats).chapterCount, 0)}
                />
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
                  {l('com_ui_india_research_download_markdown', 'Download markdown')}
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
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [activeTab, setActiveTab] = useState('literature');
  const tabs: WorkspaceTab[] = [
    {
      id: 'literature',
      label: l('com_ui_india_research_tab_literature', 'Literature Matrix'),
      icon: <Library className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'thesis',
      label: l('com_ui_india_research_tab_thesis', 'Thesis Studio'),
      icon: <FileText className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title={l('com_ui_india_research_workspace_title', 'Research workspace')}
      description={l(
        'com_ui_india_research_description',
        'Reference manager, literature review matrix and thesis writing studio.',
      )}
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
