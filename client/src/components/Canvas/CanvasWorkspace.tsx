import { useCallback, useEffect, useId, useRef, useState } from 'react';
import copy from 'copy-to-clipboard';
import { useAtomValue, useSetAtom } from 'jotai';
import { Alert, Button, Input } from '@librechat/client';
import {
  Download,
  History,
  Layers,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Redo2,
  Save,
  Share2,
  Sparkles,
  Undo2,
} from 'lucide-react';
import type { KeyboardEvent, ReactNode } from 'react';
import type {
  CanvasComment,
  CanvasCompareResult,
  CanvasDocument,
  CanvasEditOperation,
  CanvasSelection,
  CanvasVersion,
} from './types';
import type { MoveBlockDirection } from './state';
import type { CanvasLabelKey } from './labels';
import type { EditSelectionFn } from './api';
import {
  canvasCanRedoAtom,
  canvasCanUndoAtom,
  canvasCommentsAtom,
  canvasDocumentAtom,
  canvasErrorAtom,
  canvasSelectionAtom,
  canvasStateAtom,
  canvasStatusAtom,
  canvasVersionsAtom,
  dispatchCanvasAtom,
} from './atoms';
import { documentExportFilename, documentToMarkdown, toErrorMessage } from './utils';
import ReportContentButton from '~/components/Feedback/ReportContentButton';
import { WorkspaceShell } from '~/components/Workspace';
import { saveCanvasSnapshot } from './storage';
import VersionHistory from './VersionHistory';
import { CANVAS_LABELS as L } from './labels';
import CommentsPanel from './CommentsPanel';
import CanvasEditor from './CanvasEditor';
import { useLocalize } from '~/hooks';
import SplitView from './SplitView';
import { cn } from '~/utils';

type RightTab = 'preview' | 'comments' | 'versions';

export type CanvasWorkspaceProps = {
  /** A document supplied directly by the host; skips loading entirely. */
  document?: CanvasDocument | null;
  /** Injected loader used when `document` is not supplied. Must be stable. */
  loadDocument?: () => Promise<CanvasDocument>;
  /**
   * The injected AI edit backend, forwarded to the editor. The workspace never
   * imports a transport, so a real adapter and an in-memory reference are
   * interchangeable.
   */
  editSelection: EditSelectionFn;
  initialVersions?: CanvasVersion[];
  initialComments?: CanvasComment[];
  /** Called after a local version snapshot is created; lets a host persist it. */
  onCreateVersion?: (input: {
    label: string;
    document: CanvasDocument;
  }) => void | Promise<void | number | { version?: number }>;
  /** Persists a restore to the backend artifact; absent keeps the local restore. */
  onRestoreVersion?: (version: CanvasVersion) => Promise<void>;
  /** Deletes a persisted revision on the backend artifact before dropping the local copy. */
  onDeleteVersion?: (version: CanvasVersion) => Promise<void>;
  /** Compares a persisted revision against the current artifact revision. */
  compareVersion?: (version: CanvasVersion) => Promise<CanvasCompareResult | null>;
  /** Exports through the backend artifact endpoint; absent keeps the local export. */
  onExportDocument?: (
    document: CanvasDocument,
  ) => Promise<{ content: string; filename?: string } | null>;
  title?: string;
  className?: string;
  /** Conversation the canvas belongs to, attached to content reports when known. */
  conversationId?: string;
  /**
   * When set, the document, comments and versions are written to
   * `localStorage` under this key (debounced), so a reload or PWA restart does
   * not throw the work away. Load the same key into the initial props.
   */
  persistKey?: string;
};

const RIGHT_TABS: ReadonlyArray<{ id: RightTab; labelKey: CanvasLabelKey }> = [
  { id: 'preview', labelKey: L.previewTab },
  { id: 'comments', labelKey: L.commentsTab },
  { id: 'versions', labelKey: L.versionsTab },
];

/**
 * The Canvas workspace: a resizable split view pairing the editable document
 * with a side panel (preview, comments, versions), across explicit loading,
 * empty, success and failure states with retry. All state lives in the
 * feature's Jotai atoms; the only seams to a backend are the injected
 * `loadDocument` and `editSelection` functions.
 */
