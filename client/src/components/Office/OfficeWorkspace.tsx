import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { Alert, Button, Input, Textarea } from '@librechat/client';
import {
  Copy,
  Download,
  FileText,
  Plus,
  Presentation,
  Printer,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type {
  OfficeAssistAction,
  OfficeContent,
  OfficeDocument,
  OfficeDocumentKind,
  OfficeDocumentSummary,
  OfficeExportFormat,
} from './types';
import type { OfficeApi } from './api';
import {
  officeActiveDocumentAtom,
  officeAssistBusyAtom,
  officeAssistErrorAtom,
  officeAssistNoticeAtom,
  officeAssistOpenAtom,
  officeDocumentsAtom,
  officeErrorAtom,
  officeExportErrorAtom,
  officeExportingAtom,
  officeKindAtom,
  officePrintingAtom,
  officeSaveStateAtom,
  officeStatusAtom,
} from './atoms';
import {
  countDocumentItems,
  defaultTitleForKind,
  docContentOf,
  emptyContentForKind,
  sheetContentOf,
  slidesContentOf,
} from './model';
import { OFFICE_CONFLICT_ERROR, officeApi as defaultOfficeApi, readFileAsDataUrl } from './api';
import { OFFICE_LABELS as L, useOfficeLocalize } from './labels';
import { WorkspaceShell } from '~/components/Workspace';
import OfficePrintDocument from './OfficePrintDocument';
import AiAssistPanel from './AiAssistPanel';
import SheetsEditor from './SheetsEditor';
import SlidesEditor from './SlidesEditor';
import DocsEditor from './DocsEditor';
import { cn } from '~/utils';

/** Mirrors the server-side Office import cap (10 MB) for an early UI error. */
const OFFICE_IMPORT_MAX_BYTES = 10 * 1024 * 1024;

export interface OfficeWorkspaceProps {
  api?: OfficeApi;
  /** Debounce before autosaving edits; tests can set a small value. */
  autosaveDelayMs?: number;
  initialKind?: OfficeDocumentKind;
  className?: string;
}

const EXPORT_FORMAT_BY_KIND: Record<OfficeDocumentKind, 'docx' | 'pptx' | 'xlsx'> = {
  doc: 'docx',
  slides: 'pptx',
  sheet: 'xlsx',
};

const EXPORT_LABEL_BY_FORMAT: Record<'docx' | 'pptx' | 'xlsx', keyof typeof L> = {
  docx: 'exportDocx',
  pptx: 'exportPptx',
  xlsx: 'exportXlsx',
};

const SAVE_STATUS_LABEL_KEYS: Record<'saved' | 'dirty' | 'saving' | 'error', keyof typeof L> = {
  saved: 'saved',
  saving: 'saving',
  dirty: 'unsaved',
  error: 'saveFailed',
};

function summaryFromDocument(document: OfficeDocument): OfficeDocumentSummary {
  return {
    id: document.id,
    kind: document.kind,
    title: document.title,
    itemCount: countDocumentItems(document.kind, document.content),
    lastExportedAt: document.lastExportedAt,
    lastExportFormat: document.lastExportFormat,
    exportCount: document.exportCount,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

/**
 * Docs / Slides / Sheets workspace: document list, create/duplicate/delete,
 * autosave, per-kind editors, AI assist and Office/PDF export. All state is
 * feature-owned Jotai; network calls go through the injectable `api`.
 */
export default function OfficeWorkspace({
  api,
  autosaveDelayMs = 800,
  initialKind,
  className,
}: OfficeWorkspaceProps) {
  const t = useOfficeLocalize();
  const apiRef = useRef<OfficeApi>(api ?? defaultOfficeApi);
  useEffect(() => {
    apiRef.current = api ?? defaultOfficeApi;
  }, [api]);

  const [kind, setKind] = useAtom(officeKindAtom);
  const [documents, setDocuments] = useAtom(officeDocumentsAtom);
  const [activeDocument, setActiveDocument] = useAtom(officeActiveDocumentAtom);
  const [status, setStatus] = useAtom(officeStatusAtom);
  const [error, setError] = useAtom(officeErrorAtom);
  const [saveState, setSaveState] = useAtom(officeSaveStateAtom);
  const [exportError, setExportError] = useAtom(officeExportErrorAtom);
  const [exporting, setExporting] = useAtom(officeExportingAtom);
  const [assistOpen, setAssistOpen] = useAtom(officeAssistOpenAtom);
  const [assistBusy, setAssistBusy] = useAtom(officeAssistBusyAtom);
  const [assistError, setAssistError] = useAtom(officeAssistErrorAtom);
  const [assistNotice, setAssistNotice] = useAtom(officeAssistNoticeAtom);
  const [printing, setPrinting] = useAtom(officePrintingAtom);
  const [actionError, setActionError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const activeDocRef = useRef<OfficeDocument | null>(activeDocument);
  const saveStateRef = useRef(saveState);
  const editVersionRef = useRef(0);
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const localizeRef = useRef(t);
  useEffect(() => {
    activeDocRef.current = activeDocument;
  }, [activeDocument]);
  useEffect(() => {
    saveStateRef.current = saveState;
  }, [saveState]);
  useEffect(() => {
    localizeRef.current = t;
  }, [t]);

  const loadDocuments = useCallback(
    async (kindToLoad: OfficeDocumentKind) => {
      setStatus('loading');
      setError(null);
      try {
        const list = await apiRef.current.listDocuments(kindToLoad);
        setDocuments(list);
        if (list.length > 0) {
          const doc = await apiRef.current.getDocument(list[0].id);
          editVersionRef.current += 1;
          setActiveDocument(doc);
          setSaveState('saved');
        } else {
          editVersionRef.current += 1;
          setActiveDocument(null);
          setSaveState('saved');
        }
        setStatus('ready');
      } catch {
        setStatus('error');
        setError(localizeRef.current(L.listFailed));
      }
    },
    [setActiveDocument, setDocuments, setError, setSaveState, setStatus],
  );

  useEffect(() => {
    const startKind = initialKind ?? 'doc';
    if (startKind !== kind) {
      setKind(startKind);
    }
    void loadDocuments(startKind);
    // Mount-only: reloads are triggered by explicit tab/retry handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistActive = useCallback(async (): Promise<boolean> => {
    if (saveInFlightRef.current) {
      await saveInFlightRef.current;
    }
    const doc = activeDocRef.current;
    if (!doc) {
      return true;
    }
    if (saveStateRef.current === 'saved') {
      return true;
    }
    const version = editVersionRef.current;
    saveStateRef.current = 'saving';
    setSaveState('saving');
    const task = (async () => {
      try {
        const saved = await apiRef.current.updateDocument(doc.id, {
          title: doc.title.trim() || defaultTitleForKind(doc.kind),
          content: doc.content,
          ...(doc.updatedAt ? { baseUpdatedAt: doc.updatedAt } : {}),
        });
        setDocuments((prev) =>
          prev.map((item) =>
            item.id === saved.id
              ? {
                  ...item,
                  title: saved.title,
                  itemCount: countDocumentItems(saved.kind, saved.content),
                  updatedAt: saved.updatedAt,
                  lastExportedAt: saved.lastExportedAt,
                  lastExportFormat: saved.lastExportFormat,
                  exportCount: saved.exportCount,
                }
              : item,
          ),
        );
        if (activeDocRef.current?.id === saved.id) {
          setActiveDocument((prev) =>
            prev && prev.id === saved.id
              ? {
                  ...prev,
                  updatedAt: saved.updatedAt,
                  lastExportedAt: saved.lastExportedAt,
                  lastExportFormat: saved.lastExportFormat,
                  exportCount: saved.exportCount,
                }
              : prev,
          );
          if (editVersionRef.current === version) {
            saveStateRef.current = 'saved';
            setSaveState('saved');
          } else {
            saveStateRef.current = 'dirty';
            setSaveState('dirty');
          }
        }
        return true;
      } catch (caught) {
        if (activeDocRef.current?.id === doc.id) {
          saveStateRef.current = 'error';
          setSaveState('error');
          if (caught instanceof Error && caught.message === OFFICE_CONFLICT_ERROR) {
            setActionError(localizeRef.current(L.saveConflict));
          }
        }
        return false;
      }
    })();
    const settled = task.then(
      () => undefined,
      () => undefined,
    );
    saveInFlightRef.current = settled;
    try {
      return await task;
    } finally {
      if (saveInFlightRef.current === settled) {
        saveInFlightRef.current = null;
      }
    }
  }, [setActiveDocument, setDocuments, setSaveState]);

  useEffect(() => {
    setCommentText('');
    setCommentError(null);
    setEditingCommentId(null);
    setEditingCommentText('');
  }, [activeDocument?.id]);

  useEffect(() => {
    if (!activeDocument || saveState !== 'dirty') {
      return;
    }
    const timer = setTimeout(() => {
      void persistActive();
    }, autosaveDelayMs);
    return () => clearTimeout(timer);
  }, [activeDocument, saveState, autosaveDelayMs, persistActive]);

  useEffect(() => {
    if (saveState !== 'dirty' && saveState !== 'error') {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [saveState]);

  const editActiveDocument = useCallback(
    (updater: (doc: OfficeDocument) => OfficeDocument) => {
      editVersionRef.current += 1;
      saveStateRef.current = 'dirty';
      setActiveDocument((prev) => (prev ? updater(prev) : prev));
      setSaveState('dirty');
    },
    [setActiveDocument, setSaveState],
  );

  const clearTransientErrors = useCallback(() => {
    setActionError(null);
    setExportError(null);
  }, [setExportError]);

  const handleSwitchKind = useCallback(
    async (nextKind: string) => {
      if (nextKind !== 'doc' && nextKind !== 'slides' && nextKind !== 'sheet') {
        return;
      }
      if (nextKind === kind) {
        return;
      }
      await persistActive();
      clearTransientErrors();
      setAssistOpen(false);
      setAssistError(null);
      setAssistNotice(null);
      setKind(nextKind);
      setActiveDocument(null);
      setDocuments([]);
      await loadDocuments(nextKind);
    },
    [
      clearTransientErrors,
      kind,
      loadDocuments,
      persistActive,
      setActiveDocument,
      setAssistError,
      setAssistNotice,
      setAssistOpen,
      setDocuments,
      setKind,
    ],
  );

  const handleRetryLoad = useCallback(() => {
    void loadDocuments(kind);
  }, [kind, loadDocuments]);

  const handleSelectDocument = useCallback(
    async (id: string) => {
      if (activeDocument?.id === id) {
        return;
      }
      await persistActive();
      clearTransientErrors();
      setStatus('loading');
      try {
        const doc = await apiRef.current.getDocument(id);
        editVersionRef.current += 1;
        setActiveDocument(doc);
        setSaveState('saved');
        setStatus('ready');
      } catch {
        setStatus('error');
        setError(localizeRef.current(L.openFailed));
      }
    },
    [
      activeDocument?.id,
      clearTransientErrors,
      persistActive,
      setActiveDocument,
      setError,
      setSaveState,
      setStatus,
    ],
  );

  const handleCreate = useCallback(async () => {
    await persistActive();
    clearTransientErrors();
    try {
      const created = await apiRef.current.createDocument({
        kind,
        title: defaultTitleForKind(kind),
        content: emptyContentForKind(kind),
      });
      editVersionRef.current += 1;
      setDocuments((prev) => [summaryFromDocument(created), ...prev]);
      setActiveDocument(created);
      setSaveState('saved');
      setStatus('ready');
    } catch {
      setActionError(localizeRef.current(L.createFailed));
    }
  }, [
    clearTransientErrors,
    kind,
    persistActive,
    setActiveDocument,
    setDocuments,
    setSaveState,
    setStatus,
  ]);

  const handleDuplicate = useCallback(
    async (id: string) => {
      await persistActive();
      clearTransientErrors();
      try {
        const copy = await apiRef.current.duplicateDocument(id);
        editVersionRef.current += 1;
        setDocuments((prev) => [summaryFromDocument(copy), ...prev]);
        setActiveDocument(copy);
        setSaveState('saved');
      } catch {
        setActionError(localizeRef.current(L.duplicateFailed));
      }
    },
    [clearTransientErrors, persistActive, setActiveDocument, setDocuments, setSaveState],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      clearTransientErrors();
      try {
        await apiRef.current.deleteDocument(id);
      } catch {
        setActionError(localizeRef.current(L.deleteFailed));
        return;
      }
      const remaining = documents.filter((item) => item.id !== id);
      setDocuments(remaining);
      if (activeDocument?.id !== id) {
        return;
      }
      editVersionRef.current += 1;
      if (remaining.length === 0) {
        setActiveDocument(null);
        setSaveState('saved');
        return;
      }
      setStatus('loading');
      try {
        const next = await apiRef.current.getDocument(remaining[0].id);
        setActiveDocument(next);
        setSaveState('saved');
        setStatus('ready');
      } catch {
        setActiveDocument(null);
        setSaveState('saved');
        setStatus('error');
        setError(localizeRef.current(L.openFailed));
      }
    },
    [
      activeDocument?.id,
      clearTransientErrors,
      documents,
      setActiveDocument,
      setDocuments,
      setError,
      setSaveState,
      setStatus,
    ],
  );

  const handleImportFile = useCallback(
    async (file: File) => {
      clearTransientErrors();
      if (file.size > OFFICE_IMPORT_MAX_BYTES) {
        setActionError(localizeRef.current(L.importTooLarge));
        return;
      }
      setImporting(true);
      try {
        await persistActive();
        const data = await readFileAsDataUrl(file);
        const imported = await apiRef.current.importDocument({ filename: file.name, data });
        editVersionRef.current += 1;
        setKind(imported.kind);
        setActiveDocument(imported);
        setSaveState('saved');
        setStatus('ready');
        try {
          const list = await apiRef.current.listDocuments(imported.kind);
          setDocuments(list.length > 0 ? list : [summaryFromDocument(imported)]);
        } catch {
          setDocuments([summaryFromDocument(imported)]);
        }
      } catch {
        setActionError(localizeRef.current(L.importFailed));
      } finally {
        setImporting(false);
      }
    },
    [
      clearTransientErrors,
      persistActive,
      setActiveDocument,
      setDocuments,
      setKind,
      setSaveState,
      setStatus,
    ],
  );

  const handleContentChange = useCallback(
    (content: OfficeContent) => {
      editActiveDocument((doc) => ({ ...doc, content }));
    },
    [editActiveDocument],
  );

  const handleTitleChange = useCallback(
    (title: string) => {
      editActiveDocument((doc) => ({ ...doc, title }));
    },
    [editActiveDocument],
  );

  const handleAddComment = useCallback(async () => {
    const doc = activeDocRef.current;
    const text = commentText.trim();
    if (!doc || !text || commentBusy) {
      return;
    }
    setCommentBusy(true);
    setCommentError(null);
    try {
      const saved = await apiRef.current.addComment(doc.id, text);
      if (activeDocRef.current?.id === doc.id) {
        setActiveDocument((prev) =>
          prev && prev.id === doc.id
            ? { ...prev, comments: saved.comments, updatedAt: saved.updatedAt }
            : prev,
        );
      }
      setDocuments((prev) =>
        prev.map((item) => (item.id === doc.id ? { ...item, updatedAt: saved.updatedAt } : item)),
      );
      setCommentText('');
    } catch {
      setCommentError(localizeRef.current(L.commentFailed));
    } finally {
      setCommentBusy(false);
    }
  }, [commentBusy, commentText, setActiveDocument, setDocuments]);

  const applyCommentUpdate = useCallback(
    (docId: string, saved: OfficeDocument) => {
      if (activeDocRef.current?.id === docId) {
        setActiveDocument((prev) =>
          prev && prev.id === docId
            ? { ...prev, comments: saved.comments, updatedAt: saved.updatedAt }
            : prev,
        );
      }
      setDocuments((prev) =>
        prev.map((item) => (item.id === docId ? { ...item, updatedAt: saved.updatedAt } : item)),
      );
    },
    [setActiveDocument, setDocuments],
  );

  const handleStartEditComment = useCallback((commentId: string, text: string) => {
    setCommentError(null);
    setEditingCommentId(commentId);
    setEditingCommentText(text);
  }, []);

  const handleCancelEditComment = useCallback(() => {
    setEditingCommentId(null);
    setEditingCommentText('');
  }, []);

  const handleUpdateComment = useCallback(async () => {
    const doc = activeDocRef.current;
    const commentId = editingCommentId;
    const text = editingCommentText.trim();
    if (!doc || !commentId || !text || commentBusy) {
      return;
    }
    setCommentBusy(true);
    setCommentError(null);
    try {
      const saved = await apiRef.current.updateComment(doc.id, commentId, text);
      applyCommentUpdate(doc.id, saved);
      setEditingCommentId(null);
      setEditingCommentText('');
    } catch {
      setCommentError(localizeRef.current(L.commentUpdateFailed));
    } finally {
      setCommentBusy(false);
    }
  }, [applyCommentUpdate, commentBusy, editingCommentId, editingCommentText]);

  const handleDeleteComment = useCallback(
    async (commentId: string) => {
      const doc = activeDocRef.current;
      if (!doc || commentBusy) {
        return;
      }
      setCommentBusy(true);
      setCommentError(null);
      try {
        const saved = await apiRef.current.deleteComment(doc.id, commentId);
        applyCommentUpdate(doc.id, saved);
        if (editingCommentId === commentId) {
          setEditingCommentId(null);
          setEditingCommentText('');
        }
      } catch {
        setCommentError(localizeRef.current(L.commentFailed));
      } finally {
        setCommentBusy(false);
      }
    },
    [applyCommentUpdate, commentBusy, editingCommentId],
  );

  const handleAssist = useCallback(
    async (action: OfficeAssistAction, prompt: string) => {
      const doc = activeDocRef.current;
      if (!doc) {
        return;
      }
      setAssistBusy(true);
      setAssistError(null);
      setAssistNotice(null);
      try {
        const result = await apiRef.current.assist({
          kind: doc.kind,
          action,
          prompt,
          ...(action === 'rewrite' ? { content: doc.content } : {}),
        });
        editActiveDocument((current) => ({ ...current, content: result.content }));
        const notice = result.fallback
          ? `${localizeRef.current(L.aiSuccess)} ${localizeRef.current(L.aiFallback)}`
          : localizeRef.current(L.aiSuccess);
        setAssistNotice(notice);
      } catch {
        setAssistError(localizeRef.current(L.aiFailed));
      } finally {
        setAssistBusy(false);
      }
    },
    [editActiveDocument, setAssistBusy, setAssistError, setAssistNotice],
  );

  const handleExport = useCallback(
    async (format: OfficeExportFormat) => {
      const doc = activeDocRef.current;
      if (!doc) {
        return;
      }
      setExporting(format);
      setExportError(null);
      try {
        await apiRef.current.exportDocument({ id: doc.id, title: doc.title }, format);
        try {
          const refreshed = await apiRef.current.getDocument(doc.id);
          if (activeDocRef.current?.id === doc.id) {
            setActiveDocument((prev) =>
              prev && prev.id === doc.id
                ? {
                    ...prev,
                    lastExportedAt: refreshed.lastExportedAt,
                    lastExportFormat: refreshed.lastExportFormat,
                    exportCount: refreshed.exportCount,
                  }
                : prev,
            );
            setDocuments((prev) =>
              prev.map((item) =>
                item.id === doc.id
                  ? {
                      ...item,
                      lastExportedAt: refreshed.lastExportedAt,
                      lastExportFormat: refreshed.lastExportFormat,
                      exportCount: refreshed.exportCount,
                    }
                  : item,
              ),
            );
          }
        } catch {
          // Export succeeded; metadata refresh is best effort.
        }
      } catch (caught) {
        const status = (caught as { response?: { status?: number } } | null)?.response?.status;
        setExportError(localizeRef.current(status === 413 ? L.exportTooLarge : L.exportFailed));
      } finally {
        setExporting(null);
      }
    },
    [setActiveDocument, setDocuments, setExportError, setExporting],
  );

  const handlePrint = useCallback(() => {
    setPrinting(true);
    setTimeout(() => {
      try {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        }
      } finally {
        setPrinting(false);
      }
    }, 50);
  }, [setPrinting]);

  const tabs = useMemo(
    () => [
      {
        id: 'doc',
        label: t(L.tabDocs),
        icon: <FileText className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'slides',
        label: t(L.tabSlides),
        icon: <Presentation className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'sheet',
        label: t(L.tabSheets),
        icon: <Table2 className="size-3.5" aria-hidden="true" />,
      },
    ],
    [t],
  );

  const saveStatusLabel = t(L[SAVE_STATUS_LABEL_KEYS[saveState]]);

  const renderDocumentList = () => (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
          {t(L.documents)}
        </h2>
        <Button type="button" variant="outline" size="sm" onClick={() => void handleCreate()}>
          <Plus className="size-3.5" aria-hidden="true" />
          {t(L.newDocument)}
        </Button>
      </div>
      {documents.length === 0 ? (
        <p className="text-xs text-text-secondary">{t(L.emptyDescription)}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {documents.map((item) => {
            const selected = activeDocument?.id === item.id;
            return (
              <li
                key={item.id}
                className={cn(
                  'flex flex-col gap-1 rounded-lg border p-2',
                  selected
                    ? 'border-border-heavy bg-surface-tertiary'
                    : 'border-border-light bg-surface-primary',
                )}
              >
                <button
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => void handleSelectDocument(item.id)}
                  className="flex flex-col items-start gap-0.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  <span className="line-clamp-2 text-sm font-medium text-text-primary">
                    {item.title}
                  </span>
                  <span className="text-[11px] text-text-secondary">
                    {t(L.updated, { 0: item.updatedAt ? item.updatedAt.slice(0, 10) : '—' })}
                  </span>
                </button>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t(L.duplicate)}
                    onClick={() => void handleDuplicate(item.id)}
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t(L.delete)}
                    onClick={() => void handleDelete(item.id)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const exportFormat = activeDocument ? EXPORT_FORMAT_BY_KIND[activeDocument.kind] : null;
  const isExporting = exporting != null;

  let content: ReactNode;
  if (activeDocument) {
    const activeKind = activeDocument.kind;
    let editorNode: ReactNode;
    if (activeKind === 'doc') {
      editorNode = (
        <DocsEditor content={docContentOf(activeDocument)} onChange={handleContentChange} />
      );
    } else if (activeKind === 'slides') {
      editorNode = (
        <SlidesEditor content={slidesContentOf(activeDocument)} onChange={handleContentChange} />
      );
    } else {
      editorNode = (
        <SheetsEditor content={sheetContentOf(activeDocument)} onChange={handleContentChange} />
      );
    }
    content = (
      <div className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-col gap-2 lg:hidden">
          <label className="flex flex-col gap-1 text-xs text-text-secondary">
            {t(L.mobileDocuments)}
            <select
              aria-label={t(L.mobileDocuments)}
              value={activeDocument.id}
              onChange={(event) => void handleSelectDocument(event.target.value)}
              className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {documents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t(L.titleLabel)}
              <Input
                aria-label={t(L.titleLabel)}
                value={activeDocument.title}
                maxLength={200}
                placeholder={t(L.titlePlaceholder)}
                onChange={(event) => handleTitleChange(event.target.value)}
                onBlur={() => {
                  if (activeDocument.title.trim() === '') {
                    handleTitleChange(defaultTitleForKind(activeDocument.kind));
                  }
                }}
                className="max-w-xl text-base font-semibold"
              />
            </label>
            <span
              role="status"
              aria-live="polite"
              className={cn(
                'text-xs',
                saveState === 'error' ? 'text-status-error' : 'text-text-secondary',
              )}
            >
              {saveStatusLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={assistOpen ? 'default' : 'outline'}
              size="sm"
              aria-expanded={assistOpen}
              onClick={() => {
                setAssistOpen((open) => !open);
                setAssistError(null);
                setAssistNotice(null);
              }}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {t(L.aiAssist)}
            </Button>
            {exportFormat ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isExporting}
                onClick={() => void handleExport(exportFormat)}
              >
                <Download className="size-3.5" aria-hidden="true" />
                {isExporting ? t(L.exporting) : t(L[EXPORT_LABEL_BY_FORMAT[exportFormat]])}
              </Button>
            ) : null}
            <Button type="button" variant="outline" size="sm" onClick={handlePrint}>
              <Printer className="size-3.5" aria-hidden="true" />
              {t(L.exportPdf)}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t(L.duplicate)}
              onClick={() => void handleDuplicate(activeDocument.id)}
            >
              <Copy className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t(L.delete)}
              onClick={() => void handleDelete(activeDocument.id)}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {saveState === 'error' ? (
          <Alert variant="error">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{t(L.saveFailed)}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void persistActive()}
              >
                {t(L.saveRetry)}
              </Button>
            </div>
          </Alert>
        ) : null}
        {actionError ? <Alert variant="error">{actionError}</Alert> : null}
        {exportError ? <Alert variant="error">{exportError}</Alert> : null}
        <p className="text-xs text-text-secondary" data-testid="office-limits-help">
          {t(L.limitsHelp)}
        </p>

        {assistOpen ? (
          <AiAssistPanel
            kind={activeKind}
            busy={assistBusy}
            error={assistError}
            notice={assistNotice}
            onApply={handleAssist}
            onClose={() => setAssistOpen(false)}
          />
        ) : null}

        {editorNode}

        <section
          aria-label={t(L.comments)}
          data-testid="office-comments"
          className="flex flex-col gap-3 rounded-lg border border-border-light bg-surface-primary p-4"
        >
          <h3 className="text-sm font-semibold text-text-primary">{t(L.comments)}</h3>
          {activeDocument.comments.length === 0 ? (
            <p className="text-xs text-text-secondary">{t(L.commentsEmpty)}</p>
          ) : (
            <ul className="flex list-none flex-col gap-2 p-0">
              {activeDocument.comments.map((comment) => (
                <li
                  key={comment.id}
                  className="rounded-md border border-border-light bg-surface-secondary p-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                    <span className="font-medium text-text-primary">
                      {comment.authorName || comment.authorId}
                    </span>
                    {comment.createdAt ? <span>{comment.createdAt.slice(0, 10)}</span> : null}
                  </div>
                  {editingCommentId === comment.id ? (
                    <div className="mt-1 flex flex-col gap-2">
                      <Textarea
                        aria-label={t(L.commentInputLabel)}
                        value={editingCommentText}
                        rows={2}
                        maxLength={2000}
                        onChange={(event) => setEditingCommentText(event.target.value)}
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={editingCommentText.trim() === '' || commentBusy}
                          onClick={() => void handleUpdateComment()}
                        >
                          {t(L.commentSave)}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={commentBusy}
                          onClick={handleCancelEditComment}
                        >
                          {t(L.commentCancel)}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-text-primary">
                        {comment.text}
                      </p>
                      <div className="mt-2 flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={commentBusy}
                          onClick={() => handleStartEditComment(comment.id, comment.text)}
                        >
                          {t(L.commentEdit)}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={commentBusy}
                          onClick={() => void handleDeleteComment(comment.id)}
                        >
                          {t(L.commentDelete)}
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <label className="flex flex-col gap-1 text-xs text-text-secondary">
            {t(L.commentInputLabel)}
            <Textarea
              aria-label={t(L.commentInputLabel)}
              value={commentText}
              rows={2}
              maxLength={2000}
              placeholder={t(L.commentPlaceholder)}
              onChange={(event) => setCommentText(event.target.value)}
            />
          </label>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={commentText.trim() === '' || commentBusy}
              onClick={() => void handleAddComment()}
            >
              {commentBusy ? t(L.commentSubmitting) : t(L.commentSubmit)}
            </Button>
          </div>
          {commentError ? <Alert variant="error">{commentError}</Alert> : null}
        </section>
      </div>
    );
  } else if (status === 'ready' && documents.length > 0) {
    content = (
      <div className="flex flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm font-medium text-text-primary">{t(L.noSelection)}</p>
        <p className="text-xs text-text-secondary">{t(L.noSelectionDescription)}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void handleCreate()}>
          <Plus className="size-3.5" aria-hidden="true" />
          {t(L.newDocument)}
        </Button>
      </div>
    );
  } else {
    content = null;
  }

  const isEmpty = status === 'ready' && documents.length === 0;

  return (
    <>
      <WorkspaceShell
        title={t(L.title)}
        description={t(L.description)}
        icon={<FileText className="size-4" aria-hidden="true" />}
        actions={
          <>
            <input
              ref={importInputRef}
              type="file"
              accept=".docx,.pptx,.xlsx,.xls"
              className="hidden"
              data-testid="office-import-input"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) {
                  void handleImportFile(file);
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={importing}
              onClick={() => importInputRef.current?.click()}
              data-testid="office-import-button"
            >
              <Upload className="size-3.5" aria-hidden="true" />
              {importing ? t(L.importing) : t(L.importFile)}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void handleCreate()}>
              <Plus className="size-3.5" aria-hidden="true" />
              {t(L.newDocument)}
            </Button>
          </>
        }
        tabs={tabs}
        activeTab={kind}
        onTabChange={(id) => void handleSwitchKind(id)}
        sidebar={renderDocumentList()}
        sidebarLabel={t(L.documents)}
        loading={status === 'loading'}
        loadingLabel={t(L.loading)}
        error={status === 'error' ? error : null}
        onRetry={handleRetryLoad}
        empty={isEmpty}
        emptyTitle={t(L.emptyTitle)}
        emptyDescription={t(L.emptyDescription)}
        emptyIcon={FileText as LucideIcon}
        emptyAction={
          <Button type="button" variant="outline" size="sm" onClick={() => void handleCreate()}>
            <Plus className="size-3.5" aria-hidden="true" />
            {t(L.createFirst)}
          </Button>
        }
        className={cn(printing && 'print:hidden', className)}
      >
        {content}
      </WorkspaceShell>
      {printing ? <OfficePrintDocument document={activeDocument} /> : null}
    </>
  );
}
