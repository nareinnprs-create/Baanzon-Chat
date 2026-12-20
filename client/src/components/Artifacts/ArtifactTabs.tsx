import { Component, lazy, Suspense, useEffect, useRef } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { Button, EmptyState, Spinner } from '@librechat/client';
import { FileText, Image as ImageIcon, RotateCcw } from 'lucide-react';
import type { SandpackPreviewRef } from '@codesandbox/sandpack-react/unstyled';
import type { LucideIcon } from 'lucide-react';
import type { editor } from 'monaco-editor';
import type { ReactNode } from 'react';
import type { ProcessedMermaidSvg } from '~/utils/diagram/export';
import {
  imageSourceFromArtifact,
  isImageArtifact,
  isMarkdownArtifact,
  pendingArtifactLabel,
} from './artifactKind';
import { MermaidRenderer } from '~/components/Messages/Content/Mermaid/Mermaid';
import { MERMAID_ARTIFACT_TYPE, type Artifact } from '~/common/artifacts';
import { ArtifactCodeEditor } from './ArtifactCodeEditor';
import { useCodeState } from '~/Providers/EditorContext';
import { CodeMarkdown } from './Code';
import { useLocalize } from '~/hooks';

const SandboxArtifactTabs = lazy(() => import('./SandboxArtifactTabs'));

interface ArtifactTabsProps {
  artifact: Artifact;
  previewRef: React.MutableRefObject<SandpackPreviewRef>;
  isSharedConvo?: boolean;
  onMermaidExportReady?: (data: ProcessedMermaidSvg | null) => void;
}

function LoadingArtifactTabs() {
  const localize = useLocalize();

  return (
    <div
      className="flex h-full w-full items-center justify-center gap-2 bg-surface-primary text-text-secondary"
      role="status"
    >
      <Spinner className="size-5" aria-hidden="true" />
      <span className="sr-only">{localize('com_ui_loading')}</span>
    </div>
  );
}

function EmptyArtifactPreview({ icon }: { icon: LucideIcon }) {
  const localize = useLocalize();
  return (
    <div className="flex h-full w-full items-center justify-center p-4">
      <EmptyState
        icon={icon}
        title={localize(pendingArtifactLabel('com_ui_artifact_empty_title'))}
        description={localize(pendingArtifactLabel('com_ui_artifact_empty_description'))}
      />
    </div>
  );
}

function ArtifactPreviewFallback({ error, onRetry }: { error: string; onRetry: () => void }) {
  const localize = useLocalize();
  return (
    <div role="alert" className="flex h-full w-full items-center justify-center p-4">
      <EmptyState
        icon={FileText}
        title={localize('com_ui_preview_failed')}
        description={error}
        action={
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {localize('com_ui_retry')}
          </Button>
        }
      />
    </div>
  );
}

class ArtifactTabsErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error ?? ''),
    };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <ArtifactPreviewFallback
          error={this.state.message}
          onRetry={() => this.setState({ hasError: false, message: '' })}
        />
      );
    }
    return this.props.children;
  }
}

function MermaidArtifactTabs({
  artifact,
  isSharedConvo,
  onMermaidExportReady,
}: Omit<ArtifactTabsProps, 'previewRef'>) {
  const localize = useLocalize();
  const { currentCode, setCurrentCode } = useCodeState();
  const monacoRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const lastIdRef = useRef<string | null>(null);

  /* The reset below only lands after commit, so on the render that switches
   * artifacts `currentCode` still holds the previous artifact's editor text.
   * Ignore it until the reset catches up, or the freshly keyed renderer would
   * mount showing (and exporting) the diagram we just navigated away from. */
  const hasCurrentArtifactCode = lastIdRef.current === artifact.id;

  useEffect(() => {
    if (artifact.id !== lastIdRef.current) {
      setCurrentCode(undefined);
    }
    lastIdRef.current = artifact.id;
  }, [artifact.id, setCurrentCode]);

  const content = (hasCurrentArtifactCode ? currentCode : undefined) ?? artifact.content ?? '';
  const isReadOnly = isSharedConvo === true || artifact.index == null;

  return (
    <div className="flex h-full w-full flex-col">
      <Tabs.Content
        value="code"
        id="artifacts-code"
        className="h-full w-full flex-grow overflow-auto"
        tabIndex={-1}
      >
        <ArtifactCodeEditor artifact={artifact} monacoRef={monacoRef} readOnly={isReadOnly} />
      </Tabs.Content>

      <Tabs.Content
        value="preview"
        className="min-h-0 w-full flex-1 overflow-hidden p-4"
        tabIndex={-1}
      >
        {content.trim().length === 0 ? (
          <EmptyArtifactPreview icon={FileText} />
        ) : (
          /* Keyed by artifact so switching between two diagrams cannot carry the
              previous render, its dimensions, or its export payload across the
              boundary while the new source debounces. */
          <MermaidRenderer
            key={artifact.id}
            exportFilename={artifact.title ?? localize('com_ui_mermaid_diagram')}
            fillContainer
            onExportReady={onMermaidExportReady}
            showExpandButton={false}
            showHeader={false}
          >
            {content}
          </MermaidRenderer>
        )}
      </Tabs.Content>
    </div>
  );
}