export default function CanvasWorkspace({
  document: documentProp = null,
  loadDocument,
  editSelection,
  initialVersions,
  initialComments,
  onCreateVersion,
  onRestoreVersion,
  onDeleteVersion,
  compareVersion,
  onExportDocument,
  title,
  className,
  conversationId,
  persistKey,
}: CanvasWorkspaceProps) {
  const localize = useLocalize();
  const state = useAtomValue(canvasStateAtom);
  const document = useAtomValue(canvasDocumentAtom);
  const selection = useAtomValue(canvasSelectionAtom);
  const versions = useAtomValue(canvasVersionsAtom);
  const comments = useAtomValue(canvasCommentsAtom);
  const status = useAtomValue(canvasStatusAtom);
  const error = useAtomValue(canvasErrorAtom);
  const canUndo = useAtomValue(canvasCanUndoAtom);
  const canRedo = useAtomValue(canvasCanRedoAtom);
  const dispatch = useSetAtom(dispatchCanvasAtom);

  const baseId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<RightTab>('preview');
  const [showPanel, setShowPanel] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [promptFocusKey, setPromptFocusKey] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const hasSelection = selection != null && selection.text.trim().length > 0;
  const unresolvedComments = comments.reduce(
    (total, comment) => (comment.resolved ? total : total + 1),
    0,
  );
  const dirty = state.dirty;
  const fullscreenSupported =
    typeof window !== 'undefined' &&
    typeof window.document !== 'undefined' &&
    Boolean(window.document.fullscreenEnabled);

  /**
   * Roving-tabindex tablist: inactive tabs are `tabIndex={-1}`, so without
   * arrow-key handling a keyboard user could never reach Comments or Versions.
   */
  const handleTabKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % RIGHT_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + RIGHT_TABS.length) % RIGHT_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = RIGHT_TABS.length - 1;
    }
    if (nextIndex == null) {
      return;
    }
    event.preventDefault();
    setShowPanel(true);
    setTab(RIGHT_TABS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  }, []);

  const loadRef = useRef(loadDocument);
  useEffect(() => {
    loadRef.current = loadDocument;
  }, [loadDocument]);
  const localizeRef = useRef(localize);
  useEffect(() => {
    localizeRef.current = localize;
  }, [localize]);
  const initialVersionsRef = useRef(initialVersions);
  const initialCommentsRef = useRef(initialComments);

  useEffect(() => {
    if (documentProp != null) {
      dispatch({
        type: 'load_success',
        document: documentProp,
        versions: initialVersionsRef.current,
        comments: documentProp.comments ?? initialCommentsRef.current,
      });
      return undefined;
    }
    const loader = loadRef.current;
    if (!loader) {
      return undefined;
    }
    const controller = new AbortController();
    dispatch({ type: 'load_start' });
    loader()
      .then((loaded) => {
        if (controller.signal.aborted) {
          return;
        }
        dispatch({
          type: 'load_success',
          document: loaded,
          versions: initialVersionsRef.current,
          comments: loaded.comments ?? initialCommentsRef.current,
        });
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        dispatch({
          type: 'load_failure',
          error: toErrorMessage(caught, localizeRef.current(L.failureDescription)),
        });
      });
    return () => controller.abort();
  }, [dispatch, documentProp, reloadKey]);

  useEffect(() => {
    const dom = typeof window !== 'undefined' ? window.document : null;
    if (!dom) {
      return undefined;
    }
    const handleFullscreenChange = () => {
      setIsFullscreen(dom.fullscreenElement === rootRef.current);
    };
    dom.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => dom.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const handleSelectionChange = useCallback(
    (next: CanvasSelection | null) => dispatch({ type: 'set_selection', selection: next }),
    [dispatch],
  );

  const handleOperations = useCallback(
    (operations: CanvasEditOperation[]) => dispatch({ type: 'apply_operations', operations }),
    [dispatch],
  );

  const handleAddComment = useCallback(
    (body: string, anchor: CanvasSelection | null) => {
      const blockId = anchor?.blockId ?? state.document?.blocks[0]?.id;
      if (!blockId) {
        return;
      }
      dispatch({
        type: 'add_comment',
        blockId,
        anchor: anchor ? { start: anchor.start, end: anchor.end, text: anchor.text } : null,
        body,
        author: localize(L.commentAuthorYou),
        at: new Date().toISOString(),
      });
      setAnnouncement(localize(L.commentAdded));
    },
    [dispatch, localize, state.document],
  );

  const handleCreateVersion = useCallback(() => {
    if (!document) {
      return;
    }
    // Numbered so snapshots are distinguishable at a glance; every version
    // used to be labelled "Save version".
    const label = localize(L.versionLabel, { number: versions.length + 1 });
    const versionId = `version-${state.nextVersionNumber + 1}`;
    dispatch({
      type: 'create_version',
      label,
      at: new Date().toISOString(),
      versionId,
    });
    setAnnouncement(localize(L.versionCreated));
    if (onCreateVersion) {
      const versionDocument = comments.length > 0 ? { ...document, comments } : document;
      void Promise.resolve(onCreateVersion({ label, document: versionDocument }))
        .then((result) => {
          const remoteVersion = typeof result === 'number' ? result : result?.version;
          if (typeof remoteVersion === 'number') {
            dispatch({ type: 'link_version', versionId, remoteVersion });
          }
        })
        .catch(() => {
          /* The local snapshot still exists; persistence can be retried on the next save. */
          setAnnouncement(localize(L.versionSaveFailed));
        });
    }
  }, [
    comments,
    dispatch,
    document,
    localize,
    onCreateVersion,
    state.nextVersionNumber,
    versions.length,
  ]);

  const handleRestoreVersion = useCallback(
    async (versionId: string) => {
      const version = versions.find((entry) => entry.id === versionId);
      if (!version) {
        return;
      }
      if (onRestoreVersion && version.remoteVersion != null) {
        try {
          await onRestoreVersion(version);
        } catch {
          setAnnouncement(localize(L.versionRestoreFailed));
          return;
        }
      }
      dispatch({ type: 'restore_version', versionId });
      setAnnouncement(localize(L.versionRestored));
    },
    [dispatch, localize, onRestoreVersion, versions],
  );

  const handleDeleteVersion = useCallback(
    async (versionId: string) => {
      const version = versions.find((entry) => entry.id === versionId);
      if (!version) {
        return;
      }
      if (onDeleteVersion && version.remoteVersion != null) {
        try {
          await onDeleteVersion(version);
        } catch {
          setAnnouncement(localize(L.versionDeleteFailed));
          return;
        }
      }
      dispatch({ type: 'delete_version', versionId });
      setAnnouncement(localize(L.versionDeleted));
    },
    [dispatch, localize, onDeleteVersion, versions],
  );

  const handleMoveBlock = useCallback(
    (blockId: string, direction: MoveBlockDirection) =>
      dispatch({ type: 'move_block', blockId, direction }),
    [dispatch],
  );

  const handleExport = useCallback(() => {
    if (!document) {
      return;
    }
    const download = (content: string, filename: string) => {
      const dom = window.document;
      const blob = new Blob([content], { type: 'text/markdown' });
      const url = window.URL.createObjectURL(blob);
      const link = dom.createElement('a');
      link.href = url;
      link.download = filename;
      dom.body.appendChild(link);
      link.click();
      dom.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    };
    const localContent = documentToMarkdown(document);
    const localFilename = documentExportFilename(document.title);
    if (!onExportDocument) {
      download(localContent, localFilename);
      setAnnouncement(localize(L.exported));
      return;
    }
    void (async () => {
      try {
        const exported = await onExportDocument(document);
        if (exported != null && typeof exported.content === 'string') {
          download(exported.content, exported.filename ?? localFilename);
          setAnnouncement(localize(L.exported));
          return;
        }
      } catch {
        /* Fall back to the local markdown export when the artifact endpoint fails. */
      }
      download(localContent, localFilename);
      setAnnouncement(localize(L.exported));
    })();
  }, [document, localize, onExportDocument]);

  const handleShare = useCallback(async () => {
    if (!document) {
      return;
    }
    const text = documentToMarkdown(document);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: document.title || localize(L.featureTitle), text });
        return;
      }
      const copied = copy(text);
      setAnnouncement(localize(copied ? L.shareCopied : L.shareFailed));
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        return;
      }
      setAnnouncement(localize(L.shareFailed));
    }
  }, [document, localize]);

  const handleToggleFullscreen = useCallback(async () => {
    const container = rootRef.current;
    const dom = typeof window !== 'undefined' ? window.document : null;
    if (!container || !dom) {
      return;
    }
    try {
      if (dom.fullscreenElement === container) {
        await dom.exitFullscreen();
        return;
      }
      if (typeof container.requestFullscreen === 'function') {
        await container.requestFullscreen();
      }
    } catch (caught) {
      setAnnouncement(toErrorMessage(caught, localize(L.failureDescription)));
    }
  }, [localize]);

  useEffect(() => {
    if (!persistKey || !document) {
      return undefined;
    }
    // Debounced: a keystroke in a block should not serialize the whole
    // document on every character.
    const timer = window.setTimeout(() => {
      saveCanvasSnapshot(persistKey, { document, comments, versions });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [persistKey, document, comments, versions]);

  /** The debounce above is cleared on unmount, so a navigation within 250ms of
   *  the last keystroke would lose it. Flush the latest state on the way out. */
  const latestSnapshotRef = useRef({ document, comments, versions });
  latestSnapshotRef.current = { document, comments, versions };
  useEffect(() => {
    if (!persistKey) {
      return undefined;
    }
    return () => {
      const latest = latestSnapshotRef.current;
      if (latest.document) {
        saveCanvasSnapshot(persistKey, {
          document: latest.document,
          comments: latest.comments,
          versions: latest.versions,
        });
      }
    };
  }, [persistKey]);

  const handleRemoveBlock = useCallback(
    (blockId: string) => {
      dispatch({ type: 'remove_block', blockId });
      setAnnouncement(localize(L.blockRemoved));
    },
    [dispatch, localize],
  );

  const openComments = useCallback(() => {
    setShowPanel(true);
    setTab('comments');
  }, []);

  const openVersions = useCallback(() => {
    setShowPanel(true);
    setTab('versions');
  }, []);

  const handleCommentSelection = useCallback(() => {
    openComments();
  }, [openComments]);

  const hasDocument = document != null;
  const showError = status === 'error';
  const showEmpty = status !== 'loading' && !showError && !hasDocument;

  let content: ReactNode = null;
  if (showError) {
    content = (
      <div className="p-4 sm:p-6">
        <Alert variant="error">
          <div className="flex flex-col items-start gap-2">
            <span className="text-sm font-medium">{localize(L.failureTitle)}</span>
            <span className="text-sm">{error ?? localize(L.failureDescription)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              {localize(L.retry)}
            </Button>
          </div>
        </Alert>
      </div>
    );
  } else if (document) {
    content = (
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          aria-label={localize(L.editorLabel)}
          role="toolbar"
          className="flex flex-wrap items-center gap-2 border-b border-border-light bg-surface-primary-alt px-3 py-2 sm:px-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Input
              aria-label={localize(L.titleLabel)}
              value={document.title}
              placeholder={localize(L.titlePlaceholder)}
              onChange={(event) => dispatch({ type: 'set_title', title: event.target.value })}
              className="h-8 min-w-0 flex-1 sm:max-w-xs"
            />
            <span
              aria-live="polite"
              className={cn(
                'hidden shrink-0 rounded-full px-2 py-0.5 text-xs sm:inline-block',
                dirty
                  ? 'bg-status-warning-subtle text-status-warning'
                  : 'bg-surface-secondary text-text-secondary',
              )}
            >
              {dirty ? localize(L.unsavedChanges) : localize(L.savedStatus)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-md:min-h-11 max-md:min-w-11"
              aria-label={localize(L.undo)}
              disabled={!canUndo}
              onClick={() => dispatch({ type: 'undo' })}
            >
              <Undo2 className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-md:min-h-11 max-md:min-w-11"
              aria-label={localize(L.redo)}
              disabled={!canRedo}
              onClick={() => dispatch({ type: 'redo' })}
            >
              <Redo2 className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="max-md:min-h-11"
              onClick={() => dispatch({ type: 'insert_block' })}
            >
              <Plus className="size-4" aria-hidden="true" />
              {localize(L.addBlock)}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-md:min-h-11"
              aria-label={localize(L.aiEdit)}
              disabled={!hasSelection}
              onClick={() => setPromptFocusKey((key) => key + 1)}
            >
              <Sparkles className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{localize(L.aiEdit)}</span>
            </Button>
            <Button
              type="button"
              variant={showPanel && tab === 'comments' ? 'secondary' : 'ghost'}
              size="sm"
              className="max-md:min-h-11"
              aria-label={localize(L.commentsTab)}
              aria-pressed={showPanel && tab === 'comments'}
              onClick={openComments}
            >
              <MessageSquare className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{localize(L.commentsTab)}</span>
              {unresolvedComments > 0 ? (
                <span aria-hidden="true" className="text-xs text-text-secondary">
                  {unresolvedComments}
                </span>
              ) : null}
            </Button>
            <Button
              type="button"
              variant={showPanel && tab === 'versions' ? 'secondary' : 'ghost'}
              size="sm"
              className="max-md:min-h-11"
              aria-label={localize(L.versionsTab)}
              aria-pressed={showPanel && tab === 'versions'}
              onClick={openVersions}
            >
              <History className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{localize(L.versionsTab)}</span>
              {versions.length > 0 ? (
                <span aria-hidden="true" className="text-xs text-text-secondary">
                  {versions.length}
                </span>
              ) : null}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              className="max-md:min-h-11"
              onClick={handleCreateVersion}
            >
              <Save className="size-4" aria-hidden="true" />
              {localize(L.createVersion)}
            </Button>
            <span className="mx-1 hidden h-4 w-px bg-border-light sm:inline-block" aria-hidden />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-md:min-h-11 max-md:min-w-11"
              aria-label={localize(L.exportDocument)}
              onClick={handleExport}
            >
              <Download className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-md:min-h-11 max-md:min-w-11"
              aria-label={localize(L.shareDocument)}
              onClick={() => {
                void handleShare();
              }}
            >
              <Share2 className="size-4" aria-hidden="true" />
            </Button>
            <ReportContentButton
              targetType="other"
              targetId={document.id}
              conversationId={conversationId}
              contentSnapshot={[document.title, ...document.blocks.map((block) => block.text)]
                .filter(Boolean)
                .join('\n\n')}
              size="icon-sm"
              className="max-md:min-h-11 max-md:min-w-11"
            />
            <span className="mx-1 hidden h-4 w-px bg-border-light sm:inline-block" aria-hidden />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-md:min-h-11 max-md:min-w-11"
              aria-label={localize(showPanel ? L.hidePanel : L.showPanel)}
              aria-pressed={showPanel}
              onClick={() => setShowPanel((visible) => !visible)}
            >
              {showPanel ? (
                <PanelRightClose className="size-4" aria-hidden="true" />
              ) : (
                <PanelRightOpen className="size-4" aria-hidden="true" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-md:min-h-11 max-md:min-w-11"
              aria-label={localize(isFullscreen ? L.exitFullscreen : L.enterFullscreen)}
              disabled={!fullscreenSupported}
              onClick={() => {
                void handleToggleFullscreen();
              }}
            >
              {isFullscreen ? (
                <Minimize2 className="size-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="size-4" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1">
          {showPanel ? (
            <SplitView
              leftLabel={localize(L.leftPane)}
              rightLabel={localize(L.rightPane)}
              left={
                <CanvasEditor
                  document={document}
                  selection={selection}
                  showTitle={false}
                  editSelection={editSelection}
                  focusPromptKey={promptFocusKey}
                  onCommentSelection={handleCommentSelection}
                  onTitleChange={(next) => dispatch({ type: 'set_title', title: next })}
                  onBlockTextChange={(blockId, text) =>
                    dispatch({ type: 'set_block_text', blockId, text })
                  }
                  onSelectionChange={handleSelectionChange}
                  onMoveBlock={handleMoveBlock}
                  onRemoveBlock={handleRemoveBlock}
                  onOperations={handleOperations}
                />
              }
              right={
                <div className="flex h-full min-h-0 flex-col">
                  <div
                    role="tablist"
                    aria-label={localize(L.sidePanelLabel)}
                    className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border-light p-2"
                  >
                    {RIGHT_TABS.map((entry, index) => (
                      <Button
                        key={entry.id}
                        id={`${baseId}-tab-${entry.id}`}
                        ref={(node) => {
                          tabRefs.current[index] = node;
                        }}
                        role="tab"
                        aria-selected={tab === entry.id}
                        aria-controls={`${baseId}-panel-${entry.id}`}
                        tabIndex={tab === entry.id ? 0 : -1}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className={cn(
                          'shrink-0 max-md:min-h-11',
                          tab === entry.id && 'bg-surface-active-alt',
                        )}
                        onClick={() => setTab(entry.id)}
                        onKeyDown={(event) => handleTabKeyDown(event, index)}
                      >
                        {localize(entry.labelKey)}
                      </Button>
                    ))}
                  </div>
                  <div
                    role="tabpanel"
                    id={`${baseId}-panel-${tab}`}
                    aria-labelledby={`${baseId}-tab-${tab}`}
                    className="min-h-0 flex-1 overflow-hidden"
                  >
                    {tab === 'preview' ? (
                      <div className="flex h-full flex-col gap-3 overflow-auto p-4">
                        <h3 className="text-sm font-semibold text-text-primary">
                          {localize(L.previewHeading)}
                        </h3>
                        {document.blocks.length === 0 ? (
                          <p className="text-sm text-text-secondary">{localize(L.previewEmpty)}</p>
                        ) : (
                          document.blocks.map((block) => (
                            <p
                              key={block.id}
                              className={cn(
                                'text-text-primary',
                                block.kind !== 'code' && 'whitespace-pre-wrap break-words',
                                block.kind === 'heading' && 'text-base font-semibold',
                                block.kind === 'paragraph' && 'text-sm',
                                block.kind === 'quote' &&
                                  'border-l-2 border-border-medium pl-3 text-sm italic',
                                // Code must scroll, not wrap: wrapping mangles the
                                // indentation on a narrow screen.
                                block.kind === 'code' &&
                                  'overflow-x-auto whitespace-pre rounded-lg bg-surface-secondary p-2 font-mono text-xs',
                              )}
                            >
                              {block.text}
                            </p>
                          ))
                        )}
                      </div>
                    ) : null}
                    {tab === 'comments' ? (
                      <CommentsPanel
                        comments={comments}
                        selection={selection}
                        onAdd={handleAddComment}
                        onResolve={(commentId) => dispatch({ type: 'resolve_comment', commentId })}
                        onReopen={(commentId) => dispatch({ type: 'reopen_comment', commentId })}
                        onDelete={(commentId) => dispatch({ type: 'delete_comment', commentId })}
                      />
                    ) : null}
                    {tab === 'versions' ? (
                      <VersionHistory
                        versions={versions}
                        currentDocument={document}
                        onCreate={handleCreateVersion}
                        onRestore={handleRestoreVersion}
                        onDelete={(versionId) => {
                          void handleDeleteVersion(versionId);
                        }}
                        compareVersion={compareVersion}
                      />
                    ) : null}
                  </div>
                </div>
              }
            />
          ) : (
            <CanvasEditor
              document={document}
              selection={selection}
              showTitle={false}
              editSelection={editSelection}
              focusPromptKey={promptFocusKey}
              onCommentSelection={handleCommentSelection}
              onTitleChange={(next) => dispatch({ type: 'set_title', title: next })}
              onBlockTextChange={(blockId, text) =>
                dispatch({ type: 'set_block_text', blockId, text })
              }
              onSelectionChange={handleSelectionChange}
              onMoveBlock={handleMoveBlock}
              onRemoveBlock={handleRemoveBlock}
              onOperations={handleOperations}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className={cn('h-full min-h-0 w-full', className)}>
      <WorkspaceShell
        title={title ?? localize(L.featureTitle)}
        description={localize(L.featureDescription)}
        icon={<Layers className="size-4" aria-hidden="true" />}
        className="h-full"
        contentClassName={cn(
          'flex min-h-0 flex-col',
          hasDocument && !showError ? 'overflow-hidden' : '',
        )}
        loading={status === 'loading'}
        loadingLabel={localize(L.loading)}
        empty={showEmpty}
        emptyTitle={localize(L.emptyTitle)}
        emptyDescription={localize(L.emptyDescription)}
        emptyIcon={Layers}
        emptyAction={
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => dispatch({ type: 'insert_block' })}
          >
            <Plus className="size-4" aria-hidden="true" />
            {localize(L.addFirstBlock)}
          </Button>
        }
      >
        {content}
      </WorkspaceShell>

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
