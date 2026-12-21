/* eslint-disable no-nested-ternary -- compact tab/loading branches */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Label,
  Progress,
  Spinner,
  Textarea,
} from '@librechat/client';
import {
  BarChart3,
  ClipboardList,
  Download,
  FileUp,
  GraduationCap,
  Layers,
  ListChecks,
  MessageSquare,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ChangeEvent, ReactNode } from 'react';
import type { StudyExecutor } from './api';
import type { StudyTab } from './types';
import { dispatchStudyAtom, studyStateAtom } from './atoms';
import { WorkspaceShell } from '~/components/Workspace';
import useLocalize from '~/hooks/useLocalize';
import FlashcardsTab from './FlashcardsTab';
import { localizeStudy } from './labels';
import ProgressTab from './ProgressTab';
import TutorTab from './TutorTab';
import PlanTab from './PlanTab';
import QuizTab from './QuizTab';
import { cn } from '~/utils';

export interface StudyViewProps {
  executor: StudyExecutor;
  className?: string;
}

const ACCEPTED_NOTES = '.txt,.md,.markdown,.csv,.json,text/plain,text/markdown,application/json';

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error !== '') {
    return error;
  }
  return fallback;
}

function topicFromFilename(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
}

function downloadJson(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function StudyView({ executor, className }: StudyViewProps) {
  const localize = useLocalize();
  const state = useAtomValue(studyStateAtom);
  const dispatch = useSetAtom(dispatchStudyAtom);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [topic, setTopic] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [uploadedName, setUploadedName] = useState('');
  const [title, setTitle] = useState('');
  const notesInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const localizeRef = useRef(localize);
  localizeRef.current = localize;

  const { activeSet, sets, tab, busy, notice, error } = state;
  const creating = busy === 'create';

  const loadSets = useCallback(async () => {
    setLoadError(null);
    dispatch({ type: 'loading' });
    try {
      const loaded = await executor.listSets();
      dispatch({ type: 'sets_loaded', sets: loaded });
      if (loaded.length > 0) {
        dispatch({ type: 'set_selected', set: loaded[0] });
      }
    } catch (caught) {
      setLoadError(errorMessage(caught, localizeStudy(localizeRef.current, 'unavailable')));
      dispatch({ type: 'sets_loaded', sets: [] });
    }
  }, [dispatch, executor]);

  useEffect(() => {
    void loadSets();
  }, [loadSets]);

  const handleSelectSet = async (id: string) => {
    setConfirmDelete(false);
    setShowCreate(false);
    dispatch({ type: 'busy', busy: 'load' });
    try {
      const loaded = await executor.getSet(id);
      dispatch({ type: 'set_selected', set: loaded });
    } catch (caught) {
      dispatch({
        type: 'error',
        error: errorMessage(caught, localizeStudy(localize, 'errorGeneric')),
      });
    }
  };

  const handleStartCreate = () => {
    setConfirmDelete(false);
    setShowCreate(true);
    setLoadError(null);
    dispatch({ type: 'new_set' });
  };

  const handleNotesFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      setSourceText(text);
      setUploadedName(file.name);
      if (topic.trim() === '') {
        setTopic(topicFromFilename(file.name));
      }
    } catch {
      dispatch({ type: 'error', error: localizeStudy(localize, 'fileReadFailed') });
    }
  };

  const handleCreate = async () => {
    const trimmedTopic = topic.trim();
    const trimmedSource = sourceText.trim();
    if (trimmedTopic === '' && trimmedSource === '') {
      return;
    }
    dispatch({ type: 'busy', busy: 'create' });
    dispatch({ type: 'notice', notice: null });
    try {
      const created = await executor.createSet({
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(trimmedTopic ? { topic: trimmedTopic } : {}),
        ...(trimmedSource ? { sourceText: trimmedSource } : {}),
        sourceType: trimmedSource ? 'notes' : 'topic',
      });
      dispatch({ type: 'set_created', set: created });
      setShowCreate(false);
      setTopic('');
      setSourceText('');
      setTitle('');
      setUploadedName('');
    } catch (caught) {
      dispatch({
        type: 'error',
        error: errorMessage(caught, localizeStudy(localize, 'errorGeneric')),
      });
    }
  };

  const handleDelete = async () => {
    if (!activeSet) {
      return;
    }
    const id = activeSet.id;
    const remaining = sets.filter((entry) => entry.id !== id);
    dispatch({ type: 'busy', busy: 'delete' });
    try {
      await executor.deleteSet(id);
      dispatch({ type: 'set_removed', id });
      dispatch({ type: 'notice', notice: localizeStudy(localize, 'deleted') });
      setConfirmDelete(false);
      if (remaining.length > 0) {
        await handleSelectSet(remaining[0].id);
      }
    } catch (caught) {
      dispatch({
        type: 'error',
        error: errorMessage(caught, localizeStudy(localize, 'errorGeneric')),
      });
    }
  };

  const handleExport = async () => {
    if (!activeSet) {
      return;
    }
    dispatch({ type: 'busy', busy: 'export' });
    try {
      const payload = await executor.exportSet(activeSet.id);
      const slug = activeSet.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      downloadJson(`${slug || 'study-set'}.study.json`, payload);
      dispatch({ type: 'busy', busy: null });
      dispatch({ type: 'notice', notice: localizeStudy(localize, 'exportDone') });
    } catch (caught) {
      dispatch({
        type: 'error',
        error: errorMessage(caught, localizeStudy(localize, 'exportFailed')),
      });
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    dispatch({ type: 'busy', busy: 'import' });
    try {
      const text = await file.text();
      const payload: unknown = JSON.parse(text);
      const imported = await executor.importSet(payload);
      dispatch({ type: 'set_created', set: imported });
      setShowCreate(false);
      dispatch({ type: 'notice', notice: localizeStudy(localize, 'importDone') });
    } catch (caught) {
      dispatch({
        type: 'error',
        error: errorMessage(caught, localizeStudy(localize, 'importFailed')),
      });
    }
  };

  const tabs: Array<{ id: StudyTab; label: string; icon: ReactNode }> = [
    {
      id: 'plan',
      label: localizeStudy(localize, 'tabPlan'),
      icon: <ListChecks className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'tutor',
      label: localizeStudy(localize, 'tabTutor'),
      icon: <MessageSquare className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'quiz',
      label: localizeStudy(localize, 'tabQuiz'),
      icon: <ClipboardList className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'flashcards',
      label: localizeStudy(localize, 'tabFlashcards'),
      icon: <Layers className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'progress',
      label: localizeStudy(localize, 'tabProgress'),
      icon: <BarChart3 className="size-3.5" aria-hidden="true" />,
    },
  ];

  const sidebar = (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleStartCreate}
        data-testid="study-new-set"
      >
        <Plus className="size-4" aria-hidden="true" />
        {localizeStudy(localize, 'newSet')}
      </Button>
      {sets.length === 0 ? (
        <p className="px-1 text-xs text-text-secondary">{localizeStudy(localize, 'noSets')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {sets.map((entry) => {
            const selected = entry.id === activeSet?.id;
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => void handleSelectSet(entry.id)}
                  aria-current={selected ? 'true' : undefined}
                  className={cn(
                    'w-full rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                    selected
                      ? 'bg-surface-tertiary text-text-primary'
                      : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <span className="block truncate text-sm font-medium">{entry.title}</span>
                  <span className="mt-0.5 block truncate text-xs text-text-secondary">
                    {entry.topic}
                  </span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <Progress
                      className="h-1 flex-1"
                      value={entry.progress.mastery}
                      aria-label={localizeStudy(localize, 'progressMastery')}
                    />
                    <span className="text-xs text-text-secondary">{entry.progress.mastery}%</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const showCreateForm =
    showCreate || (sets.length === 0 && activeSet == null && loadError == null);

  const headerActions = (
    <>
      {notice != null && notice !== '' ? (
        <span role="status" className="text-xs text-text-secondary">
          {notice}
        </span>
      ) : null}
      {sets.length > 0 ? (
        <select
          aria-label={localizeStudy(localize, 'sidebarLabel')}
          value={activeSet?.id ?? ''}
          onChange={(event) => {
            if (event.target.value) {
              void handleSelectSet(event.target.value);
            }
          }}
          className="h-9 max-w-44 rounded-lg border border-border-light bg-surface-primary px-2 text-xs text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary lg:hidden"
        >
          <option value="">{localizeStudy(localize, 'sidebarLabel')}</option>
          {sets.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      ) : null}
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(event) => void handleImportFile(event)}
        data-testid="study-import-input"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy === 'import'}
        onClick={() => importInputRef.current?.click()}
        data-testid="study-import"
      >
        <Upload className="size-4" aria-hidden="true" />
        {localizeStudy(localize, 'importSet')}
      </Button>
      {activeSet ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy === 'export'}
            onClick={() => void handleExport()}
            data-testid="study-export"
          >
            <Download className="size-4" aria-hidden="true" />
            {localizeStudy(localize, 'exportSet')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={localizeStudy(localize, 'deleteSet')}
            onClick={() => setConfirmDelete((current) => !current)}
            data-testid="study-delete"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        </>
      ) : null}
    </>
  );

  const description = activeSet
    ? `${activeSet.topic} · ${localizeStudy(localize, 'progressMastery')} ${activeSet.progress.mastery}%`
    : localizeStudy(localize, 'description');

  return (
    <WorkspaceShell
      title={localizeStudy(localize, 'title')}
      description={description}
      icon={<GraduationCap className="size-4" aria-hidden="true" />}
      actions={headerActions}
      tabs={activeSet ? tabs : undefined}
      activeTab={tab}
      onTabChange={(id) => dispatch({ type: 'tab_changed', tab: id as StudyTab })}
      sidebar={sidebar}
      sidebarLabel={localizeStudy(localize, 'sidebarLabel')}
      className={className}
      loading={state.loading && sets.length === 0}
      loadingLabel={localizeStudy(localize, 'loading')}
      error={loadError}
      onRetry={() => void loadSets()}
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
        {confirmDelete && activeSet ? (
          <Alert variant="warning">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm">{localizeStudy(localize, 'deleteConfirm')}</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  {localizeStudy(localize, 'cancel')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy === 'delete'}
                  onClick={() => void handleDelete()}
                  data-testid="study-delete-confirm"
                >
                  {localizeStudy(localize, 'confirmDelete')}
                </Button>
              </div>
            </div>
          </Alert>
        ) : null}

        {showCreateForm ? (
          <form
            className="flex w-full max-w-3xl flex-col gap-4 rounded-xl border border-border-light bg-surface-secondary p-4 sm:p-6"
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreate();
            }}
          >
            <div>
              <h2 className="text-base font-semibold text-text-primary">
                {localizeStudy(localize, 'createHeading')}
              </h2>
              <p className="mt-1 text-xs text-text-secondary">
                {localizeStudy(localize, 'createDescription')}
              </p>
            </div>

            {error != null && error !== '' ? (
              <Alert variant="error">
                <span className="text-sm">{error}</span>
              </Alert>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="study-topic">{localizeStudy(localize, 'topicLabel')}</Label>
              <Input
                id="study-topic"
                value={topic}
                placeholder={localizeStudy(localize, 'topicPlaceholder')}
                onChange={(event) => setTopic(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="study-notes">{localizeStudy(localize, 'notesLabel')}</Label>
                <div className="flex items-center gap-2">
                  {uploadedName ? (
                    <span className="text-xs text-text-secondary">
                      {localizeStudy(localize, 'sourceNotes')}: {uploadedName}
                    </span>
                  ) : null}
                  <input
                    ref={notesInputRef}
                    type="file"
                    accept={ACCEPTED_NOTES}
                    className="hidden"
                    onChange={(event) => void handleNotesFile(event)}
                    data-testid="study-notes-input"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => notesInputRef.current?.click()}
                    data-testid="study-notes-upload"
                  >
                    <FileUp className="size-3.5" aria-hidden="true" />
                    {localizeStudy(localize, 'uploadNotes')}
                  </Button>
                </div>
              </div>
              <Textarea
                id="study-notes"
                value={sourceText}
                rows={6}
                placeholder={localizeStudy(localize, 'notesPlaceholder')}
                onChange={(event) => {
                  setSourceText(event.target.value);
                  if (event.target.value.trim() === '') {
                    setUploadedName('');
                  }
                }}
              />
              <p className="text-xs text-text-secondary">{localizeStudy(localize, 'uploadHint')}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="default"
                size="sm"
                disabled={creating || (topic.trim() === '' && sourceText.trim() === '')}
                data-testid="study-create-submit"
              >
                {creating ? <Spinner className="size-3.5" aria-hidden="true" /> : null}
                {localizeStudy(localize, creating ? 'creating' : 'create')}
              </Button>
              {sets.length > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowCreate(false);
                    dispatch({ type: 'new_set' });
                    dispatch({ type: 'error', error: null });
                    if (sets[0]) {
                      void handleSelectSet(sets[0].id);
                    }
                  }}
                >
                  {localizeStudy(localize, 'cancel')}
                </Button>
              ) : null}
            </div>
          </form>
        ) : activeSet ? (
          <div key={`${activeSet.id}-${tab}`}>
            {tab === 'plan' ? <PlanTab set={activeSet} executor={executor} /> : null}
            {tab === 'tutor' ? <TutorTab set={activeSet} executor={executor} /> : null}
            {tab === 'quiz' ? <QuizTab set={activeSet} executor={executor} /> : null}
            {tab === 'flashcards' ? <FlashcardsTab set={activeSet} executor={executor} /> : null}
            {tab === 'progress' ? <ProgressTab set={activeSet} executor={executor} /> : null}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <EmptyState
              icon={GraduationCap}
              title={localizeStudy(localize, 'emptyTitle')}
              description={localizeStudy(localize, 'emptyDescription')}
            />
            <Button type="button" variant="default" size="sm" onClick={handleStartCreate}>
              <Plus className="size-4" aria-hidden="true" />
              {localizeStudy(localize, 'newSet')}
            </Button>
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