function MarkdownArtifactTabs({ artifact, isSharedConvo }: Omit<ArtifactTabsProps, 'previewRef'>) {
  const { currentCode, setCurrentCode } = useCodeState();
  const monacoRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const lastIdRef = useRef<string | null>(null);

  const hasCurrentArtifactCode = lastIdRef.current === artifact.id;

  useEffect(() => {
    if (artifact.id !== lastIdRef.current) {
      setCurrentCode(undefined);
    }
    lastIdRef.current = artifact.id;
  }, [artifact.id, setCurrentCode]);

  const content = (hasCurrentArtifactCode ? currentCode : undefined) ?? artifact.content ?? '';
  const isReadOnly = isSharedConvo === true || artifact.index == null;

  return (
    <div className="flex h-full w-full flex-col">
      <Tabs.Content
        value="code"
        id="artifacts-code"
        className="h-full w-full flex-grow overflow-auto"
        tabIndex={-1}
      >
        <ArtifactCodeEditor artifact={artifact} monacoRef={monacoRef} readOnly={isReadOnly} />
      </Tabs.Content>
      <Tabs.Content
        value="preview"
        className="min-h-0 w-full flex-1 overflow-auto bg-surface-primary p-4"
        tabIndex={-1}
      >
        {content.trim().length === 0 ? (
          <EmptyArtifactPreview icon={FileText} />
        ) : (
          <div className="mx-auto max-w-3xl text-sm text-text-primary [&_a]:text-link [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border-medium [&_blockquote]:pl-3 [&_blockquote]:italic [&_code]:rounded [&_code]:bg-surface-secondary [&_code]:px-1 [&_h1]:mb-3 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ol_li]:list-decimal [&_p]:mb-3 [&_pre]:mb-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-surface-secondary [&_pre]:p-3 [&_table]:mb-3 [&_table]:w-full [&_td]:border [&_td]:border-border-light [&_td]:p-1.5 [&_th]:border [&_th]:border-border-light [&_th]:bg-surface-secondary [&_th]:p-1.5">
            <CodeMarkdown content={content} isSubmitting={false} />
          </div>
        )}
      </Tabs.Content>
    </div>
  );
}

function ImageArtifactTabs({ artifact, isSharedConvo }: Omit<ArtifactTabsProps, 'previewRef'>) {
  const localize = useLocalize();
  const { currentCode, setCurrentCode } = useCodeState();
  const monacoRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const lastIdRef = useRef<string | null>(null);

  const hasCurrentArtifactCode = lastIdRef.current === artifact.id;

  useEffect(() => {
    if (artifact.id !== lastIdRef.current) {
      setCurrentCode(undefined);
    }
    lastIdRef.current = artifact.id;
  }, [artifact.id, setCurrentCode]);

  const content = (hasCurrentArtifactCode ? currentCode : undefined) ?? artifact.content ?? '';
  const source = imageSourceFromArtifact({ ...artifact, content });
  const isReadOnly = isSharedConvo === true || artifact.index == null;

  return (
    <div className="flex h-full w-full flex-col">
      <Tabs.Content
        value="code"
        id="artifacts-code"
        className="h-full w-full flex-grow overflow-auto"
        tabIndex={-1}
      >
        <ArtifactCodeEditor artifact={artifact} monacoRef={monacoRef} readOnly={isReadOnly} />
      </Tabs.Content>
      <Tabs.Content
        value="preview"
        className="flex min-h-0 w-full flex-1 items-center justify-center overflow-auto bg-surface-secondary p-4"
        tabIndex={-1}
      >
        {source == null ? (
          <EmptyArtifactPreview icon={ImageIcon} />
        ) : (
          <img
            src={source}
            alt={artifact.title ?? localize('com_ui_artifacts')}
            className="max-h-full max-w-full rounded-lg border border-border-light object-contain"
          />
        )}
      </Tabs.Content>
    </div>
  );
}

export default function ArtifactTabs(props: ArtifactTabsProps) {
  if (props.artifact.type === MERMAID_ARTIFACT_TYPE) {
    return (
      <MermaidArtifactTabs
        artifact={props.artifact}
        isSharedConvo={props.isSharedConvo}
        onMermaidExportReady={props.onMermaidExportReady}
      />
    );
  }

  if (isMarkdownArtifact(props.artifact)) {
    return (
      <ArtifactTabsErrorBoundary resetKey={props.artifact.id}>
        <MarkdownArtifactTabs artifact={props.artifact} isSharedConvo={props.isSharedConvo} />
      </ArtifactTabsErrorBoundary>
    );
  }

  if (isImageArtifact(props.artifact)) {
    return (
      <ArtifactTabsErrorBoundary resetKey={props.artifact.id}>
        <ImageArtifactTabs artifact={props.artifact} isSharedConvo={props.isSharedConvo} />
      </ArtifactTabsErrorBoundary>
    );
  }

  return (
    <ArtifactTabsErrorBoundary resetKey={props.artifact.id}>
      <Suspense fallback={<LoadingArtifactTabs />}>
        <SandboxArtifactTabs {...props} />
      </Suspense>
    </ArtifactTabsErrorBoundary>
  );
}
